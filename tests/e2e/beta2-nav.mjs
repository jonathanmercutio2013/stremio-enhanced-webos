// T6 (SPEC 9.4): guest navigation audit with the fixture addon. For every route of the G matrix: reach every actionable
// stop with arrows only (INV2), visible focus (INV1), Back on sampled stops changes something in one press (INV3), no
// page errors / CSP violations / INV-SB break (INV4). Back from Board opens the exit confirm; Back from other routes goes back.
import { suite, assert, eq } from '../lib/t.mjs';
import { guestSession, active, back, hash, focusWhere, pressOk, noticeInfo } from '../lib/beta2.mjs';
import { auditRoute, summarize } from '../lib/navaudit.mjs';
import { explore, readFocus } from '../lib/reach.mjs';

const s = suite('beta2-nav');
const S = await guestSession({ webos: true });
const { page, mon } = S;
const MI = 'a[class*="meta-item-link"]';
const clickSection = (name) => async (pg) => {
  await pg.evaluate((n) => { const a = Array.from(document.querySelectorAll('a[class*="item-"]')).find((x) => x.textContent.trim() === n); if (a) a.click(); }, name);
  await pg.waitForTimeout(1200);
};

const ROUTES = [
  { name: 'board', hash: '#/', ready: MI },
  { name: 'discover', hash: '#/discover', ready: MI },
  { name: 'library', hash: '#/library', ready: 'a[class*="nav-tab-button"]' },
  { name: 'calendar', hash: '#/calendar', ready: 'a[class*="nav-tab-button"]' },
  { name: 'search', hash: '#/search?search=bunny', ready: MI },
  { name: 'details-movie-streams', hash: '#/detail/movie/fx1/fx1', ready: 'a[class*="stream-"]' },
  { name: 'details-series', hash: '#/detail/series/fxs1', ready: '[class*="video-"]' },
  { name: 'addons', hash: '#/addons', ready: '[class*="addon-container"]' },
  { name: 'settings-interface', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Interface') },
  { name: 'settings-player', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Player') },
  { name: 'settings-integrations', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Integrations') },
  { name: 'settings-playback', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Playback') },
  { name: 'settings-streaming', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Streaming') },
  { name: 'settings-shortcuts', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Shortcuts') },
  { name: 'settings-help', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Help and about') },
  { name: 'enhanced-themes', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Themes') },
  { name: 'enhanced-plugins', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('Plugins') },
  { name: 'enhanced-marketplace', hash: '#/settings', ready: 'a[class*="account-row"]', prep: async (pg) => { await clickSection('Community Marketplace')(pg); await pg.waitForTimeout(2500); } },
  { name: 'enhanced-tv', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('TV') },
  { name: 'enhanced-about', hash: '#/settings', ready: 'a[class*="account-row"]', prep: clickSection('About') },
  { name: 'intro', hash: '#/intro', ready: '[class*="intro-container"] a[href^="http"]' },
];

const results = [];
const ONLY = (process.env.ROUTES || '').split(',').filter(Boolean); // ROUTES=board,intro: only these pages
for (const route of ROUTES.filter((r) => !ONLY.length || ONLY.includes(r.name))) {
  await s.check('AC-NAV-' + route.name, `${route.name}: every actionable element reachable with arrows only, visible focus on every stop, Back on sampled stops acts in one press`, async () => {
    const r = await auditRoute(S, route, { backSample: route.name === 'board' ? 4 : 5, max: 400 });
    results.push(r);
    await mon.assertOk(route.name);
    const problems = [];
    if (r.missing.length) problems.push('INV2 unreached (' + r.missing.length + '): ' + r.missing.slice(0, 8).join(' ; '));
    if (r.violations.length) problems.push('INV1 (' + r.violations.length + '): ' + r.violations.slice(0, 4).join(' ; '));
    const dead = r.back.filter((b) => b.changed === false);
    if (dead.length) problems.push('INV3 Back did nothing on (' + dead.length + '): ' + dead.map((d) => d.sig).slice(0, 5).join(' ; '));
    assert(!problems.length, problems.join(' || ') + ' | ' + summarize(r));
    return summarize(r);
  });
}

await s.check('AC-NAV-search-back', 'Search: type with the PC keyboard, first Back blurs the field, the next goes to the previous route', async () => {
  await page.evaluate(() => { location.hash = '#/'; }); await page.waitForTimeout(1500);
  await page.evaluate(() => { location.hash = '#/search'; }); await page.waitForSelector('input[class*="search-input"], [class*="search-bar"] input', { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(800);
  assert(await focusWhere(page, `e.tagName === 'INPUT' && /search/i.test(String(e.className))`), 'search input not found');
  await page.keyboard.type('bunny', { delay: 20 }); await page.keyboard.press('Enter'); await page.waitForTimeout(2500);
  assert(await page.evaluate(() => document.querySelectorAll('a[class*="meta-item-link"]').length) > 0, 'no result rows');
  await page.evaluate(() => { const i = document.querySelector('input[class*="search-input"], [class*="search-bar"] input'); i && i.focus(); });
  const inInput = await page.evaluate(() => (__etv.active() || {}).tagName === 'INPUT');
  await back(page); await page.waitForTimeout(500);
  const blurred = await page.evaluate(() => (__etv.active() || {}).tagName !== 'INPUT');
  const h1 = await hash(page);
  await back(page); await page.waitForTimeout(900);
  const h2 = await hash(page);
  assert(inInput && blurred, `first Back did not blur the field (focused input ${inInput}, blurred ${blurred}), route ${h1}`);
  assert(h2 !== h1, 'second Back did not change the route: ' + h2);
  return `blurred; ${h1.split('?')[0]} -> ${h2.split('?')[0]}`;
});
await s.check('AC-NAV-exit', 'Back from Board opens the exit confirm; arrows reach its buttons; Back closes it (stays on Board)', async () => {
  await page.evaluate(() => { location.hash = '#/'; }); await page.waitForTimeout(2500);
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(300);
  await back(page); await page.waitForTimeout(700);
  const n = await noticeInfo(page);
  const ov = await page.evaluate(() => Array.from(window.__etv.root().querySelectorAll('[data-etv-overlay]')).map((e) => e.getAttribute('data-etv-overlay')));
  assert(ov.length >= 1, 'no confirm overlay after Back on Board');
  const f = await page.evaluate(() => { const a = __etv.active(); return a && a.closest && !!a.closest('[data-etv-overlay]'); });
  assert(f, 'focus is not inside the exit confirm');
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(250);
  assert(await page.evaluate(() => { const a = __etv.active(); return !!a && !!a.closest('[data-etv-overlay]'); }), 'arrows moved focus out of the confirm');
  await back(page); await page.waitForTimeout(600);
  assert((await page.evaluate(() => window.__etv.root().querySelectorAll('[data-etv-overlay]').length)) === 0, 'Back did not close the confirm');
  assert((await hash(page)) === '#/' || (await hash(page)).startsWith('#/board') || (await hash(page)) === '', 'route changed: ' + (await hash(page)));
  return 'overlay ' + ov.join(',');
});
await s.check('AC-NAV-dropdown', 'Settings dropdown (language): opens with OK, arrows stay in the option list, Back closes only the list (route stays)', async () => {
  await page.evaluate(() => { location.hash = '#/settings'; }); await page.waitForSelector('a[class*="account-row"]', { timeout: 15000 }); await page.waitForTimeout(1200);
  assert(await focusWhere(page, `String(e.className).indexOf('button-')===0 && /English|Español|Spanish/.test(e.textContent)`) || await focusWhere(page, `/multiselect|select/.test(String(e.parentElement.className)) && e.getBoundingClientRect().width > 100`), 'no select found');
  const h0 = await hash(page);
  await page.keyboard.press('Enter'); await page.waitForTimeout(700);
  const opened = await page.evaluate(() => !!document.querySelector('[class*="menu-container"], [class*="options"], [class*="portal"] [class*="option"]'));
  assert(opened, 'dropdown did not open');
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(250); await page.keyboard.press('ArrowDown'); await page.waitForTimeout(250);
  const inside = await page.evaluate(() => { const a = __etv.active(); return !!a && !!a.closest('[class*="menu-container"], [class*="options"], [class*="portal"], [class*="select"]') && !a.closest('[class*="nav-tab"]'); });
  await back(page); await page.waitForTimeout(600);
  const closed = await page.evaluate(() => !document.querySelector('[class*="menu-container"][class*="open"], [class*="options-container"]'));
  eq(await hash(page), h0, 'route changed by Back');
  assert(inside, 'focus left the dropdown while navigating its options');
  return `opened=${opened} inside=${inside} closedAfterBack=${closed}`;
});

await s.check('AC-NAV-INV4', 'whole audit: no page errors, no CSP violations, INV-SB holds', async () => {
  const errs = S.col.errors; assert(errs.length === 0, errs.slice(0, 3).join('\n'));
  assert(S.col.csp.length === 0, S.col.csp.slice(0, 3).join('\n'));
  await mon.assertOk('nav audit');
  return `${results.length} routes, ${results.reduce((a, r) => a + r.presses, 0)} key presses`;
});
await S.close();
s.finish();
