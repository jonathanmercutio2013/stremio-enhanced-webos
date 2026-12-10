// beta.12 (src/ui/trailer.ts, src/ui/styles.ts, src/ui/dom.ts), both engines.
// - Detail page: the full description is readable (no 3-line cut), facts and genres are bigger.
// - IMDb rating and genre pills are information: the D-pad never lands on them and the pointer cannot click them.
// - No Share on the TV; Trailer, Add to library, Mark as watched, Like and Love stay (beta.13: Like/Love restored).
// - beta.13: Trailer shows the QR notice for the YouTube link (only an 11-char id), never Stremio's YouTube player
//   (its iframe API is blocked by the CSP) and never another app.
// - beta.14: the side info panel (Discover, Library): bigger text, full description, IMDb and genres information only.
// - beta.13: on a movie page, Back from the source list stays on the movie (focus on its buttons, card hidden).
import { suite, assert, eq } from '../lib/t.mjs';
import { shot } from '../lib/browser.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { lifecycleSession } from '../lib/beta3.mjs';

const s = suite('beta12-detail');
const S = await lifecycleSession({ webos: false });
const { page, col } = S;
const sleep = (ms) => page.waitForTimeout(ms);
await page.keyboard.press('Shift'); await sleep(150);
await page.evaluate(() => document.querySelectorAll('[class*="meta-item-container-"] a')[2].focus());
await page.keyboard.press('Enter');
await page.waitForFunction(() => /#\/detail\//.test(location.hash) && document.querySelector('.actions-vSzfT a[href*="#/player/"]'), null, { timeout: 30000 });
await sleep(2500);
const detailHash = await page.evaluate(() => location.hash);
// Fake genre pills and rating buttons (the guest catalog item has none), placed where Stremio puts them.
await page.evaluate(() => {
  const hero = document.querySelector('.hero-xD2Bo');
  const l = document.createElement('div'); l.className = 'links-GQ67V links-r016z'; l.id = 'test-links';
  l.innerHTML = '<div class="label-OYVH9">Genres</div><div class="pills-IY6AP"><a class="pill-dDgpt button-container-zVLH6" tabindex="0" href="#/discover">Drama</a></div>';
  hero.insertBefore(l, hero.querySelector('.spacer-nRrcv'));
  const g = document.createElement('div'); g.className = 'group-HhJHU'; g.id = 'test-rate';
  g.innerHTML = '<div class="rate-button-CqORj button-container-zVLH6" tabindex="0" aria-label="Like"></div><div class="rate-button-CqORj button-container-zVLH6" tabindex="0" aria-label="Love"></div>';
  document.querySelector('.actions-vSzfT .secondary-N5zdR').appendChild(g);
});
await sleep(400);

await s.check('D1', `(${ENGINE}) description: up to 8 lines, bigger text; facts and genres bigger`, async () => {
  const f = await page.evaluate(() => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const d = getComputedStyle(document.querySelector('.description-hxlWz'));
    const fact = getComputedStyle(document.querySelector('.facts-BdLyr .fact-d6mEo'));
    const pill = getComputedStyle(document.querySelector('#test-links .pill-dDgpt'));
    return { clamp: d.webkitLineClamp, desc: parseFloat(d.fontSize) / rem, fact: parseFloat(fact.fontSize) / rem, pill: parseFloat(pill.fontSize) / rem };
  });
  eq(String(f.clamp), '6', 'line clamp (beta.19: 6)');
  assert(f.desc >= 1.65 && f.fact >= 1.5 && f.pill >= 1.15, JSON.stringify(f));
});

await s.check('D2', `(${ENGINE}) IMDb rating and genre pills: not reachable with the D-pad, not clickable with the pointer`, async () => {
  const f = await page.evaluate(() => ({ imdb: getComputedStyle(document.querySelector('.imdb-RkdxN')).pointerEvents, pill: getComputedStyle(document.querySelector('#test-links .pill-dDgpt')).pointerEvents }));
  eq(f.imdb, 'none', 'imdb pointer'); eq(f.pill, 'none', 'pill pointer');
  await page.evaluate(() => document.querySelector('.actions-vSzfT a[href*="#/player/"]').focus());
  const seen = [];
  for (const k of ['ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowUp']) {
    await page.keyboard.press(k); await sleep(250);
    seen.push(await page.evaluate(() => { const a = document.activeElement; return a ? String(a.className).slice(0, 30) : ''; }));
  }
  assert(!seen.some((c) => /imdb-|pill-/.test(c)), 'focus visited ' + seen.join(' | '));
});

await s.check('D3', `(${ENGINE}) no Share; Trailer, Add to library, Mark as watched, Like and Love stay`, async () => {
  const f = await page.evaluate(() => {
    const shown = (el) => !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
    return {
      rate: Array.from(document.querySelectorAll('.rate-button-CqORj')).map(shown),
      share: shown(document.querySelector('.actions-vSzfT .button-obORB.round-zEvda')),
      trailer: shown(document.querySelector('.actions-vSzfT a[href*="#/player/"]')),
      toggles: Array.from(document.querySelectorAll('.actions-vSzfT .toggle-button-DCx8o')).map(shown),
    };
  });
  assert(f.rate.length === 2 && f.rate.every(Boolean), 'rate ' + f.rate);
  eq(f.share, false, 'share'); eq(f.trailer, true, 'trailer');
  assert(f.toggles.length === 2 && f.toggles.every(Boolean), 'library/watched ' + f.toggles);
  await shot(page, `beta12-detail-${ENGINE}`);
});

const noticeState = () => page.evaluate(() => {
  const u = document.getElementById('etv-notice-url');
  return { hash: location.hash, url: u ? u.textContent : null, luna: (window.__lunaCalls || []).filter((c) => /applicationManager/.test(c.uri)).length, toasts: Array.from(document.querySelectorAll('[class*="toast"]')).map((t) => t.innerText).join('|') };
});
const closeNotice = async () => { await page.keyboard.press('Enter'); await sleep(500); if ((await noticeState()).url) { await page.keyboard.press('Escape'); await sleep(500); } };

await s.check('D4', `(${ENGINE}) Trailer (OK on it): the QR notice with the YouTube link; the page stays; no other app`, async () => {
  await page.evaluate(() => document.querySelector('.actions-vSzfT a[href*="#/player/"]').focus());
  await page.keyboard.press('Enter');
  await sleep(1500);
  const f = await noticeState();
  eq(f.hash, detailHash, 'still on the detail page');
  assert(/^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/.test(f.url || ''), 'notice url ' + f.url);
  eq(f.luna, 0, 'applicationManager calls');
  assert(!/YouTube player/i.test(f.toasts), 'youtube toast: ' + f.toasts);
  assert(!col.csp.some((c) => /youtube/.test(c)), 'csp: ' + col.csp.join(' '));
  await closeNotice();
  eq((await noticeState()).url, null, 'notice closed');
});

await s.check('D5', `(${ENGINE}) a route to the trailer player (other paths) goes back to the page and shows the notice`, async () => {
  const href = await page.evaluate(() => document.querySelector('.actions-vSzfT a[href*="#/player/"]').getAttribute('href'));
  await page.evaluate((h) => { location.hash = h; }, href);
  await sleep(2500);
  const f = await noticeState();
  eq(f.hash, detailHash, 'back on the detail page');
  assert(/youtube\.com\/watch\?v=/.test(f.url || ''), 'notice url ' + f.url);
  await closeNotice();
});

await s.check('D6', `(${ENGINE}) movie page: Back on a source stays on the movie (focus on its buttons, info card hidden); a second Back leaves`, async () => {
  const back = () => page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'GoBack', keyCode: 461, bubbles: true })));
  await page.evaluate(() => document.querySelector('.streams-SXFDX a.stream-gtKed').focus());
  await sleep(300);
  await back(); await sleep(700);
  const f = await page.evaluate(() => { const c = document.getElementById('etv-stream-info'); return { hash: location.hash, inActions: !!(document.activeElement && document.activeElement.closest('.actions-vSzfT')), card: c ? getComputedStyle(c).display : 'none' }; });
  eq(f.hash, detailHash, 'still on the movie');
  eq(f.inActions, true, 'focus on the movie buttons');
  eq(f.card, 'none', 'info card hidden');
  await back(); await sleep(1500);
  const h2 = await page.evaluate(() => location.hash);
  assert(h2 !== detailHash, 'second Back left the page: ' + h2);
});

await s.check('D7', `(${ENGINE}) side info panel (Discover): full description in bigger text, same width; IMDb not reachable or clickable`, async () => {
  await page.evaluate(() => { location.hash = '#/discover'; });
  await page.waitForFunction(() => document.querySelector('[class*="meta-item-container-"]'), null, { timeout: 30000 });
  await sleep(2500);
  await page.evaluate(() => document.querySelector('[class*="meta-item-container-"]').click());
  await page.waitForFunction(() => document.querySelector('.meta-preview-cxfDT .description-ttBdo'), null, { timeout: 15000 });
  await sleep(800);
  const f = await page.evaluate(() => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const d = document.querySelector('.meta-preview-cxfDT .description-ttBdo'); const cs = getComputedStyle(d);
    const fact = getComputedStyle(document.querySelector('.meta-preview-cxfDT .fact-d6mEo'));
    const imdb = document.querySelector('.meta-preview-cxfDT .imdb-RkdxN');
    return { desc: parseFloat(cs.fontSize) / rem, clamp: cs.webkitLineClamp, fact: parseFloat(fact.fontSize) / rem, full: d.scrollHeight <= d.clientHeight + 2, w: document.querySelector('.meta-preview-cxfDT').getBoundingClientRect().width / rem, imdb: imdb ? getComputedStyle(imdb).pointerEvents : 'none' };
  });
  assert(f.desc >= 1.25 && f.fact >= 1.35, 'sizes ' + JSON.stringify(f));
  assert(f.clamp === 'none' || f.clamp === 'unset' || f.clamp === '', 'clamp ' + f.clamp);
  assert(f.full, 'description cut');
  assert(f.w < 32, 'panel width changed ' + f.w);
  eq(f.imdb, 'none', 'imdb pointer');
  await page.evaluate(() => document.querySelector('.meta-preview-cxfDT .actions-XXeeX [tabindex="0"]').focus());
  const seen = [];
  for (const k of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowUp']) { await page.keyboard.press(k); await sleep(250); seen.push(await page.evaluate(() => String((document.activeElement || {}).className || '').slice(0, 30))); }
  assert(!seen.some((c) => /imdb-|pill-/.test(c)), 'focus visited ' + seen.join(' | '));
  await shot(page, `beta14-preview-${ENGINE}`);
});

await s.check('P-no-errors', `(${ENGINE}) no page errors`, async () => { eq(col.errors.length, 0, JSON.stringify(col.errors.slice(0, 3))); });
await S.close();
s.finish();
