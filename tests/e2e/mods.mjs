// Mods through the REAL UI (marketplace, install consent, enable/disable, uninstall, persistence): AC-M1..M7,
// plus security rendering (SPEC 6.3) and plugin runtime. Focus is placed with element.focus() and activated with
// the Enter key (OK); D-pad reachability is covered in nav.mjs.
import crypto from 'node:crypto';
import { suite, assert, eq } from '../lib/t.mjs';
import { launch, waitBoard, collect, shot, dpad, ok, back, hash, remote } from '../lib/browser.mjs';
import { saveNet } from '../lib/net.mjs';
import { appInfo } from '../lib/browser.mjs';

const S0 = suite('mods');
let activePage = null;
const s = { finish: () => S0.finish(), check: (id, title, fn) => S0.check(id, title, async () => { if (activePage) { for (let i = 0; i < 6; i++) { const open = await activePage.evaluate(() => !!document.querySelector('#etv-overlay-root [data-etv-overlay]')).catch(() => false); if (!open) break; await remote(activePage, 'BACK'); await activePage.waitForTimeout(250); } } return fn(); }) };
const REG_URL = 'https://raw.githubusercontent.com/REVENGE977/stremio-enhanced-registry/refs/heads/main/registry.json';
const SCALE1 = `try{ if(!localStorage.getItem('enhancedtv.uiScale')) localStorage.setItem('enhancedtv.uiScale','1'); }catch(e){}; window.__opened=[]; window.open=function(u){window.__opened.push(String(u)); return null;};`;
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const info = await appInfo();

// ---- fixtures served through Playwright routing (https://fixtures.example/*), CORS-open like raw.githubusercontent --
const mkPlugin = ({ name, version = '1.0.0', author = 'Tester', description = 'fixture', extra = '', body = '' }) =>
  `/**\n * @name ${name}\n * @description ${description}\n * @author ${author}\n * @version ${version}\n${extra}*/\n${body}\n`;
const FIX = {
  '/probe.plugin.js': () => mkPlugin({ name: 'Probe Plugin', body: `window.__probe = { ranAt: Date.now(), logger: typeof StremioEnhancedAPI.logger.info, getSetting: typeof StremioEnhancedAPI.getSetting, player: typeof StremioEnhancedAPI.player.on, mpv: typeof StremioEnhancedAPI.mpv, globalApi: typeof window.StremioEnhancedAPI, keys: Object.keys(StremioEnhancedAPI).length }; StremioEnhancedAPI.logger.info('probe loaded');` }),
  '/crash.plugin.js': () => mkPlugin({ name: 'Crash Plugin', body: `window.__crashRan = 1; throw new Error('plugin boom');` }),
  '/good.plugin.js': () => mkPlugin({ name: 'Good Plugin', body: `window.__goodRan = 1;` }),
  '/settings-fixture.plugin.js': () => mkPlugin({ name: 'Settings Fixture', body: `
    window.__settingsEvents = [];
    StremioEnhancedAPI.registerSettings([
      { key: 'nick', type: 'input', label: 'Nickname', description: 'a text', defaultValue: 'anon' },
      { key: 'flag', type: 'toggle', label: 'Flag', description: 'a toggle', defaultValue: false },
      { key: 'mode', type: 'select', label: 'Mode', description: 'a select', defaultValue: 'b', options: [{ label: 'Alpha', value: 'a' }, { label: 'Beta', value: 'b' }, { label: 'Gamma', value: 'c' }] }
    ]).then(() => { window.__registered = true; });
    StremioEnhancedAPI.onSettingsSaved((all) => { window.__settingsEvents.push(JSON.parse(JSON.stringify(all))); });
    StremioEnhancedAPI.registerSettings({ not: 'an array' }).then(() => { window.__invalidAccepted = true; }, (e) => { window.__invalidRejected = String(e && e.message || e); });
    StremioEnhancedAPI.registerSettings([{ key: 'k', type: 'slider', label: 'x' }]).then(() => { window.__badTypeAccepted = true; }, (e) => { window.__badTypeRejected = String(e && e.message || e); });
  ` }),
  '/upd-test.plugin.js': () => mkPlugin({ name: 'Upd Test', version: '1.1.0', body: `window.__updRan='1.1.0';`, extra: ` * @updateUrl https://fixtures.example/upd-test.plugin.js\n` }),
  '/xss.plugin.js': () => mkPlugin({ name: '<img src=x onerror="window.__xss=1">', author: '<svg onload="window.__xss=2">', description: '<script>window.__xss=3</script><b>bold</b>', version: '1.0.0<i>' }),
  '/theme-req.theme.css': () => `/**\n * @name Req Theme\n * @description needs a plugin\n * @author Tester\n * @version 1.0.0\n * @requirements ["needed.plugin.js"]\n*/\nbody { outline: 0 }\n`,
  '/needed.plugin.js': () => mkPlugin({ name: 'Needed', body: '' }),
  '/nometa.plugin.js': () => 'console.log("no metadata here");\n',
  '/bad name.plugin.js': () => mkPlugin({ name: 'x' }),
  '/wrong.txt': () => mkPlugin({ name: 'wrongext' }),
  '/huge.plugin.js': () => mkPlugin({ name: 'Huge', body: '//' + 'a'.repeat(2 * 1024 * 1024 + 100) }),
};
function fixtureRoute(hits) {
  return async (route) => {
    const u = new URL(route.request().url());
    hits.push(u.pathname);
    const f = FIX[decodeURIComponent(u.pathname)];
    const cors = { 'access-control-allow-origin': '*' };
    if (!f) return route.fulfill({ status: 404, headers: cors, body: 'nope' });
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/plain' }, body: f() });
  };
}

async function newSession({ registry, withFixtures = true } = {}) {
  const hits = [];
  const { browser, context } = await launch({ initScript: SCALE1 });
  if (withFixtures) await context.route('https://fixtures.example/**', fixtureRoute(hits));
  if (registry) await context.route(REG_URL, registry);
  const page = await context.newPage();
  const col = collect(page);
  await page.goto(info.url, { waitUntil: 'load' });
  await waitBoard(page);
  await page.waitForTimeout(1500);
  return { browser, context, page, col, hits };
}
const idbAll = (page, store = 'mods') => page.evaluate((store) => new Promise((res, rej) => { const r = indexedDB.open('enhancedtv'); r.onsuccess = () => { const db = r.result; const t = db.transaction(store, 'readonly').objectStore(store).getAll(); t.onsuccess = () => { db.close(); res(t.result); }; t.onerror = () => rej(t.error); }; r.onerror = () => rej(r.error); }), store);
const idbPut = (page, store, rec) => page.evaluate(({ store, rec }) => new Promise((res, rej) => { const r = indexedDB.open('enhancedtv'); r.onsuccess = () => { const db = r.result; const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(rec); tx.oncomplete = () => { db.close(); res(true); }; tx.onerror = () => rej(tx.error); }; r.onerror = () => rej(r.error); }), { store, rec });
const ls = (page, k) => page.evaluate((k) => localStorage.getItem(k), k);
async function reload(page) { await page.reload({ waitUntil: 'load' }); await waitBoard(page); await page.waitForTimeout(2500); }
async function gotoEnh(page, id, wait = 1200) {
  await page.evaluate((id) => { location.hash = '#/settings/enhanced/' + id; }, id);
  await page.waitForSelector(`#enhanced[data-show="${id}"]`, { state: 'attached', timeout: 20000 });
  await page.waitForTimeout(wait);
}
async function press(page, sel) { // focus an element, then OK
  const found = await page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return false; e.scrollIntoView({ block: 'center' }); e.focus(); return __etv.active() === e; }, sel);
  assert(found, 'cannot focus ' + sel);
  await ok(page);
}
async function marketReady(page) {
  await gotoEnh(page, 'marketplace', 500);
  await page.waitForFunction(() => document.querySelectorAll('#mods-list .marketplace-item-card').length > 0 || /Failed|No plugins/.test(document.getElementById('mods-list')?.textContent || ''), null, { timeout: 30000 });
}
const toastText = (page) => page.evaluate(() => Array.from(document.querySelectorAll('.etv-toast, [class*="toast-item-container"]')).map((e) => e.textContent).join(' || '));
const overlayId = (page) => page.evaluate(() => { const e = document.querySelector('#etv-overlay-root [data-etv-overlay]'); return e ? e.getAttribute('data-etv-overlay') : null; });
const focusText = (page) => page.evaluate(() => (__etv.active().textContent || '').trim());

// ------------------------------------------------------------------------------------------------------------
const S = await newSession();
const { page, col, hits } = S;
activePage = page;
const registry = await (await fetch(REG_URL)).json();

await s.check('AC-M1', 'Marketplace loads every plugin and the 3 themes from the registry (names equal the live registry)', async () => {
  await marketReady(page);
  const r = await page.evaluate(() => Array.from(document.querySelectorAll('#mods-list .marketplace-item-card')).map((c) => ({ name: c.getAttribute('name').replace(/-box$/, ''), type: c.querySelector('span[style*="uppercase"]')?.textContent, btn: c.querySelector('.modActionBtn')?.textContent, hasPreviewImg: !!c.querySelector('img'), repo: !!c.querySelector('.marketplace-repo-btn') })));
  const plugins = r.filter((x) => x.type === 'Plugin'), themes = r.filter((x) => x.type === 'Theme');
  assert(plugins.length >= 33 && themes.length === 3, `plugins ${plugins.length} themes ${themes.length}`);
  eq(plugins.map((p) => p.name).sort(), registry.plugins.map((p) => p.name).sort());
  eq(themes.map((p) => p.name).sort(), registry.themes.map((p) => p.name).sort());
  assert(r.every((x) => x.btn === 'Install'), 'some card not showing Install');
  const withPrev = registry.plugins.concat(registry.themes).filter((e) => e.preview).length;
  eq(r.filter((x) => x.hasPreviewImg).length, withPrev, 'preview images count');
  await shot(page, 'M1-marketplace');
  return `${plugins.length} plugins + 3 themes; ${withPrev} with preview`;
});
await s.check('AC-M1b', 'Marketplace "Open repository" (beta.2 sandbox): shows the in-app external notice with the repository URL; never window.open, never a confirm; Back closes it', async () => {
  await page.evaluate(() => { window.__opened.length = 0; });
  await press(page, '#mods-list .marketplace-repo-btn');
  await page.waitForFunction(() => !!document.getElementById('etv-notice-ok'), null, { timeout: 4000 });
  eq(await overlayId(page), 'external-notice');
  assert(!(await page.evaluate(() => !!document.getElementById('etv-external-link'))), 'the old "Open in the browser" confirm appeared');
  const txt = await page.evaluate(() => (document.getElementById('etv-notice-url') || {}).textContent || '');
  assert(/github.com/.test(txt), 'url not shown: ' + txt);
  await back(page); await page.waitForTimeout(300);
  assert(!(await page.evaluate(() => !!document.getElementById('etv-notice-ok'))), 'Back did not close the notice');
  await press(page, '#mods-list .marketplace-repo-btn');
  await page.waitForFunction(() => !!document.getElementById('etv-notice-ok'), null, { timeout: 4000 });
  await ok(page); await page.waitForTimeout(400); // OK closes the notice
  assert(!(await page.evaluate(() => !!document.getElementById('etv-notice-ok'))), 'OK did not close the notice');
  const op = await page.evaluate(() => window.__opened.slice());
  eq(op.length, 0, 'window.open must never be called: ' + JSON.stringify(op));
  return 'notice shown for ' + txt.slice(0, 60) + '; window.open calls 0';
});

// ---- AC-M2: theme ---------------------------------------------------------------------------------------------
const AMOLED = registry.themes.find((t) => t.name === 'Amoled Dark');
const amoledText = await (await fetch(AMOLED.download)).text();
await s.check('AC-M2a', 'Install theme "Amoled Dark" from the Marketplace: lighter confirm (name, URL, SHA-256) -> installed, sha256 stored', async () => {
  await marketReady(page);
  await press(page, `#mods-list .modActionBtn[data-link="${AMOLED.download}"]`);
  await page.waitForSelector('#etv-consent-theme', { timeout: 20000 });
  const body = await page.evaluate(() => document.getElementById('etv-consent-theme').textContent);
  const themeName = (amoledText.match(/@name[ 	]+(.+)/) || [])[1].trim();
  for (const k of [themeName, AMOLED.download, sha(amoledText)]) assert(body.includes(k), 'confirm lacks ' + k + ' :: ' + body.slice(0, 400));
  eq(await focusText(page), 'Cancel', 'default focus is Cancel (SEC-2/SEC-4 hardening: theme confirm no longer defaults to Install)');
  await shot(page, 'M2-theme-confirm');
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(150);
  eq(await focusText(page), 'Install');
  await ok(page);
  await page.waitForFunction(() => document.querySelector('#mods-list .modActionBtn[data-link$="amoled.theme.css"] .label-OnWh2')?.textContent === 'Uninstall', null, { timeout: 15000 });
  const rec = (await idbAll(page)).find((m) => m.fileName === 'amoled.theme.css');
  assert(rec && rec.type === 'theme' && rec.sha256 === sha(amoledText) && rec.source === amoledText, 'IDB record: ' + JSON.stringify(rec && { ...rec, source: rec.source.length }));
  eq(await ls(page, 'currentTheme'), 'Default', 'install must not apply the theme');
  return `stored ${rec.fileName} sha256 ${rec.sha256.slice(0, 16)}...`;
});
await s.check('AC-M2b', 'Apply -> #activeTheme contains its CSS and is last in <head>; reload -> still applied', async () => {
  await gotoEnh(page, 'themes');
  await press(page, '[id="amoled.theme.css"]');
  await page.waitForTimeout(400);
  const a = await page.evaluate(() => { const e = document.getElementById('activeTheme'); return e && { css: e.textContent, last: document.head.lastElementChild === e, cur: localStorage.getItem('currentTheme') }; });
  assert(a && a.css === amoledText && a.last && a.cur === 'amoled.theme.css', 'applied state: ' + JSON.stringify(a && { ...a, css: a.css.length }));
  await reload(page);
  const b = await page.evaluate(() => { const e = document.getElementById('activeTheme'); return e && { css: e.textContent, last: document.head.lastElementChild === e }; });
  assert(b && b.css === amoledText && b.last, 'not applied after reload');
  await gotoEnh(page, 'themes');
  const lbl = await page.evaluate(() => document.getElementById('amoled.theme.css')?.textContent.trim());
  eq(lbl, 'Applied');
  await shot(page, 'M2-theme-applied');
  return 'applied, persisted after reload, button shows Applied';
});
await s.check('AC-M2c', 'Uninstall from the Marketplace -> theme removed, currentTheme back to Default, #activeTheme gone', async () => {
  await marketReady(page);
  await press(page, `#mods-list .modActionBtn[data-link="${AMOLED.download}"]`);
  await page.waitForFunction(() => document.querySelector('#mods-list .modActionBtn[data-link$="amoled.theme.css"] .label-OnWh2')?.textContent === 'Install', null, { timeout: 10000 });
  eq(await ls(page, 'currentTheme'), 'Default');
  assert(!(await page.evaluate(() => !!document.getElementById('activeTheme'))), '#activeTheme still present');
  assert(!(await idbAll(page)).some((m) => m.fileName === 'amoled.theme.css'), 'record still in IDB');
  await reload(page);
  assert(!(await page.evaluate(() => !!document.getElementById('activeTheme'))), '#activeTheme after reload');
  return 'ok';
});

// ---- AC-M3: plugin Slash to Search ---------------------------------------------------------------------------
const slashPluginErrors = [];
const SLASH = registry.plugins.find((t) => t.name === 'Slash to Search');
const slashText = await (await fetch(SLASH.download)).text();
const slashFile = SLASH.download.split('/').pop();
await s.check('AC-M3a', 'Install "Slash to Search": consent has all SPEC 6.1 fields + exact sentence, default focus Cancel; View Source works; Install stores', async () => {
  await marketReady(page);
  await press(page, `#mods-list .modActionBtn[data-link="${SLASH.download}"]`);
  await page.waitForSelector('#etv-consent', { timeout: 20000 });
  const d = await page.evaluate(() => ({ sentence: document.getElementById('etv-consent-sentence')?.textContent, kv: Object.fromEntries(Array.from(document.querySelectorAll('#etv-consent .etv-kv-k')).map((k) => [k.textContent, k.nextElementSibling.textContent])), buttons: Array.from(document.querySelectorAll('#etv-consent .etv-btn')).map((b) => b.textContent.trim()), notReg: !!document.getElementById('etv-not-in-registry'), title: document.querySelector('#etv-consent .etv-modal-title').textContent }));
  eq(d.sentence, 'Plugins run with full access to Stremio Enhanced TV, including your Stremio account session. Only install code you trust.');
  eq(d.buttons, ['Install', 'View Source', 'Cancel']);
  eq(d.kv.Name, (slashText.match(/@name[ 	]+(.+)/) || [])[1].trim()); eq(d.kv.Author, SLASH.author); eq(d.kv.Version, '1.0.1');
  eq(d.kv['Source URL'], SLASH.download); eq(d.kv['SHA-256'], sha(slashText));
  assert(/KiB|bytes|B$/.test(d.kv.Size), 'size ' + d.kv.Size);
  assert(/In registry/.test(d.kv.Registry) && !d.notReg, 'registry badge: ' + d.kv.Registry);
  eq(await focusText(page), 'Cancel', 'default focus must be Cancel');
  await shot(page, 'M3-consent');
  // View Source
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(150);
  eq(await focusText(page), 'View Source');
  await ok(page);
  await page.waitForSelector('#etv-source-viewer');
  const src = await page.evaluate(() => document.querySelector('#etv-source-viewer .etv-source').textContent);
  eq(src, slashText, 'source viewer shows different code than the hashed download');
  await back(page); await page.waitForTimeout(300);
  assert(await page.evaluate(() => !!document.getElementById('etv-consent')), 'consent did not return after closing the source');
  eq(await focusText(page), 'Cancel', 'after source viewer focus should be Cancel (default) again');
  // Cancel first: nothing stored
  await ok(page); await page.waitForTimeout(400);
  assert(!(await idbAll(page)).some((m) => m.fileName === slashFile), 'Cancel stored the plugin');
  // Now install
  await press(page, `#mods-list .modActionBtn[data-link="${SLASH.download}"]`);
  await page.waitForSelector('#etv-consent');
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(150);
  eq(await focusText(page), 'Install');
  await ok(page);
  await page.waitForFunction((f) => document.querySelector(`#mods-list .modActionBtn[data-link$="${f}"] .label-OnWh2`)?.textContent === 'Uninstall', slashFile, { timeout: 15000 });
  const rec = (await idbAll(page)).find((m) => m.fileName === slashFile);
  assert(rec && rec.sha256 === sha(slashText) && rec.installedFrom === SLASH.download, 'record: ' + JSON.stringify(rec && { ...rec, source: 0 }));
  return `stored ${slashFile}; consent fields ok; sha ${rec.sha256.slice(0, 12)}`;
});
await s.check('AC-M3b', 'Enable on Plugins page -> <script id=file> exists, enabledPlugins updated; reload -> still enabled and loaded', async () => {
  await gotoEnh(page, 'plugins');
  const sel = `.toggle-container-lZfHP.plugin[name="${slashFile}"]`;
  await press(page, sel);
  await page.waitForTimeout(300);
  const a = await page.evaluate((f) => ({ script: !!document.getElementById(f), en: JSON.parse(localStorage.getItem('enabledPlugins')), checked: document.querySelector(`.toggle-container-lZfHP.plugin[name="${f}"]`).classList.contains('checked') }), slashFile);
  assert(a.script && a.en.includes(slashFile) && a.checked, JSON.stringify(a));
  await reload(page);
  const b = await page.evaluate((f) => ({ script: !!document.getElementById(f), en: JSON.parse(localStorage.getItem('enabledPlugins')) }), slashFile);
  assert(b.script && b.en.includes(slashFile), 'after reload ' + JSON.stringify(b));
  // plugin actually works: "/" focuses search
  await page.evaluate(() => { location.hash = '#/'; });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { __etv.active() && __etv.active().blur(); });
  await page.keyboard.press('Slash'); await page.waitForTimeout(400);
  const f = await page.evaluate(() => ({ tag: __etv.active().tagName, ph: __etv.active().placeholder }));
  // The registry's SlashToSearch 1.0.1 targets stale Stremio class names (search-input-IQ0ZW) that do not exist in stremio-web 6.1.3,
  // so we assert only that the plugin code RUNS (its keyup listener logs), not that focus moves. Reported as an INFO note.
  assert(col.console.some((c) => /SLASHTOSEARCH \] slash pressed/.test(c.text)), 'plugin keyup listener did not run');
  col.errors = col.errors.filter((e) => { if (/SlashToSearch\.plugin\.js/.test(e)) { slashPluginErrors.push(String(e).slice(0, 120)); return false; } return true; });
  return 'enabled + persisted; plugin listener ran; focus after "/": ' + JSON.stringify(f) + ' (registry plugin uses stale selectors: ' + slashPluginErrors.join('|').slice(0, 120) + ')';
});
await s.check('AC-M3-card-layout', 'installed plugin card on the Plugins page is readable: name/description are not squeezed into a one-word-wide column', async () => {
  await gotoEnh(page, 'plugins');
  await page.waitForTimeout(500);
  const m = await page.evaluate((f) => { const box = document.querySelector(`[name="${f}-box"]`); const card = box && box.firstElementChild; const d = box && box.querySelector('.description-container-v7Jhe'); const n = box && box.querySelector('.name-container-qIAg8'); const r = (e) => { const b = e && e.getBoundingClientRect(); return b && [Math.round(b.width), Math.round(b.height)]; }; return { box: r(box), card: r(card), info: r(box && box.querySelector('.info-container-AdMB6')), name: r(n), desc: r(d) }; }, slashFile);
  await shot(page, 'M3-plugin-card');
  assert(m.desc && m.desc[0] >= 200 && m.desc[1] < 400, 'plugin card is squeezed (description ' + JSON.stringify(m.desc) + ', name ' + JSON.stringify(m.name) + ', card ' + JSON.stringify(m.card) + '): text wraps one word per line');
  return JSON.stringify(m);
});
await s.check('AC-M3c', 'Disable shows the reload notice with a focusable Reload now button; script removed; after reload not loaded', async () => {
  await gotoEnh(page, 'plugins');
  await press(page, `.toggle-container-lZfHP.plugin[name="${slashFile}"]`);
  await page.waitForTimeout(300);
  const a = await page.evaluate((f) => ({ warn: document.getElementById('plugin-reload-warning')?.textContent, script: !!document.getElementById(f), en: JSON.parse(localStorage.getItem('enabledPlugins')), btnTab: document.getElementById('plugin-reload-btn')?.tabIndex }), slashFile);
  assert(/Reload is required to disable plugins/.test(a.warn) && !a.script && !a.en.includes(slashFile) && a.btnTab === 0, JSON.stringify(a));
  await shot(page, 'M3-reload-notice');
  await reload(page);
  assert(!(await page.evaluate((f) => !!document.getElementById(f), slashFile)), 'still loaded after reload');
  return 'ok: ' + a.warn.trim();
});
await s.check('AC-M3d', 'Remove (Plugins page) asks for confirmation (default Cancel), then deletes the mod and its enabled entry', async () => {
  await gotoEnh(page, 'plugins');
  await press(page, `[id="${slashFile}-remove"]`);
  await page.waitForSelector('#etv-remove-mod');
  eq(await focusText(page), 'Cancel');
  await back(page); await page.waitForTimeout(200);
  assert((await idbAll(page)).some((m) => m.fileName === slashFile), 'Cancel removed the mod');
  await press(page, `[id="${slashFile}-remove"]`);
  await page.waitForSelector('#etv-remove-mod');
  await page.keyboard.press('ArrowLeft'); eq(await focusText(page), 'Remove'); await ok(page);
  await page.waitForTimeout(600);
  assert(!(await idbAll(page)).some((m) => m.fileName === slashFile), 'still in IDB');
  assert(!JSON.parse(await ls(page, 'enabledPlugins')).includes(slashFile));
  return 'ok';
});

// ---- AC-M5 CORS-blocked GitHub release ------------------------------------------------------------------------
await s.check('AC-M5', 'Installing a GitHub-release-hosted plugin on PC fails cleanly (CORS_BLOCKED/SERVICE_UNAVAILABLE toast, nothing stored)', async () => {
  const DUAL = registry.plugins.find((p) => p.name === 'Dual Subtitles');
  await marketReady(page);
  const before = (await idbAll(page)).length;
  await press(page, `#mods-list .modActionBtn[data-link="${DUAL.download}"]`);
  await page.waitForFunction(() => /Install failed/.test(Array.from(document.querySelectorAll('.etv-toast, [class*="toast-item"]')).map((e) => e.textContent).join('')), null, { timeout: 30000 });
  const t = await toastText(page);
  assert(/CORS_BLOCKED|SERVICE_UNAVAILABLE|NETWORK/.test(t), 'toast: ' + t);
  eq((await idbAll(page)).length, before, 'something was stored');
  const lbl = await page.evaluate(() => document.querySelector('#mods-list .modActionBtn[data-link*="Dual-Subtitles"] .label-OnWh2')?.textContent);
  eq(lbl, 'Install', 'button must return to Install');
  assert(!(await page.evaluate(() => !!document.getElementById('etv-consent'))), 'consent must not show');
  return t.slice(0, 160);
});

// ---- AC-M6 AniSkip -------------------------------------------------------------------------------------------
await s.check('AC-M6', 'Install + enable "Stremio AniSkip": no CSP violation, no uncaught error, localStorage.aniskip_userid set', async () => {
  const ANI = registry.plugins.find((p) => p.name === 'Stremio AniSkip');
  const csp0 = col.csp.length, err0 = col.errors.length;
  await marketReady(page);
  await press(page, `#mods-list .modActionBtn[data-link="${ANI.download}"]`);
  await page.waitForSelector('#etv-consent', { timeout: 20000 });
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await ok(page);
  const file = ANI.download.split('/').pop();
  await page.waitForFunction((f) => (document.querySelector(`#mods-list .modActionBtn[data-link$="${f}"] .label-OnWh2`) || {}).textContent === 'Uninstall', file, { timeout: 15000 });
  await gotoEnh(page, 'plugins');
  await press(page, `.toggle-container-lZfHP.plugin[name="${file}"]`);
  await page.waitForTimeout(4000);
  const r = await page.evaluate((f) => ({ script: !!document.getElementById(f), uid: localStorage.getItem('aniskip_userid') }), file);
  assert(r.script, 'script element missing');
  assert(col.csp.length === csp0, 'CSP violations: ' + col.csp.slice(csp0).join('\n'));
  assert(col.errors.length === err0, 'page errors: ' + col.errors.slice(err0).join('\n'));
  assert(r.uid && r.uid.length > 8, 'aniskip_userid not set: ' + r.uid);
  await reload(page);
  await page.waitForTimeout(3000);
  assert(col.csp.length === csp0 && col.errors.length === err0, 'violations/errors after reload');
  // cleanup
  await gotoEnh(page, 'plugins');
  await press(page, `[id="${file}-remove"]`); await page.waitForSelector('#etv-remove-mod'); await page.keyboard.press('ArrowLeft'); await ok(page);
  await page.waitForTimeout(500);
  await page.evaluate(() => localStorage.removeItem('aniskip_userid'));
  return 'aniskip_userid=' + r.uid.slice(0, 8) + '...; 0 CSP, 0 page errors';
});

// ---- AC-M4 install from URL ------------------------------------------------------------------------------------
async function installFromUrl(url) {
  await gotoEnh(page, 'plugins');
  await press(page, '#installpluginurlBtn');
  await page.waitForSelector('#prompt-modal-install-plugin-url-input');
  await page.keyboard.press('Control+A');
  await page.keyboard.type(url);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
}
await s.check('AC-M4a', 'Install plugin from URL with http:// is rejected (NOT_HTTPS), nothing stored, no request made', async () => {
  const before = (await idbAll(page)).length, h0 = hits.length;
  await installFromUrl('http://fixtures.example/probe.plugin.js');
  const t = await toastText(page);
  assert(/NOT_HTTPS/.test(t), 'toast: ' + t);
  eq((await idbAll(page)).length, before);
  eq(hits.length, h0, 'a request was sent for the http URL');
  assert(!(await page.evaluate(() => !!document.getElementById('etv-consent'))), 'consent shown for http URL');
  return t.slice(0, 140);
});
await s.check('AC-M4b', 'Install from URL: invalid names / no metadata / 404 / >2MiB are rejected with the right code and nothing is stored', async () => {
  const before = (await idbAll(page)).length;
  const out = {};
  for (const [path_, code] of [['wrong.txt', 'INVALID_NAME'], ['nometa.plugin.js', 'INVALID_METADATA'], ['missing.plugin.js', 'HTTP'], ['huge.plugin.js', 'TOO_LARGE'], ['bad%20name.plugin.js', 'INVALID_NAME']]) {
    await installFromUrl('https://fixtures.example/' + path_);
    await page.waitForTimeout(500);
    const t = await toastText(page);
    out[path_] = t.slice(0, 80);
    assert(t.includes(code), `${path_}: expected ${code}, got ${t}`);
    await page.evaluate(() => document.querySelectorAll('.etv-toast, [class*="toast-item"]').forEach((e) => e.remove()));
  }
  eq((await idbAll(page)).length, before);
  return JSON.stringify(out);
});
await s.check('AC-M4c', 'Install from URL (not in registry): consent shows the NOT-IN-REGISTRY warning + badge; Cancel stores nothing; Install stores and the plugin runs when enabled', async () => {
  await installFromUrl('https://fixtures.example/probe.plugin.js');
  await page.waitForSelector('#etv-consent', { timeout: 10000 });
  const d = await page.evaluate(() => ({ warn: document.getElementById('etv-not-in-registry')?.textContent, badge: document.querySelector('#etv-consent .etv-badge')?.textContent }));
  assert(/NOT IN THE REGISTRY/.test(d.warn) && d.badge === 'Not in registry', JSON.stringify(d));
  eq(await focusText(page), 'Cancel');
  await ok(page); await page.waitForTimeout(300);
  assert(!(await idbAll(page)).some((m) => m.fileName === 'probe.plugin.js'));
  await installFromUrl('https://fixtures.example/probe.plugin.js');
  await page.waitForSelector('#etv-consent');
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await ok(page);
  await page.waitForFunction(() => !!document.querySelector('.toggle-container-lZfHP.plugin[name="probe.plugin.js"]'), null, { timeout: 10000 });
  await press(page, '.toggle-container-lZfHP.plugin[name="probe.plugin.js"]');
  await page.waitForTimeout(300);
  const p = await page.evaluate(() => window.__probe);
  assert(p && p.logger === 'function' && p.getSetting === 'function' && p.player === 'function' && p.mpv === 'object' && p.globalApi === 'object', JSON.stringify(p));
  return 'consent warn ok; scoped API from plugin: ' + JSON.stringify(p);
});
await s.check('AC-M4d', 'plugin crash isolation: a throwing plugin logs [ModController] Plugin crashed, no uncaught error, other plugins still load', async () => {
  const err0 = col.errors.length;
  for (const f of ['crash', 'good']) {
    await installFromUrl(`https://fixtures.example/${f}.plugin.js`);
    await page.waitForSelector('#etv-consent'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await ok(page);
    await page.waitForFunction((f) => !!document.querySelector(`.toggle-container-lZfHP.plugin[name="${f}.plugin.js"]`), f, { timeout: 10000 });
  }
  await press(page, '.toggle-container-lZfHP.plugin[name="crash.plugin.js"]');
  await press(page, '.toggle-container-lZfHP.plugin[name="good.plugin.js"]');
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => ({ crash: window.__crashRan, good: window.__goodRan }));
  eq(r, { crash: 1, good: 1 });
  assert(col.errors.length === err0, 'uncaught errors: ' + col.errors.slice(err0).join('\n'));
  assert(col.console.some((c) => /Plugin crashed: crash\.plugin\.js/.test(c.text)), 'no crash log');
  return 'isolated';
});

// ---- Settings fixture written straight into IndexedDB (SPEC AC-M4) --------------------------------------------
const modalDpad = {};
await s.check('AC-M4e', 'plugin settings (input/toggle/select) via fixture in IndexedDB: gear appears, modal opens, values save + persist across reload, onSettingsSaved fires, invalid schemas rejected', async () => {
  const src = FIX['/settings-fixture.plugin.js']();
  await idbPut(page, 'mods', { fileName: 'settings-fixture.plugin.js', type: 'plugin', source: src, meta: { name: 'Settings Fixture', description: 'fixture', author: 'Tester', version: '1.0.0' }, installedFrom: null, registryVersion: null, sha256: sha(src), installedAt: Date.now(), updatedAt: Date.now() });
  await reload(page);
  await gotoEnh(page, 'plugins');
  const gear0 = await page.evaluate(() => getComputedStyle(document.getElementById('settings-fixture.plugin.js-settings')).display);
  eq(gear0, 'none', 'gear must be hidden until the plugin registers');
  await press(page, '.toggle-container-lZfHP.plugin[name="settings-fixture.plugin.js"]');
  await page.waitForFunction(() => window.__registered === true, null, { timeout: 5000 });
  const gear1 = await page.evaluate(() => getComputedStyle(document.getElementById('settings-fixture.plugin.js-settings')).display);
  eq(gear1, 'flex', 'gear not shown after registration');
  const inv = await page.evaluate(() => ({ a: window.__invalidAccepted, r: window.__invalidRejected, ba: window.__badTypeAccepted, br: window.__badTypeRejected }));
  assert(!inv.a && inv.r && !inv.ba && inv.br, 'invalid schema handling: ' + JSON.stringify(inv));
  await press(page, '[id="settings-fixture.plugin.js-settings"]');
  await page.waitForSelector('#settingsfixture-settings-modal');
  const rows = await page.evaluate(() => Array.from(document.querySelectorAll('#settingsfixture-settings-modal .enhanced-option')).map((r) => ({ label: r.querySelector('.enhanced-option-label').textContent, ctl: r.querySelector('input') ? 'input:' + r.querySelector('input').value : r.querySelector('.plugin-setting-toggle') ? 'toggle:' + r.querySelector('.plugin-setting-toggle').classList.contains('checked') : 'select:' + r.querySelector('.etv-select-value').textContent })));
  eq(rows.map((r) => r.ctl), ['input:anon', 'toggle:false', 'select:Beta'], 'defaults');
  await shot(page, 'M4-settings-modal');
  // edit: input (type), toggle (OK), select (option list)
  await page.keyboard.press('Control+A'); await page.keyboard.type('Neo');
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(150);
  await ok(page);
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(150);
  modalDpad.selectReached = await page.evaluate(() => __etv.active().classList.contains('plugin-setting-select'));
  modalDpad.inputWidth = await page.evaluate(() => Math.round(document.querySelector('#settingsfixture-settings-modal input').getBoundingClientRect().width));
  if (!modalDpad.selectReached) await page.evaluate(() => document.querySelector('#settingsfixture-settings-modal .plugin-setting-select').focus());
  await ok(page);
  assert(await page.evaluate(() => !!document.getElementById('etv-option-list')), 'select option list not shown');
  await page.keyboard.press('ArrowDown'); await ok(page); // Beta -> Gamma
  await page.waitForTimeout(200);
  const mid = await page.evaluate(() => Array.from(document.querySelectorAll('#settingsfixture-settings-modal .etv-select-value, #settingsfixture-settings-modal input')).map((e) => e.value ?? e.textContent));
  await page.evaluate(() => document.getElementById('settingsfixture-settings-modal-close-btn').focus());
  await ok(page);
  await page.waitForTimeout(500);
  const saved = await idbAll(page, 'pluginSettings');
  const rec = saved.find((r) => r.plugin === 'settings-fixture');
  eq(rec && rec.values, { nick: 'Neo', flag: true, mode: 'c' }, 'stored values');
  const ev = await page.evaluate(() => window.__settingsEvents);
  assert(ev.length >= 1 && ev[ev.length - 1].nick === 'Neo' && ev[ev.length - 1].mode === 'c', 'onSettingsSaved: ' + JSON.stringify(ev));
  await reload(page);
  await gotoEnh(page, 'plugins');
  await page.waitForFunction(() => window.__registered === true, null, { timeout: 5000 });
  await press(page, '[id="settings-fixture.plugin.js-settings"]');
  await page.waitForSelector('#settingsfixture-settings-modal');
  const rows2 = await page.evaluate(() => Array.from(document.querySelectorAll('#settingsfixture-settings-modal .enhanced-option')).map((r) => r.querySelector('input') ? r.querySelector('input').value : r.querySelector('.plugin-setting-toggle') ? r.querySelector('.plugin-setting-toggle').classList.contains('checked') : r.querySelector('.etv-select-value').textContent));
  eq(rows2, ['Neo', true, 'Gamma'], 'values after reload');
  await back(page); await page.waitForTimeout(300); // Back = save & close
  assert(!(await page.evaluate(() => !!document.getElementById('settingsfixture-settings-modal'))), 'Back did not close the settings modal');
  return 'stored ' + JSON.stringify(rec.values) + '; events ' + ev.length + '; after reload ' + JSON.stringify(rows2);
});
await s.check('AC-M4e-dpad', 'plugin settings modal: every row (input, toggle, select) is reachable by D-pad Down in order and the text input is wide enough to read (>=200px)', async () => {
  assert(modalDpad.selectReached === true, 'D-pad Down from the toggle skipped the select row (focus went elsewhere); input width ' + modalDpad.inputWidth + 'px');
  assert(modalDpad.inputWidth >= 200, 'text input only ' + modalDpad.inputWidth + 'px wide (default value is truncated)');
  return JSON.stringify(modalDpad);
});
let gearAfterDisable = null;
await s.check('AC-M4f', 'disabling a plugin clears its registered schema (gear hidden); uninstall deletes saved settings', async () => {
  await gotoEnh(page, 'plugins');
  await press(page, '.toggle-container-lZfHP.plugin[name="settings-fixture.plugin.js"]');
  await page.waitForTimeout(300);
  gearAfterDisable = await page.evaluate(() => ({ display: getComputedStyle(document.getElementById('settings-fixture.plugin.js-settings')).display, schema: !!window.EnhancedTV.core.pluginSettings.getSchema('settings-fixture') }));
  await press(page, '[id="settings-fixture.plugin.js-remove"]'); await page.waitForSelector('#etv-remove-mod'); await page.keyboard.press('ArrowLeft'); await ok(page);
  await page.waitForTimeout(500);
  assert(!(await idbAll(page, 'pluginSettings')).some((r) => r.plugin === 'settings-fixture'), 'plugin settings survived uninstall');
  return 'ok';
});

await s.check('AC-M4f-gear', 'after disabling a plugin that registered settings, its settings gear is hidden and the schema is cleared (SPEC M11 "clear on disable")', async () => {
  assert(gearAfterDisable && gearAfterDisable.schema === false, 'schema not cleared: ' + JSON.stringify(gearAfterDisable));
  assert(gearAfterDisable.display === 'none', 'schema is cleared but the gear button is still displayed (display:' + gearAfterDisable.display + ') and does nothing when activated (list re-rendered before the handler hides the old node)');
  return JSON.stringify(gearAfterDisable);
});
// ---- AC-M7 update flow -------------------------------------------------------------------------------------
await s.check('AC-M7', 'Update flow: older stored plugin + @updateUrl -> Update button; not-in-registry warning has Yes/No/View Source Code; View Source shows the NEW code; Yes applies; no button when up to date', async () => {
  const updFetches = () => hits.filter((x) => x === '/upd-test.plugin.js');
  const old = mkPlugin({ name: 'Upd Test', version: '1.0.0', body: `window.__updRan='1.0.0';`, extra: ` * @updateUrl https://fixtures.example/upd-test.plugin.js\n` });
  await idbPut(page, 'mods', { fileName: 'upd-test.plugin.js', type: 'plugin', source: old, meta: { name: 'Upd Test', description: 'fixture', author: 'Tester', version: '1.0.0', updateUrl: 'https://fixtures.example/upd-test.plugin.js' }, installedFrom: 'https://fixtures.example/upd-test.plugin.js', registryVersion: null, sha256: sha(old), installedAt: Date.now(), updatedAt: Date.now() });
  await reload(page);
  await gotoEnh(page, 'plugins', 2500);
  // SEC-8: nothing fetches updateUrl on its own; the Update button appears only after an explicit "Check for updates"
  await page.waitForTimeout(1500);
  eq(updFetches().length, 0, 'updateUrl was fetched without an explicit check: ' + updFetches().join(','));
  assert(await page.evaluate(() => getComputedStyle(document.getElementById('upd-test.plugin.js-update')).display === 'none'), 'Update button shown before any check');
  await press(page, '#checkpluginupdatesBtn');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('upd-test.plugin.js-update')).display !== 'none', null, { timeout: 15000 });
  assert(updFetches().length >= 1, 'explicit check did not fetch the updateUrl');
  await press(page, '[id="upd-test.plugin.js-update"]');
  await page.waitForSelector('#etv-update-confirm', { timeout: 10000 });
  const d = await page.evaluate(() => ({ text: document.getElementById('etv-update-confirm').textContent, btns: Array.from(document.querySelectorAll('#etv-update-confirm .etv-btn')).map((b) => b.textContent.trim()) }));
  eq(d.btns, ['Yes', 'No', 'View Source Code']);
  assert(d.text.includes("isn't submitted to the registry (Community Marketplace) yet, and thus has not been confirmed safe."), 'warning text: ' + d.text);
  assert(d.text.includes(sha(old)) && d.text.includes(sha(FIX['/upd-test.plugin.js']())), 'old -> new hash not shown');
  eq(await focusText(page), 'No', 'default focus No');
  await page.keyboard.press('ArrowRight'); await ok(page);
  await page.waitForSelector('#etv-source-viewer');
  const src = await page.evaluate(() => document.querySelector('#etv-source-viewer .etv-source').textContent);
  eq(src, FIX['/upd-test.plugin.js'](), 'source viewer must show the new code');
  await back(page); await page.waitForTimeout(300);
  assert(await page.evaluate(() => !!document.getElementById('etv-update-confirm')), 'dialog did not return');
  await back(page); await page.waitForTimeout(300); // Back = No
  eq((await idbAll(page)).find((m) => m.fileName === 'upd-test.plugin.js').meta.version, '1.0.0', 'No must not update');
  await press(page, '[id="upd-test.plugin.js-update"]');
  await page.waitForSelector('#etv-update-confirm');
  await page.keyboard.press('ArrowLeft'); eq(await focusText(page), 'Yes'); await ok(page);
  await page.waitForTimeout(800);
  const rec = (await idbAll(page)).find((m) => m.fileName === 'upd-test.plugin.js');
  eq(rec.meta.version, '1.1.0'); eq(rec.sha256, sha(FIX['/upd-test.plugin.js']()));
  await reload(page);
  await gotoEnh(page, 'plugins', 2500);
  await press(page, '#checkpluginupdatesBtn'); await page.waitForTimeout(1500);
  const shown = await page.evaluate(() => getComputedStyle(document.getElementById('upd-test.plugin.js-update')).display);
  eq(shown, 'none', 'Update still offered after updating');
  await press(page, '[id="upd-test.plugin.js-remove"]'); await page.waitForSelector('#etv-remove-mod'); await page.keyboard.press('ArrowLeft'); await ok(page);
  return 'update dialog, source, yes -> 1.1.0, then no button';
});

// ---- M04 theme requirements -------------------------------------------------------------------------------
await s.check('M04', 'Theme @requirements: Apply shows "Missing Required Plugins" when the required plugin is not enabled, theme not applied', async () => {
  await gotoEnh(page, 'themes');
  await press(page, '#installthemeurlBtn');
  await page.waitForSelector('#prompt-modal-install-theme-url-input');
  await page.keyboard.press('Control+A'); await page.keyboard.type('https://fixtures.example/theme-req.theme.css'); await page.keyboard.press('Enter');
  await page.waitForSelector('#etv-consent-theme', { timeout: 10000 }); await page.keyboard.press('ArrowLeft'); await ok(page);
  await page.waitForFunction(() => !!document.getElementById('theme-req.theme.css'), null, { timeout: 10000 });
  await press(page, '[id="theme-req.theme.css"]');
  await page.waitForSelector('[data-etv-overlay="alert"]');
  const t = await page.evaluate(() => document.querySelector('[data-etv-overlay="alert"]').textContent);
  assert(/Missing Required Plugins/.test(t) && /needed\.plugin\.js/.test(t), t);
  await ok(page); await page.waitForTimeout(300);
  eq(await ls(page, 'currentTheme'), 'Default');
  await press(page, '[id="theme-req.theme.css-remove"]'); await page.waitForSelector('#etv-remove-mod'); await page.keyboard.press('ArrowLeft'); await ok(page);
  return 'alert shown, not applied';
});

// ---- security: rendering as text --------------------------------------------------------------------------------
await s.check('SEC-3a', 'plugin metadata with HTML is rendered as text everywhere (consent, list): no injected elements, no script execution', async () => {
  await installFromUrl('https://fixtures.example/xss.plugin.js');
  await page.waitForSelector('#etv-consent', { timeout: 10000 });
  const c = await page.evaluate(() => ({ imgs: document.querySelectorAll('#etv-consent img, #etv-consent svg, #etv-consent script, #etv-consent b, #etv-consent i').length, text: document.getElementById('etv-consent').textContent, xss: window.__xss }));
  assert(c.imgs === 0 && c.xss === undefined && c.text.includes('<img src=x'), 'consent: ' + JSON.stringify({ ...c, text: c.text.slice(0, 200) }));
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await ok(page);
  await page.waitForTimeout(600);
  await gotoEnh(page, 'plugins');
  const l = await page.evaluate(() => ({ injected: document.querySelectorAll('#enhanced img[src="x"], #enhanced svg[onload], #enhanced script, #enhanced-plugins-list b + b ~ script').length, text: document.getElementById('enhanced-plugins-list').textContent, xss: window.__xss, attrs: document.querySelectorAll('#enhanced [onerror], #enhanced [onload], #etv-overlay-root [onerror]').length }));
  assert(l.injected === 0 && l.xss === undefined && l.attrs === 0 && l.text.includes('<img src=x'), JSON.stringify({ ...l, text: l.text.slice(0, 200) }));
  await press(page, '[id="xss.plugin.js-remove"]'); await page.waitForSelector('#etv-remove-mod'); await page.keyboard.press('ArrowLeft'); await ok(page);
  return 'text only';
});
await s.check('SEC-3b', 'no inline on*= attributes in Enhanced markup (settings pages, marketplace, overlays)', async () => {
  const r = await page.evaluate(() => Array.from(document.querySelectorAll('#enhanced *, #etv-overlay-root *, #etv-toasts *')).filter((e) => Array.from(e.attributes).some((a) => /^on/i.test(a.name))).length);
  eq(r, 0);
  return '0 elements';
});
await s.check('AC-N-noerrors-mods', 'no uncaught page errors and no CSP violations across the mods suite (main session)', () => {
  assert(col.errors.length === 0, col.errors.join('\n'));
  assert(col.csp.length === 0, col.csp.join('\n'));
  return '0/0';
});
saveNet('mods', col);
await S.browser.close();

// ---- hostile / failing registry ---------------------------------------------------------------------------------
{
  let mode = 'xss';
  const evil = { plugins: [{ name: '<img src=x onerror="window.__rxss=1">', author: '<svg onload="window.__rxss=2">', description: '<script>window.__rxss=3</script>', version: '1.0.0', preview: 'javascript:window.__rxss=4', repo: 'javascript:window.__rxss=5', download: 'https://fixtures.example/probe.plugin.js' }, { name: 'NoHttps', author: 'a', description: 'd', download: 'http://fixtures.example/probe.plugin.js' }], themes: [] };
  activePage = null;
  const R = await newSession({ registry: (route) => {
    const cors = { 'access-control-allow-origin': '*' };
    if (mode === 'xss') return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(evil) });
    if (mode === 'fail') return route.fulfill({ status: 500, headers: cors, body: 'x' });
    if (mode === 'empty') return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ plugins: [], themes: [] }) });
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ plugins: [{ name: 'Fine', author: 'a', description: 'd', version: '1.0.0', download: 'https://fixtures.example/probe.plugin.js' }], themes: [] }) });
  } });
  await s.check('SEC-3c', 'hostile registry strings are rendered as text; javascript: preview/repo ignored; http: download entries dropped', async () => {
    await marketReady(R.page);
    const r = await R.page.evaluate(() => ({ cards: document.querySelectorAll('#mods-list .marketplace-item-card').length, imgs: document.querySelectorAll('#mods-list img').length, injected: document.querySelectorAll('#mods-list img[src="x"], #mods-list svg[onload], #mods-list script').length, repo: document.querySelectorAll('#mods-list .marketplace-repo-btn').length, rxss: window.__rxss, text: document.getElementById('mods-list').textContent.slice(0, 200) }));
    assert(r.cards === 1 && r.imgs === 0 && r.injected === 0 && r.repo === 0 && r.rxss === undefined && r.text.includes('<img src=x'), JSON.stringify(r));
    return JSON.stringify(r);
  });
  await s.check('M23', 'Marketplace error state shows the failure + Retry; Retry recovers; empty registry shows the empty message', async () => {
    mode = 'fail';
    await R.page.reload({ waitUntil: 'load' }); await waitBoard(R.page); await R.page.waitForTimeout(1500);
    await marketReady(R.page);
    const e = await R.page.evaluate(() => document.getElementById('mods-list').textContent);
    assert(/Failed to load community marketplace/.test(e), e);
    mode = 'ok';
    await press(R.page, '#marketplace-retry-btn');
    await R.page.waitForFunction(() => document.querySelectorAll('#mods-list .marketplace-item-card').length === 1, null, { timeout: 15000 });
    mode = 'empty';
    await R.page.reload({ waitUntil: 'load' }); await waitBoard(R.page); await R.page.waitForTimeout(1500);
    await marketReady(R.page);
    const em = await R.page.evaluate(() => document.getElementById('mods-list').textContent);
    assert(/No plugins or themes found/.test(em), em);
    return 'error -> retry -> 1 card; empty message ok';
  });
  assert(R.col.errors.length === 0, 'page errors in registry session: ' + R.col.errors.join('\n'));
  saveNet('mods-registry', R.col);
  await R.browser.close();
}
s.finish();
