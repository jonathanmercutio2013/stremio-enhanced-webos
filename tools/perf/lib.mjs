// Shared pieces of the performance harness (SPEC DEVIATIONS "Performance instrumentation").
// Everything talks to a page through a tiny CDP interface { send(method, params), on(event, cb), close() }, so the same
// scenario code drives local Chromium 79 (puppeteer 2.0 session) and the real TV (raw CDP over the inspector websocket).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const APP_ID = 'io.github.jonathanmercutio2013.stremioenhancedtv';
export const PERF_DIST = path.join(ROOT, 'dist-perf');
export const PERF_IPK = path.join(PERF_DIST, 'ipk', APP_ID + '_1.3.0_all.ipk');
export const FLAGS_KEY = 'etv.perf.flags';
const pptrReq = createRequire(path.join(ROOT, 'tests', 'old-engines', 'pptr79', 'package.json'));
export const requirePptr79 = (name) => pptrReq(name);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- flag variants -------------------------------------------------------------------------------------------
export const VARIANTS = {
  baseline: null, // key absent: normal behaviour
  noPlugins: { noPlugins: true },
  noThemes: { noThemes: true },
  noStartupUpdateChecks: { noStartupUpdateChecks: true },
  transpileCache: { transpileCache: true }, // needs a warm cache: the first (discarded) run fills it
  noSpatnavPoll: { noSpatnavPoll: true },
  noEarlyCore: { noEarlyCore: true }, // B3 (SPEC 10.5): read only by the perf build of early-core.js
  allOff: { noPlugins: true, noThemes: true, noStartupUpdateChecks: true, noSpatnavPoll: true },
};

// ---- stats ---------------------------------------------------------------------------------------------------
export function percentile(values, p) {
  const v = values.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const k = (v.length - 1) * p;
  const lo = Math.floor(k), hi = Math.ceil(k);
  return Math.round((v[lo] + (v[hi] - v[lo]) * (k - lo)) * 10) / 10;
}
export const median = (v) => percentile(v, 0.5);
export const p90 = (v) => percentile(v, 0.9);

// ---- CDP over a websocket (real TV) ---------------------------------------------------------------------------
export function getJson(url, timeout = 8000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout }, (res) => {
      let b = '';
      res.on('data', (d) => (b += d));
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    });
    req.on('timeout', () => { req.destroy(new Error('timeout ' + url)); });
    req.on('error', reject);
  });
}

export async function connectWs(wsUrl) {
  const WebSocket = requirePptr79('ws');
  const ws = new WebSocket(wsUrl, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 });
  await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  let id = 0;
  const pending = new Map();
  const handlers = new Map();
  ws.on('message', (m) => {
    const msg = JSON.parse(String(m));
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
    } else if (msg.method) for (const cb of handlers.get(msg.method) || []) cb(msg.params);
  });
  ws.on('close', () => { for (const { rej } of pending.values()) rej(new Error('websocket closed')); pending.clear(); });
  return {
    // a call that gets no answer in 30 s (page navigating, TV busy) rejects instead of hanging the run
    send: (method, params = {}) => new Promise((res, rej) => {
      const i = ++id;
      const t = setTimeout(() => { pending.delete(i); rej(new Error('CDP timeout: ' + method)); }, 30000);
      pending.set(i, { res: (v) => { clearTimeout(t); res(v); }, rej: (e) => { clearTimeout(t); rej(e); } });
      ws.send(JSON.stringify({ id: i, method, params }));
    }),
    on: (ev, cb) => { handlers.set(ev, [...(handlers.get(ev) || []), cb]); },
    close: () => { try { ws.close(); } catch { /* ignore */ } },
  };
}

// ---- page helpers --------------------------------------------------------------------------------------------
/** Evaluates an expression (string) in the page and returns its value. Throws on exceptions. */
export async function evalJs(cdp, expression, { awaitPromise = true } = {}) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error('page exception: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
}

export async function waitFor(cdp, expression, timeout = 60000, poll = 100) {
  const t0 = Date.now();
  for (;;) {
    let v;
    try { v = await evalJs(cdp, expression); } catch { v = null; }
    if (v) return v;
    if (Date.now() - t0 > timeout) return null;
    await sleep(poll);
  }
}

const KEYS = {
  ArrowLeft: { vk: 37 }, ArrowUp: { vk: 38 }, ArrowRight: { vk: 39 }, ArrowDown: { vk: 40 }, Enter: { vk: 13, text: '\r' }, Back: { vk: 461 },
};
/** A remote-control key press through Input.dispatchKeyEvent (down + up). */
export async function press(cdp, name) {
  const k = KEYS[name];
  if (!k) throw new Error('unknown key ' + name);
  const base = { key: name, code: name, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk };
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}

export const perfRead = (cdp) => evalJs(cdp, '(window.EnhancedTV && window.EnhancedTV.perf) ? window.EnhancedTV.perf() : null');

/** What is focused, with no text or URL content: tag and whether it sits in a poster / has a detail href. */
export const focusInfo = (cdp) => evalJs(cdp, `(function(){var a=document.activeElement;if(!a||a===document.body)return null;
  var poster=!!(a.closest&&a.closest('[class*="meta-item-container"]'));var h=a.getAttribute&&a.getAttribute('href')||'';
  return {poster:poster,detail:/#\\/detail\\//.test(h),player:/#\\/player/.test(h)};})()`);

/**
 * Board -> Details -> streams using only D-pad keys (read-only: no clicks on streams, no settings, never the player).
 * `focusPoster`: optional page-side expression that focuses a known poster (local fixture); otherwise arrows are used.
 * Returns { ok, reason }.
 */
export async function boardToDetails(cdp, { focusPoster, detailsTimeout = 30000, streamsTimeout = 45000 } = {}) {
  if (focusPoster) await evalJs(cdp, focusPoster);
  else {
    const order = ['ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowDown'];
    let f = await focusInfo(cdp);
    for (let i = 0; i < order.length && !(f && f.poster); i++) { await press(cdp, order[i]); await sleep(350); f = await focusInfo(cdp); }
  }
  const f = await focusInfo(cdp);
  if (!f || !f.poster) return { ok: false, reason: 'no poster focused' };
  if (f.player || !f.detail) return { ok: false, reason: 'focused poster does not lead to a Details route (not pressing it)' };
  await press(cdp, 'Enter');
  const det = await waitFor(cdp, `/^#\\/detail\\//.test(location.hash)`, detailsTimeout);
  if (!det) return { ok: false, reason: 'Details route did not open' };
  const st = await waitFor(cdp, `(window.EnhancedTV.perf().some(function(e){return e.name==='details:streams-rendered'}))`, streamsTimeout);
  return { ok: true, streams: !!st, reason: st ? '' : 'streams list did not render within timeout (details:ready may still be present)' };
}

/** Never leaves the TV on a stream: if a player route opened for any reason, go back. */
export const safeBack = (cdp) => evalJs(cdp, `(function(){ if (/^#\\/player/.test(location.hash)) history.back(); return location.hash.split('/')[1]||''; })()`).catch(() => '');

export async function memory(cdp) {
  const out = {};
  try {
    const m = await cdp.send('Performance.getMetrics');
    for (const x of m.metrics) if (['JSHeapUsedSize', 'JSHeapTotalSize', 'Nodes', 'LayoutCount', 'RecalcStyleCount', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'TaskDuration'].includes(x.name)) out[x.name] = x.value;
  } catch { /* ignore */ }
  try { const c = await cdp.send('Memory.getDOMCounters'); out.domNodes = c.nodes; out.jsEventListeners = c.jsEventListeners; } catch { /* ignore */ }
  try { out.perfMemoryUsedMB = await evalJs(cdp, 'window.performance.memory ? Math.round(performance.memory.usedJSHeapSize/1048576*10)/10 : null'); } catch { /* ignore */ }
  return out;
}

// ---- metrics from a perf() array --------------------------------------------------------------------------------
const at = (p, n) => p.find((e) => e.name === n)?.startTime ?? null;
const dur = (p, n) => p.find((e) => e.name === n)?.duration ?? null;
const sumDur = (p, pred) => Math.round(p.filter(pred).reduce((a, e) => a + e.duration, 0) * 10) / 10;

/** `extra.pinAcceptedAt` (page performance.now() when the PIN was accepted) is measured by the runner, so automation time is not startup. */
export function metricsOf(p, extra = {}) {
  const interactive = at(p, 'board-interactive');
  const longBefore = interactive == null ? [] : p.filter((e) => e.name === 'longtask' && e.startTime < interactive);
  const m = {
    scriptStart: at(p, 'script-start'),
    coreBoot: dur(p, 'core-boot'),
    uiInstallEarly: dur(p, 'ui-install-early'),
    coreObject: at(p, 'core-object'),
    coreReady: at(p, 'core-ready'),
    profilesShown: at(p, 'profiles-shown'),
    profileAutofocus: at(p, 'profile-autofocus'),
    pinShown: at(p, 'pin-shown'),
    earlyWorkerReady: at(p, 'early-core:worker-ready'),
    earlyModule: at(p, 'early-core:module'),
    domContentLoaded: at(p, 'nav:domContentLoaded'),
    resumeVisible: at(p, 'resume:visible'),
    resumeRefresh: at(p, 'resume:refresh'),
    boardAfterUnlock: interactive != null && typeof extra.pinAcceptedAt === 'number' ? Math.round((interactive - extra.pinAcceptedAt) * 10) / 10 : null,
    routerFirstRender: at(p, 'router-first-render'),
    boardFirstRow: at(p, 'board-first-row'),
    boardFirstPosterImage: at(p, 'board-first-poster-image'),
    boardInteractive: interactive,
    modStoreReady: dur(p, 'mod-store-ready'),
    themeApply: dur(p, 'theme-apply'),
    installSettings: dur(p, 'install-settings'),
    installPlayer: dur(p, 'install-player'),
    pluginsLoad: dur(p, 'plugins-load'),
    pluginPrepare: sumDur(p, (e) => /^plugin:.*:prepare$/.test(e.name)),
    pluginRun: sumDur(p, (e) => /^plugin:.*:run$/.test(e.name)),
    transpileSucrase: sumDur(p, (e) => e.name === 'transpile:sucrase'),
    transpileProbe: sumDur(p, (e) => e.name === 'transpile:probe'),
    updateCheckEnhanced: dur(p, 'update-check:enhanced'),
    updateCheckMods: dur(p, 'update-check:mods'),
    detailsReady: dur(p, 'details:ready'),
    detailsStreams: dur(p, 'details:streams-rendered'),
    playerLoadedData: dur(p, 'player:loadeddata'),
    playerPlaying: dur(p, 'player:playing'),
    longTasksBeforeInteractive: longBefore.length,
    longTaskMsBeforeInteractive: Math.round(longBefore.reduce((a, e) => a + e.duration, 0)),
    longTasksTotal: p.filter((e) => e.name === 'longtask').length,
    longTaskMsTotal: Math.round(p.filter((e) => e.name === 'longtask').reduce((a, e) => a + e.duration, 0)),
    longtaskSupported: !p.some((e) => e.name === 'longtask-unsupported'),
  };
  return m;
}

export const REPORT_COLUMNS = [
  ['profilesShown', 'profiles shown'], ['boardInteractive', 'Board interactive'], ['boardFirstRow', 'Board 1st row'], ['coreReady', 'core ready'], ['routerFirstRender', 'router 1st render'],
  ['detailsReady', 'Details ready'], ['detailsStreams', 'streams rendered'], ['pluginsLoad', 'plugins load'], ['themeApply', 'theme apply'],
  ['longTaskMsBeforeInteractive', 'long-task ms <interactive'], ['playerPlaying', 'player playing'],
];

export function summarize(runs) {
  const out = {};
  const keys = [...new Set(runs.flatMap((r) => Object.keys(r.metrics || {})))];
  for (const k of keys) {
    const vals = runs.map((r) => r.metrics?.[k]).filter((x) => typeof x === 'number');
    if (vals.length) out[k] = { median: median(vals), p90: p90(vals), n: vals.length };
  }
  const heap = runs.map((r) => r.memory?.JSHeapUsedSize).filter((x) => typeof x === 'number').map((x) => x / 1048576);
  if (heap.length) out.jsHeapMB = { median: median(heap), p90: p90(heap), n: heap.length };
  return out;
}

export function table(summary, columns = REPORT_COLUMNS) {
  const head = '| variant | ' + columns.map((c) => c[1]).join(' | ') + ' |';
  const sep = '|' + Array(columns.length + 1).fill('---').join('|') + '|';
  const rows = Object.entries(summary).map(([name, s]) => '| ' + name + ' | ' + columns.map(([k]) => (s[k] ? s[k].median + ' / ' + s[k].p90 : '-')).join(' | ') + ' |');
  return [head, sep, ...rows].join('\n');
}

// ---- B3 (SPEC 10.4, 10.5, 10.8): startup info, profile picker, SR-11 configured profile, state digest ----------------
/** The whitelisted platform.startupInfo() snapshot (the perf build exposes it as EnhancedTV.startupInfo). */
export const startupInfo = (cdp) => evalJs(cdp, '(window.EnhancedTV && window.EnhancedTV.startupInfo) ? window.EnhancedTV.startupInfo() : null');

/** SR-11: the configured profile, read ONLY through the opt-in ETV_SECRETS_FILE (KEY=value lines). Held in memory only: never
 *  put in argv, env, logs or results. Returns null when either value is missing. */
export function loadProfileSecrets() {
  const f = process.env.ETV_SECRETS_FILE;
  if (!f) return null;
  const env = {};
  try {
    for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m && (m[1] === 'STREMIO_PROFILE_NAME' || m[1] === 'STREMIO_PROFILE_PIN')) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { return null; }
  const name = env.STREMIO_PROFILE_NAME, pin = env.STREMIO_PROFILE_PIN;
  if (!name || !pin || !/^\d{1,12}$/.test(pin)) return null;
  return { name, pin };
}
export const NO_PROFILE_NOTE = 'skipped: no configured profile (ETV_SECRETS_FILE)';

const Q_PICKER = '[class*="user-profiles-container"]';
const Q_PIN = '[class*="code-modal"]';
export const pickerVisible = (cdp) => evalJs(cdp, `(function(){var e=document.querySelector(${JSON.stringify(Q_PICKER)});return !!(e&&e.offsetWidth>0&&e.offsetHeight>0)})()`);
/** Where focus is, in picker terms only (no text). */
export const pickerFocus = (cdp) => evalJs(cdp, `(function(){var a=document.activeElement;if(!a||a===document.body)return {focus:'none'};
  var inPin=!!(a.closest&&a.closest(${JSON.stringify(Q_PIN)}));var inPicker=!!(a.closest&&a.closest(${JSON.stringify(Q_PICKER)}));
  return {focus:inPin?'pin':inPicker?'picker':'other',input:a.tagName==='INPUT'}})()`);

// Tiles: the picker's children carrying the Profile.less root class (profile-<hash>, exactly: not profile-avatar etc.).
const TILES_JS = `(function(){var c=document.querySelector(${JSON.stringify(Q_PICKER)});if(!c)return [];
  var out=[];[].slice.call(c.querySelectorAll('[class]')).forEach(function(e){
    var cl=(e.getAttribute('class')||'').split(/\\s+/);
    if(!cl.some(function(x){return /^profile-[A-Za-z0-9_]{5}$/.test(x)}))return;
    var h=e.querySelector('[class*="header-"]'); // the name element: a labelled (admin) tile's whole text is name + label
    out.push({text:h?(h.textContent||'').trim():null,focused:e===document.activeElement||e.contains(document.activeElement),locked:cl.some(function(x){return /^locked-/.test(x)})})});
  return out})()`;
/** Tile texts and focus: read into Node memory only (never printed or stored). */
const readTiles = (cdp) => evalJs(cdp, TILES_JS);

/**
 * SR-11 flow (SPEC 10.8): find the configured profile by exact text match in Node memory, move to it with D-pad arrows only,
 * confirm the focused tile matches, press OK, and (only if a PIN digit input is focused within 2 s of pin-shown) type the PIN
 * as trusted key events. AT MOST ONE PIN attempt. Returns { status, pinAcceptedAt?, notes } with NO names, texts or PINs.
 *   status: 'skipped' | 'not-found' | 'no-pin-focus' | 'pin-rejected' | 'accepted' | 'selected' (no PIN screen opened)
 */
let attempted = false; // SR-11: at most one PIN attempt per process, enforced here and not only by the callers
export async function selectConfiguredProfile(cdp, secrets, { acceptTimeout = 15000 } = {}) {
  if (!secrets) return { status: 'skipped', notes: [NO_PROFILE_NOTE] };
  if (attempted) return { status: 'skipped', notes: ['skipped: a PIN attempt was already made in this process (SR-11)'] };
  attempted = true;
  const tiles = await readTiles(cdp);
  const idx = tiles.findIndex((t) => t.text === secrets.name);
  if (idx < 0) return { status: 'not-found', notes: ['configured profile not found'] };
  let cur = tiles.findIndex((t) => t.focused);
  if (cur < 0) return { status: 'not-found', notes: ['no tile focused: cannot navigate by D-pad (B3-3 rule 2 not met)'] };
  for (let guard = 0; cur !== idx && guard < tiles.length + 2; guard++) {
    await press(cdp, idx > cur ? 'ArrowRight' : 'ArrowLeft');
    await sleep(250);
    cur = (await readTiles(cdp)).findIndex((t) => t.focused);
  }
  const f = (await readTiles(cdp)).find((t) => t.focused);
  if (!f || f.text !== secrets.name) return { status: 'not-found', notes: ['could not focus the configured profile by D-pad'] };
  await press(cdp, 'Enter');
  const pinUp = await waitFor(cdp, `!!document.querySelector(${JSON.stringify(Q_PIN)})`, 5000, 100);
  if (!pinUp) {
    const gone = await waitFor(cdp, `!document.querySelector(${JSON.stringify(Q_PICKER)})`, acceptTimeout, 200);
    return { status: gone ? 'accepted' : 'selected', pinAcceptedAt: gone ? await evalJs(cdp, 'performance.now()') : undefined, notes: ['no PIN screen opened'] };
  }
  // digits are Stremio shortcuts while the picker holds focus: the PIN is typed only into a focused digit input (B3-3 rule 4)
  const focused = await waitFor(cdp, `(function(){var a=document.activeElement;return !!(a&&a.tagName==='INPUT'&&a.closest&&a.closest(${JSON.stringify(Q_PIN)}))})()`, 2000, 50);
  if (!focused) return { status: 'no-pin-focus', notes: ['B3-3 rule 4 failed: no PIN digit input focused within 2 s; the PIN was NOT typed'] };
  for (const d of secrets.pin) {
    const code = d.charCodeAt(0);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: d, code: 'Digit' + d, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, text: d, unmodifiedText: d });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: d, code: 'Digit' + d, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
    await sleep(120);
  }
  // accepted = the picker is gone and the Board renders within 15 s; rejected = the PIN screen or picker still there after 5 s
  const t1 = Date.now();
  for (;;) {
    const st = await evalJs(cdp, `(function(){return {picker:!!document.querySelector(${JSON.stringify(Q_PICKER)}),pin:!!document.querySelector(${JSON.stringify(Q_PIN)}),board:!!document.querySelector('[class*="meta-item-container"]')}})()`);
    if (!st.picker && !st.pin && st.board) return { status: 'accepted', pinAcceptedAt: await evalJs(cdp, 'performance.now()'), notes: [] };
    if (Date.now() - t1 > 5000 && (st.picker || st.pin)) return { status: 'pin-rejected', notes: ['PIN rejected once; stopped'] };
    if (Date.now() - t1 > acceptTimeout) return { status: 'pin-rejected', notes: ['PIN not accepted within ' + acceptTimeout / 1000 + ' s; stopped'] };
    await sleep(200);
  }
}

/**
 * Digest snapshot computed IN the page (SR-11): sha256 plus counts over the addon transport URLs (in order), library ids with
 * _mtime and synced settings (without Stremio's bookkeeping field profileLockLastActivity), all from getState('ctx').
 * Only digests and counts leave the page. `library` is null when ctx carries no library list.
 */
export const digestSnapshot = (cdp) => evalJs(cdp, `(async function(){
  var tr=window.core&&(window.core.transport||window.core);var st=await tr.getState('ctx');
  var p=(st&&st.profile)||{};
  var addons=(p.addons||[]).map(function(a){return a.transportUrl});
  var settings=Object.assign({},p.settings||{});delete settings.profileLockLastActivity;
  var lib=null;
  for(var k in st){if(k==='profile')continue;var v=st[k];var arr=Array.isArray(v)?v:(v&&Array.isArray(v.items)?v.items:null);
    if(arr&&arr.length&&arr[0]&&typeof arr[0]==='object'&&('_id' in arr[0])){lib=arr.map(function(i){return [i._id,i._mtime]});break}}
  var sorted=function(o){if(Array.isArray(o))return o.map(sorted);if(o&&typeof o==='object'){var r={};Object.keys(o).sort().forEach(function(x){r[x]=sorted(o[x])});return r}return o};
  async function dig(o){var s=JSON.stringify(sorted(o));
    if(window.crypto&&crypto.subtle){var b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));return Array.prototype.map.call(new Uint8Array(b),function(x){return ('0'+x.toString(16)).slice(-2)}).join('')}
    var h=5381;for(var i=0;i<s.length;i++)h=((h*33)^s.charCodeAt(i))>>>0;return 'djb2:'+h}
  return {addons:{n:addons.length,d:await dig(addons)},library:lib?{n:lib.length,d:await dig(lib)}:null,settings:{n:Object.keys(settings).length,d:await dig(settings)}};
})()`);

/** Field names (and counts only) that differ between two digest snapshots. */
export function digestDiff(a, b) {
  const out = [];
  for (const k of ['addons', 'library', 'settings']) {
    const x = a && a[k], y = b && b[k];
    if (JSON.stringify(x) !== JSON.stringify(y)) out.push(k + ' (' + (x ? x.n : 'n/a') + ' -> ' + (y ? y.n : 'n/a') + ')');
  }
  return out;
}
