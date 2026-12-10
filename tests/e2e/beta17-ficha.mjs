// beta.17 (src/ui/ficha.ts, src/ui/keys.ts, src/ui/styles.ts), both engines.
// - Detail page: the description is cut at 8 lines; when cut, a "See more" button appears under it (D-pad reachable,
//   gold ring/fill focus); a short description has no button.
// - See more opens the card (#etv-ficha, overlay shadow root): title or logo, facts, genres, the full overview in a box
//   that ▲/▼ scroll (at the top, ▲ goes to Close), cast and credits from the meta; Back closes it and focus returns to See more; the page stays.
import { suite, assert, eq } from '../lib/t.mjs';
import { shot } from '../lib/browser.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { lifecycleSession } from '../lib/beta3.mjs';

const s = suite('beta17-ficha');
const S = await lifecycleSession({ webos: false });
const { page, col } = S;
const sleep = (ms) => page.waitForTimeout(ms);
const LONG = 'After the war, a weary hero sails home across a sea full of monsters and gods. '.repeat(18);
const ficha = () => page.evaluate(() => {
  const host = Array.from(document.querySelectorAll('body *')).find((e) => e.shadowRoot && e.shadowRoot.getElementById('etv-ficha'));
  const f = host && host.shadowRoot.getElementById('etv-ficha');
  if (!f) return null;
  const a = host.shadowRoot.activeElement;
  const box = f.querySelector('.etv-ficha-desc');
  return {
    title: (f.querySelector('.etv-ficha-logo') || {}).alt || (f.querySelector('.etv-ficha-title') || {}).textContent || '',
    facts: f.querySelector('.etv-ficha-facts').textContent, desc: box.textContent.length,
    heads: Array.from(f.querySelectorAll('.etv-ficha-h')).map((x) => x.textContent),
    people: f.querySelectorAll('.etv-ficha-person').length,
    active: a ? String(a.className) : '', scrollTop: box.scrollTop, canScroll: box.scrollHeight > box.clientHeight,
    focusShadow: a ? getComputedStyle(a).boxShadow : '', focusOutline: a ? getComputedStyle(a).outlineStyle : '',
  };
});
const fichaEval = (fn) => page.evaluate(fn);

await page.keyboard.press('Shift'); await sleep(150);
await page.evaluate(() => document.querySelectorAll('[class*="meta-item-container-"] a')[2].focus());
await page.keyboard.press('Enter');
await page.waitForFunction(() => /#\/detail\//.test(location.hash) && document.querySelector('.hero-xD2Bo .description-hxlWz'), null, { timeout: 30000 });
await sleep(2500);
const detailHash = await page.evaluate(() => location.hash);

await s.check('F1', `(${ENGINE}) long description: cut at 8 lines with a "See more" button reachable by D-pad (ring/fill, no box)`, async () => {
  await page.evaluate((t) => { document.querySelector('.hero-xD2Bo .description-hxlWz').textContent = t; }, LONG);
  await sleep(900);
  const f = await page.evaluate(() => { const d = document.querySelector('.hero-xD2Bo .description-hxlWz'); const b = document.getElementById('etv-more-btn'); return { cut: d.scrollHeight > d.clientHeight, lines: Math.round(d.clientHeight / parseFloat(getComputedStyle(d).lineHeight)), btn: !!b, after: !!b && b.previousElementSibling === d }; });
  assert(f.cut && f.btn && f.after, JSON.stringify(f));
  eq(f.lines, 8, 'visible lines');
  await page.evaluate(() => document.querySelector('.actions-vSzfT a[href*="#/player/"]').focus());
  await page.keyboard.press('ArrowUp'); await sleep(350);
  const g = await page.evaluate(() => { const a = document.activeElement; const cs = getComputedStyle(a); return { id: a.id, outline: cs.outlineStyle, bg: cs.backgroundColor }; });
  eq(g.id, 'etv-more-btn', 'Up from Trailer reaches See more');
  eq(g.outline, 'none', 'no box'); eq(g.bg, 'rgb(245, 180, 60)', 'gold fill');
});

await s.check('F2', `(${ENGINE}) See more opens the card: title, facts, genres, overview, cast and credits from the meta`, async () => {
  await page.keyboard.press('Enter'); await sleep(1500);
  const f = await ficha();
  assert(f, 'card open');
  assert(f.title.length > 0 && /\d{4}/.test(f.facts), 'title/facts ' + JSON.stringify(f));
  assert(f.desc > 20, 'overview ' + f.desc);
  assert(f.heads.some((x) => /Overview|Sinopsis/.test(x)) && f.heads.some((x) => /Cast|Reparto/.test(x)) && f.people > 0, 'sections ' + JSON.stringify(f));
  assert(/etv-ficha-desc/.test(f.active), 'focus starts on the overview ' + f.active);
  assert(f.focusOutline === 'none' && /245, 180, 60/.test(f.focusShadow), 'ring focus ' + f.focusShadow);
  eq(await page.evaluate(() => location.hash), detailHash, 'page unchanged');
  await shot(page, `beta17-ficha-${ENGINE}`);
});

await s.check('F3', `(${ENGINE}) a long overview scrolls with ▼/▲ inside the box; at the top ▲ reaches Close`, async () => {
  await page.evaluate((t) => { const host = Array.from(document.querySelectorAll('body *')).find((e) => e.shadowRoot && e.shadowRoot.getElementById('etv-ficha')); host.shadowRoot.querySelector('#etv-ficha .etv-ficha-desc p').textContent = t + t; }, LONG);
  await sleep(300);
  let f = await ficha();
  assert(f.canScroll, 'long overview overflows');
  await page.keyboard.press('ArrowDown'); await sleep(300);
  f = await ficha();
  assert(f.scrollTop > 0 && /etv-ficha-desc/.test(f.active), 'scrolled, focus kept ' + JSON.stringify(f));
  for (let i = 0; i < 25; i++) { await page.keyboard.press('ArrowDown'); await sleep(80); }
  f = await ficha();
  assert(/etv-ficha-desc/.test(f.active), 'at the end, focus stays in the box: ' + f.active);
  const atEnd = f.scrollTop;
  for (let i = 0; i < 30; i++) { await page.keyboard.press('ArrowUp'); await sleep(80); }
  f = await ficha();
  assert(atEnd > 0 && /etv-ficha-close/.test(f.active), 'scrolled back to the top, then Up goes to Close: ' + JSON.stringify(f));
  await page.keyboard.press('ArrowDown'); await sleep(300);
  f = await ficha();
  assert(/etv-ficha-desc/.test(f.active), 'Down from Close returns to the box ' + f.active);
});

await s.check('F4', `(${ENGINE}) Back closes the card; focus returns to See more; the page stays`, async () => {
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'GoBack', keyCode: 461, bubbles: true })));
  await sleep(600);
  eq(await ficha(), null, 'card closed');
  const f = await page.evaluate(() => ({ hash: location.hash, id: document.activeElement && document.activeElement.id }));
  eq(f.hash, detailHash, 'still on the movie'); eq(f.id, 'etv-more-btn', 'focus back on See more');
});

await s.check('F5', `(${ENGINE}) short description: no "See more"; a click on a cut description opens the card`, async () => {
  await page.evaluate(() => { document.querySelector('.hero-xD2Bo .description-hxlWz').textContent = 'A short story.'; });
  await sleep(900);
  eq(await page.evaluate(() => !!document.getElementById('etv-more-btn')), false, 'no button');
  await page.evaluate((t) => { document.querySelector('.hero-xD2Bo .description-hxlWz').textContent = t; }, LONG);
  await sleep(900);
  await page.evaluate(() => document.querySelector('.hero-xD2Bo .description-hxlWz').click());
  await sleep(1200);
  assert(await ficha(), 'card opened by click');
  await page.keyboard.press('Escape'); await sleep(500);
  eq(await ficha(), null, 'closed');
});

await s.check('P-no-errors', `(${ENGINE}) no page errors`, async () => { eq(col.errors.length, 0, JSON.stringify(col.errors.slice(0, 3))); });
await S.close();
s.finish();
