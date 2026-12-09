// beta.12 (src/ui/trailer.ts, src/ui/styles.ts, src/ui/dom.ts), both engines.
// - Detail page: the full description is readable (no 3-line cut), facts and genres are bigger.
// - IMDb rating and genre pills are information: the D-pad never lands on them and the pointer cannot click them.
// - No Like/Love/Share on the TV; Trailer, Add to library and Mark as watched stay.
// - Trailer opens LG's YouTube app (applicationManager launch, only an 11-char id), never Stremio's YouTube player
//   (its iframe API is blocked by the CSP); without the YouTube app, the external-link notice.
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

await s.check('D1', `(${ENGINE}) description: up to 9 lines, bigger text; facts and genres bigger`, async () => {
  const f = await page.evaluate(() => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const d = getComputedStyle(document.querySelector('.description-hxlWz'));
    const fact = getComputedStyle(document.querySelector('.facts-BdLyr .fact-d6mEo'));
    const pill = getComputedStyle(document.querySelector('#test-links .pill-dDgpt'));
    return { clamp: d.webkitLineClamp, desc: parseFloat(d.fontSize) / rem, fact: parseFloat(fact.fontSize) / rem, pill: parseFloat(pill.fontSize) / rem };
  });
  eq(String(f.clamp), '9', 'line clamp');
  assert(f.desc >= 1.25 && f.fact >= 1.5 && f.pill >= 1.15, JSON.stringify(f));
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

await s.check('D3', `(${ENGINE}) no Like, Love or Share; Trailer, Add to library and Mark as watched stay`, async () => {
  const f = await page.evaluate(() => {
    const shown = (el) => !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
    return {
      rate: Array.from(document.querySelectorAll('.rate-button-CqORj')).map(shown),
      share: shown(document.querySelector('.actions-vSzfT .button-obORB.round-zEvda')),
      trailer: shown(document.querySelector('.actions-vSzfT a[href*="#/player/"]')),
      toggles: Array.from(document.querySelectorAll('.actions-vSzfT .toggle-button-DCx8o')).map(shown),
    };
  });
  assert(f.rate.length === 2 && !f.rate.some(Boolean), 'rate ' + f.rate);
  eq(f.share, false, 'share'); eq(f.trailer, true, 'trailer');
  assert(f.toggles.length === 2 && f.toggles.every(Boolean), 'library/watched ' + f.toggles);
  await shot(page, `beta12-detail-${ENGINE}`);
});

await s.check('D4', `(${ENGINE}) Trailer (OK on it) opens the YouTube app with only the video id; the page stays`, async () => {
  await page.evaluate(() => {
    window.__launch = []; window.__launchFail = false; window.__tvStub = !window.webOSSystem; if (!window.webOSSystem && !window.PalmSystem) window.webOSSystem = { identifier: "io.unofficial.stremioenhancedtv" };
    window.webOS = window.webOS || {}; window.webOS.service = { request: (uri, o) => { window.__launch.push({ uri, p: JSON.stringify(o.parameters) }); setTimeout(() => (window.__launchFail ? o.onFailure({}) : o.onSuccess({})), 5); } };
  });
  await page.evaluate(() => document.querySelector('.actions-vSzfT a[href*="#/player/"]').focus());
  await page.keyboard.press('Enter');
  await sleep(1500);
  const f = await page.evaluate(() => ({ hash: location.hash, calls: window.__launch, toasts: Array.from(document.querySelectorAll('[class*="toast"]')).map((t) => t.innerText).join('|') }));
  eq(f.hash, detailHash, 'still on the detail page');
  eq(f.calls.length, 1, 'launch calls');
  eq(f.calls[0].uri, 'luna://com.webos.applicationManager', 'service');
  const p = JSON.parse(f.calls[0].p);
  eq(p.id, 'youtube.leanback.v4', 'app'); assert(/^https:\/\/www\.youtube\.com\/tv\?v=[A-Za-z0-9_-]{11}$/.test(p.params.contentTarget), 'target ' + p.params.contentTarget);
  assert(!/YouTube player/i.test(f.toasts), 'youtube toast: ' + f.toasts);
  assert(!col.csp.some((c) => /youtube/.test(c)), 'csp: ' + col.csp.join(' '));
});

await s.check('D5', `(${ENGINE}) a route to the trailer player (other paths) goes back and opens the app; no YouTube app: the link notice`, async () => {
  const href = await page.evaluate(() => document.querySelector('.actions-vSzfT a[href*="#/player/"]').getAttribute('href'));
  await page.evaluate((h) => { window.__launch = []; window.__launchFail = true; location.hash = h; }, href);
  await sleep(2500);
  const f = await page.evaluate(() => ({ hash: location.hash, n: window.__launch.length, notice: /youtube\.com\/watch\?v=/i.test(document.body.innerText) || !!document.querySelector('[id*="etv-ext"],[class*="etv-ext"]') }));
  eq(f.hash, detailHash, 'back on the detail page');
  eq(f.n, 1, 'launch tried');
  assert(f.notice, 'notice shown');
  await page.keyboard.press('Escape'); await sleep(400);
});

await s.check('P-no-errors', `(${ENGINE}) no page errors`, async () => { eq(col.errors.length, 0, JSON.stringify(col.errors.slice(0, 3))); });
await S.close();
s.finish();
