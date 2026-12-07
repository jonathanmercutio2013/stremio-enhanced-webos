// T5 (SPEC 9.3): the app never leaves itself. AC-SB1..SB7 (SB8 is static/beta2.mjs). INV-SB is asserted after every step.
import { suite, assert, eq } from '../lib/t.mjs';
import { guestSession, noticeInfo, waitNotice, closeNotice, focusWhere, pressOk, active, dpadTo, back, hash } from '../lib/beta2.mjs';
import { shot } from '../lib/browser.mjs';

const s = suite('beta2-sandbox');
const S = await guestSession({ webos: true });
const { page, mon, fx } = S;
const FOCUS_OPENER = async () => { await page.evaluate(() => { const t = document.querySelector('a[class*="nav-tab-button"]'); t.focus(); }); return (await active(page)).text; };
const gotoRoute = async (h, sel) => { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForSelector(sel, { timeout: 15000 }); await page.waitForTimeout(500); };

/** Shows what notice came up, closes it with Back, asserts INV-SB + one-press close + focus returns. */
async function expectNotice(label, rx, { mustQr } = {}) {
  const n = await waitNotice(page);
  assert(n, label + ': no notice appeared (hash ' + (await hash(page)) + ')');
  assert(rx.test(n.text), label + ': unexpected notice text: ' + n.text.slice(0, 200));
  if (mustQr !== undefined) assert(n.qr === mustQr, label + ': qr=' + n.qr + ' expected ' + mustQr);
  await mon.assertOk(label);
  const closed = await closeNotice(page, 'back');
  assert(closed, label + ': Back did not close the notice');
  await mon.assertOk(label + ' after close');
  return n;
}
const ensureNoNotice = async () => { for (let i = 0; i < 3 && (await noticeInfo(page)); i++) await back(page); };

await s.check('AC-SB1a', 'EnhancedTV.openExternal(url) shows the notice with the exact URL text and a QR >= 280 px; OK closes it and focus returns to the opener; INV-SB holds', async () => {
  await page.evaluate(() => { location.hash = '#/settings'; }); await page.waitForTimeout(800);
  const opener = await FOCUS_OPENER();
  await page.evaluate(() => window.EnhancedTV.openExternal('https://example.com/x?a=b'));
  const n = await waitNotice(page);
  assert(n && n.qr && n.qrW >= 280, 'notice/qr ' + JSON.stringify(n));
  const urlText = await page.evaluate(() => { const e = document.getElementById('etv-notice-url'); return e && e.textContent; });
  eq(urlText, 'https://example.com/x?a=b');
  assert(/Web page not available on the TV/.test(n.text) && /never leaves the app/.test(n.text), n.text);
  await mon.assertOk('openExternal');
  assert(await closeNotice(page, 'ok'), 'OK did not close');
  const a = await active(page);
  assert(a && a.text === opener, 'focus did not return to opener: ' + JSON.stringify(a) + ' vs ' + opener);
  await mon.assertOk('after');
  return 'qr ' + n.qrW + 'px; focus back on ' + opener;
});
await s.check('AC-SB1b', 'platform.openExternal (core facade) rejects EXTERNAL_BLOCKED; no luna applicationManager call, no page', async () => {
  const r = await page.evaluate(async () => { const p = window.EnhancedTV.core.platform; if (typeof p.openExternal !== 'function') return 'not-exposed'; try { await p.openExternal('https://example.com'); return 'resolved'; } catch (e) { return e && e.code; } });
  assert(r === 'EXTERNAL_BLOCKED' || r === 'not-exposed', 'got ' + r);
  await mon.assertOk('platform.openExternal');
  return 'facade: ' + r + ' (the unit suite covers platform.openExternal itself)';
});
await s.check('AC-SB1c', 'Addons "Configure" (fixture addon) -> notice', async () => {
  await page.evaluate(() => { location.hash = '#/addons'; }); await page.waitForTimeout(1500);
  assert(await focusWhere(page, `e.className.indexOf('configure-button')>=0`), 'Configure button not found');
  await pressOk(page);
  const n = await expectNotice('Configure', /Web page not available|opens a web page/);
  return n.text.slice(0, 120);
});
const fbModal = [];
await s.check('AC-SB1d', 'Intro: Facebook / Apple social login buttons show the notice (or are inert) and never navigate', async () => {
  await gotoRoute('#/intro', '[class*="intro-container"] a[href^="http"]');
  const out = [];
  for (const cls of ['facebook-button', 'apple-button']) {
    assert(await focusWhere(page, `String(e.className).indexOf('${cls}')>=0`), cls + ' not found');
    await pressOk(page);
    const n = await noticeInfo(page);
    out.push(cls + ':' + (n ? 'notice' : 'no-notice'));
    if (n) await closeNotice(page);
    await mon.assertOk(cls);
    await page.waitForTimeout(600);
    const modal = await active(page);
    if (modal && /^Cancel$/i.test(modal.text)) { fbModal.push(cls); await pressOk(page); await page.waitForTimeout(500); }
  }
  return out.join(', ');
});
await s.check('AC-NAV-INV3-social', 'Intro social login: the Stremio own "waiting for login" modal (Cancel) closes with ONE Back press (no dead end)', async () => {
  await gotoRoute('#/intro', '[class*="intro-container"] a[href^="http"]');
  assert(await focusWhere(page, `String(e.className).indexOf('facebook-button')>=0`), 'fb btn');
  await pressOk(page); await waitNotice(page); await closeNotice(page); await page.waitForTimeout(700);
  const m = await active(page); assert(m && /^Cancel$/i.test(m.text), 'no login modal: ' + JSON.stringify(m));
  await back(page); await page.waitForTimeout(800);
  const m2 = await active(page);
  const still = m2 && /^Cancel$/i.test(m2.text);
  if (still) { await pressOk(page); await page.waitForTimeout(500); }
  assert(!still, 'BETA2-1: Back does nothing on the Stremio social-login loading modal; only OK on Cancel closes it');
});
await s.check('AC-SB3a', 'Intro terms and privacy links (a target=_blank) -> notice; Enter and click', async () => {
  await gotoRoute('#/intro', '[class*="intro-container"] a[href^="http"]');
  for (const txt of ['Terms and Conditions', 'Privacy Policy']) {
    assert(await focusWhere(page, `e.tagName==='A' && e.textContent.trim()==='${txt}'`), txt + ' link not found');
    await pressOk(page); await expectNotice(txt + ' Enter', /Web page not available/, { mustQr: true });
    await page.evaluate((t) => { Array.from(document.querySelectorAll('a')).find((a) => a.textContent.trim() === t).click(); }, txt);
    await expectNotice(txt + ' click', /Web page not available/, { mustQr: true });
  }
});
await s.check('AC-SB3b', 'Details: IMDb button -> notice (Enter)', async () => {
  await page.evaluate(() => { location.hash = '#/detail/movie/tt1254207'; }); await page.waitForTimeout(3500);
  assert(await focusWhere(page, `String(e.className).indexOf('imdb')>=0`), 'IMDb button not found');
  await pressOk(page);
  const n = await expectNotice('IMDb', /Web page not available/);
  return n.text.slice(0, 100);
});
await s.check('AC-SB3c', 'Settings > Help and about: every link row (Contact support, Terms, Privacy, Source code, credits) -> notice, route stays', async () => {
  await page.evaluate(() => { location.hash = '#/settings'; }); await page.waitForTimeout(1500);
  await page.evaluate(() => Array.from(document.querySelectorAll('a[class*="item-"]')).find((a) => a.textContent.trim() === 'Help and about').click());
  await page.waitForTimeout(900);
  const n = await page.evaluate(() => Array.from(document.querySelectorAll('a[class*="link-row"]')).filter((e) => e.getBoundingClientRect().width > 0).length);
  assert(n >= 4, 'link rows ' + n);
  for (let i = 0; i < n; i++) {
    await page.evaluate((i) => Array.from(document.querySelectorAll('a[class*="link-row"]')).filter((e) => e.getBoundingClientRect().width > 0)[i].focus(), i);
    await pressOk(page);
    const nn = await waitNotice(page, 2500);
    assert(nn, 'link row ' + i + ' showed no notice');
    await mon.assertOk('link row ' + i);
    await closeNotice(page);
    assert((await hash(page)).startsWith('#/settings'), 'route changed: ' + (await hash(page)));
  }
  return n + ' link rows';
});
await s.check('AC-SB6', 'Enhanced About links show the notice; no "Open in the TV browser?" dialog exists in the shipped bundle', async () => {
  await page.evaluate(() => { location.hash = '#/settings'; }); await page.waitForTimeout(1500);
  await page.evaluate(() => Array.from(document.querySelectorAll('a[class*="item-"]')).find((a) => a.textContent.trim() === 'About').click());
  await page.waitForTimeout(900);
  const links = await page.evaluate(() => Array.from(document.querySelectorAll('.etv-link, a.etv-link, [class*="etv-link"], .enhanced-button')).filter((e) => e.getBoundingClientRect().width > 0).map((e) => (e.textContent || '').trim().slice(0, 40)));
  let shown = 0;
  for (let i = 0; i < links.length; i++) {
    if (/check for updates/i.test(links[i])) continue; // not an external link
    await page.evaluate((i) => Array.from(document.querySelectorAll('.etv-link, a.etv-link, [class*="etv-link"], .enhanced-button')).filter((e) => e.getBoundingClientRect().width > 0)[i].focus(), i);
    await pressOk(page);
    const nn = await waitNotice(page, 1800);
    if (nn) { shown++; assert(!/Open in the TV browser/i.test(nn.text), 'old confirm text'); await closeNotice(page); }
    await mon.assertOk('about link ' + links[i]);
  }
  assert(shown >= 1, 'no About link showed a notice; links=' + links.join('|'));
  const hasOld = await page.evaluate(() => /Open in the TV browser/i.test(document.documentElement.innerHTML));
  assert(!hasOld, 'old confirm dialog text present in DOM');
  return 'links ' + links.join(', ') + '; notices ' + shown;
});

// ---- AC-SB2: fixture streams, with the D-pad ----
await s.check('AC-SB2', 'fixture streams via D-pad: web page -> stream notice (nothing opens); stremio detail link -> in-app route; no-route stremio -> unsupported notice; playable -> #/player', async () => {
  await page.evaluate(() => { location.hash = '#/detail/movie/fx1/fx1'; }); await page.waitForSelector('a[class*="stream-"]', { timeout: 20000 }); await page.waitForTimeout(800);
  const rows = await page.evaluate(() => Array.from(document.querySelectorAll('a[class*="stream-"]')).map((a) => a.getAttribute('target') + '|' + a.getAttribute('href').slice(0, 30)));
  assert(rows.length === 4, 'stream rows ' + JSON.stringify(rows));
  const out = [];
  // web page
  assert(await dpadTo(page, 'a[href="https://example.com/page"]', { max: 30 }), 'D-pad could not reach the web stream');
  await page.keyboard.press('Enter');
  const n = await waitNotice(page);
  assert(n && /This source opens a web page and can't play in the app/.test(n.text) && n.qr, 'stream notice: ' + JSON.stringify(n));
  assert(/Web page|opens a web page/.test(n.text) && (await page.evaluate(() => document.getElementById('etv-notice-url').textContent)) === 'https://example.com/page', 'url text');
  await mon.assertOk('web stream'); assert(await closeNotice(page, 'back'), 'Back'); out.push('web:stream-notice');
  assert((await hash(page)).startsWith('#/detail/movie/fx1'), 'route changed ' + (await hash(page)));
  // no route
  assert(await dpadTo(page, 'a[href="stremio:///nowhere"]', { max: 30 }), 'D-pad could not reach noroute stream');
  await page.keyboard.press('Enter');
  const n2 = await waitNotice(page); assert(n2 && /can't be opened on the TV/.test(n2.text), 'unsupported: ' + JSON.stringify(n2));
  await mon.assertOk('noroute'); assert(await closeNotice(page, 'ok')); out.push('noroute:unsupported');
  // other streams unaffected: playable
  assert(await dpadTo(page, 'a[href^="#/player/"]', { max: 30 }), 'D-pad could not reach the playable stream');
  await page.keyboard.press('Enter'); await page.waitForTimeout(2500);
  assert((await hash(page)).startsWith('#/player'), 'playable stream did not open the player: ' + (await hash(page))); out.push('playable:player');
  await mon.assertOk('playable'); await back(page); await page.waitForTimeout(1500);
  // stremio link
  assert((await hash(page)).startsWith('#/detail/movie/fx1'), 'Back from player: ' + (await hash(page)));
  assert(await dpadTo(page, 'a[href="stremio:///detail/movie/tt1254207"]', { max: 30 }), 'D-pad could not reach the stremio stream');
  await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
  eq(await hash(page), '#/detail/movie/tt1254207'); out.push('stremio:route');
  await mon.assertOk('stremio link');
  return out.join('; ');
});

// ---- AC-SB4: injected anchors ----
const injectA = (attrs, text = 'x') => page.evaluate(({ attrs, text }) => {
  document.querySelectorAll('[data-t-inj]').forEach((e) => e.remove());
  const a = document.createElement('a'); a.setAttribute('data-t-inj', '1'); a.id = 'tinj';
  for (const k of Object.keys(attrs)) a.setAttribute(k, attrs[k]);
  a.textContent = text; a.style.cssText = 'position:fixed;left:10px;top:10px;z-index:99999;background:#fff;color:#000;padding:4px';
  document.body.appendChild(a); return true;
}, { attrs, text });
const CASES = [
  ['https no target', { href: 'https://example.com' }, /Web page not available/],
  ['https target=_blank', { href: 'https://example.com', target: '_blank' }, /Web page not available/],
  ['file://', { href: 'file:///C:/x.html' }, /can't be opened on the TV/],
  ['javascript:', { href: 'javascript:void(0)' }, /can't be opened on the TV/],
  ['magnet:', { href: 'magnet:?xt=urn:btih:0' }, /can't be opened on the TV/],
  ['mailto:', { href: 'mailto:a@b.c' }, /can't be opened on the TV/],
  ['download data:', { href: 'data:text/plain,x', download: 'x.txt' }, /Downloads and external players are not available/],
  ['stremio:///nowhere', { href: 'stremio:///nowhere' }, /can't be opened on the TV/],
];
for (const [name, attrs, rx] of CASES) {
  await s.check('AC-SB4 ' + name, `injected <a ${JSON.stringify(attrs)}> blocked with the right notice on Enter and on click`, async () => {
    const hBefore = await hash(page);
    await injectA(attrs);
    await page.evaluate(() => document.getElementById('tinj').focus());
    await page.keyboard.press('Enter');
    const n = await waitNotice(page, 3000); assert(n && rx.test(n.text), 'Enter: ' + (n ? n.text.slice(0, 160) : 'no notice'));
    await mon.assertOk(name + ' Enter'); assert(await closeNotice(page, 'back'), 'close');
    await page.evaluate(() => document.getElementById('tinj').click());
    const n2 = await waitNotice(page, 3000); assert(n2 && rx.test(n2.text), 'click: ' + (n2 ? n2.text.slice(0, 160) : 'no notice'));
    await mon.assertOk(name + ' click'); assert(await closeNotice(page, 'back'), 'close2');
    eq(await hash(page), hBefore, 'hash changed');
  });
}
await s.check('AC-SB4 stremio route', 'stremio:///detail/movie/tt1254207 -> #/detail/movie/tt1254207 (Enter and click)', async () => {
  for (const mode of ['enter', 'click']) {
    await page.evaluate(() => { location.hash = '#/calendar'; }); await page.waitForTimeout(700);
    await injectA({ href: 'stremio:///detail/movie/tt1254207' });
    await page.evaluate(() => document.getElementById('tinj').focus());
    if (mode === 'enter') await page.keyboard.press('Enter'); else await page.evaluate(() => document.getElementById('tinj').click());
    await page.waitForTimeout(800);
    eq(await hash(page), '#/detail/movie/tt1254207', mode);
    assert(!(await noticeInfo(page)), 'unexpected notice');
  }
  await mon.assertOk('stremio route');
});
await s.check('AC-SB4 in-app hash', '#/discover with and without target=_blank navigates inside the app', async () => {
  for (const attrs of [{ href: '#/discover' }, { href: '#/discover', target: '_blank' }]) {
    await page.evaluate(() => { location.hash = '#/calendar'; }); await page.waitForTimeout(600);
    await injectA(attrs);
    await page.evaluate(() => document.getElementById('tinj').focus()); await page.keyboard.press('Enter'); await page.waitForTimeout(700);
    assert((await hash(page)).startsWith('#/discover'), JSON.stringify(attrs) + ' -> ' + (await hash(page)));
    assert(!(await noticeInfo(page)), 'notice shown for in-app link');
  }
  await mon.assertOk('hash links');
});
await s.check('AC-SB4 detached', '.click() on a detached anchor (download helper style) is blocked', async () => {
  await page.evaluate(() => { const a = document.createElement('a'); a.href = 'https://example.com/file.zip'; a.download = 'f.zip'; a.click(); });
  const n = await waitNotice(page, 2500); assert(n && /Downloads and external players/.test(n.text), JSON.stringify(n));
  await mon.assertOk('detached download'); await closeNotice(page);
  await page.evaluate(() => { const a = document.createElement('a'); a.href = 'https://example.com/y'; a.click(); });
  const n2 = await waitNotice(page, 2500); assert(n2 && /Web page not available/.test(n2.text), JSON.stringify(n2));
  await mon.assertOk('detached https'); await closeNotice(page);
});
await s.check('AC-SB4 form', 'a form that posts to https is blocked (submit button, requestSubmit(), submit()); the page does not navigate', async () => {
  const mk = () => page.evaluate(() => { document.querySelectorAll('[data-t-inj]').forEach((e) => e.remove()); const f = document.createElement('form'); f.setAttribute('data-t-inj', '1'); f.method = 'post'; f.action = 'https://example.com/post'; f.innerHTML = '<input name=q value=1><button id=tsub type=submit>go</button>'; f.style.cssText = 'position:fixed;left:10px;top:10px;z-index:99999;background:#fff'; document.body.appendChild(f); });
  for (const how of ['button', 'requestSubmit', 'submit']) {
    await mk();
    await page.evaluate((how) => { const f = document.querySelector('[data-t-inj]'); if (how === 'button') document.getElementById('tsub').click(); else if (how === 'requestSubmit') f.requestSubmit(); else f.submit(); }, how);
    const n = await waitNotice(page, 2500); assert(n, how + ': no notice');
    await mon.assertOk('form ' + how); await closeNotice(page);
  }
});
await s.check('AC-SB5', 'window.open(url) returns null and shows the notice; assigning window.open does not replace it; descriptor locked; native open never reached', async () => {
  const r = await page.evaluate(() => { const v = window.open('https://example.com/w'); const d = Object.getOwnPropertyDescriptor(window, 'open'); return { v, w: d.writable, c: d.configurable }; });
  assert(r.v === null && r.w === false && r.c === false, JSON.stringify(r));
  const n = await waitNotice(page, 2500); assert(n && /Web page not available/.test(n.text), JSON.stringify(n)); await closeNotice(page);
  const r2 = await page.evaluate(() => { try { window.open = function () { window.__hijack = 1; return {}; }; } catch (e) { /* strict */ } let thrown = null; try { Object.defineProperty(window, 'open', { value: function () {} }); } catch (e) { thrown = e.name; } return { thrown, v: window.open('https://example.com/w2'), hijack: window.__hijack || 0 }; });
  assert(r2.v === null && !r2.hijack && r2.thrown === 'TypeError', JSON.stringify(r2));
  const n2 = await waitNotice(page, 2500); assert(n2, 'no notice after reassign attempt'); await closeNotice(page);
  await mon.assertOk('window.open');
  return JSON.stringify(r) + ' ' + JSON.stringify(r2);
});
await s.check('AC-SB7a', 'notice: OK and Back close it, one press each; a second request while open is ignored', async () => {
  await page.evaluate(() => window.EnhancedTV.openExternal('https://example.com/a'));
  await waitNotice(page);
  await page.evaluate(() => { window.EnhancedTV.openExternal('https://example.com/second'); window.open('https://example.com/third'); });
  await page.waitForTimeout(400);
  const cnt = await page.evaluate(() => window.__etv.root().querySelectorAll('[data-etv-overlay="external-notice"]').length);
  eq(cnt, 1, 'notices open');
  assert((await page.evaluate(() => document.getElementById('etv-notice-url').textContent)) === 'https://example.com/a', 'second request replaced the first');
  assert(await closeNotice(page, 'back'), 'Back did not close with one press');
  await page.evaluate(() => window.EnhancedTV.openExternal('https://example.com/b'));
  await waitNotice(page); assert(await closeNotice(page, 'ok'), 'OK did not close');
});
await s.check('AC-SB7b', 'URL over 1000 bytes: text shown (first 600 chars + "… (truncated)" marker (SEC-B2-3)), no QR', async () => {
  const url = 'https://example.com/' + 'a'.repeat(1100);
  await page.evaluate((u) => window.EnhancedTV.openExternal(u), url);
  const n = await waitNotice(page);
  assert(n && n.qr === false, 'qr present for long URL: ' + JSON.stringify(n && n.qr));
  const t = await page.evaluate(() => document.getElementById('etv-notice-url').textContent);
  assert(t.length === 600 + '… (truncated)'.length && t.endsWith('… (truncated)') && url.startsWith(t.slice(0, 600)), 'text length ' + t.length);
  assert(/too long for a QR/.test(n.text), 'no explanatory text');
  await closeNotice(page);
});
await s.check('AC-SB7c', 'Stremio warning wrapper shows the decoded target + "unverified" and encodes the decoded target', async () => {
  const target = 'https://evil.example/path?x=1&y=2';
  await page.evaluate((t) => window.EnhancedTV.openExternal('https://www.stremio.com/warning#' + encodeURIComponent(t)), target);
  const n = await waitNotice(page);
  const t = await page.evaluate(() => document.getElementById('etv-notice-url').textContent);
  eq(t, target); assert(/Stremio marks this site as unverified/.test(n.text) && n.qr, n.text);
  await closeNotice(page);
});
await s.check('AC-SB7d', 'text content is inert: markup in the URL is shown as text, never parsed', async () => {
  await page.evaluate(() => window.EnhancedTV.openExternal('https://example.com/<img src=x onerror=window.__xss=1>'));
  const n = await waitNotice(page);
  const r = await page.evaluate(() => ({ xss: window.__xss || 0, imgs: window.__etv.root().querySelectorAll('#etv-notice-url img').length }));
  eq(r, { xss: 0, imgs: 0 }); await closeNotice(page);
});
await s.check('AC-SB-nodialog', 'dist bundle has no "Open in the TV browser" dialog, no applicationManager, no com.webos.app.browser', async () => {
  const fs = await import('node:fs'); const path = await import('node:path');
  const f = path.join(S.info.appDir, 'enhanced-tv', 'enhanced-tv.js');
  const src = fs.readFileSync(f, 'utf8');
  for (const rx of [/Open in the TV browser/i, /applicationManager/, /com\.webos\.app\.browser/]) assert(!rx.test(src), 'found ' + rx);
});
await s.check('AC-SB-INV', 'INV-SB over the whole suite: no new page, main frame only changed its hash, no applicationManager luna call, native window.open never reached; no page errors, no CSP violations', async () => {
  await mon.assertOk('suite end');
  const errs = S.col.errors; assert(errs.length === 0, errs.slice(0, 3).join('\n'));
  assert(S.col.csp.length === 0, S.col.csp.slice(0, 3).join('\n'));
  return 'navs ' + mon.navs.length + ' pages ' + mon.newPages.length;
});
await S.close();
s.finish();
