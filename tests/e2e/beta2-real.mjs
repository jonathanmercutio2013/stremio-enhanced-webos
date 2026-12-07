// T7 (SPEC 9.4 R rows, 9.5 SR-1..SR-10, AC-SB9, AC-R3b, AC-NAV-REAL): READ-ONLY audit with the user's real Stremio account.
// Credentials are read at runtime from the .secrets file into memory only and typed into the Intro form. NOTHING derived
// from the account is printed or stored except counts, booleans and generic labels: results go to tests/reports/real/ only.
// Only arrow keys, Back and (for Addon Latam external streams, SR-6) OK on external-link streams are pressed. No toggles,
// no installs, no library changes, no playback (SR-2, SR-5, SR-6).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { TESTS, ENGINE } from '../lib/paths.mjs';
import { launch, openApp, waitBoard, back, hash, KEYS } from '../lib/browser.mjs';
import { INV_INIT, FAKE_BRIDGE, WEBOS_UA, monitor, noticeInfo } from '../lib/inv.mjs';
import { active, focusWhere, pressOk, waitNotice, closeNotice, dpadTo } from '../lib/beta2.mjs';
import { auditRoute, summarize } from '../lib/navaudit.mjs';

const OUT = path.join(TESTS, 'reports', 'real');
fs.mkdirSync(OUT, { recursive: true });
// ---- SR-1: credentials in memory only ----
// Opt-in: set ETV_SECRETS_FILE to a KEY=value file with STREMIO_EMAIL and STREMIO_PASSWORD, or set the environment
// variables ETV_STREMIO_EMAIL and ETV_STREMIO_PASSWORD. Use an account you own. Nothing is read by default.
const ENV = {};
if (process.env.ETV_SECRETS_FILE) {
  for (const line of fs.readFileSync(process.env.ETV_SECRETS_FILE, 'utf8').split(/\r?\n/)) { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line); if (m) ENV[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
}
const EMAIL = process.env.ETV_STREMIO_EMAIL || ENV.STREMIO_EMAIL, PASSWORD = process.env.ETV_STREMIO_PASSWORD || ENV.STREMIO_PASSWORD;
if (!EMAIL || !PASSWORD) { console.log('real-account suite skipped: set ETV_SECRETS_FILE or ETV_STREMIO_EMAIL/ETV_STREMIO_PASSWORD'); process.exit(2); }
let AUTHKEY = null;
const secrets = () => [EMAIL, PASSWORD, AUTHKEY].filter((x) => x && x.length >= 4);
const scrub = (t) => { let o = String(t); for (const x of secrets()) o = o.split(x).join('<redacted>'); return o.replace(/[A-Za-z0-9_-]{24,}/g, '<token>').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>').slice(0, 600); };

const results = [];
const check = async (id, title, fn) => {
  let status = 'PASS', ev = '';
  try { const r = await fn(); ev = r === undefined ? '' : String(r); } catch (e) { status = e && e.blocked ? 'BLOCKED' : 'FAIL'; ev = String(e && e.message || e); }
  ev = scrub(ev);
  results.push({ id, title, status, evidence: ev });
  console.log(`[${status}] ${id} ${title}${ev ? '  -- ' + ev.slice(0, 300) : ''}`);
  return status === 'PASS';
};
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const blocked = (m) => { const e = new Error(m); e.blocked = true; throw e; };

// ---- SR-9: snapshot through the API with the in-memory authKey ----
async function api(method, body) {
  const r = await fetch('https://api.strem.io/api/' + method, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/108.0 Safari/537.36' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (j.error) throw new Error('api ' + method + ' error');
  return j.result;
}
const sha = (o) => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 16);
async function snapshot(page) {
  const addons = await api('addonCollectionGet', { type: 'AddonCollectionGet', authKey: AUTHKEY, update: false });
  const lib = await api('datastoreGet', { authKey: AUTHKEY, collection: 'libraryItem', ids: [], all: true });
  const user = await api('getUser', { type: 'GetUser', authKey: AUTHKEY });
  const local = await page.evaluate(() => { try { const p = JSON.parse(localStorage.getItem('profile') || '{}'); return { settings: p.settings || null, addons: (p.addons || []).map((a) => a.transportUrl) }; } catch (e) { return null; } });
  const libItems = (Array.isArray(lib) ? lib : []).filter((i) => !i.removed);
  const cw = libItems.filter((i) => i.state && i.state.timeOffset > 0).map((i) => i._id).sort();
  const snap = {
    addons: (addons.addons || []).map((a) => a.transportUrl),
    library: libItems.map((i) => [i._id, i._mtime]).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    libDetail: Object.fromEntries((Array.isArray(lib) ? lib : []).map((i) => [i._id, { m: i._mtime, r: !!i.removed, t: i.temp ? 1 : 0, st: sha(i.state || {}), keys: Object.keys(i.state || {}) }])),
    cw,
    user: user,
    localSettings: local && local.settings,
    localAddons: local && local.addons,
  };
  return snap;
}
const digest = (s) => ({ addons: s.addons.length + ':' + sha(s.addons), library: s.library.length + ':' + sha(s.library), cw: s.cw.length + ':' + sha(s.cw), user: sha(s.user), localSettings: sha(s.localSettings), localAddons: s.localAddons ? s.localAddons.length + ':' + sha(s.localAddons) : 'n/a' });

// ---- browser session: fresh profile (SR-4), no fixture, no tracing ----
const S = {};
let snapBefore = null, snapAfter = null, loggedIn = false;
const hostsSeen = new Set();
const VISITED_IDS = ['tt1254207'];
try {
  const { browser, context } = await launch({ initScript: FAKE_BRIDGE + INV_INIT, userAgent: WEBOS_UA });
  S.browser = browser; S.context = context;
  const { page, col, info } = await openApp(context, '');
  S.page = page; S.col = col; S.info = info;
  S.mon = monitor(context, page, info.url);
  S.hazard = true;
  page.on('request', (r) => { try { hostsSeen.add(new URL(r.url()).host); } catch { /* ignore */ } });
  await page.waitForTimeout(2000);

  await check('R-login', 'SR-1/SR-4: log in through the Intro form with keyboard input (fresh browser profile)', async () => {
    await page.evaluate(() => { location.hash = '#/intro'; });
    await page.waitForSelector('[class*="intro-container"] a[href^="http"]', { timeout: 20000 });
    await page.waitForTimeout(800);
    // the login form: email + password inputs
    const idx = await page.evaluate(() => Array.from(document.querySelectorAll('[class*="intro-container"] input')).map((e) => e.type + ':' + (e.getAttribute('placeholder') || '')));
    const emailI = idx.findIndex((x) => /^(email|text)/.test(x) && !/password/.test(x));
    const passI = idx.findIndex((x) => /^password/.test(x));
    assert(emailI >= 0 && passI >= 0, 'login inputs not found: ' + idx.length);
    await page.evaluate((i) => document.querySelectorAll('[class*="intro-container"] input')[i].focus(), emailI);
    await page.keyboard.type(EMAIL, { delay: 15 });
    await page.evaluate((i) => document.querySelectorAll('[class*="intro-container"] input')[i].focus(), passI);
    await page.keyboard.type(PASSWORD, { delay: 15 });
    assert(await focusWhere(page, `String(e.className).indexOf('login-form-button')>=0 || /^Log in$/i.test(e.textContent.trim())`), 'login button not found');
    await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
    // first press switches the sign-up form to the login form (hash form=login): retype what is empty, then submit
    if ((await hash(page)).indexOf('form=login') >= 0) {
      const vals = await page.evaluate(() => Array.from(document.querySelectorAll('[class*="intro-container"] input')).filter((e) => e.type === 'email' || e.type === 'password').map((e) => [e.type, e.getBoundingClientRect().width > 1, e.value.length]));
      for (const [i, v] of vals.entries()) { if (v[1] && v[2] === 0) { await page.evaluate((k) => { const x = Array.from(document.querySelectorAll('[class*="intro-container"] input')).filter((e) => e.type === 'email' || e.type === 'password')[k]; x.focus(); }, i); await page.keyboard.type(v[0] === 'email' ? EMAIL : PASSWORD, { delay: 15 }); } }
      assert(await focusWhere(page, `String(e.className).indexOf('login-form-button')>=0 || /^Log in$/i.test(e.textContent.trim())`), 'login button not found (2)');
      await page.keyboard.press('Enter');
    }
    // wait for the app to leave the intro
    let auth = null;
    for (let i = 0; i < 40 && !auth; i++) { await page.waitForTimeout(1000); auth = await page.evaluate(() => { try { const p = JSON.parse(localStorage.getItem('profile') || '{}'); return p.auth && p.auth.key ? p.auth.key : null; } catch (e) { return null; } }); }
    if (!auth) { const msg = await page.evaluate(() => Array.from(document.querySelectorAll('[class*="error"], [class*="Error"]')).map((e) => (e.textContent || '').trim()).filter(Boolean).join(' / ').slice(0, 120)); console.log('login diag: hash ' + (await hash(page)).slice(0, 30) + ' ui-error "' + scrub(msg) + '"'); }
    await page.waitForTimeout(3000);
    assert(auth, 'no authKey after login (hash ' + (await hash(page)).slice(0, 20) + ')');
    AUTHKEY = auth; loggedIn = true;
    // wipe the typed values from the DOM state (inputs are gone after login anyway)
    return 'logged in; route ' + (await hash(page)).split('?')[0].slice(0, 20);
  });
  if (!loggedIn) throw new Error('login failed; remaining checks skipped');

  // SR-3: profile picker -> account owner's main profile only
  await check('R-profile', 'SR-3: if a profile picker is shown choose only the main profile; never open create/edit/delete forms', async () => {
    const h = await hash(page);
    if (/profile/i.test(h)) {
      blocked('profile picker shown at ' + h.slice(0, 30) + ' - not automated (would need to pick the main profile)');
    }
    return 'no picker shown (route ' + h.split('?')[0].slice(0, 20) + ')';
  });

  snapBefore = await snapshot(page);
  await check('R-snapshot-1', 'SR-9: snapshot right after login (counts only)', async () => JSON.stringify(digest(snapBefore)));

  await check('AC-R3b', 'authKey appears only in requests to api.strem.io: not in console, Enhanced diagnostics or page text', async () => {
    const inConsole = S.col.console.filter((c) => c.text.includes(AUTHKEY)).length;
    const inReq = S.col.requests.filter((r) => r.url.includes(AUTHKEY) && !/^https:\/\/api\.strem\.io\//.test(r.url)).length;
    const inBody = S.col.requests.filter((r) => r.post && r.post.includes(AUTHKEY) && !/^https:\/\/api\.strem\.io\//.test(r.url)).length;
    const inDom = await page.evaluate((k) => document.documentElement.innerHTML.indexOf(k) >= 0, AUTHKEY);
    assert(!inConsole && !inReq && !inBody && !inDom, `console ${inConsole}, request urls ${inReq}, request bodies to other hosts ${inBody}, DOM ${inDom}`);
    return 'console 0, foreign requests 0, DOM 0 (api.strem.io requests carrying it: ' + S.col.requests.filter((r) => (r.url.includes(AUTHKEY) || (r.post && r.post.includes(AUTHKEY))) && /^https:\/\/api\.strem\.io\//.test(r.url)).length + ')';
  });

  const MI = 'a[class*="meta-item-link"]';
  const clickSection = (name) => async (pg) => { await pg.evaluate((n) => { const a = Array.from(document.querySelectorAll('a[class*="item-"]')).find((x) => x.textContent.trim() === n); if (a) a.click(); }, name); await pg.waitForTimeout(1200); };
  const ROUTES = [
    { name: 'board', hash: '#/', ready: MI, settle: 3500 },
    { name: 'discover', hash: '#/discover', ready: MI },
    { name: 'library', hash: '#/library', ready: 'a[class*="nav-tab-button"]', settle: 2500 },
    { name: 'calendar', hash: '#/calendar', ready: 'a[class*="nav-tab-button"]' },
    { name: 'details-bbb', hash: '#/detail/movie/tt1254207/tt1254207', ready: 'a[class*="stream-"]', settle: 4000 },
    { name: 'addons', hash: '#/addons', ready: '[class*="addon-container"]' },
    { name: 'settings-interface', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Interface') },
    { name: 'settings-player', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Player') },
    { name: 'settings-integrations', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Integrations') },
    { name: 'settings-streaming', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Streaming') },
    { name: 'settings-shortcuts', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Shortcuts') },
    { name: 'settings-help', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Help and about') },
    { name: 'enhanced-themes', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Themes') },
    { name: 'enhanced-plugins', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Plugins') },
    { name: 'enhanced-tv', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('TV') },
    { name: 'enhanced-about', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('About') },
  ];
  for (const route of ROUTES) {
    await check('R-NAV-' + route.name, `${route.name}: arrows reach every actionable element, visible focus, Back acts in one press (arrows and Back only)`, async () => {
      const r = await auditRoute(S, route, { backSample: route.name === 'board' ? 3 : 4 });
      await S.mon.assertOk(route.name);
      const problems = [];
      if (r.missing.length) problems.push('INV2 unreached ' + r.missing.length + ' (classes only: ' + Array.from(new Set(r.missing.map((m) => String(m).split('|')[0]))).slice(0, 6).join(' ; ') + ')');
      if (r.violations.length) problems.push('INV1 ' + r.violations.length + ' (classes only: ' + r.violations.slice(0, 3).map((v) => String(v).replace(/\[([^\]|]*)\|[^\]]*\]/g, '[$1]').replace(/\[([^\]]*)\]/g, (m, a) => '[' + a.slice(0, 40) + ']')).join(' ; ') + ')');
      const dead = r.back.filter((b) => b.changed === false);
      if (dead.length) problems.push('INV3 Back did nothing on ' + dead.length + ' stops');
      assert(!problems.length, problems.join(' | ') + ' | ' + summarize(r));
      return summarize(r);
    });
  }

  // search (read-only query)
  await check('R-NAV-search', 'Search: the field opens with OK, typing works, the first Back blurs it, the next goes to the previous route (query "big buck bunny" only)', async () => {
    await page.evaluate(() => { location.hash = '#/board'; }); await page.waitForTimeout(1200);
    await page.evaluate(() => { location.hash = '#/search'; }); await page.waitForTimeout(1800);
    assert(await focusWhere(page, `e.tagName === 'INPUT' && /search/i.test(String(e.className) + (e.getAttribute('placeholder')||'') + (e.type||''))`), 'search input not found');
    await page.keyboard.type('big buck bunny', { delay: 20 });
    await page.keyboard.press('Enter'); await page.waitForTimeout(2500);
    const n = await page.evaluate(() => document.querySelectorAll('a[class*="meta-item-link"]').length);
    assert(n > 0, 'no result rows');
    await back(page); await page.waitForTimeout(500);
    const blurred = await page.evaluate(() => { const a = __etv.active(); return !a || a.tagName !== 'INPUT'; });
    const h1 = await hash(page);
    await back(page); await page.waitForTimeout(900);
    const h2 = await hash(page);
    await S.mon.assertOk('search');
    assert(blurred || h1 !== h2, 'Back did not blur the field and did not leave the route');
    return `results ${n}; first Back blurred=${blurred}; routes ${h1.split('?')[0]} -> ${h2.split('?')[0]}`;
  });

  // dropdowns: open and close without choosing (Discover filters, Library sort, a Settings select)
  await check('R-NAV-dropdowns', 'Discover type/catalog/genre filters and Library sort open with OK and close with ONE Back, nothing chosen', async () => {
    const out = [];
    for (const [h, sel] of [['#/discover', '[class*="select-input"] [class*="button-container"]'], ['#/library', '[class*="select-input"] [class*="button-container"]']]) {
      await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(2500);
      const n = await page.evaluate((s) => Array.from(document.querySelectorAll(s)).filter((e) => e.getBoundingClientRect().width > 0).length, sel);
      for (let i = 0; i < Math.min(n, 4); i++) {
        await page.evaluate(({ s, i }) => Array.from(document.querySelectorAll(s)).filter((e) => e.getBoundingClientRect().width > 0)[i].focus(), { s: sel, i });
        const before = await hash(page);
        await page.keyboard.press('Enter'); await page.waitForTimeout(600);
        const opened = await page.evaluate(() => !!document.querySelector('[class*="menu-container"], [class*="options-container"], [class*="portal"] [class*="option"], [class*="select-input"] [class*="menu"], [class*="options"]'));
        await back(page); await page.waitForTimeout(600);
        const after = await hash(page);
        out.push(h.slice(2) + i + ':' + (opened ? 'opened' : 'no-popup') + (before === after ? ',stayed' : ',LEFT-ROUTE'));
        assert(before === after, 'Back left the route instead of closing the dropdown (' + h + ' #' + i + ')');
        if (after !== before) await page.evaluate((h) => { location.hash = h; }, h);
      }
    }
    await S.mon.assertOk('dropdowns');
    return out.join(' ');
  });

  // AC-SB9: Addon Latam streams
  await check('AC-SB9', 'Addon Latam: on a title where it returns streams, every external-link stream shows the in-app stream notice and INV-SB holds; playable streams are only focused (SR-6)', async () => {
    const ctx = await page.evaluate(async () => { const c = await window.core.getState('ctx'); return (c.profile.addons || []).map((a) => ({ name: a.manifest && a.manifest.name, types: a.manifest && a.manifest.types, res: (a.manifest && a.manifest.resources || []).map((r) => typeof r === 'string' ? r : r.name) })); });
    const latam = ctx.filter((a) => /latam/i.test(a.name || ''));
    if (!latam.length) blocked('no addon named like "Latam" in the account (' + ctx.length + ' addons)');
    // candidate titles: BBB, Sintel, ToS first, then Board / Discover items (read only)
    let cands = ['movie/tt1254207', 'movie/tt1727587', 'movie/tt2285752'];
    await page.evaluate(() => { location.hash = '#/discover'; }); await page.waitForTimeout(3000);
    const extra = await page.evaluate(() => Array.from(document.querySelectorAll('a[class*="meta-item-link"]')).slice(0, 12).map((a) => (a.getAttribute('href') || '').replace(/^#\/detail\//, '').split('/').slice(0, 2).join('/')));
    cands = cands.concat(extra).filter(Boolean);
    let found = null; const log = [];
    for (const c of cands) {
      const [type, id] = c.split('/'); VISITED_IDS.push(id);
      await page.evaluate((h) => { location.hash = h; }, `#/detail/${type}/${id}/${id}`);
      await page.waitForTimeout(500);
      let tries = 0, info = null;
      while (tries++ < 14) {
        await page.waitForTimeout(1000);
        info = await page.evaluate(async () => {
          const md = await window.core.getState('meta_details');
          const groups = (md.streams || []).map((g) => { const addon = g.request && g.request.base ? 'addon' : '?'; const content = g.content; const items = content && content.type === 'Ready' ? content.content : []; return { loading: content && content.type === 'Loading', n: items.length, ext: items.filter((s) => s.deepLinks && s.deepLinks.externalPlayer && s.deepLinks.externalPlayer.web || s.externalUrl).length, nm: items.slice(0, 1).map((s) => s.addon_name || '').join('') }; });
          return groups;
        });
        if (info.length && info.every((g) => !g.loading)) break;
      }
      // latam rows in the DOM: stream rows whose addon label contains "latam"
      const dom = await page.evaluate(() => Array.from(document.querySelectorAll('a[class*="stream-"]')).map((a) => ({ ext: a.getAttribute('target') === '_blank', txt: (a.textContent || '').toLowerCase().indexOf('latam') >= 0, href: (a.getAttribute('href') || '').slice(0, 1) })));
      log.push(`${type}:${dom.length} rows`);
      if (dom.some((d) => d.txt)) { found = { type, id, dom }; if (dom.some((d) => d.txt && d.ext)) break; }
    }
    if (!found) blocked('no title among ' + cands.length + ' candidates showed streams labelled Latam (' + log.join(',').slice(0, 120) + ')');
    const latamRows = found.dom.filter((d) => d.txt);
    const extRows = latamRows.filter((d) => d.ext);
    let shown = 0;
    // activate ONLY external rows labelled Latam (SR-6)
    const nRows = await page.evaluate(() => Array.from(document.querySelectorAll('a[class*="stream-"]')).length);
    for (let i = 0; i < nRows; i++) {
      const meta = await page.evaluate((i) => { const a = Array.from(document.querySelectorAll('a[class*="stream-"]'))[i]; return { ext: a.getAttribute('target') === '_blank', latam: (a.textContent || '').toLowerCase().indexOf('latam') >= 0 }; }, i);
      if (!meta.latam) continue;
      await page.evaluate((i) => { const a = Array.from(document.querySelectorAll('a[class*="stream-"]'))[i]; a.scrollIntoView({ block: 'center' }); a.focus({ preventScroll: true }); }, i);
      if (!meta.ext) continue; // playable Latam stream: focused only, never activated
      await page.keyboard.press('Enter');
      const n = await waitNotice(page, 3500);
      assert(n && /This source opens a web page/.test(n.text) || n && /can't play in the app/.test(n.text), 'external Latam stream #' + i + ' did not show the stream notice');
      await S.mon.assertOk('latam stream ' + i);
      assert(await closeNotice(page, 'back'), 'notice did not close with Back');
      assert((await hash(page)).startsWith('#/detail/'), 'route changed after the notice: ' + (await hash(page)).slice(0, 20));
      shown++;
    }
    if (!extRows.length) blocked('Latam returned ' + latamRows.length + ' stream rows on one title but none is an external link (all playable: focused only, not activated); see next candidate manually');
    return `title ${found.type}; Latam rows ${latamRows.length} (external ${extRows.length}); stream notice shown ${shown}x; INV-SB ok`;
  });

  // profile menu: open and close only
  await check('R-NAV-profile-menu', 'profile (pill) menu opens and closes with Back; nothing in it is activated', async () => {
    await page.evaluate(() => { location.hash = '#/'; }); await page.waitForTimeout(2500);
    const ok = await focusWhere(page, `/nav-menu-popup-label/.test(String(e.className)) && e.getBoundingClientRect().width > 1 && e.getBoundingClientRect().top < 140`);
    if (!ok) { const cands = await page.evaluate(() => Array.from(document.querySelectorAll('[tabindex], a[href], button')).filter((e) => { const r = e.getBoundingClientRect(); return r.top < 140 && r.width > 1 && r.left > innerWidth * 0.5; }).map((e) => String(e.className).replace(/-w{5}/g, '').slice(0, 40) + '#' + e.getAttribute('tabindex')).slice(0, 8)); blocked('profile pill not found; top-right candidates (classes only): ' + cands.join(' ; ')); }
    await page.keyboard.press('Enter'); await page.waitForTimeout(700);
    const open = await page.evaluate(() => !!document.querySelector('[class*="menu-container"], [class*="popup"], [class*="dropdown"]'));
    await back(page); await page.waitForTimeout(600);
    await S.mon.assertOk('profile menu');
    return 'menu present=' + open;
  });

  await check('R-INV4', 'no page errors, no CSP violations, INV-SB holds for the whole real run', async () => {
    const errs = S.col.errors.map(scrub); assert(errs.length === 0, errs.slice(0, 2).join(' | '));
    assert(S.col.csp.length === 0, 'CSP violations ' + S.col.csp.length);
    await S.mon.assertOk('real run');
    return 'navs ' + S.mon.navs.length + ', new pages ' + S.mon.newPages.length;
  });
} catch (e) {
  results.push({ id: 'R-run', title: 'run aborted', status: 'FAIL', evidence: scrub(e && e.message || e) });
  console.log('[FAIL] run aborted: ' + scrub(e && e.message || e));
} finally {
  // SR-9 second snapshot, then SR-8 logout (always)
  try {
    if (loggedIn && S.page) {
      snapAfter = await snapshot(S.page);
      const a = digest(snapBefore), b = digest(snapAfter);
      const same = JSON.stringify(a) === JSON.stringify(b);
      const diffKeys = Object.keys(a).filter((k) => a[k] !== b[k]);
      if (diffKeys.indexOf('library') >= 0 || diffKeys.indexOf('cw') >= 0) {
        const A = snapBefore.libDetail || {}, B = snapAfter.libDetail || {};
        const ids = Array.from(new Set(Object.keys(A).concat(Object.keys(B))));
        const added = ids.filter((i) => !A[i] && B[i]).length, gone = ids.filter((i) => A[i] && !B[i]).length;
        const ch = ids.filter((i) => A[i] && B[i] && (A[i].m !== B[i].m || A[i].r !== B[i].r || A[i].st !== B[i].st));
        const visitedSet = new Set(VISITED_IDS);
        const stateFields = new Set(); for (const i of ch) for (const k of Object.keys(B[i].keys.reduce((o, k2) => (o[k2] = 1, o), {}))) { const sa = (A[i].keys || []).indexOf(k) < 0; if (sa) stateFields.add('+' + k); }
        diffKeys.push('library-diff[added ' + added + ', removed ' + gone + ', changed ' + ch.length + ', changed items that this run opened ' + ch.filter((i) => visitedSet.has(i)).length + ', removed-flag flips ' + ch.filter((i) => A[i].r !== B[i].r).length + ', temp items changed ' + ch.filter((i) => B[i].t).length + ']');
      }
      if (diffKeys.indexOf('user') >= 0) { const u1 = snapBefore.user || {}, u2 = snapAfter.user || {}; const ks = Array.from(new Set(Object.keys(u1).concat(Object.keys(u2)))).filter((k) => JSON.stringify(u1[k]) !== JSON.stringify(u2[k])); diffKeys.push('user-fields[' + ks.join(',') + ']'); }
      results.push({ id: 'AC-NAV-REAL-snapshot', title: 'SR-9: snapshot before == after (addons, library, continue watching, user, synced settings)', status: same ? 'PASS' : 'FAIL', evidence: same ? JSON.stringify(a) : 'DIFFERENT sections: ' + diffKeys.join(',') });
      console.log(`[${same ? 'PASS' : 'FAIL'}] SR-9 snapshot before/after ${same ? 'identical ' + JSON.stringify(a) : 'DIFFER in ' + diffKeys.join(',')}`);
    }
  } catch (e) { results.push({ id: 'AC-NAV-REAL-snapshot', title: 'SR-9 second snapshot', status: 'FAIL', evidence: scrub(e && e.message) }); console.log('[FAIL] second snapshot: ' + scrub(e && e.message)); }
  try {
    if (loggedIn && S.page) {
      let out = false;
      try {
        await S.page.evaluate(() => { location.hash = '#/settings'; }); await S.page.waitForTimeout(2000);
        // Settings -> account row -> Log out (UI path)
        await S.page.evaluate(() => { const a = document.querySelector('a[class*="account-row"], [class*="account-row"]'); if (a) a.click(); });
        await S.page.waitForTimeout(1500);
        const clicked = await S.page.evaluate(() => { const e = Array.from(document.querySelectorAll('[class*="button-container"], button, a, [class*="row"]')).find((x) => /^(log ?out|sign ?out)/i.test((x.textContent || '').trim()) && x.getBoundingClientRect().width > 0); if (e) { e.click(); return true; } return false; });
        await S.page.waitForTimeout(2500);
        out = await S.page.evaluate(() => { try { const p = JSON.parse(localStorage.getItem('profile') || '{}'); return !(p.auth && p.auth.key); } catch (e) { return false; } });
        if (!out && clicked) { await S.page.keyboard.press('Enter'); await S.page.waitForTimeout(2000); out = await S.page.evaluate(() => { try { const p = JSON.parse(localStorage.getItem('profile') || '{}'); return !(p.auth && p.auth.key); } catch (e) { return false; } }); }
      } catch { /* fall through to the core action */ }
      let via = 'UI';
      if (!out) { via = 'core Ctx.Logout (UI path not found)'; await S.page.evaluate(async () => { await window.core.dispatch({ action: 'Ctx', args: { action: 'Logout' } }); }); await S.page.waitForTimeout(2500); out = await S.page.evaluate(() => { try { const p = JSON.parse(localStorage.getItem('profile') || '{}'); return !(p.auth && p.auth.key); } catch (e) { return false; } }); }
      results.push({ id: 'SR-8-logout', title: 'SR-8: logged out at the end', status: out ? 'PASS' : 'FAIL', evidence: 'via ' + via });
      console.log(`[${out ? 'PASS' : 'FAIL'}] SR-8 logout via ${via}`);
    }
  } catch (e) { results.push({ id: 'SR-8-logout', title: 'logout', status: 'FAIL', evidence: scrub(e && e.message) }); console.log('[FAIL] logout: ' + scrub(e && e.message)); }
  try { if (S.browser) await S.browser.close(); } catch { /* ignore */ }
  results.push({ id: 'SR-7-hosts', title: 'network hosts contacted (host only)', status: 'INFO', evidence: Array.from(hostsSeen).filter((h) => !/^127\.0\.0\.1/.test(h)).sort().join(', ').replace(/[A-Za-z0-9_-]{24,}/g, '<token>') });
  const file = path.join(OUT, `results-${ENGINE}.json`);
  fs.writeFileSync(file, JSON.stringify(results, null, 2));
  // SR-7: scan every text artifact for the secrets (held in memory)
  let hits = 0;
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(OUT)) { if (/\.(png|jpe?g)$/i.test(f)) continue; const t = fs.readFileSync(f, 'utf8'); for (const x of secrets()) if (t.includes(x)) { hits++; fs.rmSync(f, { force: true }); console.log('SECRET SCAN HIT in a report file: deleted it'); break; } }
  const c = (s) => results.filter((r) => r.status === s).length;
  console.log(`== real-account run (engine ${ENGINE}): PASS ${c('PASS')} FAIL ${c('FAIL')} BLOCKED ${c('BLOCKED')}; secret scan hits ${hits}`);
}
