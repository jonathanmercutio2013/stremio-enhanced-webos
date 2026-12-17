// Shared Playwright helpers: launch Chromium 108 (Playwright 1.28.1), load the extracted IPK from file://,
// collect console / page errors / CSP violations / network, send remote keys via CDP.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { ARTIFACTS, ENGINE, ENGINES_DIR } from './paths.mjs';
import { launch79 } from './pptr-compat.mjs';
import { extractIpk } from './ipk.mjs';

let _ext = null;
export async function appInfo() {
  if (!_ext) _ext = await extractIpk();
  return { ..._ext, url: pathToFileURL(path.join(_ext.appDir, 'index.html')).href };
}

export const KEYS = { BACK: 461, RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406, PLAY: 415, PAUSE: 19, STOP: 413, FF: 417, RW: 412, ENTER: 13, CH_UP: 33, CH_DOWN: 34 };

// Enhanced dialogs/toasts live in the open shadow root of #etv-overlay-root (SEC-4). puppeteer 2.0 selectors do not pierce it, so the
// test world gets lookups that fall back to that shadow tree. Only used when the normal document lookup finds nothing, and
// __etv.active() is an explicit helper (document.activeElement itself is NOT patched).
const ETV_SHIM = `(function(){
  var D = Document.prototype, gi = D.getElementById, qs = D.querySelector, qa = D.querySelectorAll;
  function root(){ var h = gi.call(document, 'etv-overlay-root'); return h && h.shadowRoot; }
  function strip(sel){ return String(sel).replace(/#etv-overlay-root\\s*/g, ''); }
  window.__etv = { root: root, active: function(){ var a = document.activeElement, r = root(); if (a && r && a === r.host) a = r.activeElement || a; return a; } };
  D.getElementById = function(i){ var e = gi.call(this, i); if (e || this !== document) return e; var r = root(); return r ? r.getElementById(i) : null; };
  D.querySelector = function(s){ var e = qs.call(this, s); if (e || this !== document) return e; var r = root(); if (!r) return null; try { return r.querySelector(strip(s)); } catch (x) { return null; } };
  D.querySelectorAll = function(s){ var l = qa.call(this, s); if (this !== document) return l; var r = root(); if (!r) return l; var out = Array.prototype.slice.call(l); try { out = out.concat(Array.prototype.slice.call(r.querySelectorAll(strip(s)))); } catch (x) {} return out; };
})();`;

// beta.25: by default the test browser cannot XHR file:// from a file:// page (desktop Chromium), so the early worker
// reports 'xhr' and the app boots from the rescue copy enhanced-tv/core-wasm.js (before P16: from the inline copy).
// The early path the TV takes is covered by beta3-early-core (its own --allow-file-access-from-files) or with
// ETV_FILE_ACCESS=1. Not the default: on engine 79, request interception leaves the early worker's XHR pending after a
// reload (45 s timeout), which breaks suites that route requests and reload.
const FILE_ACCESS = '--allow-file-access-from-files';
// Stremio's servers push seasonal promo pop-ups (EventModal; a Christmas catalog since mid-December 2026) to every fresh
// guest. A user closes it once and Stremio remembers; each suite starts a fresh browser, so it closes it the same way
// (the pop-up's own close button) as soon as it shows, and the D-pad checks start on the page under test.
const NO_PROMO = "(function(){var go=function(){var b=document.querySelector('[class*=\"event-modal-\"] [class*=\"close-button-container\"]');if(b)b.click();};"
  + "var arm=function(){if(!document.body){setTimeout(arm,50);return;}new MutationObserver(go).observe(document.body,{childList:true,subtree:true});go();};arm();})();";
function engineExe() {
  if (ENGINE === '108') return undefined;
  const base = path.join(ENGINES_DIR, ENGINE);
  const exe = ['chrome-headless-shell-win64/chrome-headless-shell.exe', 'chrome-win/chrome.exe'].map((f) => path.join(base, f)).find((f) => fs.existsSync(f));
  if (!exe) throw new Error('engine ' + ENGINE + ' not found in ' + base);
  return exe;
}
export async function launch(opts = {}) {
  const args = [...(process.env.ETV_FILE_ACCESS ? [FILE_ACCESS] : []), ...(opts.args || [])];
  const browser = ENGINE === '79' ? await launch79({ args }) : await chromium.launch({ headless: true, executablePath: engineExe(), args: ['--autoplay-policy=no-user-gesture-required', ...args] });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, userAgent: opts.userAgent, deviceScaleFactor: 1 });
  await context.addInitScript(ETV_SHIM);
  if (!opts.keepPromo) await context.addInitScript(NO_PROMO);
  if (opts.initScript) await context.addInitScript(opts.initScript);
  return { browser, context };
}

/** Attach collectors to a page. */
export function collect(page) {
  const c = { console: [], errors: [], csp: [], cspWarn: [], requests: [], failed: [] };
  page.on('console', (m) => {
    const t = m.text();
    const rec = { type: m.type(), text: t, loc: m.location()?.url || '' };
    c.console.push(rec);
    if (/contains an invalid source: '?'wasm-unsafe-eval/i.test(t)) c.cspWarn.push(t); // Chromium 79 does not know the token; a warning, not a violation (unsafe-eval already allows WASM there)
    else if (/Content Security Policy|violates the following|Refused to/i.test(t)) c.csp.push(t);
  });
  page.on('pageerror', (e) => c.errors.push(String(e && e.stack || e)));
  page.on('request', (r) => c.requests.push({ url: r.url(), method: r.method(), headers: r.headers(), post: r.postData() }));
  page.on('requestfailed', (r) => c.failed.push({ url: r.url(), err: r.failure()?.errorText }));
  return c;
}

export async function openApp(ctx, hash = '', opts = {}) {
  const info = await appInfo();
  const page = await ctx.newPage();
  const col = collect(page);
  await page.goto(info.url + (hash ? '#' + hash.replace(/^#/, '') : ''), { waitUntil: opts.waitUntil || 'load' });
  if (opts.waitBoard !== false) await waitBoard(page);
  return { page, col, info };
}

export async function waitBoard(page, timeout = 60000) {
  await page.waitForFunction(() => !!window.core && document.querySelector('#app')?.children.length > 0 && !document.getElementById('etv-gate'), null, { timeout });
}

export async function key(page, name) {
  const code = typeof name === 'number' ? name : KEYS[name];
  const cdp = await page.context().newCDPSession(page);
  const base = { windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, key: name === 'BACK' ? 'GoBack' : '', code: '' };
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await cdp.detach();
}

let _cdp = new WeakMap();
export async function cdpFor(page) {
  let s = _cdp.get(page);
  if (!s) { s = await page.context().newCDPSession(page); _cdp.set(page, s); }
  return s;
}
export async function remote(page, name) {
  const code = typeof name === 'number' ? name : KEYS[name];
  const s = await cdpFor(page);
  const base = { windowsVirtualKeyCode: code, nativeVirtualKeyCode: code };
  await s.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
  await s.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}
export const back = (page) => remote(page, 'BACK');
export const dpad = async (page, k, n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.press(k); await page.waitForTimeout(120); } };
export const ok = async (page) => { await page.keyboard.press('Enter'); await page.waitForTimeout(250); };

export async function shot(page, name) {
  fs.mkdirSync(path.join(ARTIFACTS, 'shots'), { recursive: true });
  const p = path.join(ARTIFACTS, 'shots', name.replace(/[^\w.-]/g, '_') + '.png');
  await page.screenshot({ path: p });
  return p;
}

/** Describe the focused element. */
export const focused = (page) => page.evaluate(() => {
  const a = __etv.active();
  if (!a || a === document.body) return null;
  const r = a.getBoundingClientRect();
  const cs = getComputedStyle(a);
  return { tag: a.tagName, id: a.id, cls: String(a.className).slice(0, 120), text: (a.textContent || '').trim().slice(0, 60), title: a.getAttribute('title'), href: a.getAttribute('href'),
    rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
    visible: r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth,
    outline: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor, boxShadow: cs.boxShadow };
});

/** Move D-pad focus toward an element matching `sel` (CSS selector) using greedy arrow presses. Returns true if focus lands on a match. */
export async function dpadTo(page, sel, { max = 40, settle = 140 } = {}) {
  const isOn = () => page.evaluate((s) => { const a = __etv.active(); return !!a && a.matches(s); }, sel);
  const sig = () => page.evaluate(() => { const a = __etv.active(); if (!a || a === document.body) return 'body'; const r = a.getBoundingClientRect(); return a.tagName + a.id + Math.round(r.x) + ',' + Math.round(r.y) + ',' + (a.textContent || '').slice(0, 20); });
  const ALL = ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'];
  let stuck = 0, last = await sig();
  for (let i = 0; i < max; i++) {
    if (await isOn()) return true;
    let dir = await page.evaluate((s) => {
      const a = __etv.active();
      const targets = Array.from(document.querySelectorAll(s)).filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
      if (!targets.length) return null;
      const cur = a && a !== document.body ? a.getBoundingClientRect() : { x: 0, y: 0, width: 0, height: 0 };
      const cx = cur.x + cur.width / 2, cy = cur.y + cur.height / 2;
      let best = null, bd = Infinity;
      for (const t of targets) { const r = t.getBoundingClientRect(); const d = Math.hypot(r.x + r.width / 2 - cx, r.y + r.height / 2 - cy); if (d < bd) { bd = d; best = r; } }
      const dx = best.x + best.width / 2 - cx, dy = best.y + best.height / 2 - cy;
      if (Math.abs(dy) > Math.abs(dx)) return dy > 0 ? 'ArrowDown' : 'ArrowUp';
      return dx > 0 ? 'ArrowRight' : 'ArrowLeft';
    }, sel);
    if (!dir) return false;
    if (stuck > 0) dir = ALL[(ALL.indexOf(dir) + stuck) % 4]; // pressed key did nothing: a human would try another direction
    await page.keyboard.press(dir);
    await page.waitForTimeout(settle);
    const now = await sig();
    if (now === last) stuck = (stuck + 1) % 4; else { stuck = 0; last = now; }
  }
  return isOn();
}
export const hash = (page) => page.evaluate(() => location.hash);

/**
 * Builds the real D-pad graph among focusable elements matching `sel` (plus any `extra` selector, e.g. the settings
 * nav links): for each node it is focused programmatically and each arrow key is pressed once; where the focus lands is
 * the edge. Returns { nodes: [{i,label}], edges: {i:{ArrowUp:j|null...}} }.
 */
export async function dpadGraph(page, sel, { settle = 70 } = {}) {
  const nodes = await page.evaluate((sel) => {
    document.querySelectorAll('[data-t-idx]').forEach((e) => e.removeAttribute('data-t-idx'));
    let n = 0;
    return Array.from(document.querySelectorAll(sel)).filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; })
      .map((e) => { e.setAttribute('data-t-idx', String(n)); return { i: n++, label: (e.id || e.getAttribute('href') || e.getAttribute('title') || String(e.className).slice(0, 30)) + ':' + (e.textContent || '').trim().slice(0, 24) }; });
  }, sel);
  const edges = {};
  for (const nd of nodes) {
    edges[nd.i] = {};
    for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
      await page.evaluate((i) => document.querySelector(`[data-t-idx="${i}"]`).focus({ preventScroll: true }), nd.i);
      await page.keyboard.press(k);
      await page.waitForTimeout(settle);
      edges[nd.i][k] = await page.evaluate(() => { const a = __etv.active(); const v = a && a.getAttribute && a.getAttribute('data-t-idx'); return v === null || v === undefined ? (a && a !== document.body ? 'other:' + (a.id || a.tagName) : 'none') : Number(v); });
    }
  }
  return { nodes, edges };
}
export function reachable(graph, start) {
  const seen = new Set([start]); const q = [start];
  while (q.length) { const c = q.shift(); for (const t of Object.values(graph.edges[c] || {})) if (typeof t === 'number' && !seen.has(t)) { seen.add(t); q.push(t); } }
  return seen;
}
