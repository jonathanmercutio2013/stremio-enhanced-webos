// B3-6 (SPEC 10.3, 10.6, AC-EX6): the read-only facade gained nothing in beta.3, and platform.minimize() / startupInfo() behave as specified.
// Real sources bundled with esbuild (facade.ts, platform.ts); no browser.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { suite, assert, eq } from '../lib/t.mjs';
import { ROOT } from '../lib/paths.mjs';

const require = createRequire(import.meta.url);
const { build } = require(path.join(ROOT, 'node_modules', 'esbuild'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'etv-b3-'));
const bundle = async (entry, name) => { const out = path.join(tmp, name + '.mjs'); await build({ entryPoints: [path.join(ROOT, 'src', 'core', entry)], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'error' }); return import(pathToFileURL(out).href); };
const { makeReadOnlyFacade } = await bundle('facade.ts', 'facade');
const s = suite('beta3-unit');

// ---- facade: no minimize / startupInfo / deactivate / exit anywhere ---------------------------------------------------
const walk = (o, p = '', seen = new Set(), out = []) => {
  if (!o || (typeof o !== 'object' && typeof o !== 'function') || seen.has(o)) return out;
  seen.add(o);
  for (const k of Reflect.ownKeys(o)) { out.push(p + '.' + String(k)); try { walk(o[k], p + '.' + String(k), seen, out); } catch { /* getter */ } }
  return out;
};
function fakeCore(platform) {
  return { version: { port: '1.3.0', enhanced: '1', stremioWeb: '6' }, platform,
    mods: { ready: async () => {}, list: () => [], get: () => null, isInstalled: () => false, fetchRegistry: async () => ({ plugins: [], themes: [] }), enabledPlugins: () => [], currentTheme: () => null },
    stremio: { whenReady: async () => {}, getState: async () => ({}), encodeStream: async () => '' },
    pluginSettings: { get: async () => 1, getAll: async () => ({}), getSchema: () => [] } };
}
const FULL_PLATFORM = { isWebOS: true, chromiumMajor: 79, minimize: () => true, startupInfo: () => ({ path: 'early' }), exit() {}, deepLink: () => null, onRelaunch() {}, openExternal: async () => {},
  lunaTrace: () => [], buildLabel: 'x', deviceInfo: async () => ({}), onKeyboardVisibility() {}, isKeyboardVisible: () => false, onPointerVisibility() {} };
const prefs = { get: () => null, getBool: (k, d) => d, set() {} };

await s.check('AC-EX6a', 'makeReadOnlyFacade(): platform keys are exactly isWebOS and chromiumMajor, whatever the real platform offers; no minimize / startupInfo / deactivate / exit key at any depth', () => {
  const f = makeReadOnlyFacade(fakeCore(FULL_PLATFORM), prefs);
  eq(Object.keys(f.platform).sort(), ['chromiumMajor', 'isWebOS']);
  assert(!('minimize' in f.platform) && !('startupInfo' in f.platform) && !('exit' in f.platform), 'platform leaks a method');
  const all = walk(f);
  const bad = all.filter((k) => /(^|\.)(minimize|startupInfo|deactivate|exit|exitApp|leaveApp|closeApp|openExternal|lunaTrace|deviceInfo|buildLabel)$/.test(k));
  eq(bad, [], 'facade exposes');
  eq(Object.keys(f).sort(), ['isNewerVersion', 'mods', 'parseMetadata', 'platform', 'pluginSettings', 'prefs', 'stremio', 'version']);
  eq(Object.keys(f.stremio).sort(), ['encodeStream', 'getState', 'whenReady']);
  assert(Object.isFrozen(f) && Object.isFrozen(f.platform), 'not frozen');
  return all.length + ' facade members walked';
});
await s.check('AC-EX6b', 'the facade has no dispatch member and its source does not mention minimize / startupInfo / deactivate', () => {
  const f = makeReadOnlyFacade(fakeCore(FULL_PLATFORM), prefs);
  assert(!('dispatch' in f.stremio), 'stremio.dispatch exposed');
  const got = [];
  for (const [k, v] of Object.entries(f.platform)) got.push(k + ':' + typeof v);
  eq(got.sort(), ['chromiumMajor:number', 'isWebOS:boolean']);
  const src = fs.readFileSync(path.join(ROOT, 'src', 'core', 'facade.ts'), 'utf8');
  assert(!/minimize|startupInfo|deactivate/.test(src), 'facade.ts mentions minimize/startupInfo/deactivate');
});

// ---- platform.minimize / startupInfo -----------------------------------------------------------------------------------
const makeWin = (over = {}) => ({ addEventListener() {}, ...over });
async function loadPlatform(win, perf = {}) {
  globalThis.window = win;
  globalThis.document = { addEventListener() {}, visibilityState: 'visible' };
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (Web0S; Linux/SmartTV) Chrome/79.0.3945.79' }, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'performance', { value: { now: () => 1, getEntriesByType: () => perf.nav ?? [] }, configurable: true, writable: true });
  return bundle('platform.ts', 'platform' + Math.random().toString(36).slice(2));
}

await s.check('B3-U1', 'platform.minimize(): calls webOSSystem.deactivate() (or PalmSystem) once and returns true; false without a function; never throws', async () => {
  let n = 0;
  let m = await loadPlatform(makeWin({ webOSSystem: { deactivate() { n++; } } }));
  eq(m.createPlatform().minimize(), true); eq(n, 1);
  n = 0; m = await loadPlatform(makeWin({ PalmSystem: { deactivate() { n++; } } }));
  eq(m.createPlatform().minimize(), true); eq(n, 1, 'PalmSystem fallback');
  m = await loadPlatform(makeWin({ webOSSystem: {} })); eq(m.createPlatform().minimize(), false, 'no deactivate');
  m = await loadPlatform(makeWin({ webOSSystem: { deactivate: 'nope' } })); eq(m.createPlatform().minimize(), false, 'deactivate not a function');
  m = await loadPlatform(makeWin({})); eq(m.createPlatform().minimize(), false, 'no webOSSystem');
  m = await loadPlatform(makeWin({ webOSSystem: { deactivate() { throw new Error('boom'); } } })); eq(m.createPlatform().minimize(), false, 'throwing deactivate must not throw');
  const w = makeWin({ webOSSystem: {} });
  m = await loadPlatform(w);
  const plat = m.createPlatform(); // built first: the constructor itself reads webOSSystem once (pre-existing)
  Object.defineProperty(w, 'webOSSystem', { get() { throw new Error('getter boom'); }, configurable: true });
  let r; try { r = plat.minimize(); } catch (e) { r = 'THREW ' + e.message; }
  assert(r === false, 'minimize with a throwing webOSSystem getter: ' + r);
});
await s.check('B3-U2', 'platform.exit() is still a full close (window.close); minimize() never calls it', async () => {
  let closes = 0; let deact = 0;
  const m = await loadPlatform(makeWin({ close() { closes++; }, webOSSystem: { deactivate() { deact++; } } }));
  const p = m.createPlatform();
  p.minimize(); eq(closes, 0, 'minimize closed the window');
  p.exit(); eq(closes, 1); eq(deact, 1);
});
await s.check('B3-U3', 'startupInfo(): frozen, whitelisted; numbers must be finite and non-negative (rounded); junk path/reason/fields dropped; a snapshot is a copy', async () => {
  const win = makeWin({ webOSSystem: {}, __etvEarly: { earlyStartMs: 12.6, workerReadyMs: '60', readMs: -1, compileMs: NaN, moduleAtMs: Infinity, wasmBytes: 4788930, initWaitMs: {}, coreReadyMs: 1832.4,
    path: '<img src=x>', reason: 'drop table', domContentLoadedMs: 99999, evil: '<script>' } });
  let m = await loadPlatform(win, { nav: [{ domContentLoadedEventStart: 1695.4 }] });
  let i = m.createPlatform().startupInfo();
  assert(Object.isFrozen(i), 'not frozen');
  eq(i.earlyStartMs, 13); eq(i.workerReadyMs, null); eq(i.readMs, null); eq(i.compileMs, null); eq(i.moduleAtMs, null); eq(i.wasmBytes, 4788930); eq(i.initWaitMs, null); eq(i.coreReadyMs, 1832);
  eq(i.path, null); eq(i.reason, null); eq(i.domContentLoadedMs, 1695, 'DCL comes from the Navigation Timing entry, not from the page object');
  assert(!('evil' in i), 'unknown field leaked');
  eq(Object.keys(i).sort(), ['compileMs', 'coreReadyMs', 'domContentLoadedMs', 'earlyStartMs', 'initWaitMs', 'moduleAtMs', 'path', 'readMs', 'reason', 'wasmBytes', 'workerReadyMs']);
  win.__etvEarly = { path: 'early', reason: 'timeout' };
  i = m.createPlatform().startupInfo(); eq(i.path, 'early'); eq(i.reason, 'timeout');
  for (const r of ['unavailable', 'xhr', 'size', 'compile']) { win.__etvEarly = { path: 'fallback', reason: r }; eq(m.createPlatform().startupInfo().reason, r); }
  win.__etvEarly = null; i = m.createPlatform().startupInfo(); eq(i.path, null); eq(i.coreReadyMs, null);
  win.__etvEarly = 'string'; i = m.createPlatform().startupInfo(); eq(i.path, null);
  const w2 = makeWin({}); Object.defineProperty(w2, '__etvEarly', { get() { throw new Error('boom'); } });
  m = await loadPlatform(w2); i = m.createPlatform().startupInfo(); eq(i.path, null, 'a throwing getter must not throw');
  m = await loadPlatform(makeWin({ __etvEarly: {} }), { nav: [{ domContentLoadedEventStart: 0 }] }); eq(m.createPlatform().startupInfo().domContentLoadedMs, null, 'DCL 0 -> null');
  const w3 = makeWin({ __etvEarly: { path: 'early', coreReadyMs: 100 } }); m = await loadPlatform(w3); const snap = m.createPlatform().startupInfo(); w3.__etvEarly.coreReadyMs = 5; eq(snap.coreReadyMs, 100);
});
s.finish();
fs.rmSync(tmp, { recursive: true, force: true });
