// B3-6 (SPEC 10.2.4): AC-EC1..EC4, EC6 on the built IPK. Chromium 108 and 79 (ENGINE=79).
// SCOPED EXCEPTION to SPEC 5: this suite alone launches with --allow-file-access-from-files, because Chromium refuses a
// worker XHR of file: URLs without it (the product and every other suite run with default flags).
// Exactly-one-compile method: test-side worker probe (lib/beta3.mjs), the equivalent of CDP Target.setAutoAttach.
import { suite, assert, eq } from '../lib/t.mjs';
import { launch, openApp, waitBoard, appInfo, dpadTo, ok, back, shot } from '../lib/browser.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { workerProbeInit, readProbe, compileStats, appCopy, dropAppCopies, openAt, startupInfoRaw } from '../lib/beta3.mjs';

const s = suite('beta3-early-core');
const FLAG = ['--allow-file-access-from-files'];
const SCALE1 = `try{ localStorage.getItem('enhancedtv.uiScale') || localStorage.setItem('enhancedtv.uiScale','1'); }catch(e){}`;
const info = await appInfo();
const clean = (col) => col.errors.length === 0 && col.csp.length === 0;
const errs = (col) => 'errors=' + JSON.stringify(col.errors.slice(0, 2)) + ' csp=' + JSON.stringify(col.csp.slice(0, 2));

// ---- AC-EC1: default flags (no file access flag): boots, path early|fallback, reason set when fallback -------------
{
  const { browser, context } = await launch({ initScript: SCALE1 });
  const { page, col } = await openApp(context);
  await page.waitForTimeout(1500);
  await s.check('AC-EC1', 'default flags: boots to the Board, no uncaught errors / CSP violations; path is early|fallback and a fallback has a reason', async () => {
    const st = await startupInfoRaw(page);
    assert(clean(col), errs(col));
    assert(st.path === 'early' || st.path === 'fallback', 'path ' + st.path);
    if (st.path === 'fallback') assert(['unavailable', 'xhr', 'size', 'compile', 'timeout'].includes(st.reason), 'fallback without a valid reason: ' + st.reason);
    s.note('EC1-which', 'which path on PC default flags', JSON.stringify(st));
    return `path=${st.path} reason=${st.reason} coreReady=${st.coreReadyMs}ms`;
  });
  await browser.close();
}

// ---- AC-EC2: early path with the flag, exactly one compile -----------------------------------------------------------
let ec2 = null;
{
  const { browser, context } = await launch({ args: FLAG, initScript: SCALE1 + workerProbeInit() });
  const { page, col } = await openApp(context);
  await page.waitForTimeout(2500);
  const st = await startupInfoRaw(page);
  const pr = await readProbe(page);
  const cs = compileStats(pr.probe);
  ec2 = { st, cs, pr };
  await s.check('AC-EC2a', `(${ENGINE}) flag run: path early, reason null, workerReadyMs < domContentLoadedMs`, async () => {
    eq(st.path, 'early'); eq(st.reason, null);
    assert(typeof st.workerReadyMs === 'number' && typeof st.dcl === 'number' && st.workerReadyMs < st.dcl, `workerReady ${st.workerReadyMs} vs DCL ${st.dcl}`);
    assert(clean(col), errs(col));
    return JSON.stringify(st);
  });
  await s.check('AC-EC2b', `(${ENGINE}) EXACTLY ONE COMPILE: early worker compiles once; core worker compiles nothing and instantiates once from a WebAssembly.Module`, async () => {
    eq(pr.workers, 2, 'workers created (early + core)');
    eq(cs.early.compile, 1, 'early compile calls'); eq(cs.early.instMod + cs.early.instBytes + cs.early.newModule, 0, 'early worker must only compile');
    eq(cs.core.compile, 0, 'core worker compile calls'); eq(cs.core.newModule, 0, 'core worker new Module');
    eq(cs.core.instBytes, 0, 'core worker instantiate with bytes (= a second compile)');
    eq(cs.core.instMod, 1, 'core worker instantiate(Module) calls');
    eq(cs.core.compiles + cs.early.compiles, 1, 'total compiles');
    return JSON.stringify({ early: cs.early, core: cs.core });
  });
  await s.check('AC-EC4', `(${ENGINE}) network: the early worker made exactly one request, a file: URL ending /enhanced-tv/core.wasm; the early worker made no fetch/importScripts; the core worker used no file: URL and no importScripts`, async () => {
    eq(cs.early.xhr.length, 1, 'early worker requests: ' + JSON.stringify(cs.early.xhr));
    assert(/^file:\/\/.*\/enhanced-tv\/core\.wasm$/.test(cs.early.xhr[0]), 'url ' + cs.early.xhr[0]);
    eq(cs.early.other, [], 'early worker fetch/importScripts'); eq(cs.core.xhr, [], 'core worker XHR');
    assert(!cs.core.other.some((o) => /:file:/.test(o) || /importScripts/.test(o)), 'core worker used a file: URL or importScripts: ' + JSON.stringify(cs.core.other));
    const coreHosts = [...new Set(cs.core.other.map((o) => o.replace(/^fetch:/, '')).filter((u) => /^https?:/.test(u)).map((u) => new URL(u).host))];
    s.note('EC4-core-hosts', 'hosts fetched by the core worker (same as beta.2: core talks to Stremio services)', coreHosts.join(','));
    const hosts = [...new Set(col.requests.map((r) => r.url).filter((u) => /^https?:/.test(u)).map((u) => new URL(u).host))];
    return 'one request ' + cs.early.xhr[0].replace(/^.*\/app\//, '.../') + '; https hosts of this session: ' + hosts.join(',');
  });
  // AC-EC6: diagnostics line
  await s.check('AC-EC6a', `(${ENGINE}) Diagnostics shows "Startup: early compile (read x s, compile y s) · core ready z s · page ready w s" matching __etvEarly`, async () => {
    await page.evaluate(() => { location.hash = '#/settings/enhanced/tv'; });
    await page.waitForSelector('#etv-diag', { state: 'attached', timeout: 15000 });
    await page.waitForFunction(() => /Startup:/.test(document.getElementById('etv-diag').textContent), null, { timeout: 8000 });
    const line = await page.evaluate(() => document.getElementById('etv-diag').textContent.split('\n').find((l) => l.startsWith('Startup:')));
    const f = (ms) => (typeof ms === 'number' ? (ms / 1000).toFixed(1) + ' s' : '—');
    const want = `Startup: early compile (read ${f(st.readMs)}, compile ${f(st.compileMs)}) · core ready ${f(st.coreReadyMs)} · page ready ${f(st.dcl)}`;
    // coreReadyMs / dcl are read when the page renders: tolerate the live values by recomputing from the page
    const live = await startupInfoRaw(page);
    const want2 = `Startup: early compile (read ${f(live.readMs)}, compile ${f(live.compileMs)}) · core ready ${f(live.coreReadyMs)} · page ready ${f(live.dcl)}`;
    assert(line === want2 || line === want, `line "${line}" vs "${want2}"`);
    return line;
  });
  await browser.close();
}

// AC-EC6b needs a first open of the TV page after the junk is written (the diagnostics are read when the page is built).
{
  const { browser, context } = await launch({ args: FLAG, initScript: SCALE1 });
  const { page } = await openApp(context);
  await page.waitForTimeout(1500);
  await s.check('AC-EC6b', `(${ENGINE}) junk written into window.__etvEarly (path:'<img>', compileMs:'x', reason:'<script>') shows an em dash, never the junk`, async () => {
    await page.evaluate(() => { const e = window.__etvEarly; e.path = '<img src=x onerror=window.__xss=1>'; e.compileMs = 'x'; e.readMs = {}; e.coreReadyMs = '<b>1</b>'; e.reason = '<script>1</script>'; e.extra = '<i>'; });
    await page.evaluate(() => { location.hash = '#/settings/enhanced/tv'; });
    await page.waitForFunction(() => /Startup:/.test((document.getElementById('etv-diag') || {}).textContent || ''), null, { timeout: 15000 });
    await page.waitForTimeout(600);
    const r = await page.evaluate(() => { const d = document.getElementById('etv-diag'); return { line: d.textContent.split(String.fromCharCode(10)).find((l) => l.startsWith('Startup:')), html: d.innerHTML.includes('<img'), xss: window.__xss || 0 }; });
    assert(/^Startup: — · core ready — · page ready/.test(r.line), 'expected dashes, got ' + r.line);
    assert(!/[<>]|img|script/.test(r.line), 'junk visible: ' + r.line);
    eq(r.xss, 0); assert(!r.html, 'img element injected');
    return r.line;
  });
  await browser.close();
}

// The release must ignore perf experiment flags (SPEC 10.2.2: only the perf build reads etv.perf.flags).
{
  const { browser, context } = await launch({ args: FLAG, initScript: SCALE1 + `try{localStorage.setItem('etv.perf.flags', JSON.stringify({noEarlyCore:true,noPlugins:true,noThemes:true,noSpatnavPoll:true}));}catch(e){}` });
  const { page } = await openApp(context);
  await page.waitForTimeout(1500);
  await s.check('AC-EC-perf-inert', `(${ENGINE}) release ignores etv.perf.flags {noEarlyCore:true,...}: the early path is still taken and no perf API is exposed`, async () => {
    const st = await startupInfoRaw(page);
    eq(st.path, 'early'); eq(st.reason, null);
    const api = await page.evaluate(() => ({ perf: typeof (window.EnhancedTV || {}).perf, startupInfo: typeof (window.EnhancedTV || {}).startupInfo }));
    eq(api, { perf: 'undefined', startupInfo: 'undefined' });
  });
  await browser.close();
}

// ---- AC-EC3: fallback robustness, never two compiles, no uncaught error ---------------------------------------------
async function fallbackCase(id, title, variant, wantReason, { stubFirst = false, waitMs = 3000 } = {}) {
  await s.check(id, `(${ENGINE}) ${title}`, async () => {
    const app = await appCopy(variant === 'stub' ? 'stubapp' : variant);
    const { browser, context } = await launch({ args: FLAG, initScript: SCALE1 + workerProbeInit({ stubFirst }) });
    try {
      const t0 = Date.now();
      const { page, col } = await openAt(context, app.url, { timeout: 120000 });
      const bootMs = Date.now() - t0;
      await page.waitForTimeout(waitMs);
      const st = await startupInfoRaw(page);
      const pr = await readProbe(page);
      const cs = compileStats(pr.probe);
      eq(st.path, 'fallback'); eq(st.reason, wantReason, 'reason');
      assert(clean(col), errs(col));
      // the core still initializes exactly once from the inline copy; the early worker never compiled a second time
      assert(await page.evaluate(() => !!window.core), 'core did not initialize');
      eq(cs.core.compiles, 1, 'core worker compiles (inline copy) ' + JSON.stringify(cs.core));
      eq(cs.core.instMod, 0, 'core worker instantiate(Module) in fallback');
      assert(cs.early.compiles <= 1, 'early worker compiled ' + cs.early.compiles + 'x');
      const succeeded = (variant === 'random' ? 0 : cs.early.compiles) + cs.core.compiles;
      assert(variant === 'random' ? succeeded === 1 : succeeded <= 1, 'successful compiles ' + succeeded);
      let extra = '';
      if (stubFirst) {
        const stub = pr.stub;
        assert(stub && stub.created && stub.terminatedAt > 0, 'early worker was not terminated on timeout: ' + JSON.stringify(stub));
        const coreCompile = pr.probe.find((p) => p.role === 'core' && (p.fn === 'compile' || p.fn === 'compileStreaming' || p.fn === 'newModule' || p.fn === 'instantiateStreaming' || (p.fn === 'instantiate' && p.arg !== 'Module')));
        assert(coreCompile && stub.terminatedAt <= coreCompile.at, `early worker terminated at ${stub.terminatedAt}, fallback compile started at ${coreCompile && coreCompile.at}`);
        assert(st.initWaitMs >= 44500 && st.initWaitMs <= 47500, 'initWaitMs ' + st.initWaitMs);
        extra = ` initWait=${st.initWaitMs}ms terminate-before-compile=${coreCompile.at - stub.terminatedAt}ms`;
      }
      await shot(page, `EC3-${ENGINE}-${wantReason}`);
      return `path=fallback reason=${st.reason} boot=${bootMs}ms early.compiles=${cs.early.compiles} core.compiles=${cs.core.compiles}${extra}`;
    } finally { await browser.close(); }
  });
}
// beta.25 (P16): main.js no longer carries an inline copy of the WASM, so a damaged or missing core.wasm in the installed
// app cannot be rescued any more (only a corrupted install does that; reinstalling fixes it). What still holds: the early
// worker reports the right reason, nothing hangs, and the core's failure is reported (no silent wait).
async function damagedCase(id, title, variant, wantReason) {
  await s.check(id, `(${ENGINE}) ${title}`, async () => {
    const app = await appCopy(variant);
    const { browser, context } = await launch({ args: FLAG, initScript: SCALE1 });
    try {
      const { page, col } = await openAt(context, app.url, { board: false });
      const t0 = Date.now();
      let st = {};
      while (Date.now() - t0 < 30000) { st = await startupInfoRaw(page); if (st.path) break; await page.waitForTimeout(250); }
      eq(st.path, 'fallback'); eq(st.reason, wantReason, 'reason');
      let failed = false;
      while (Date.now() - t0 < 30000 && !failed) { failed = col.console.some((m) => /Failed to initialize core/.test(m.text)); if (!failed) await page.waitForTimeout(250); }
      assert(failed, 'the core failure was not reported: ' + JSON.stringify(col.console.filter((m) => m.type === 'error').map((m) => m.text.slice(0, 120))).slice(0, 400));
      return 'reason ' + st.reason + ', core failure reported after ' + (Date.now() - t0) + ' ms';
    } finally { await browser.close(); }
  });
}
// beta.25 rescue: when core.wasm cannot be read at all (here: deleted), early-core.ts loads enhanced-tv/core-wasm.js and
// compiles that, so the app still boots through the early path.
await s.check('AC-EC3a', `(${ENGINE}) core.wasm deleted from a copy of the app: the rescue copy (core-wasm.js) is compiled and the app boots`, async () => {
  const app = await appCopy('missing');
  const { browser, context } = await launch({ args: FLAG, initScript: SCALE1 });
  try {
    const { page, col } = await openAt(context, app.url, { timeout: 120000 });
    const e = await page.evaluate(() => { const x = window.__etvEarly || {}; return { path: x.path, reason: x.reason, rescue: x.rescue || null, b64Left: typeof window.__etvCoreWasmB64 }; });
    eq(e.path, 'early'); eq(e.rescue, 'script', 'rescue'); eq(e.b64Left, 'undefined', 'base64 global removed after use');
    assert(clean(col), errs(col));
    return JSON.stringify(e);
  } finally { await browser.close(); }
});
await damagedCase('AC-EC3b', 'core.wasm truncated by 1 byte: reason size; the core failure is reported', 'truncated', 'size');
await damagedCase('AC-EC3b2', 'core.wasm with 1 extra byte: reason size; the core failure is reported', 'wrongsize-plus1', 'size');
await damagedCase('AC-EC3c', 'core.wasm replaced by random bytes of the same size: reason compile; the core failure is reported', 'random', 'compile');
await fallbackCase('AC-EC3d', 'early worker never answers: timeout after ~45 s from the transport init, early worker terminated BEFORE the fallback compile, app does not hang', 'stub', 'timeout', { stubFirst: true, waitMs: 1500 });
dropAppCopies();

s.finish();
