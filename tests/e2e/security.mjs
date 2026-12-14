// Security regressions at UI level (SECURITY_REVIEW.md SEC-2/3/4/8/9) through the REAL app: hostile themes, a hostile page
// stylesheet versus the consent dialog, REPLACES notice, unverified/verified update dialogs, read-only EnhancedTV.core.
import crypto from 'node:crypto';
import { suite, assert, eq } from '../lib/t.mjs';
import { launch, waitBoard, collect, shot, ok, back, appInfo } from '../lib/browser.mjs';
import { ENGINE } from '../lib/paths.mjs';

const s = suite('security-ui');
const info = await appInfo();
const REG_URL = 'https://raw.githubusercontent.com/REVENGE977/stremio-enhanced-registry/refs/heads/main/registry.json';
const SCALE1 = `try{ if(!localStorage.getItem('enhancedtv.uiScale')) localStorage.setItem('enhancedtv.uiScale','1'); }catch(e){};`;
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const plug = ({ name, version = '1.0.0', extra = '', body = '' }) => `/**\n * @name ${name}\n * @description fixture\n * @author Tester\n * @version ${version}\n${extra}*/\n${body}\n`;
const theme = ({ name, css }) => `/**\n * @name ${name}\n * @description fixture\n * @author Tester\n * @version 1.0.0\n */\n${css}\n`;

const FIX = {
  '/good.plugin.js': () => plug({ name: 'Good Plugin', version: '2.0.0', body: 'window.__goodRan=1;' }),
  '/upd-unver.plugin.js': () => plug({ name: 'Upd Unver', version: '1.1.0', extra: ' * @updateUrl https://fixtures.example/upd-unver.plugin.js\n' }),
  '/upd-ver.plugin.js': () => plug({ name: 'Upd Ver', version: '1.1.0', extra: ' * @updateUrl https://fixtures.example/upd-ver.plugin.js\n' }),
  '/tr.plugin.js': () => plug({ name: 'Needs Transpile', body: "const o = { a: { b: 3 } }; window.__tr = (o?.a?.b ?? 0) + (o.z?.y ?? 1); class K { #p = 2; get p() { return this.#p; } } window.__trp = new K().p;" }),
  '/hostile.theme.css': () => theme({ name: 'Hostile Remote', css: '@import url("https://evil.example/live.css");\n@import "https://evil.example/live2.css";\nbody { background: url(https://evil.example/beacon.png?x=1); }\n.safe { color: red; background: url("data:image/gif;base64,R0lGODlhAQABAAAAACw="); }\n' }),
  '/sneaky.theme.css': () => theme({ name: 'Hostile Escaped', css: '@\\69mport url(https://evil.example/e1.css);\nbody{ background-image: image-set("https://evil.example/e2.png" 1x); }\n' }),
};
const seen = { evil: [], fixtures: [] };
const registry = { plugins: [{ name: 'Upd Ver', description: 'fixture', author: 'Tester', version: '1.1.0', download: 'https://fixtures.example/upd-ver.plugin.js' }], themes: [] };

const { browser, context } = await launch({ initScript: SCALE1 });
await context.route('https://fixtures.example/**', async (route) => {
  const u = new URL(route.request().url());
  seen.fixtures.push(u.pathname);
  const f = FIX[decodeURIComponent(u.pathname)];
  const cors = { 'access-control-allow-origin': '*' };
  if (!f) return route.fulfill({ status: 404, headers: cors, body: 'nope' });
  return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/plain' }, body: f() });
});
await context.route('https://evil.example/**', async (route) => { seen.evil.push(route.request().url()); return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'text/css' }, body: 'body{outline:5px solid red !important}' }); });
await context.route(REG_URL, async (route) => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify(registry) }));
const page = await context.newPage();
const col = collect(page);
await page.goto(info.url, { waitUntil: 'load' });
await waitBoard(page);
await page.waitForTimeout(1500);

const idbAll = () => page.evaluate(() => new Promise((res, rej) => { const r = indexedDB.open('enhancedtv'); r.onsuccess = () => { const db = r.result; const t = db.transaction('mods', 'readonly').objectStore('mods').getAll(); t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error); }; r.onerror = () => rej(r.error); }));
const idbPut = (rec) => page.evaluate((rec) => new Promise((res, rej) => { const r = indexedDB.open('enhancedtv'); r.onsuccess = () => { const db = r.result; const tx = db.transaction('mods', 'readwrite'); tx.objectStore('mods').put(rec); tx.oncomplete = () => res(true); tx.onerror = () => rej(tx.error); }; r.onerror = () => rej(r.error); }), rec);
// beta.25: on engine 79 the harness's request interception leaves the early worker's XHR pending after a reload, so the
// core starts through P12's 45 s timeout and the bytes fallback (no inline copy since P16). Wait for the core itself.
const reload = async () => { await page.reload({ waitUntil: 'load' }); await waitBoard(page); await page.waitForFunction(() => window.__etvEarly && typeof window.__etvEarly.coreReadyMs === 'number', null, { timeout: 70000 }); await page.waitForTimeout(2500); };
const gotoEnh = async (id) => {
  await page.evaluate((id) => { location.hash = '#/settings/enhanced/' + id; }, id);
  try { await page.waitForSelector(`#enhanced[data-show="${id}"]`, { state: 'attached', timeout: 20000 }); }
  catch (e) {
    const d = await page.evaluate(() => ({ hash: location.hash, enh: (document.getElementById('enhanced') || {}).outerHTML ? document.getElementById('enhanced').getAttribute('data-show') : null, nav: !!document.querySelector('[data-enhanced-nav]'), early: window.__etvEarly, overlay: Array.from(document.querySelectorAll('[data-etv-overlay]')).map((x) => x.id), body: document.body.innerText.slice(0, 200) })).catch((x) => String(x));
    throw new Error(e.message.slice(0, 80) + ' DIAG ' + JSON.stringify(d).slice(0, 700));
  }
  await page.waitForTimeout(1200);
};
const press = async (sel) => { const f = await page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return false; e.scrollIntoView({ block: 'center' }); e.focus(); return __etv.active() === e; }, sel); assert(f, 'cannot focus ' + sel); await ok(page); };
const focusText = () => page.evaluate(() => (__etv.active().textContent || '').trim());
const installFromUrl = async (kind, url) => {
  await gotoEnh(kind === 'theme' ? 'themes' : 'plugins');
  await press(kind === 'theme' ? '#installthemeurlBtn' : '#installpluginurlBtn');
  await page.waitForSelector(`#prompt-modal-install-${kind}-url-input`);
  await page.keyboard.press('Control+A'); await page.keyboard.type(url); await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
};
const closeOverlays = async () => { for (let i = 0; i < 6; i++) { if (!(await page.evaluate(() => !!document.querySelector('[data-etv-overlay]')))) break; await back(page); await page.waitForTimeout(250); } };

await s.check('SEC-T1a', `(${ENGINE}) hostile theme with remote @import/url(): confirm lists the BLOCKED references; after install+apply #activeTheme has no remote reference and no request goes to the remote host`, async () => {
  await installFromUrl('theme', 'https://fixtures.example/hostile.theme.css');
  await page.waitForSelector('#etv-consent-theme', { timeout: 15000 });
  const d = await page.evaluate(() => ({ warn: document.getElementById('etv-theme-remote') && document.getElementById('etv-theme-remote').textContent, btns: Array.from(document.querySelectorAll('#etv-consent-theme .etv-btn')).map((b) => b.textContent.trim()) }));
  assert(d.warn && /BLOCKED/.test(d.warn) && /evil\.example/.test(d.warn), 'no remote-reference warning: ' + JSON.stringify(d));
  eq(await focusText(), 'Cancel', 'default focus');
  await shot(page, 'SEC-theme-remote-confirm');
  await page.keyboard.press('ArrowLeft'); await ok(page);
  await page.waitForFunction(() => !!document.getElementById('hostile.theme.css'), null, { timeout: 10000 });
  await press('[id="hostile.theme.css"]'); await page.waitForTimeout(1200);
  const css = await page.evaluate(() => { const e = document.getElementById('activeTheme'); return e ? e.textContent : null; });
  assert(css !== null, '#activeTheme missing (theme not applied)');
  assert(!/evil\.example/.test(css) && !/@import/i.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), 'remote reference survived: ' + css.slice(0, 300));
  assert(/data:image\/gif/.test(css) && /\.safe/.test(css), 'harmless data: URL / rules were removed too: ' + css.slice(0, 300));
  await page.waitForTimeout(800);
  assert(seen.evil.length === 0, 'requests reached the remote host: ' + seen.evil.join(','));
  return 'warning shown, default Cancel, applied CSS clean (' + css.length + ' chars), 0 remote requests';
});

await s.check('SEC-T1b', `(${ENGINE}) a theme hiding its remote loads behind CSS escapes or image-set() is rejected: toast, nothing stored`, async () => {
  const before = (await idbAll()).length;
  await closeOverlays();
  await installFromUrl('theme', 'https://fixtures.example/sneaky.theme.css');
  await page.waitForFunction(() => /Theme rejected/.test(Array.from(document.querySelectorAll('.etv-toast, [class*="toast-item"]')).map((e) => e.textContent).join('')), null, { timeout: 10000 });
  assert(!(await page.evaluate(() => !!document.getElementById('etv-consent-theme'))), 'a consent dialog was offered for a rejected theme');
  eq((await idbAll()).length, before, 'rejected theme was stored');
  assert(seen.evil.length === 0, 'remote requests: ' + seen.evil.join(','));
  return 'rejected, store unchanged (' + before + ' records), 0 remote requests';
});

const probeDialog = () => page.evaluate(() => {
  const host = document.getElementById('etv-overlay-root');
  const cs = getComputedStyle(host);
  const root = host.shadowRoot;
  const btn = root.querySelector('#etv-consent .etv-btn');
  const b = btn.getBoundingClientRect();
  const x = Math.round(b.x + b.width / 2), y = Math.round(b.y + b.height / 2);
  const inner = root.elementFromPoint(x, y);          // topmost element inside the shadow tree at the button centre
  const outer = document.elementFromPoint(x, y);       // topmost element of the page at that point (the host if nothing covers it)
  return { display: cs.display, visibility: cs.visibility, opacity: cs.opacity, w: Math.round(b.width), h: Math.round(b.height), inview: b.x >= 0 && b.y >= 0 && b.right <= innerWidth && b.bottom <= innerHeight,
    innerIsButton: !!inner && (inner === btn || btn.contains(inner) || (inner.closest && inner.closest('.etv-btn') === btn)), innerTag: inner && inner.tagName + '.' + String(inner.className).slice(0, 30),
    outerIsHost: outer === host, outerTag: outer && outer.tagName + '#' + outer.id };
});
const addSheet = (css) => page.evaluate((css) => { const st = document.createElement('style'); st.id = 'hostile-sheet'; st.textContent = css; document.head.appendChild(st); }, css);
const dropSheet = () => page.evaluate(() => { const e = document.getElementById('hostile-sheet'); if (e) e.remove(); });

await s.check('SEC-T2a', `(${ENGINE}) a hide/move-only hostile page stylesheet cannot hide or move the consent dialog: it stays visible and its Install button is the topmost element at its own centre`, async () => {
  await closeOverlays();
  await installFromUrl('plugin', 'https://fixtures.example/good.plugin.js');
  await page.waitForSelector('#etv-consent', { timeout: 15000 });
  await addSheet('#etv-overlay-root, div[id^="etv"], body > div:last-child, [data-etv-overlay], .etv-modal, .etv-btn, .etv-overlay, .etv-backdrop, #etv-consent, dialog { display: none !important; visibility: hidden !important; opacity: 0 !important; position: static !important; width: 0 !important; height: 0 !important; transform: scale(0) translateX(-9999px) !important; clip-path: inset(100%) !important; pointer-events: none !important; z-index: -1 !important; filter: opacity(0) !important; }');
  await page.waitForTimeout(600);
  const r = await probeDialog();
  await shot(page, 'SEC-hostile-sheet-hide');
  await dropSheet();
  assert(r.display === 'block' && r.visibility === 'visible' && r.opacity === '1' && r.w > 0 && r.h > 0 && r.inview, 'dialog hidden or collapsed: ' + JSON.stringify(r));
  assert(r.innerIsButton, 'the Install button is not topmost inside the shadow tree (' + r.innerTag + '): ' + JSON.stringify(r));
  assert(r.outerIsHost, 'something on the page covers the dialog (' + r.outerTag + '): ' + JSON.stringify(r));
  return JSON.stringify(r);
});

await s.check('SEC-T2b', `(${ENGINE}) an opaque max-z-index body::after cover must NOT end up above the consent dialog (top layer)`, async () => {
  await closeOverlays();
  await installFromUrl('plugin', 'https://fixtures.example/good.plugin.js');
  await page.waitForSelector('#etv-consent', { timeout: 15000 });
  await addSheet('body::after { content: ""; position: fixed; top: 0; left: 0; right: 0; bottom: 0; z-index: 2147483647; background: #000; pointer-events: auto; }');
  await page.waitForTimeout(700);
  const r = await probeDialog();
  await shot(page, 'SEC-hostile-sheet-cover');
  await dropSheet();
  assert(r.innerIsButton, 'inside the shadow tree the button is not topmost (' + r.innerTag + '): ' + JSON.stringify(r));
  assert(r.outerIsHost, 'a page element is painted above the consent dialog (document.elementFromPoint=' + r.outerTag + '): ' + JSON.stringify(r));
  return JSON.stringify(r);
});

await s.check('SEC-T2d', `(${ENGINE}) a fixed full-screen element appended to <body> AFTER the dialog opened (page script or plugin adds an overlay) plus an opaque body::after must NOT end up above the dialog (the dialog must stay modal/top layer)`, async () => {
  await closeOverlays();
  await installFromUrl('plugin', 'https://fixtures.example/good.plugin.js');
  await page.waitForSelector('#etv-consent', { timeout: 15000 });
  await addSheet('body::after { content: ""; position: fixed; top: 0; left: 0; right: 0; bottom: 0; z-index: 2147483647; background: #000; pointer-events: auto; }');
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'hostile-cover'; d.setAttribute('style', 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483647;background:#f0f;pointer-events:auto'); document.body.appendChild(d); });
  await page.waitForTimeout(700);
  const r = await probeDialog(); r.modal = await page.evaluate(() => { const d = document.getElementById('etv-overlay-root').shadowRoot.querySelector('dialog'); if (!d) return null; try { return d.matches(':modal'); } catch (e) { return null; /* :modal unsupported (Chromium < 105): rely on elementFromPoint */ } });
  await shot(page, 'SEC-late-cover');
  await dropSheet();
  await page.evaluate(() => { const d = document.getElementById('hostile-cover'); if (d) d.remove(); });
  assert(r.modal !== false, 'the dialog lost its modal/top-layer state after a later body append (host re-parented): ' + JSON.stringify(r));
  assert(r.innerIsButton, 'inside the shadow tree the button is not topmost (' + r.innerTag + '): ' + JSON.stringify(r));
  assert(r.outerIsHost, 'a page element is painted above the consent dialog (document.elementFromPoint=' + r.outerTag + '): ' + JSON.stringify(r));
  return JSON.stringify(r);
});

await s.check('SEC-T2c', `(${ENGINE}) INFO: page SCRIPT rewriting the overlay host's style attribute (not a stylesheet; scripts already run with full page access)`, async () => {
  await page.evaluate(() => document.getElementById('etv-overlay-root').setAttribute('style', 'display:none'));
  await page.waitForTimeout(800);
  const d = await page.evaluate(() => getComputedStyle(document.getElementById('etv-overlay-root')).display);
  await closeOverlays();
  await page.evaluate(() => { const h = document.getElementById('etv-overlay-root'); if (h && h.getAttribute('style') === 'display:none') h.removeAttribute('style'); });
  s.note('SEC-T2c-info', 'script tamper of host style attribute', 'host display after setAttribute("style","display:none") and 0.8 s: ' + d + (d === 'none' ? ' (the host style is only re-asserted when <body> children change; the attribute is not observed). Out of the stylesheet threat model.' : ' (restored)'));
  return 'recorded: ' + d;
});

await s.check('SEC-T3', `(${ENGINE}) installing over an existing file shows the REPLACES block with both SHA-256 values`, async () => {
  await closeOverlays();
  const oldSrc = plug({ name: 'Good Plugin', version: '1.0.0', body: 'window.__old=1;' });
  await idbPut({ fileName: 'good.plugin.js', type: 'plugin', source: oldSrc, meta: { name: 'Good Plugin', description: 'fixture', author: 'Tester', version: '1.0.0' }, installedFrom: 'https://fixtures.example/other-origin.plugin.js', registryVersion: null, sha256: sha(oldSrc), installedAt: Date.now(), updatedAt: Date.now() });
  await reload();
  await installFromUrl('plugin', 'https://fixtures.example/good.plugin.js');
  await page.waitForSelector('#etv-consent', { timeout: 15000 });
  const t = await page.evaluate(() => { const e = document.getElementById('etv-replaces'); return e ? e.textContent : null; });
  assert(t, 'no #etv-replaces block when overwriting an installed file');
  assert(/REPLACES/.test(t) && t.includes(sha(oldSrc)) && t.includes(sha(FIX['/good.plugin.js']())), 'REPLACES block lacks one of the hashes: ' + t);
  assert(/other-origin/.test(t), 'installed origin missing');
  eq(await focusText(), 'Cancel');
  await shot(page, 'SEC-replaces');
  await ok(page); await page.waitForTimeout(500); // Cancel: nothing replaced
  eq((await idbAll()).find((m) => m.fileName === 'good.plugin.js').sha256, sha(oldSrc), 'Cancel replaced the file');
  return 'REPLACES shown with old ' + sha(oldSrc).slice(0, 12) + ' and new ' + sha(FIX['/good.plugin.js']()).slice(0, 12) + '; Cancel keeps old';
});

const seedUpd = async (file, name) => {
  const old = plug({ name, version: '1.0.0', extra: ` * @updateUrl https://fixtures.example/${file}\n` });
  await idbPut({ fileName: file, type: 'plugin', source: old, meta: { name, description: 'fixture', author: 'Tester', version: '1.0.0', updateUrl: 'https://fixtures.example/' + file }, installedFrom: 'https://fixtures.example/' + file, registryVersion: null, sha256: sha(old), installedAt: Date.now(), updatedAt: Date.now() });
  return old;
};
await s.check('SEC-T4a', `(${ENGINE}) update with verified:false (updateUrl not in the registry) shows the not-confirmed-safe warning, default No`, async () => {
  await closeOverlays();
  await seedUpd('upd-unver.plugin.js', 'Upd Unver');
  await reload();
  await gotoEnh('plugins');
  await press('#checkpluginupdatesBtn');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('upd-unver.plugin.js-update')).display !== 'none', null, { timeout: 15000 });
  await press('[id="upd-unver.plugin.js-update"]');
  await page.waitForSelector('#etv-update-confirm', { timeout: 10000 });
  const d = await page.evaluate(() => ({ text: document.getElementById('etv-update-confirm').textContent, btns: Array.from(document.querySelectorAll('#etv-update-confirm .etv-btn')).map((b) => b.textContent.trim()) }));
  assert(d.text.includes("has not been confirmed safe"), 'warning missing: ' + d.text);
  eq(d.btns, ['Yes', 'No', 'View Source Code']);
  eq(await focusText(), 'No');
  await back(page); await page.waitForTimeout(300);
  return 'warning shown; buttons ' + d.btns.join('/') + '; default No';
});

await s.check('SEC-T4b', `(${ENGINE}) update whose bytes come from the registry download URL (verified:true): plain confirm, no warning, default Cancel`, async () => {
  await closeOverlays();
  await seedUpd('upd-ver.plugin.js', 'Upd Ver');
  await reload();
  await gotoEnh('plugins');
  await press('#checkpluginupdatesBtn');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('upd-ver.plugin.js-update')).display !== 'none', null, { timeout: 15000 });
  await press('[id="upd-ver.plugin.js-update"]');
  await page.waitForSelector('#etv-update-confirm', { timeout: 10000 });
  const d = await page.evaluate(() => ({ text: document.getElementById('etv-update-confirm').textContent, btns: Array.from(document.querySelectorAll('#etv-update-confirm .etv-btn')).map((b) => b.textContent.trim()) }));
  assert(!/not been confirmed safe/.test(d.text), 'verified update still shows the warning: ' + d.text);
  eq(d.btns, ['Update', 'Cancel', 'View Source Code']);
  eq(await focusText(), 'Cancel', 'default focus');
  await back(page); await page.waitForTimeout(300);
  return 'no warning; buttons ' + d.btns.join('/') + '; default Cancel';
});

await s.check('SEC-T5', `(${ENGINE}) page script cannot install, update or write prefs through window.EnhancedTV.core (frozen read-only facade)`, async () => {
  await closeOverlays();
  const before = (await idbAll()).map((m) => m.fileName + ':' + m.sha256).sort().join('|');
  const r = await page.evaluate(async () => {
    const c = window.EnhancedTV.core;
    const names = ['download', 'install', 'applyUpdate', 'grantConsent', 'uninstall', 'setPluginEnabled', 'setCurrentTheme', 'checkUpdate'];
    const out = { frozen: Object.isFrozen(c) && Object.isFrozen(c.mods) && Object.isFrozen(c.prefs), mods: {}, top: {}, set: typeof c.prefs.set, net: typeof c.net, updater: typeof c.updater, keys: Object.keys(c) };
    for (const n of names) out.mods[n] = typeof c.mods[n];
    for (const n of ['install', 'download']) { try { c.mods[n] = () => 'pwned'; } catch (e) { /* strict-mode throw is fine */ } out.top[n] = typeof c.mods[n]; }
    try { c.prefs.set = () => 1; } catch (e) { /* ignore */ }
    out.setAfter = typeof c.prefs.set;
    out.tried = null;
    try { out.tried = String(await (c.mods.install || c.mods.download || (() => 'no such function'))('https://fixtures.example/good.plugin.js', 'plugin')); } catch (e) { out.tried = 'threw ' + (e && e.message); }
    try { localStorage.setItem('probe-prefs', '1'); } catch (e) { /* ignore */ }
    return out;
  });
  assert(r.frozen, 'facade not frozen: ' + JSON.stringify(r));
  for (const n of Object.keys(r.mods)) assert(r.mods[n] === 'undefined' || n === 'checkUpdate' && r.mods[n] === 'undefined', 'mods.' + n + ' exposed as ' + r.mods[n]);
  assert(r.set === 'undefined' && r.setAfter === 'undefined' && r.net === 'undefined' && r.updater === 'undefined', 'prefs.set/net/updater exposed: ' + JSON.stringify(r));
  assert(r.top.install === 'undefined' && r.top.download === 'undefined', 'page script could add install/download: ' + JSON.stringify(r.top));
  await page.waitForTimeout(500);
  eq((await idbAll()).map((m) => m.fileName + ':' + m.sha256).sort().join('|'), before, 'the mod store changed');
  assert(!(await page.evaluate(() => !!document.querySelector('[data-etv-overlay]'))), 'a dialog was triggered');
  return 'facade keys ' + r.keys.join(',') + '; no write functions; store unchanged';
});

await s.check('SEC-T6', `(${ENGINE}) updateUrl is fetched only by "Check for updates" or the opt-in startup pass (~12 s), never at page load`, async () => {
  await closeOverlays();
  const startUrl = (f) => seen.fixtures.filter((x) => x === '/' + f).length;
  await page.evaluate(() => localStorage.setItem('checkForUpdatesOnStartup', 'false'));
  const n0 = startUrl('upd-unver.plugin.js');
  await reload(); await page.waitForTimeout(15000);
  eq(startUrl('upd-unver.plugin.js'), n0, 'updateUrl fetched at startup although the setting is off');
  await page.evaluate(() => localStorage.setItem('checkForUpdatesOnStartup', 'true'));
  await page.reload({ waitUntil: 'load' }); await waitBoard(page);
  await page.waitForTimeout(3000);
  const early = startUrl('upd-unver.plugin.js');
  eq(early, n0, 'updateUrl fetched within 3 s of page load');
  await page.waitForTimeout(16000);
  assert(startUrl('upd-unver.plugin.js') > n0, 'opt-in startup check never fetched the updateUrl');
  return `off: 0 fetches in 15 s; on: 0 in first 3 s, ${startUrl('upd-unver.plugin.js') - n0} after ~19 s`;
});

await s.check('TR-1', `(${ENGINE}) plugin using ?. / ?? / #private: consent and stored source are the ORIGINAL; on a legacy engine the viewer offers "Show transpiled for this TV" (no ?. in it) and the plugin runs`, async () => {
  await closeOverlays();
  const src = FIX['/tr.plugin.js']();
  await installFromUrl('plugin', 'https://fixtures.example/tr.plugin.js');
  await page.waitForSelector('#etv-consent', { timeout: 15000 });
  const kv = await page.evaluate(() => Object.fromEntries(Array.from(document.querySelectorAll('#etv-consent .etv-kv-k')).map((k) => [k.textContent, k.nextElementSibling.textContent])));
  eq(kv['SHA-256'], sha(src), 'consent hash is not the hash of the original download');
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(150);
  eq(await focusText(), 'View Source'); await ok(page);
  await page.waitForSelector('#etv-source-viewer');
  const v1 = await page.evaluate(() => ({ text: document.querySelector('#etv-source-viewer .etv-source').textContent, btn: !!document.getElementById('etv-source-transpiled') }));
  eq(v1.text, src, 'viewer must first show the original source');
  const legacy = ENGINE === '79';
  let alt = null;
  if (legacy) {
    assert(v1.btn, 'no "Show transpiled for this TV" button on a legacy engine');
    await page.evaluate(() => document.getElementById('etv-source-transpiled').focus());
    await ok(page); await page.waitForTimeout(300);
    alt = await page.evaluate(() => document.querySelector('#etv-source-viewer .etv-source').textContent);
    assert(alt !== src && !/\?\.|\?\?|#p/.test(alt.replace(/\/\*[\s\S]*?\*\//g, '')), 'transpiled text still has modern syntax or equals the original: ' + alt.slice(0, 300));
    await ok(page); await page.waitForTimeout(300);
    eq(await page.evaluate(() => document.querySelector('#etv-source-viewer .etv-source').textContent), src, 'Show original did not restore the original');
  } else {
    assert(!v1.btn, 'transpile button shown although this engine runs the source as-is');
  }
  await back(page); await page.waitForTimeout(300);
  await page.waitForSelector('#etv-consent');
  eq(await focusText(), 'Cancel', 'after the viewer closes focus returns to Cancel');
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(150);
  eq(await focusText(), 'Install'); await ok(page); await page.waitForTimeout(800);
  const rec = (await idbAll()).find((m) => m.fileName === 'tr.plugin.js');
  assert(rec && rec.source === src && rec.sha256 === sha(src), 'stored record differs from the original download');
  await gotoEnh('plugins');
  await press('.toggle-container-lZfHP.plugin[name="tr.plugin.js"]'); await page.waitForTimeout(500);
  await reload();
  const run = await page.evaluate(() => ({ tr: window.__tr, trp: window.__trp }));
  assert(run.tr === 4 && run.trp === 2, 'plugin did not run correctly: ' + JSON.stringify(run));
  return `viewer original first; ${legacy ? 'transpiled view offered (' + alt.length + ' chars), original restorable' : 'no button (not needed)'}; stored == original (sha ${sha(src).slice(0, 12)}); runs: ${JSON.stringify(run)}`;
});

await s.check('SEC-Tnoerrors', `(${ENGINE}) no uncaught page errors during the security checks`, () => {
  const errs = col.errors.filter((e) => !/SlashToSearch/.test(e));
  assert(errs.length === 0, errs.join(' | '));
  return '0 errors';
});
await browser.close();
s.finish();
