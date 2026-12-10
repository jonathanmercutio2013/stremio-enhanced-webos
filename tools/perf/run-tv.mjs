// Real-TV performance runner (LG webOS, ares device `lgtv`). READ-ONLY by design:
//   * the only state it changes is localStorage key `etv.perf.flags` (and `etv.tc.*` transpile-cache keys), removed at the end;
//   * the only keys it sends are D-pad arrows and ONE Enter on a poster whose link is a Details route; it never presses a
//     stream, never starts playback, never touches settings, never clicks anything else;
//   * if a player route ever opens it goes back immediately; nothing it records contains URLs, titles or account data.
// Flow: [install perf IPK] -> per variant and run: close app, ares-inspect (launches the app, prints the inspector URL),
// connect over CDP, wait for Board interactive, Board -> Details -> streams by key events, read EnhancedTV.perf() + memory
// -> remove flags -> [restore the release IPK].
//
// Scenarios (--scenario, SPEC 10.5): nav (default, the beta.2 flow above), startup (no keys at all: cold start to the profile
// picker or the Board, plus startupInfo()), full (startup, then the SR-11 configured-profile PIN flow if available, then
// Board -> Details -> streams), resume (TV-2: Back -> Leave -> hidden -> wait -> ares-launch the SAME app -> same instance?).
// SR-11: STREMIO_PROFILE_NAME / STREMIO_PROFILE_PIN come ONLY from the file named by ETV_SECRETS_FILE, are held in memory and
// never printed or stored. At most one PIN attempt per invocation. The TV's own session is never logged in or out.
//
//   node tools/perf/run-tv.mjs [--device lgtv] [--runs 5] [--warmup 1] [--variants baseline,noPlugins,...]
//        [--scenario nav|startup|full|resume]
//        [--out tools/perf/results/tv.json] [--skip-install] [--no-restore] [--dry-run]
//        [--inspect-url http://host:port]   (use an already running inspector: no ares, no relaunch, Page.reload per run)
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { ROOT, APP_ID, PERF_IPK, FLAGS_KEY, VARIANTS, sleep, getJson, connectWs, evalJs, waitFor, perfRead, boardToDetails, memory, metricsOf, summarize, table, safeBack, press, startupInfo, pickerVisible, pickerFocus, loadProfileSecrets, selectConfiguredProfile, digestSnapshot, digestDiff, NO_PROFILE_NOTE } from './lib.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : acc), []));
const DEVICE = String(args.device || 'lgtv');
const RUNS = Number(args.runs || 5);
const WARMUP = Number(args.warmup ?? 1);
const DRY = !!args['dry-run'];
const SCENARIO = String(args.scenario || 'nav');
if (!['nav', 'startup', 'full', 'resume'].includes(SCENARIO)) { console.error('unknown --scenario ' + SCENARIO + ' (nav, startup, full, resume)'); process.exit(2); }
const SECRETS = SCENARIO === 'full' ? loadProfileSecrets() : null; // memory only
let pinAttempted = false; // SR-11: at most one PIN attempt per invocation; after a rejection no further run enters a PIN
let pinStopped = false;
const INSPECT_URL = args['inspect-url'] ? String(args['inspect-url']).replace(/\/$/, '') : null;
const names = args.variants ? String(args.variants).split(',') : SCENARIO !== 'nav' ? ['baseline'] : ['baseline', 'noPlugins', 'noThemes', 'noStartupUpdateChecks', 'transpileCache', 'noSpatnavPoll', 'allOff'];
for (const n of names) if (!(n in VARIANTS)) { console.error('unknown variant ' + n + ' (known: ' + Object.keys(VARIANTS).join(', ') + ')'); process.exit(2); }
const outFile = path.resolve(ROOT, String(args.out || 'tools/perf/results/tv-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '') + '.json'));
const RELEASE_IPK = path.join(ROOT, 'dist', 'ipk', APP_ID + '_1.3.15_all.ipk');
const cli = (n) => path.join(ROOT, 'node_modules', '@webos-tools', 'cli', 'bin', n + '.js');
const ares = (n, a, o = {}) => spawnSync(process.execPath, [cli(n), ...a], { encoding: 'utf8', timeout: 120000, ...o });

const plan = [
  !args['skip-install'] && `ares-install --device ${DEVICE} ${path.relative(ROOT, PERF_IPK)}   (perf build, same app id: replaces the installed app, keeps its data)`,
  `for each of [${names.join(', ')}] x (${WARMUP} warmup + ${RUNS} runs): ares-launch --close, ares-inspect --device ${DEVICE} ${APP_ID}, CDP attach, wait Board interactive, D-pad to the first poster + Enter (Details), wait streams list, read perf()/memory`,
  `cleanup: remove localStorage keys ${FLAGS_KEY} and etv.tc.*`,
  !args['no-restore'] && `ares-install --device ${DEVICE} ${path.relative(ROOT, RELEASE_IPK)}   (restore the release build) + ares-launch`,
].filter(Boolean);

console.log('[tv] device', DEVICE, '| scenario', SCENARIO, '| variants', names.join(','), '| runs', RUNS, '+', WARMUP, 'warmup | out', path.relative(ROOT, outFile));
if (DRY) {
  console.log('[tv] DRY RUN, nothing is sent to any TV. Plan:');
  plan.forEach((p, i) => console.log('  ' + (i + 1) + '. ' + p));
  const miss = [['perf IPK (run: node tools/perf/build.mjs)', PERF_IPK], ['release IPK (restore step)', RELEASE_IPK], ['ares-inspect', cli('ares-inspect')], ['ares-install', cli('ares-install')], ['ares-launch', cli('ares-launch')]].filter(([, f]) => !fs.existsSync(f));
  for (const [n] of miss) console.log('  MISSING: ' + n);
  const dev = ares('ares-setup-device', ['--list']); // reads the local device registry only
  // print name + address only (the registry also lists device passphrases: never echoed)
  const lines = String(dev.stdout || dev.stderr).split(/\r?\n/).filter((l) => /^\S/.test(l) && !/^(name|-)/.test(l)).map((l) => l.trim().split(/\s+/).slice(0, 2).join(' '));
  console.log('[tv] registered devices (local registry): ' + lines.join(' | '));
  if (!lines.some((l) => l.split(' ')[0] === DEVICE)) { console.log('  MISSING: device ' + DEVICE + ' is not registered'); miss.push(['device']); }
  console.log('[tv] flags per variant:', JSON.stringify(VARIANTS));
  process.exit(miss.length ? 1 : 0);
}

// ---- live run ---------------------------------------------------------------------------------------------------
let inspector = null;
const stopInspector = () => { if (inspector) { try { inspector.kill(); } catch { /* ignore */ } inspector = null; } };
process.on('SIGINT', () => { stopInspector(); process.exit(130); });

function startInspector() {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [cli('ares-inspect'), '--device', DEVICE, APP_ID], { stdio: ['ignore', 'pipe', 'pipe'] });
    inspector = p;
    let buf = '';
    const t = setTimeout(() => reject(new Error('ares-inspect gave no URL in 60 s: ' + buf.slice(-300))), 60000);
    const onData = (d) => { buf += d; const m = /(https?:\/\/[^\s/]+)/.exec(buf); if (m) { clearTimeout(t); resolve(m[1]); } };
    p.stdout.on('data', onData); p.stderr.on('data', onData);
    p.on('exit', (c) => { clearTimeout(t); reject(new Error('ares-inspect exited ' + c + ': ' + buf.slice(-300))); });
  });
}

async function attach(endpoint) {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await getJson(endpoint + '/json');
      const pg = list.find((x) => x.type === 'page' && (String(x.url).includes(APP_ID) || /index\.html/.test(x.url))) || list.find((x) => x.type === 'page');
      if (pg) {
        const ws = pg.webSocketDebuggerUrl ? pg.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/, 'ws://' + endpoint.replace(/^https?:\/\//, '')) : 'ws://' + endpoint.replace(/^https?:\/\//, '') + '/devtools/page/' + pg.id;
        return await connectWs(ws);
      }
    } catch { /* not up yet */ }
    await sleep(1000);
  }
  throw new Error('could not attach to the inspector at ' + endpoint);
}

async function launchFresh() {
  if (INSPECT_URL) return attach(INSPECT_URL);
  stopInspector();
  ares('ares-launch', ['--device', DEVICE, '--close', APP_ID]);
  await sleep(3000);
  const endpoint = await startInspector();
  return attach(endpoint);
}

async function setFlags(cdp, flags) {
  await evalJs(cdp, flags ? `localStorage.setItem(${JSON.stringify(FLAGS_KEY)}, ${JSON.stringify(JSON.stringify(flags))}); 1` : `localStorage.removeItem(${JSON.stringify(FLAGS_KEY)}); 1`);
}
async function cleanup() {
  try {
    const cdp = await launchFresh();
    await evalJs(cdp, `(function(){localStorage.removeItem(${JSON.stringify(FLAGS_KEY)});Object.keys(localStorage).filter(function(k){return k.indexOf('etv.tc.')===0}).forEach(function(k){localStorage.removeItem(k)});return 1})()`);
    cdp.close();
    console.log('[tv] cleanup: perf flags and transpile-cache keys removed');
  } catch (e) { console.error('[tv] CLEANUP FAILED (remove localStorage key ' + FLAGS_KEY + ' by hand or reinstall the release IPK): ' + e.message); }
}

async function oneRun(variant) {
  const flags = VARIANTS[variant];
  // 1) set the flags in the running app, 2) relaunch it cold so the flags apply from the first line
  let cdp = await launchFresh();
  await setFlags(cdp, flags);
  cdp.close();
  cdp = await launchFresh();
  if (INSPECT_URL) await cdp.send('Page.reload');
  const run = { variant, ok: false, notes: [] };
  try {
    if (!await waitFor(cdp, `(window.EnhancedTV&&window.EnhancedTV.perf&&window.EnhancedTV.perf().some(function(e){return e.name==='board-interactive'}))`, 150000, 200)) {
      run.notes.push('board-interactive not reached (perf build not installed, or not logged-in Board)');
      run.perf = await perfRead(cdp).catch(() => null); run.metrics = metricsOf(run.perf || []); return run;
    }
    await sleep(2000);
    const nav = await boardToDetails(cdp, { detailsTimeout: 45000, streamsTimeout: 90000 });
    if (!nav.ok || !nav.streams) run.notes.push('nav: ' + nav.reason);
    await safeBack(cdp); // only acts if a player route opened by accident
    const up = await evalJs(cdp, 'Math.round(performance.now())');
    if (up < 16000) await sleep(16000 - up); // let the delayed startup update checks (6 s / 12 s) happen
    await cdp.send('Performance.enable').catch(() => {});
    run.perf = await perfRead(cdp);
    run.memory = await memory(cdp);
    run.env = await evalJs(cdp, '({ua:navigator.userAgent,cores:navigator.hardwareConcurrency,deviceMemory:navigator.deviceMemory||null,w:innerWidth,h:innerHeight})');
    run.metrics = metricsOf(run.perf);
    run.ok = true;
    return run;
  } finally { cdp.close(); }
}

const PROFILE_OR_BOARD = `(window.EnhancedTV&&window.EnhancedTV.perf&&window.EnhancedTV.perf().some(function(e){return e.name==='profiles-shown'||e.name==='board-interactive'}))`;

/** startup: no keys. Cold start to the picker or the Board; perf() and startupInfo(); picker focus 400 ms after it shows. */
async function startupRun(variant, withFlow) {
  const flags = VARIANTS[variant];
  let cdp = await launchFresh();
  await setFlags(cdp, flags);
  cdp.close();
  cdp = await launchFresh();
  if (INSPECT_URL) await cdp.send('Page.reload');
  const run = { variant, ok: false, notes: [], scenario: SCENARIO };
  let pinAcceptedAt;
  try {
    if (!await waitFor(cdp, PROFILE_OR_BOARD, 180000, 200)) {
      run.notes.push('neither profiles-shown nor board-interactive within 180 s');
      run.perf = await perfRead(cdp).catch(() => null); run.metrics = metricsOf(run.perf || []); return run;
    }
    run.startup = await startupInfo(cdp).catch(() => null);
    await sleep(600); // AC-PF6: focus within 300 ms of profiles-shown; sampled here, the autofocus mark holds the exact time
    if (await pickerVisible(cdp).catch(() => false)) {
      run.picker = true;
      run.pickerFocus = await pickerFocus(cdp).catch(() => null);
      if (withFlow) {
        if (!SECRETS) run.notes.push(NO_PROFILE_NOTE);
        else if (pinStopped || pinAttempted) run.notes.push('skipped: PIN already attempted or rejected in this invocation (SR-11)');
        else {
          pinAttempted = true;
          const r = await selectConfiguredProfile(cdp, SECRETS);
          run.profileFlow = r.status;
          run.notes.push(...r.notes);
          if (r.status === 'pin-rejected') pinStopped = true;
          if (r.status === 'accepted') pinAcceptedAt = r.pinAcceptedAt;
          if (r.status !== 'accepted') { run.perf = await perfRead(cdp); run.metrics = metricsOf(run.perf); run.ok = true; return run; }
        }
        if (!SECRETS || run.profileFlow !== 'accepted') { run.perf = await perfRead(cdp); run.metrics = metricsOf(run.perf); run.ok = true; return run; }
      }
    } else run.picker = false;
    if (withFlow && (run.picker === false || pinAcceptedAt !== undefined)) {
      if (!await waitFor(cdp, `(window.EnhancedTV.perf().some(function(e){return e.name==='board-interactive'}))`, 60000, 200)) run.notes.push('board-interactive not reached after the profile step');
      await sleep(2000);
      run.digestBefore = await digestSnapshot(cdp).catch((e) => ({ error: 'digest: ' + e.message.slice(0, 80) }));
      const nav = await boardToDetails(cdp, { detailsTimeout: 45000, streamsTimeout: 90000 });
      if (!nav.ok || !nav.streams) run.notes.push('nav: ' + nav.reason);
      await safeBack(cdp);
      run.digestAfter = await digestSnapshot(cdp).catch((e) => ({ error: 'digest: ' + e.message.slice(0, 80) }));
      const diff = digestDiff(run.digestBefore, run.digestAfter);
      if (diff.length) run.notes.push('STATE DIGEST CHANGED: ' + diff.join(', '));
    }
    await cdp.send('Performance.enable').catch(() => {});
    run.perf = await perfRead(cdp);
    run.memory = await memory(cdp);
    run.metrics = metricsOf(run.perf, { pinAcceptedAt });
    run.ok = true;
    return run;
  } finally { cdp.close(); }
}

const appRunning = () => { const r = ares('ares-launch', ['--device', DEVICE, '--running']); return new RegExp(APP_ID.replace(/\./g, '\\.')).test(String(r.stdout) + String(r.stderr)); };
const focusSig = (cdp) => evalJs(cdp, `(function(){var a=document.activeElement;if(!a||a===document.body)return 'body';var c=(a.getAttribute('class')||'').split(/\\s+/)[0];return a.tagName+'.'+c.replace(/-[A-Za-z0-9_]{5}$/,'')})()`);

/** resume (TV-2, SPEC 10.5): Back, arrows to Leave, Enter; hidden? wait 35 s; ares-launch; same instance, route, focus; resume:refresh. */
async function resumeRun(cancelVariant) {
  const run = { variant: 'baseline', ok: false, notes: [], scenario: 'resume', cancel: !!cancelVariant };
  let cdp = await launchFresh();
  try {
    if (!await waitFor(cdp, `(window.EnhancedTV&&window.EnhancedTV.perf&&window.EnhancedTV.perf().some(function(e){return e.name==='board-interactive'}))`, 180000, 200)) {
      run.notes.push('Board not reached (TV-2 needs the Board: log in / pick the profile by hand first)'); return run;
    }
    await sleep(2000);
    const marker = 'm' + Math.random().toString(36).slice(2);
    await evalJs(cdp, `window.__etvMarker=${JSON.stringify(marker)};1`);
    const origin = await evalJs(cdp, 'performance.timeOrigin');
    const hash = await evalJs(cdp, 'location.hash');
    const focus = await focusSig(cdp);
    await press(cdp, 'Back'); await sleep(600);
    if (cancelVariant) {
      await press(cdp, 'Enter'); await sleep(1500); // Cancel is the default focus
      run.stayedVisible = await evalJs(cdp, `document.visibilityState==='visible'`).catch(() => null);
      run.ok = true; run.notes.push('cancel variant: app stays (visible=' + run.stayedVisible + ')');
      return run;
    }
    await press(cdp, 'ArrowLeft'); await sleep(250); // Leave | Cancel: move from Cancel (default) to Leave
    await press(cdp, 'Enter');
    await sleep(2500);
    const vis = await evalJs(cdp, 'document.visibilityState').catch(() => 'unreachable');
    run.hiddenAfterLeave = vis === 'hidden';
    run.listedAfterLeave = appRunning();
    if (vis !== 'hidden') {
      run.notes.push('deactivate() did not hide the app after CDP key events (visibilityState=' + vis + '). Do not work around it in product code: ask the user for the manual check T18.');
      return run;
    }
    await sleep(35000);
    const t0 = Date.now();
    ares('ares-launch', ['--device', DEVICE, APP_ID]);
    const shown = await waitFor(cdp, `document.visibilityState==='visible'`, 15000, 100);
    run.visibleAfterMs = shown ? Date.now() - t0 : null; // includes the ares CLI overhead (about 1.5 s)
    await sleep(2500); // the 1.5 s resume window
    run.sameInstance = (await evalJs(cdp, 'window.__etvMarker')) === marker && (await evalJs(cdp, 'performance.timeOrigin')) === origin;
    run.sameRoute = (await evalJs(cdp, 'location.hash')) === hash;
    run.sameFocus = (await focusSig(cdp)) === focus;
    const p = await perfRead(cdp);
    run.resumeRefreshMarks = p.filter((e) => e.name === 'resume:refresh').length;
    run.metrics = metricsOf(p);
    run.ok = true;
    return run;
  } finally { cdp.close(); }
}

if (!args['skip-install'] && !INSPECT_URL) {
  if (!fs.existsSync(PERF_IPK)) { console.error('perf IPK missing: run node tools/perf/build.mjs'); process.exit(2); }
  console.log('[tv] installing the perf build...');
  const r = ares('ares-install', ['--device', DEVICE, PERF_IPK]);
  console.log(String(r.stdout || '') + String(r.stderr || ''));
  if (r.status !== 0) { console.error('[tv] install failed'); process.exit(3); }
}

const results = { meta: { when: new Date().toISOString(), device: DEVICE, runs: RUNS }, runs: [], summary: {} };
try {
  for (const variant of names) {
    for (let i = -WARMUP; i < RUNS; i++) {
      let r;
      try { r = SCENARIO === 'nav' ? await oneRun(variant) : SCENARIO === 'resume' ? await resumeRun(false) : await startupRun(variant, SCENARIO === 'full'); } catch (e) { r = { variant, ok: false, notes: ['exception: ' + e.message], metrics: {} }; }
      r.run = i; r.warmup = i < 0;
      if (!r.warmup) results.runs.push(r);
      console.log(`[tv] ${variant} run ${i < 0 ? 'warmup' : i + 1}: profiles=${r.metrics?.profilesShown} coreReady=${r.metrics?.coreReady} interactive=${r.metrics?.boardInteractive} streams=${r.metrics?.detailsStreams} path=${r.startup?.path} reason=${r.startup?.reason} ${r.profileFlow ? 'profile=' + r.profileFlow + ' ' : ''}${r.notes.join('; ')}`);
      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      fs.writeFileSync(outFile, JSON.stringify(results));
    }
  }
  if (SCENARIO === 'resume') { // TV-2, Cancel variant: the app stays
    let r;
    try { r = await resumeRun(true); } catch (e) { r = { variant: 'baseline', ok: false, notes: ['exception: ' + e.message], metrics: {}, scenario: 'resume', cancel: true }; }
    r.run = 0; results.runs.push(r);
    console.log('[tv] resume cancel variant: ' + r.notes.join('; '));
    fs.writeFileSync(outFile, JSON.stringify(results));
  }
} finally {
  await cleanup();
  stopInspector();
  if (!args['no-restore'] && !INSPECT_URL) {
    if (fs.existsSync(RELEASE_IPK)) {
      console.log('[tv] restoring the release build...');
      const r = ares('ares-install', ['--device', DEVICE, RELEASE_IPK]);
      console.log(String(r.stdout || '') + String(r.stderr || ''));
      ares('ares-launch', ['--device', DEVICE, APP_ID]);
    } else console.error('[tv] release IPK missing, the perf build stays installed: rebuild with npm run build and reinstall');
  }
}
const s = {};
for (const v of names) s[v] = summarize(results.runs.filter((r) => r.variant === v && r.ok));
results.summary = s;
fs.writeFileSync(outFile, JSON.stringify(results));
console.log(`\n### REAL TV (median / p90 ms, N=${RUNS})\n` + table(s));
if (SCENARIO === 'resume') for (const r of results.runs) console.log('[tv] resume' + (r.cancel ? ' (cancel)' : '') + ': ' + JSON.stringify({ hidden: r.hiddenAfterLeave, listed: r.listedAfterLeave, visibleAfterMs: r.visibleAfterMs, sameInstance: r.sameInstance, sameRoute: r.sameRoute, sameFocus: r.sameFocus, refreshMarks: r.resumeRefreshMarks, stayed: r.stayedVisible }));
console.log('\n[tv] raw results:', outFile);
process.exit(0);
