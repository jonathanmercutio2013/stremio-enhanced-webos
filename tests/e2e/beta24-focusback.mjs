// beta.24 (src/ui/keys.ts markFocus / restoreFocusMark), both engines.
// - Board: open a poster further down / right with the D-pad, Back -> the focus is on that same poster (same row), not on
//   the Board icon of the nav bar.
// - Search: the same for a search result.
// - Coming to the Board from the nav bar (not from a title page) leaves the focus where the user put it.
// - The on-screen Back button of the title page (Stremio changes the route with pushState: no oldURL) does the same.
// - While the poster is awaited, the focus never visits the nav bar (the Home item flashed gold on the TV).
import { suite, assert, eq } from '../lib/t.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { guestSession } from '../lib/beta2.mjs';
import { dpadTo, back } from '../lib/browser.mjs';

const s = suite('beta24-focusback');
const S = await guestSession({ webos: true });
const { page } = S;
const sleep = (ms) => page.waitForTimeout(ms);
const NAV = '[class*="vertical-nav-bar"], [class*="horizontal-nav-bar"], nav';
const focused = () => page.evaluate((NAV) => { const a = window.__etv.active(); if (!a || a === document.body) return null; const l = a.closest('a[href]'); const row = a.closest('[class*="board-row"], [class*="search-row"], [class*="meta-row"]'); const t = row && row.querySelector('[class*="title"]');
  return { href: l ? l.getAttribute('href') : null, row: t ? t.textContent.trim() : '', nav: !!a.closest(NAV), hash: location.hash }; }, NAV);
const pick = (rowIdx, itemIdx) => page.evaluate(([r, i]) => {
  document.querySelectorAll('[data-t-target]').forEach((e) => e.removeAttribute('data-t-target'));
  const root = document.querySelector('.route-container:last-child') || document;
  const rows = Array.from(root.querySelectorAll('[class*="board-row"], [class*="search-row"], [class*="meta-row"]')).filter((x) => x.querySelector('a[class*="meta-item"]') && x.offsetParent !== null);
  const row = rows[Math.min(r, rows.length - 1)]; if (!row) return null;
  const items = Array.from(row.querySelectorAll('a[class*="meta-item"]')); const a = items[Math.min(i, items.length - 1)];
  a.setAttribute('data-t-target', '1'); return { rows: rows.length, items: items.length, href: a.getAttribute('href') };
}, [rowIdx, itemIdx]);
const waitHash = (rx, ms = 15000) => page.waitForFunction((src) => new RegExp(src).test(location.hash), rx.source, { timeout: ms });
const openAndBack = async (rowIdx, itemIdx, label, how = 'remote') => {
  const p = await pick(rowIdx, itemIdx);
  assert(p, label + ': no poster rows');
  assert(await dpadTo(page, '[data-t-target]', { max: 40 }), label + ': poster not reachable with arrows');
  const before = await focused();
  assert(before && before.href && !before.nav, label + ': focus before ' + JSON.stringify(before));
  const listHash = await page.evaluate(() => location.hash);
  await page.keyboard.press('Enter');
  await waitHash(/^#\/detail\//); await sleep(2500);
  // count focus landing on a nav bar item once the list route is back (Stremio itself focuses the search box of the
  // Search route for a moment; that box sits in the top bar but is not a nav item, so it is not counted)
  await page.evaluate(([h, NAV]) => { window.__navHits = []; window.addEventListener('focusin', (e) => { const t = e.composedPath()[0]; if (location.hash === h && t && t.closest && t.closest(NAV) && !(t.matches && t.matches('input'))) window.__navHits.push(t.getAttribute('href') || t.className); }, true); }, [listHash, NAV]);
  if (how === 'screen') {
    const ok = await page.evaluate(() => { const b = Array.from(document.querySelectorAll('[class*="back-button-container"]')).find((x) => x.offsetParent !== null); if (b) b.setAttribute('data-t-back', '1'); return !!b; });
    assert(ok, label + ': no on-screen Back button on the title page');
    await page.evaluate(() => document.querySelector('[data-t-back]').focus()); await sleep(300);
    await page.keyboard.press('Enter');
  } else await back(page);
  await page.waitForFunction((h) => location.hash === h, listHash, { timeout: 15000 });
  await sleep(4500);
  const after = await focused();
  assert(after && !after.nav, label + ': focus went to the nav bar / nowhere: ' + JSON.stringify(after));
  eq(after.href, before.href, label + ' href');
  eq(after.row, before.row, label + ' row');
  const hits = await page.evaluate(() => window.__navHits);
  eq(hits.length, 0, label + ': focus visited the nav bar on the way back ' + JSON.stringify(hits));
  return `${p.rows} rows; ${how} Back on ${before.row || '(row)'} -> same poster, nav bar never focused`;
};

await page.keyboard.press('Shift');
await s.check('F1', `(${ENGINE}) Board: Back from a title page puts the focus on the poster it was opened from`, async () => {
  await page.evaluate(() => { location.hash = '#/'; }); await page.waitForSelector('a[class*="meta-item"]', { timeout: 30000 }); await sleep(2500);
  return openAndBack(1, 2, 'board');
});

await s.check('F2', `(${ENGINE}) Search: Back from a title page puts the focus on the result it was opened from`, async () => {
  await page.evaluate(() => { location.hash = '#/search?search=fixture'; });
  await page.waitForSelector('.route-container:last-child a[class*="meta-item"]', { state: 'attached', timeout: 30000 }); await sleep(3000);
  // the search box has the focus: start from the first result, as after pressing Down from the box
  await page.evaluate(() => document.querySelector('.route-container:last-child a[class*="meta-item"]').focus()); await sleep(300);
  return openAndBack(0, 1, 'search');
});

await s.check('F4', `(${ENGINE}) Board: the on-screen Back button of the title page also puts the focus back on the poster`, async () => {
  await page.evaluate(() => { location.hash = '#/'; }); await page.waitForSelector('a[class*="meta-item"]', { timeout: 30000 }); await sleep(2500);
  await page.evaluate(() => document.querySelector('.route-container:last-child a[class*="meta-item"]').focus()); await sleep(300);
  return openAndBack(1, 3, 'board-screen', 'screen');
});

await s.check('F3', `(${ENGINE}) Board opened from the nav bar (not from a title page): the focus stays where the user put it`, async () => {
  await page.evaluate(() => { location.hash = '#/settings'; }); await sleep(2500);
  const nav = await page.evaluate(() => { const a = Array.from(document.querySelectorAll('[class*="nav-bar"] a[href="#/"], nav a[href="#/"]')).find((x) => x.offsetParent !== null); if (a) a.setAttribute('data-t-target2', '1'); return !!a; });
  assert(nav, 'no Board item in the nav bar');
  await page.evaluate(() => document.querySelector('[data-t-target2]').focus());
  await page.keyboard.press('Enter'); await waitHash(/^#\/?$/); await sleep(3000);
  const f = await focused();
  assert(f && f.nav, 'focus left the nav bar: ' + JSON.stringify(f));
});

await S.close();
s.finish();
