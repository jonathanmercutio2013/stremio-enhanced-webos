// Shared helpers for the beta.3 suites (SPEC 10): worker probe (test-side only, no product hooks), app copies for the
// early-core failure cases, webOS lifecycle emulation, synthetic profile picker.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { ARTIFACTS } from './paths.mjs';
import { launch, collect, waitBoard, appInfo } from './browser.mjs';
import { WEBOS_UA } from './inv.mjs';

export { WEBOS_UA };

// ---------------------------------------------------------------------------------------------------------------
// Worker probe. Equivalent of the CDP Target.setAutoAttach method of SPEC 10.2.4 (an "equivalent CDP method is fine"):
// the page's Worker constructor is wrapped by an init script; every worker's source gets a prelude that counts
// WebAssembly.compile / instantiate / new Module / compileStreaming and XHR/fetch/importScripts, and posts each call to
// the page, where the wrapper records it and swallows the message (the product never sees it).
// ---------------------------------------------------------------------------------------------------------------
const PRELUDE = `;(function(){
  var role = __ROLE__;
  var post = self.postMessage.bind(self);
  function rec(fn, a){ try { post({ __etvProbe: { role: role, fn: fn, arg: a, at: Date.now() } }); } catch (e) {} }
  var W = self.WebAssembly, M = W.Module;
  function kind(x){ try { if (x instanceof M) return 'Module'; if (x instanceof ArrayBuffer) return 'ArrayBuffer'; if (ArrayBuffer.isView(x)) return 'View'; } catch (e) {} return typeof x; }
  ['compile','instantiate','compileStreaming','instantiateStreaming'].forEach(function(n){ var o = W[n]; if (typeof o !== 'function') return; W[n] = function(a){ rec(n, kind(a)); return o.apply(W, arguments); }; });
  try { W.Module = new Proxy(M, { construct: function(t, args, nt){ rec('newModule', kind(args[0])); return Reflect.construct(t, args, nt); } }); } catch (e) {}
  var xo = self.XMLHttpRequest && XMLHttpRequest.prototype.open;
  if (xo) XMLHttpRequest.prototype.open = function(m, u){ rec('xhr', String(u)); return xo.apply(this, arguments); };
  if (self.fetch) { var f = self.fetch; self.fetch = function(u){ rec('fetch', String((u && u.url) || u)); return f.apply(self, arguments); }; }
  var is = self.importScripts; if (is) self.importScripts = function(){ rec('importScripts', Array.prototype.join.call(arguments)); return is.apply(self, arguments); };
})();\n`;

/** mode: 'probe' (instrument every worker), 'stub-first' (the first Worker, the early one, never answers; the rest instrumented). */
export function workerProbeInit({ stubFirst = false } = {}) {
  return `(function(){
  var W = window.Worker, created = 0;
  window.__probe = []; window.__workerCount = 0; window.__stub = { created: false, terminatedAt: 0 };
  var PRELUDE = ${JSON.stringify(PRELUDE)};
  window.Worker = function(url, opts){
    created++; window.__workerCount = created;
    if (${stubFirst ? 'true' : 'false'} && created === 1) {
      var st = { postMessage: function(){}, addEventListener: function(){}, removeEventListener: function(){}, onmessage: null, onerror: null,
        terminate: function(){ if (!window.__stub.terminatedAt) window.__stub.terminatedAt = Date.now(); window.__probe.push({ role: 'early', fn: 'terminate', at: Date.now() }); } };
      window.__stub.created = true; return st;
    }
    var src = null;
    try { var x = new XMLHttpRequest(); x.open('GET', String(url), false); x.send(); src = x.responseText; } catch (e) { src = null; }
    if (!src) { window.__probe.push({ role: '?', fn: 'noSource', at: Date.now() }); return new W(url, opts); }
    var role = (/enhanced-tv\\/core\\.wasm/.test(src) && src.length < 4000) ? 'early' : 'core';
    var blob = new Blob([PRELUDE.replace('__ROLE__', JSON.stringify(role)), src], { type: 'text/javascript' });
    var w = new W(URL.createObjectURL(blob), opts);
    window.__probe.push({ role: role, fn: 'create', at: Date.now(), n: created, srcLen: src.length });
    w.addEventListener('message', function(e){ var d = e.data; if (d && d.__etvProbe) { window.__probe.push(d.__etvProbe); e.stopImmediatePropagation(); } });
    return w;
  };
  window.Worker.prototype = W.prototype;
})();`;
}

export const readProbe = (page) => page.evaluate(() => ({ probe: window.__probe || [], workers: window.__workerCount || 0, stub: window.__stub || null }));

/** Compile counting: a compile is compile/compileStreaming, instantiate or new Module with something that is not a Module. */
export function compileStats(probe) {
  const by = { early: { compile: 0, instMod: 0, instBytes: 0, newModule: 0, xhr: [], other: [] }, core: { compile: 0, instMod: 0, instBytes: 0, newModule: 0, xhr: [], other: [] } };
  for (const p of probe) {
    const r = by[p.role]; if (!r) continue;
    if (p.fn === 'compile' || p.fn === 'compileStreaming') r.compile++;
    else if (p.fn === 'instantiate' || p.fn === 'instantiateStreaming') { if (p.arg === 'Module') r.instMod++; else r.instBytes++; }
    else if (p.fn === 'newModule') r.newModule++;
    else if (p.fn === 'xhr') r.xhr.push(p.arg);
    else if (p.fn === 'fetch' || p.fn === 'importScripts') r.other.push(p.fn + ':' + p.arg);
  }
  for (const k of Object.keys(by)) by[k].compiles = by[k].compile + by[k].instBytes + by[k].newModule;
  return by;
}

// ---------------------------------------------------------------------------------------------------------------
// App copies (early-core failure cases AC-EC3). Copies the extracted IPK app dir once per variant.
// ---------------------------------------------------------------------------------------------------------------
export async function appCopy(variant) {
  const info = await appInfo();
  const dest = path.join(ARTIFACTS, 'app-copies', variant);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(info.appDir, dest, { recursive: true });
  const wasm = path.join(dest, 'enhanced-tv', 'core.wasm');
  const size = fs.statSync(wasm).size;
  if (variant === 'missing') fs.rmSync(wasm);
  else if (variant === 'truncated') fs.truncateSync(wasm, size - 1);
  else if (variant === 'random') fs.writeFileSync(wasm, crypto.randomBytes(size));
  else if (variant === 'wrongsize-plus1') fs.appendFileSync(wasm, Buffer.from([0]));
  return { dir: dest, url: pathToFileURL(path.join(dest, 'index.html')).href, wasmBytes: size };
}
export const dropAppCopies = () => fs.rmSync(path.join(ARTIFACTS, 'app-copies'), { recursive: true, force: true });

/** Open an app at an explicit file URL (an app copy) on an existing context. */
export async function openAt(ctx, url, { board = true, timeout = 90000 } = {}) {
  const page = await ctx.newPage();
  const col = collect(page);
  await page.goto(url, { waitUntil: 'load' });
  if (board) await waitBoard(page, timeout);
  return { page, col };
}

export const startupInfoRaw = (page) => page.evaluate(() => {
  const e = window.__etvEarly || {};
  const nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
  return { path: e.path, reason: e.reason, earlyStartMs: e.earlyStartMs, workerReadyMs: e.workerReadyMs, readMs: e.readMs, compileMs: e.compileMs, moduleAtMs: e.moduleAtMs, wasmBytes: e.wasmBytes, initWaitMs: e.initWaitMs, coreReadyMs: e.coreReadyMs, dcl: nav ? Math.round(nav.domContentLoadedEventStart) : null };
});

// ---------------------------------------------------------------------------------------------------------------
// webOS lifecycle emulation: UA Web0S + a webOSSystem whose deactivate records its calls and window.event.type.
// mode (window.__mode): 'hide' = deactivate hides the page (visibilityState getter override + visibilitychange);
// 'nothing' = does nothing; 'throw' = throws. window.__skew shifts Date.now (resume throttle tests).
// ---------------------------------------------------------------------------------------------------------------
export const LIFECYCLE_INIT = `(function(){
  try { localStorage.getItem('enhancedtv.uiScale') || localStorage.setItem('enhancedtv.uiScale', '1'); } catch (e) {}
  window.__deact = []; window.__closeCalls = []; window.__mode = 'hide'; window.__skew = 0; window.__vis = 'visible';
  var realNow = Date.now.bind(Date);
  Date.now = function(){ return realNow() + window.__skew; };
  window.__realNow = realNow;
  Object.defineProperty(document, 'visibilityState', { get: function(){ return window.__vis; }, configurable: true });
  Object.defineProperty(document, 'hidden', { get: function(){ return window.__vis === 'hidden'; }, configurable: true });
  window.__setVis = function(v){ window.__vis = v; document.dispatchEvent(new Event('visibilitychange')); };
  window.__lastEv = { type: null, trusted: null };
  ['keydown', 'click', 'pointerdown'].forEach(function(t){ window.addEventListener(t, function(e){ if (e.isTrusted) window.__lastEv = { type: e.type, trusted: true }; }, true); });
  window.webOSSystem = { identifier: 'io.unofficial.stremioenhancedtv', launchParams: '{}',
    deactivate: function(){
      window.__deact.push({ type: window.event ? window.event.type : null, last: window.__lastEv.type, trusted: window.__lastEv.trusted, at: realNow() });
      if (window.__mode === 'throw') throw new Error('deactivate boom');
      if (window.__mode === 'hide') setTimeout(function(){ window.__setVis('hidden'); }, 20);
      if (window.__mode === 'hidesync') window.__setVis('hidden');
      if (window.__mode === 'flash') setTimeout(function(){ window.__setVis('hidden'); setTimeout(function(){ window.__setVis('visible'); }, 300); }, 20);
      if (window.__mode === 'flashsync') { window.__setVis('hidden'); setTimeout(function(){ window.__setVis('visible'); }, 300); }
    },
    activate: function(){ (window.__act = window.__act || []).push({ at: realNow(), seq: (window.__seq = (window.__seq || 0) + 1) }); }, setWindowProperty: function(){}, addBannerMessage: function(){}, show: function(){}, hide: function(){} };
  window.close = function(){ window.__closeCalls.push(realNow()); };
  window.__disp = [];
})();`;

/** After the Board rendered: wrap core.transport.dispatch so every dispatched action is recorded (test side only). */
export const wrapDispatch = (page) => page.evaluate(() => {
  if (window.__dispWrapped) return true;
  const t = window.core; // in 6.1.3 window.core IS the transport (getState / dispatch)
  if (!t || typeof t.dispatch !== 'function') return false;
  const o = t.dispatch.bind(t);
  t.dispatch = function (action) { window.__disp.push({ at: window.__realNow(), a: JSON.stringify(action) }); return o.apply(t, arguments); };
  window.__dispWrapped = true;
  return true;
});

export async function lifecycleSession({ webos = true, args = [], extraInit = '' } = {}) {
  const initScript = (webos ? LIFECYCLE_INIT : `window.__deact = []; window.__closeCalls = []; window.close = function(){ window.__closeCalls.push(Date.now()); }; window.__realNow = Date.now.bind(Date); window.__vis = 'visible'; window.__disp = []; try { localStorage.getItem('enhancedtv.uiScale') || localStorage.setItem('enhancedtv.uiScale', '1'); } catch (e) {}`) + extraInit;
  const { browser, context } = await launch({ initScript, userAgent: webos ? WEBOS_UA : undefined, args });
  const info = await appInfo();
  const page = await context.newPage();
  const col = collect(page);
  await page.goto(info.url, { waitUntil: 'load' });
  await waitBoard(page);
  await page.waitForFunction(() => document.querySelectorAll('[class*="meta-item-link"]').length > 3, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
  return { browser, context, page, col, info, close: async () => { try { await browser.close(); } catch { /* ignore */ } } };
}

// ---------------------------------------------------------------------------------------------------------------
// Synthetic profile picker with the REAL hashed class names read from the built main.css.
// ---------------------------------------------------------------------------------------------------------------
export function pickerClasses(appDir) {
  const css = fs.readFileSync(path.join(appDir, 'stremio-web-6.1.3', 'styles', 'main.css'), 'utf8');
  const one = (rx, what) => { const m = rx.exec(css); if (!m) throw new Error('class not found in main.css: ' + what); return m[1]; };
  const container = one(/\.(user-profiles-container-[\w-]+)/, 'container');
  const tile = one(/\.(profile-[\w-]{5})\.selected-/, 'tile');
  const selected = one(/\.profile-[\w-]{5}\.(selected-[\w-]+)/, 'selected');
  const locked = one(/\.profile-[\w-]{5}\.(locked-[\w-]+)/, 'locked');
  const code = one(/\.(code-modal-[\w-]+)/, 'code-modal');
  // beta.6: the tile's inner markup (Profile.tsx) and the picker's content column (UserProfiles.tsx), for the styled picker
  const avatarWrapper = one(/\.profile-[\w-]{5} \.(avatar-wrapper-[\w-]+)\{/, 'avatar-wrapper');
  const avatar = one(/\.profile-[\w-]{5} \.(avatar-[\w-]{5})\{/, 'avatar');
  const tileContent = one(/\.profile-[\w-]{5} \.(content-[\w-]+) \.header-/, 'tile content');
  const header = one(/\.profile-[\w-]{5} \.content-[\w-]+ \.(header-[\w-]+)/, 'header');
  const label = one(/\.profile-[\w-]{5} \.content-[\w-]+ \.(label-[\w-]+)/, 'label');
  const content = one(/\.user-profiles-container-[\w-]+ \.(content-[\w-]+)\{/, 'picker content');
  const wrapper = one(/\.user-profiles-container-[\w-]+ \.content-[\w-]+ \.(profiles-wrapper-[\w-]+)/, 'profiles-wrapper');
  return { container, tile, selected, locked, code, avatarWrapper, avatar, tileContent, header, label, content, wrapper };
}

/** Injects a picker OUTSIDE #app. tiles: [{selected, locked, name}] . Returns nothing; clicks are recorded in window.__tileClicks. */
export const injectPicker = (page, { cls, tiles }) => page.evaluate(({ cls, tiles }) => {
  window.__tileClicks = window.__tileClicks || [];
  const host = document.createElement('div');
  host.id = 'test-picker-host';
  host.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:5;background:#101010;'; // no inset: Chromium 79
  const c = document.createElement('div'); c.className = cls.container;
  c.style.cssText = 'width:100%;height:100%';
  // UserProfiles.tsx: container > content (title, profiles-wrapper, actions); Profile.tsx: tile > avatar-wrapper > avatar, content > header [+ label]
  const content = document.createElement('div'); content.className = cls.content;
  const title = document.createElement('div'); title.textContent = 'Switch profile'; title.style.cssText = 'font-size:2.5rem;margin-bottom:4rem;'; content.appendChild(title);
  const row = document.createElement('div'); row.className = cls.wrapper; row.style.cssText = 'display:flex;';
  const hue = ['#e8508a', '#3cc6d0', '#7b5bf5', '#f59e3c'];
  tiles.forEach((t, i) => {
    const d = document.createElement('div');
    d.className = cls.tile + (t.selected ? ' ' + cls.selected : '') + (t.locked ? ' ' + cls.locked : '');
    const aw = document.createElement('div'); aw.className = cls.avatarWrapper;
    const av = document.createElement('div'); av.className = cls.avatar; av.style.background = hue[i % hue.length]; aw.appendChild(av);
    const tc = document.createElement('div'); tc.className = cls.tileContent;
    const hd = document.createElement('div'); hd.className = cls.header; hd.textContent = 'T' + i; tc.appendChild(hd);
    if (t.label) { const lb = document.createElement('div'); lb.className = cls.label; lb.setAttribute('data-test-label', ''); lb.style.display = 'none'; tc.appendChild(lb); }
    d.appendChild(aw); d.appendChild(tc);
    d.addEventListener('click', () => window.__tileClicks.push(i));
    row.appendChild(d);
  });
  const lo = document.createElement('button'); lo.id = 'test-logout'; lo.textContent = 'Log out'; lo.style.cssText = 'font-size:1.2rem;padding:1rem 2.5rem;border-radius:4rem;';
  lo.addEventListener('click', () => window.__tileClicks.push('logout'));
  content.appendChild(row); content.appendChild(lo); c.appendChild(content); host.appendChild(c); document.body.appendChild(host);
  const app = document.getElementById('app'); if (app) app.style.display = 'none'; // the real picker replaces the Board, it does not sit on top of it
}, { cls, tiles });

export const removePicker = (page) => page.evaluate(() => { const h = document.getElementById('test-picker-host'); if (h) h.remove(); const app = document.getElementById('app'); if (app) app.style.display = ''; });

export const tileIndexFocused = (page) => page.evaluate(() => {
  const a = window.__etv.active();
  const host = document.getElementById('test-picker-host');
  if (!a || a === document.body || !host || !host.contains(a)) return a && a !== document.body ? 'elsewhere:' + a.tagName + '.' + String(a.className).slice(0, 30) : 'body';
  if (a.id === 'test-logout') return 'logout';
  return (a.textContent || '').replace('T', '') | 0;
});

/** Injects a PIN screen like PinCodeModal: ONE visible text input (real component) plus 4 field divs; optional extra inputs (SPEC's 4-input wording). */
export const injectPin = (page, { cls, inputs = 1, autoFocusFirst = false, host = '.modals-container' }) => page.evaluate(({ cls, inputs, autoFocusFirst, host }) => {
  let mc = document.getElementById('test-modals'); // own container OUTSIDE #app (the real .modals-container lives inside #app, which the picker test hides)
  if (!mc) { mc = document.createElement('div'); mc.id = 'test-modals'; mc.className = 'modals-container'; mc.style.cssText = 'position:fixed;inset:0;z-index:10;'; document.body.appendChild(mc); }
  const m = document.createElement('div'); m.id = 'test-pin'; m.className = cls.code;
  m.style.cssText = 'position:absolute;left:600px;top:300px;width:700px;height:400px;background:#222;color:#fff';
  for (let i = 0; i < inputs; i++) {
    const inp = document.createElement('input'); inp.type = 'text'; inp.inputMode = 'numeric'; inp.id = 'test-pin-' + i; inp.style.cssText = 'font-size:40px;width:90px;margin:10px;';
    m.appendChild(inp);
    if (autoFocusFirst && i === 0) setTimeout(() => inp.focus(), 0);
  }
  mc.appendChild(m);
}, { cls, inputs, autoFocusFirst, host });
export const removePin = (page) => page.evaluate(() => { const m = document.getElementById('test-pin'); if (m) m.remove(); const c = document.getElementById('test-modals'); if (c) c.remove(); });
