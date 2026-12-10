// B3-7 TV-1 (full part) / TV-3: ONE cold start with the configured profile (SR-11), Board, Details and streams, with the state digest
// before and after. One PIN attempt per invocation. READ-ONLY: only D-pad keys and one Enter on a poster that leads to Details. Never presses a stream.
//   node tests/tv/full.mjs [--skip-install] [--no-restore] --out tools/perf/results/tv-b3-full-1.json
// Differences from `run-tv.mjs --scenario full`: the profile tile is matched by its name element (B3-BUG-3) and the digest reads ctx
// through window.core (B3-BUG-2). Results: timings, booleans and counts only.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { ROOT, APP_ID, PERF_IPK, sleep, getJson, connectWs, evalJs, waitFor, perfRead, startupInfo, pickerVisible, pickerFocus, loadProfileSecrets, digestDiff, boardToDetails, safeBack, metricsOf, memory } from '../../tools/perf/lib.mjs';
import { digestSnapshotFixed } from './digest.mjs';
import { selectConfiguredProfileByName } from './sr11.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : acc), []));
const DEVICE = 'lgtv';
const OUT = path.resolve(ROOT, String(args.out || 'tools/perf/results/tv-b3-full-1.json'));
const RELEASE_IPK = path.join(ROOT, 'dist', 'ipk', APP_ID + '_1.3.10_all.ipk');
const cli = (n) => path.join(ROOT, 'node_modules', '@webos-tools', 'cli', 'bin', n + '.js');
const ares = (n, a) => spawnSync(process.execPath, [cli(n), ...a], { encoding: 'utf8', timeout: 120000 });
const secrets = loadProfileSecrets();
if (!secrets) { console.log('skipped: no configured profile (ETV_SECRETS_FILE)'); process.exit(0); }
let inspector = null;
const stopInspector = () => { if (inspector) { try { inspector.kill(); } catch { /* ignore */ } inspector = null; } };
const startInspector = () => new Promise((resolve, reject) => {
  const p = spawn(process.execPath, [cli('ares-inspect'), '--device', DEVICE, APP_ID], { stdio: ['ignore', 'pipe', 'pipe'] });
  inspector = p; let buf = '';
  const t = setTimeout(() => reject(new Error('ares-inspect gave no URL')), 60000);
  const f = (d) => { buf += d; const m = /(https?:\/\/[^\s/]+)/.exec(buf); if (m) { clearTimeout(t); resolve(m[1]); } };
  p.stdout.on('data', f); p.stderr.on('data', f); p.on('exit', (c) => { clearTimeout(t); reject(new Error('ares-inspect exited ' + c)); });
});
async function attach(endpoint) {
  for (let i = 0; i < 40; i++) {
    try { const l = await getJson(endpoint + '/json'); const pg = l.find((x) => x.type === 'page' && (String(x.url).includes(APP_ID) || /index\.html/.test(x.url))) || l.find((x) => x.type === 'page'); if (pg) return await connectWs(pg.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/, 'ws://' + endpoint.replace(/^https?:\/\//, ''))); } catch { /* not yet */ }
    await sleep(1000);
  }
  throw new Error('could not attach');
}
const run = { when: new Date().toISOString(), notes: [], ok: false };
const save = () => { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(run, null, 1)); };
try {
  if (!args['skip-install']) { const r = ares('ares-install', ['--device', DEVICE, PERF_IPK]); if (r.status !== 0) throw new Error('install failed'); }
  stopInspector(); ares('ares-launch', ['--device', DEVICE, '--close', APP_ID]); await sleep(3000);
  const cdp = await attach(await startInspector());
  try {
    if (!await waitFor(cdp, `(window.EnhancedTV&&window.EnhancedTV.perf&&window.EnhancedTV.perf().some(function(e){return e.name==='profiles-shown'||e.name==='board-interactive'}))`, 180000, 200)) throw new Error('no picker or Board in 180 s');
    run.startup = await startupInfo(cdp).catch(() => null);
    await sleep(600);
    run.picker = await pickerVisible(cdp).catch(() => false);
    let pinAcceptedAt;
    if (run.picker) {
      run.pickerFocus = await pickerFocus(cdp).catch(() => null);
      const r = await selectConfiguredProfileByName(cdp, secrets);
      run.profileFlow = r.status; run.pinFocusMs = r.pinFocusMs ?? null; run.notes.push(...r.notes);
      if (r.status !== 'accepted') { run.perf = await perfRead(cdp); run.metrics = metricsOf(run.perf); save(); throw new Error('profile flow: ' + r.status); }
      pinAcceptedAt = r.pinAcceptedAt; run.pinTypedAt = r.pinTypedAt ?? null;
    }
    if (!await waitFor(cdp, `(window.EnhancedTV.perf().some(function(e){return e.name==='board-interactive'}))`, 60000, 200)) run.notes.push('board-interactive not reached after the profile step');
    await sleep(2000);
    run.digestBefore = await digestSnapshotFixed(cdp).catch((e) => ({ error: String(e.message).slice(0, 80) }));
    const nav = await boardToDetails(cdp, { detailsTimeout: 45000, streamsTimeout: 90000 });
    run.nav = nav;
    await safeBack(cdp);
    run.digestAfter = await digestSnapshotFixed(cdp).catch((e) => ({ error: String(e.message).slice(0, 80) }));
    run.digestChanged = digestDiff(run.digestBefore, run.digestAfter);
    await cdp.send('Performance.enable').catch(() => {});
    run.perf = await perfRead(cdp);
    run.memory = await memory(cdp);
    run.metrics = metricsOf(run.perf, { pinAcceptedAt });
    if (typeof run.pinTypedAt === "number" && run.metrics.boardInteractive != null) run.metrics.boardAfterLastDigit = Math.round((run.metrics.boardInteractive - run.pinTypedAt) * 10) / 10;
    run.ok = true;
  } finally { cdp.close(); }
} catch (e) { run.notes.push('exception: ' + String(e.message).slice(0, 200)); console.error('[full] ' + e.message); }
finally {
  stopInspector(); save();
  if (!args['no-restore']) { console.log('[full] restoring the release build'); ares('ares-install', ['--device', DEVICE, RELEASE_IPK]); ares('ares-launch', ['--device', DEVICE, APP_ID]); }
  const m = run.metrics || {};
  console.log(JSON.stringify({ ok: run.ok, profileFlow: run.profileFlow, pinFocusMs: run.pinFocusMs, path: run.startup && run.startup.path, profilesShown: m.profilesShown, coreReady: m.coreReady, boardAfterUnlock: m.boardAfterUnlock, boardAfterLastDigit: m.boardAfterLastDigit, boardInteractive: m.boardInteractive, boardFirstRow: m.boardFirstRow, detailsReady: m.detailsReady, detailsStreams: m.detailsStreams, nav: run.nav, digestChanged: run.digestChanged, notes: run.notes }));
}
process.exit(0);
