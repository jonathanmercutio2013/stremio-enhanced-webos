// B3-7 TV-2 (SPEC 10.5, AC-EX7): Back -> Leave -> hidden -> wait -> ares-launch -> same instance, route, focus. Run on the PERF build
// (dist-perf, installed by this script unless --skip-install) with trusted CDP key events. READ-ONLY. Never logs in or out.
//
// Differences from tools/perf/run-tv.mjs --scenario resume (which waits for the Board and so cannot start on an account whose
// launch shows the profile picker): this script can start from the picker (--at picker, no PIN) or, with the configured profile
// (SR-11, ETV_SECRETS_FILE, ONE PIN attempt per invocation), go to the Board first (--at board).
//   node tests/tv/tv2.mjs --at picker|board [--wait 35] [--skip-install] [--no-restore] --out tools/perf/results/tv-b3-tv2-<x>.json
// Results hold booleans, timings and counts only: no names, no PIN, no URLs.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { digestSnapshotFixed } from './digest.mjs';
import { selectConfiguredProfileByName } from './sr11.mjs';
import { ROOT, APP_ID, PERF_IPK, sleep, getJson, connectWs, evalJs, waitFor, press, perfRead, startupInfo, pickerVisible, pickerFocus, loadProfileSecrets, digestSnapshot, digestDiff } from '../../tools/perf/lib.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : acc), []));
const DEVICE = String(args.device || 'lgtv');
const AT = String(args.at || 'picker');
const WAIT_S = Number(args.wait || 35);
const OUT = path.resolve(ROOT, String(args.out || 'tools/perf/results/tv-b3-tv2-' + AT + '.json'));
const RELEASE_IPK = path.join(ROOT, 'dist', 'ipk', APP_ID + '_1.3.11_all.ipk');
const cli = (n) => path.join(ROOT, 'node_modules', '@webos-tools', 'cli', 'bin', n + '.js');
const ares = (n, a) => spawnSync(process.execPath, [cli(n), ...a], { encoding: 'utf8', timeout: 120000 });
const appRunning = () => { const r = ares('ares-launch', ['--device', DEVICE, '--running']); return new RegExp(APP_ID.replace(/\./g, '\\.')).test(String(r.stdout) + String(r.stderr)); };
const secrets = AT === 'board' ? loadProfileSecrets() : null; // memory only
if (AT === 'board' && !secrets) { console.log('skipped: no configured profile (ETV_SECRETS_FILE)'); process.exit(0); }

let inspector = null;
const stopInspector = () => { if (inspector) { try { inspector.kill(); } catch { /* ignore */ } inspector = null; } };
function startInspector() {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [cli('ares-inspect'), '--device', DEVICE, APP_ID], { stdio: ['ignore', 'pipe', 'pipe'] });
    inspector = p; let buf = '';
    const t = setTimeout(() => reject(new Error('ares-inspect gave no URL in 60 s')), 60000);
    const onData = (d) => { buf += d; const m = /(https?:\/\/[^\s/]+)/.exec(buf); if (m) { clearTimeout(t); resolve(m[1]); } };
    p.stdout.on('data', onData); p.stderr.on('data', onData);
    p.on('exit', (c) => { clearTimeout(t); reject(new Error('ares-inspect exited ' + c)); });
  });
}
async function attach(endpoint) {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await getJson(endpoint + '/json');
      const pg = list.find((x) => x.type === 'page' && (String(x.url).includes(APP_ID) || /index\.html/.test(x.url))) || list.find((x) => x.type === 'page');
      if (pg) return await connectWs(pg.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/, 'ws://' + endpoint.replace(/^https?:\/\//, '')));
    } catch { /* not up yet */ }
    await sleep(1000);
  }
  throw new Error('could not attach');
}
async function launchFresh() {
  stopInspector();
  ares('ares-launch', ['--device', DEVICE, '--close', APP_ID]);
  await sleep(3000);
  return attach(await startInspector());
}
const focusSig = (cdp) => evalJs(cdp, `(function(){var a=document.activeElement;if(!a||a===document.body)return 'body';var c=(a.getAttribute('class')||'').split(/\\s+/)[0];return a.tagName+'.'+c.replace(/-[A-Za-z0-9_]{5}$/,'')+(a.getAttribute('href')?'|href':'')})()`);
const dialogInfo = (cdp) => evalJs(cdp, `(function(){var h=document.getElementById('etv-overlay-root');var r=h&&h.shadowRoot;var d=r&&r.getElementById('etv-exit-confirm');if(!d)return null;var a=r.activeElement;return {title:(d.querySelector('.etv-modal-title')||{}).textContent,buttons:[].map.call(d.querySelectorAll('.etv-btn'),function(b){return b.textContent.trim()}),focused:a?(a.textContent||'').trim():null}})()`);

const result = { meta: { when: new Date().toISOString(), device: DEVICE, at: AT, waitS: WAIT_S }, leave: {}, cancel: {}, notes: [] };
const save = () => { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(result, null, 1)); };
let pinAttempts = 0;

async function reachStart(cdp) {
  if (!await waitFor(cdp, `(window.EnhancedTV&&window.EnhancedTV.perf&&window.EnhancedTV.perf().some(function(e){return e.name==='profiles-shown'||e.name==='board-interactive'}))`, 180000, 200)) throw new Error('neither profiles-shown nor board-interactive in 180 s');
  result.startup = await startupInfo(cdp).catch(() => null);
  await sleep(600);
  if (!await pickerVisible(cdp).catch(() => false)) { result.pickerShown = false; return 'board'; }
  result.pickerShown = true;
  result.pickerFocus = await pickerFocus(cdp).catch(() => null);
  if (AT === 'picker') return 'picker';
  pinAttempts++; // SR-11: one attempt per invocation
  const r = await selectConfiguredProfileByName(cdp, secrets);
  result.profileFlow = r.status; result.pinFocusMs = r.pinFocusMs ?? null; result.notes.push(...r.notes);
  if (r.status !== 'accepted') throw new Error('profile flow ended with ' + r.status + (r.status === 'pin-rejected' ? ' (PIN rejected once; stopped)' : ''));
  if (!await waitFor(cdp, `(window.EnhancedTV.perf().some(function(e){return e.name==='board-interactive'}))`, 60000, 200)) result.notes.push('board-interactive not reached after the profile step');
  await sleep(2500);
  return 'board';
}

async function leaveRun(cdp, where) {
  const L = result.leave;
  const marker = 'm' + Math.random().toString(36).slice(2);
  await evalJs(cdp, `window.__etvMarker=${JSON.stringify(marker)};window.__fx=0;window.__tl=[];(function(){var P=function(n){return function(e){var s=n==='visibilitychange'?(document.visibilityState==='visible'?'vis':'hid'):n;if(n==='focus')window.__fx++;window.__tl.push([s,Math.round(performance.now())])}};['focus','blur','pageshow','pagehide','resume','freeze'].forEach(function(n){window.addEventListener(n,P(n),true)});['visibilitychange','webOSRelaunch'].forEach(function(n){document.addEventListener(n,P(n),true)})})();window.__disp=[];(function(){var t=window.core;if(t&&t.dispatch&&!window.__dw){var o=t.dispatch.bind(t);window.__dw=1;t.dispatch=function(a){try{window.__disp.push(JSON.stringify(a).slice(0,80));window.__tl.push(['D:'+(a&&a.args&&a.args.action||a&&a.action||'?'),Math.round(performance.now())])}catch(e){}return o.apply(t,arguments)}}})();1`);
  L.where = where;
  const origin = await evalJs(cdp, 'performance.timeOrigin');
  const hash = await evalJs(cdp, 'location.hash');
  const focus = await focusSig(cdp);
  L.focusBefore = focus; L.routeBefore = where === 'picker' ? '#/ (picker)' : hash;
  if (AT === 'board') L.digestBefore = await digestSnapshotFixed(cdp).catch((e) => ({ error: 'digest: ' + String(e.message).slice(0, 80) }));
  await press(cdp, 'Back'); await sleep(700);
  L.dialog = await dialogInfo(cdp);
  // Cancel variant first (the app stays), then the Leave
  await press(cdp, 'Enter'); await sleep(1500);
  result.cancel = { dialogClosed: (await dialogInfo(cdp)) === null, visible: (await evalJs(cdp, `document.visibilityState`)) === 'visible', focusAfter: await focusSig(cdp) };
  save();
  await press(cdp, 'Back'); await sleep(700);
  await press(cdp, 'ArrowLeft'); await sleep(300);
  const leaveFocused = (await dialogInfo(cdp) || {}).focused;
  L.leaveFocusedBeforeEnter = leaveFocused === 'Leave';
  const tLeave = Date.now();
  await press(cdp, 'Enter');
  let hiddenAt = null;
  for (let i = 0; i < 30; i++) { // up to 3 s
    const v = await evalJs(cdp, 'document.visibilityState').catch(() => 'unreachable');
    if (v === 'hidden') { hiddenAt = Date.now() - tLeave; break; }
    await sleep(100);
  }
  L.hiddenAfterMs = hiddenAt;
  L.hidden = hiddenAt !== null;
  L.listedAfterLeave = appRunning();
  if (!L.hidden) { L.notes = ['deactivate() did not hide the app after trusted CDP key events: ask the user for the manual check T18 (not worked around)']; save(); return; }
  await sleep(1500);
  L.hiddenStill = (await evalJs(cdp, 'document.visibilityState').catch(() => 'unreachable')) === 'hidden'; // the 1 s fallback must NOT have closed it
  await sleep(WAIT_S * 1000);
  const t0 = Date.now();
  ares('ares-launch', ['--device', DEVICE, APP_ID]);
  const shown = await waitFor(cdp, `document.visibilityState==='visible'`, 15000, 100);
  L.visibleAfterMsIncludingCli = shown ? Date.now() - t0 : null;
  await sleep(3000);
  L.sameInstance = (await evalJs(cdp, 'window.__etvMarker')) === marker && (await evalJs(cdp, 'performance.timeOrigin')) === origin;
  L.sameRoute = (await evalJs(cdp, 'location.hash')) === hash;
  L.sameFocus = (await focusSig(cdp)) === focus;
  L.windowFocusEvents = await evalJs(cdp, 'window.__fx');
  { const tl = await evalJs(cdp, 'window.__tl.slice()'); const i = tl.findIndex((x) => x[0] === 'vis'); const t0r = i >= 0 ? tl[i][1] : (tl[0] || [0, 0])[1]; L.timelineAfterHide = tl.map((x) => x[0] + '@' + (x[1] - t0r)).filter((s) => { const n = Number(s.split('@')[1]); return n >= -2000; }).slice(0, 40); }
  const tlAll = await evalJs(cdp, 'window.__tl.slice()');
  const iv = tlAll.map((x) => x[0]).lastIndexOf('vis');
  const after = iv >= 0 ? tlAll.slice(iv) : [];
  const dA = after.filter((x) => /^D:/.test(x[0]));
  L.dispatchesAfterResume = { ctxActions: dA.length, pullAddons: dA.filter((x) => /PullAddons/.test(x[0])).length, firstAtMsAfterVisible: dA.length ? dA[0][1] - after[0][1] : null, focusAfterVisible: after.filter((x) => x[0] === 'focus').length };
  L.coreShape = await evalJs(cdp, "({ transport: typeof (window.core && window.core.transport), getState: typeof (window.core && window.core.getState), dispatch: typeof (window.core && window.core.dispatch) })").catch(() => null);
  const p = await perfRead(cdp).catch(() => null);
  L.resumeRefreshMarks = p ? p.filter((e) => e.name === 'resume:refresh').length : null;
  L.fallbackCloseHappened = !appRunning();
  L.pickerAfter = await pickerVisible(cdp).catch(() => null);
  if (AT === 'board') {
    L.digestAfter = await digestSnapshotFixed(cdp).catch((e) => ({ error: 'digest: ' + String(e.message).slice(0, 80) }));
    const diff = digestDiff(L.digestBefore, L.digestAfter);
    L.digestChanged = diff;
  }
  save();
}

try {
  if (!args['skip-install']) { console.log('[tv2] installing the perf build'); const r = ares('ares-install', ['--device', DEVICE, PERF_IPK]); if (r.status !== 0) throw new Error('install failed'); }
  const cdp = await launchFresh();
  try {
    const where = await reachStart(cdp);
    await leaveRun(cdp, where);
  } finally { cdp.close(); }
} catch (e) { result.notes.push('exception: ' + String(e.message).slice(0, 200)); console.error('[tv2] ' + e.message); }
finally {
  stopInspector();
  result.meta.pinAttempts = pinAttempts;
  save();
  if (!args['no-restore']) {
    console.log('[tv2] restoring the release build...');
    const r = ares('ares-install', ['--device', DEVICE, RELEASE_IPK]);
    console.log(String(r.stdout || '').slice(-200));
    ares('ares-launch', ['--device', DEVICE, APP_ID]);
  }
  console.log(JSON.stringify(result.leave), JSON.stringify(result.cancel), result.notes.join(' | '));
}
process.exit(0);
