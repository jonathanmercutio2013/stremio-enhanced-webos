// beta.25 performance changes, both engines.
// - P16: main.js carries no inline copy of the core WASM; the core still starts (early Module, or the file's bytes).
// - P16: a title with 150 sources draws the first ones at once and the rest in idle-time chunks; all of them end up
//   drawn, in order, and the D-pad still walks the list.
// - src/ui/imgsize.ts: a TMDB `original` image is asked as `w1280` (setAttribute and the src property); a failed small
//   image goes back to the original URL; other URLs are untouched.
import { suite, assert, eq } from '../lib/t.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { guestSession } from '../lib/beta2.mjs';

const s = suite('beta25-perf');
const S = await guestSession({ webos: false });
const { page } = S;
const sleep = (ms) => page.waitForTimeout(ms);

await s.check('P1', `(${ENGINE}) the app and its core start with no inline WASM in main.js`, async () => {
  const up = await page.evaluate(() => !!document.querySelector('[class*="horizontal-nav-bar-container-"]'));
  assert(up, 'app not up');
  const early = await page.evaluate(() => { const e = window.__etvEarly || {}; return { path: e.path || null, reason: e.reason || null, ready: typeof e.coreReadyMs === 'number' }; });
  assert(early.ready, 'core not ready: ' + JSON.stringify(early));
  return 'core ready, path ' + early.path + (early.reason ? ' (' + early.reason + ')' : '');
});

await s.check('P2', `(${ENGINE}) 150 sources: few drawn at first, all drawn soon after, in order; the D-pad walks past the first chunk`, async () => {
  await page.keyboard.press('Shift');
  const counts = await page.evaluate(() => new Promise((resolve) => {
    const seen = [];
    location.hash = '#/detail/movie/fxmany/fxmany';
    const t0 = performance.now();
    const tick = () => {
      const n = document.querySelectorAll('[class*="streams-"] a[class*="stream-"]').length;
      if (n && (!seen.length || seen[seen.length - 1][1] !== n)) seen.push([Math.round(performance.now() - t0), n]);
      if (n >= 150 || performance.now() - t0 > 20000) return resolve(seen);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
  assert(counts.length >= 2, 'drawn in one go: ' + JSON.stringify(counts));
  assert(counts[0][1] <= 20, 'first draw has ' + counts[0][1] + ' sources');
  eq(counts[counts.length - 1][1], 150, 'all sources drawn');
  const titles = await page.evaluate(() => Array.from(document.querySelectorAll('[class*="streams-"] a[class*="stream-"]')).map((a) => a.textContent.match(/Source (\d+)/)).map((m) => (m ? +m[1] : 0)));
  eq(titles.every((v, i) => v === i + 1), true, 'order');
  await page.evaluate(() => document.querySelector('[class*="streams-"] a[class*="stream-"]').focus());
  for (let i = 0; i < 24; i++) { await page.keyboard.press('ArrowDown'); await sleep(60); }
  const at = await page.evaluate(() => { const a = document.activeElement; const m = a && a.textContent.match(/Source (\d+)/); return m ? +m[1] : null; });
  assert(at !== null && at > 20, 'focus after 24 x Down: ' + at);
  return 'draws ' + counts.map((c) => c[1] + '@' + c[0] + 'ms').join(' ') + '; focus reached source ' + at;
});

await s.check('P3', `(${ENGINE}) TMDB original images are asked at w1280; other URLs unchanged; a failed small image falls back`, async () => {
  const r = await page.evaluate(() => {
    const a = document.createElement('img'); a.setAttribute('src', 'https://image.tmdb.org/t/p/original/abc.jpg');
    const b = document.createElement('img'); b.src = 'https://proxy.example/x/background/y/t/p/original/def.jpg?k=1';
    const c = document.createElement('img'); c.setAttribute('src', 'https://posters.example/poster-default/tt1.jpg');
    const d = document.createElement('img'); d.setAttribute('src', 'https://image.tmdb.org/t/p/w500/ghi.jpg');
    return { a: a.getAttribute('src'), ao: a.getAttribute('data-etv-orig-src'), b: b.getAttribute('src'), c: c.getAttribute('src'), d: d.getAttribute('src'), co: c.hasAttribute('data-etv-orig-src') };
  });
  eq(r.a, 'https://image.tmdb.org/t/p/w1280/abc.jpg', 'setAttribute');
  eq(r.ao, 'https://image.tmdb.org/t/p/original/abc.jpg', 'original kept for the fallback');
  eq(r.b, 'https://proxy.example/x/background/y/t/p/w1280/def.jpg?k=1', 'src property, proxy path');
  eq(r.c, 'https://posters.example/poster-default/tt1.jpg', 'non-TMDB untouched');
  eq(r.d, 'https://image.tmdb.org/t/p/w500/ghi.jpg', 'sized TMDB untouched');
  eq(r.co, false, 'no marker on untouched');
  const fb = await page.evaluate(() => new Promise((resolve) => {
    const img = document.createElement('img');
    img.setAttribute('src', 'https://127.0.0.1:9/t/p/original/none.jpg'); // the small one fails (closed port)
    document.body.appendChild(img);
    setTimeout(() => { const v = img.getAttribute('src'); img.remove(); resolve(v); }, 4000);
  }));
  eq(fb, 'https://127.0.0.1:9/t/p/original/none.jpg', 'fallback to the original after an error');
});

s.finish();
await S.close();
