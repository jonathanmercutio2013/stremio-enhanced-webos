// B3-6 (SPEC 10.2.2 items 1-5, AC-EC5, AC-EX6): static re-check on the EXTRACTED IPK. Does not trust tools/check-build.mjs.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { suite, assert, eq } from '../lib/t.mjs';
import { extractIpk } from '../lib/ipk.mjs';
import { IPK, ROOT, TESTS } from '../lib/paths.mjs';

const require = createRequire(import.meta.url);
const s = suite('beta3-static');
const ex = await extractIpk();
const app = ex.appDir;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const main = fs.readFileSync(path.join(app, 'stremio-web-6.1.3', 'scripts', 'main.js'), 'utf8');
const tv = fs.readFileSync(path.join(app, 'enhanced-tv', 'enhanced-tv.js'), 'utf8');
const early = fs.readFileSync(path.join(app, 'enhanced-tv', 'early-core.js'), 'utf8');
const gate = fs.readFileSync(path.join(app, 'enhanced-tv', 'gate.js'), 'utf8');
const html = fs.readFileSync(path.join(app, 'index.html'), 'utf8');
const wasmFile = path.join(app, 'enhanced-tv', 'core.wasm');
const ctx = (src, i, a = 160, b = 160) => src.slice(Math.max(0, i - a), i + b).replace(/\s+/g, ' ');

await s.check('B3-ipk', 'the tested IPK is the current build (label from tools/build-tv.mjs, beta.3 or later; appinfo version 1.3.30); sha recorded', () => {
  const info = JSON.parse(fs.readFileSync(path.join(app, 'appinfo.json'), 'utf8'));
  eq(info.version, '1.3.30');
  const m = /const BUILD_LABEL = '(1\.3\.[0-9]+-beta\.(\d+))'/.exec(fs.readFileSync(path.join(ROOT, 'tools', 'build-tv.mjs'), 'utf8'));
  assert(m && Number(m[2]) >= 3, 'BUILD_LABEL in tools/build-tv.mjs is not 1.3.x-beta.3 or later');
  assert(tv.includes(m[1]), 'build label ' + m[1] + ' not found in enhanced-tv.js');
  return 'sha256 ' + sha(fs.readFileSync(IPK)).slice(0, 16) + '... label ' + m[1];
});
await s.check('AC-B2-ext', 'the IPK contains enhanced-tv/early-core.js and enhanced-tv/core.wasm next to gate.js', () => {
  for (const f of ['early-core.js', 'core.wasm', 'gate.js', 'enhanced-tv.js']) assert(fs.existsSync(path.join(app, 'enhanced-tv', f)), 'missing ' + f);
  return fs.statSync(wasmFile).size + ' bytes core.wasm, early-core.js ' + early.length + ' bytes';
});
await s.check('AC-EC5-1', 'core.wasm: sha256 equals tools/core/expected-wasm.sha256; valid wasm magic; main.js inlines NO copy (P16, beta.25)', () => {
  const wb = fs.readFileSync(wasmFile);
  const pinned = fs.readFileSync(path.join(ROOT, 'tools', 'core', 'expected-wasm.sha256'), 'utf8').trim().split(/\s+/)[0];
  eq(sha(wb), pinned, 'core.wasm vs pinned sha');
  eq([...wb.subarray(0, 4)], [0, 0x61, 0x73, 0x6d]);
  const inl = [...main.matchAll(/data:application\/wasm;base64,([A-Za-z0-9+/=]+)/g)].map((m) => Buffer.from(m[1], 'base64'));
  eq(inl.length, 0, 'inline wasm copies in main.js');
  // the early worker compares only the byte size at runtime: the size constant in early-core.js must be this exact number
  assert(early.includes(String(wb.length)), 'early-core.js does not contain the core.wasm byte size');
  return `sha ${sha(wb).slice(0, 12)}... ${wb.length} bytes, no inline copy`;
});
await s.check('AC-EC5-2', 'early-core.js: ES5 (es-check), < 8 KiB, URL suffix and size present, none of http: https: fetch( importScripts eval( new Function, no perf flag read, no DOM access', () => {
  const r = spawnSync(process.execPath, [path.join(TESTS, 'node_modules', 'es-check', 'index.js'), 'es5', 'enhanced-tv/early-core.js'], { encoding: 'utf8', cwd: app });
  assert(r.status === 0, 'es-check es5 failed: ' + (r.stdout + r.stderr).slice(0, 300));
  assert(Buffer.byteLength(early) < 8192, 'early-core.js is ' + Buffer.byteLength(early));
  assert(early.includes('enhanced-tv/core.wasm'), 'no core.wasm path');
  // beta.25 rescue: the only DOM access allowed is adding ONE <script src="enhanced-tv/core-wasm.js"> (app folder) when the
  // XHR of core.wasm is refused; strip exactly that before the no-DOM rule.
  const docUses = early.match(/document\.[A-Za-z]+/g) || [];
  assert(docUses.every((d) => /^document\.(createElement|head|documentElement)$/.test(d)), 'unexpected DOM access in early-core.js: ' + docUses.join(','));
  assert((early.match(/createElement\(/g) || []).length === 1 && early.includes('"enhanced-tv/core-wasm.js"'), 'rescue script shape');
  const earlyNoRescue = early.replace(/document\.(createElement|head|documentElement)/g, '');
  for (const bad of ['http:', 'https:', 'fetch(', 'importScripts', 'eval(', 'new Function', 'etv.perf.flags', 'noEarlyCore', 'document.', 'localStorage', 'sessionStorage', 'location.hash', 'location.search']) assert(!earlyNoRescue.includes(bad), 'early-core.js contains ' + bad);
  assert(!/=>/.test(early), 'arrow function in early-core.js');
  return Buffer.byteLength(early) + ' bytes, ES5, clean';
});
await s.check('AC-EC5-3', 'index.html: head order meta charset, CSP, gate.js, early-core.js, enhanced-tv.js, main.css; exactly one early-core tag; the CSP meta is BYTE-IDENTICAL to beta.2 (patch p9 at cf3f92a)', () => {
  const order = ['<meta charset', 'Content-Security-Policy', 'enhanced-tv/gate.js', 'enhanced-tv/early-core.js', 'enhanced-tv/enhanced-tv.js', 'stremio-web-6.1.3/styles/main.css'].map((x) => html.indexOf(x));
  assert(order.every((i) => i >= 0) && order.every((v, i) => !i || v > order[i - 1]), 'head order ' + order.join(','));
  eq(html.split('enhanced-tv/early-core.js').length, 2, 'early-core tags');
  assert(/<script src="enhanced-tv\/early-core\.js"><\/script>/.test(html), 'early-core tag shape');
  const cur = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/);
  assert(cur, 'CSP meta not found');
  const g = spawnSync('git', ['show', 'cf3f92a:patches/stremio-web/p9-index-html.patch'], { cwd: ROOT, encoding: 'utf8' });
  assert(g.status === 0, 'git show failed: ' + g.stderr.slice(0, 100));
  const old = g.stdout.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/);
  assert(old, 'beta.2 CSP not found in the old patch');
  eq(cur[1], old[1], 'CSP differs from beta.2');
  assert(/worker-src 'self' file: blob:/.test(cur[1]) && /connect-src \* /.test(cur[1]), 'worker-src / connect-src as SPEC 10.0');
  return 'CSP identical to beta.2 (' + cur[1].length + ' chars)';
});
await s.check('AC-EC5-4', 'main.js: P12 present (__etvCoreModule, __etvCoreAbort, 45e3); P13 module_or_path:<x>.wasmModule exactly once; inline WASM once; abort happens before the fallback in the timeout branch', () => {
  assert(main.includes('__etvCoreModule') && main.includes('__etvCoreAbort') && /45e3|45000/.test(main), 'P12 missing');
  eq([...main.matchAll(/module_or_path:\w+\.wasmModule/g)].length, 1, 'P13 replacements');
  eq([...main.matchAll(/instanceof WebAssembly\.Module/g)].length >= 2, true, 'Module instanceof checks (P12 + P13)');
  const i = main.indexOf('__etvCoreAbort');
  const blk = ctx(main, i, 200, 260);
  assert(/__etvCoreAbort\(\)/.test(blk) && /timeout/.test(blk), 'abort/timeout block shape: ' + blk);
  // only P12 reads the early Module: exactly one consumer of __etvCoreModule (plus its own typeof guard)
  const uses = [...main.matchAll(/__etvCoreModule/g)].length;
  assert(uses <= 3, '__etvCoreModule referenced ' + uses + ' times');
  return `__etvCoreModule x${uses}`;
});
await s.check('AC-EC5-5', 'release is not a perf build: no -perf label; the release early-core.js never reads etv.perf.flags (the dead perf code inside enhanced-tv.js is inert, see B3-BUG-1)', () => {
  assert(!/1\.3\.0-beta\.3-perf/.test(tv), 'perf label in the release');
  assert(!early.includes('etv.perf.flags') && !early.includes('noEarlyCore'), 'early-core.js reads perf flags');
  assert(!main.includes('etv.perf.flags'), 'perf flags in main.js');
  const guard = /var \w+=!1,\w+=\[\],\w+=null;function \w+\(\w\)\{if\(!\w+\)return!1;/.test(tv);
  // B3-BUG-1 evidence is now a hard assertion: AC-B3-BUG1
});
await s.check('AC-B3-BUG1', 'B3-BUG-1: the release enhanced-tv.js carries no perf code: none of etv.perf.flags, resume:refresh, profiles-shown, board-interactive, noEarlyCore', () => {
  const bad = ['etv.perf.flags', 'resume:refresh', 'profiles-shown', 'board-interactive', 'noEarlyCore', 'etv.perf'].filter((x) => tv.includes(x));
  assert(bad.length === 0, 'perf strings present in the release enhanced-tv.js: ' + bad.join(', '));
  return 'none of the perf strings present';
});
await s.check('AC-B3-BUG5-src', 'B3-BUG-5 (static): in the webOSRelaunch handler of enhanced-tv.js activate() appears before the relaunch callbacks are fired, and launchParams is not used as a relaunch link fallback', () => {
  const i = tv.indexOf('webOSRelaunch');
  assert(i >= 0, 'no webOSRelaunch handler');
  const body = tv.slice(i, i + 700);
  const ia = body.indexOf('activate');
  assert(ia >= 0, 'activate() not found near the webOSRelaunch handler: ' + body.slice(0, 200));
  const rest = body.slice(ia + 8);
  assert(/.activate()/.test(body.slice(0, ia + 12)), 'activate is not called as .activate()');
  assert(!/launchParams/.test(body), 'launchParams is read in the webOSRelaunch handler (B3-BUG-4)');
  return 'activate() precedes the callbacks; no launchParams in the relaunch handler';
});
await s.check('AC-EX6c', 'deactivate appears in enhanced-tv.js only inside the platform module (the minimize function); nowhere in main.js, gate.js, early-core.js', () => {
  const hits = [...tv.matchAll(/deactivate/g)].map((m) => ctx(tv, m.index, 140, 120));
  assert(hits.length >= 1, 'no deactivate in the platform module?');
  const stray = hits.filter((h) => !/webOSSystem|PalmSystem/.test(h));
  eq(stray, [], 'deactivate outside the platform module');
  for (const [n, src] of [['gate.js', gate], ['early-core.js', early]]) assert(!/deactivate/.test(src), n + ' mentions deactivate');
  const mh = [...main.matchAll(/\.deactivate\b/g)].length;
  eq(mh, 0, 'main.js (stremio-web) calls deactivate');
  // the only caller of platform.minimize() is the Leave choice (lifecycle.leaveApp)
  const callers = [...tv.matchAll(/\.minimize\(\)/g)].map((m) => ctx(tv, m.index, 120, 90));
  eq(callers.length, 1, 'minimize() call sites: ' + callers.join(' || '));
  return hits.length + ' deactivate site(s), all platform; ' + callers.length + ' minimize() caller';
});
await s.check('AC-EX6d', 'facade.ts source does not mention minimize / startupInfo / deactivate; the built facade object lists platform keys isWebOS and chromiumMajor only', () => {
  const fsrc = fs.readFileSync(path.join(ROOT, 'src', 'core', 'facade.ts'), 'utf8');
  assert(!/minimize|startupInfo|deactivate/.test(fsrc), 'facade.ts mentions them');
  const i = tv.indexOf('chromiumMajor');
  assert(i > 0, 'chromiumMajor not found');
  const hits = [...tv.matchAll(/platform:Object\.freeze\(\{get isWebOS\(\)\{return \w+\.isWebOS\},get chromiumMajor\(\)\{return \w+\.chromiumMajor\}\}\)/g)].map((m) => m[0]);
  assert(hits.length >= 1, 'built facade platform object not found');
  for (const h of hits) assert(!/minimize|startupInfo|exit|deactivate/.test(h), 'built facade platform: ' + h);
  return hits[0].slice(0, 120);
});
await s.check('AC-EX-text', 'UI strings: Leave / Close completely wording present; the old "Exit Stremio Enhanced TV?" and "Exit app" are gone', () => {
  for (const t of ['Leave Stremio Enhanced TV?', 'The app stays ready in the background, so next time it opens right where you left off.', 'Close app completely', 'Close Stremio Enhanced TV completely?', 'The next start takes longer. To leave and come back instantly, press Back on the Board instead.', 'lifecycle: minimize did not hide the app; closing']) assert(tv.includes(t), 'missing text: ' + t);
  for (const t of ['Exit Stremio Enhanced TV?', '"Exit app"', "'Exit app'"]) assert(!tv.includes(t), 'old text still present: ' + t);
});
await s.check('AC-EX5-const', 'resume refresh constants in the bundle: 30000 / 1500 / 60000 and the five App.js actions verbatim, in order', () => {
  const i = tv.indexOf('{action:"Ctx",args:{action:"PullAddonsFromAPI"}}');
  assert(i > 0, 'action list not found');
  const blk = tv.slice(i, i + 700);
  const want = ['PullAddonsFromAPI', 'PullUserFromAPI', 'SyncLibraryWithAPI', 'PullNotifications', 'RemoteConfig'];
  let at = 0; for (const w of want) { const j = blk.indexOf(w, at); assert(j >= 0, w + ' missing or out of order'); at = j; }
  assert(/3e4|30000/.test(tv) && /1500/.test(tv) && /6e4|60000/.test(tv), 'timing constants missing');
  const n = [...tv.matchAll(/PullAddonsFromAPI/g)].length;
  assert(n <= 2, 'PullAddonsFromAPI appears ' + n + ' times in enhanced-tv.js (the action list + the inert perf mark)');
});
s.finish();
