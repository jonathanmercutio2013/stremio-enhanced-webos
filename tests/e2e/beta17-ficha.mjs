// beta.17 (src/ui/ficha.ts, src/ui/keys.ts, src/ui/styles.ts), both engines.
// - Detail page: the description is cut at 6 lines; when cut, a "See more" button appears under it (D-pad reachable,
//   gold ring/fill focus); See more is always there (beta.17b); an age rating leaves the genres.
// - See more opens the card (#etv-ficha, overlay shadow root): title or logo, facts, genres, the full overview in a box
//   that ▲/▼ scroll (at the top, ▲ goes to Close), cast and credits from the meta; Back closes it and focus returns to See more; the page stays.
import { suite, assert, eq, blocked } from '../lib/t.mjs';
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

await s.check('F1', `(${ENGINE}) long description: cut at 6 lines with a "See more" button reachable by D-pad (ring/fill, no box)`, async () => {
  await page.evaluate((t) => { document.querySelector('.hero-xD2Bo .description-hxlWz').textContent = t; }, LONG);
  await sleep(900);
  const f = await page.evaluate(() => { const d = document.querySelector('.hero-xD2Bo .description-hxlWz'); const b = document.getElementById('etv-more-btn'); return { cut: d.scrollHeight > d.clientHeight, lines: Math.round(d.clientHeight / parseFloat(getComputedStyle(d).lineHeight)), btn: !!b, after: !!b && b.previousElementSibling === d }; });
  assert(f.cut && f.btn && f.after, JSON.stringify(f));
  eq(f.lines, 6, 'visible lines');
  await page.evaluate(() => document.querySelector('.actions-vSzfT a[href*="#/player/"]').focus());
  await page.keyboard.press('ArrowUp'); await sleep(350);
  // beta.35: the saga / more-like-this button (when the title has one) sits under See more: one more Up
  if (await page.evaluate(() => document.activeElement && document.activeElement.id === 'etv-related-btn')) { await page.keyboard.press('ArrowUp'); await sleep(350); }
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

await s.check('F5', `(${ENGINE}) short description: See more still there; a click on a cut description opens the card`, async () => {
  await page.evaluate(() => { document.querySelector('.hero-xD2Bo .description-hxlWz').textContent = 'A short story.'; });
  await sleep(900);
  eq(await page.evaluate(() => !!document.getElementById('etv-more-btn')), true, 'See more is always there (beta.17b)');
  await page.evaluate((t) => { document.querySelector('.hero-xD2Bo .description-hxlWz').textContent = t; }, LONG);
  await sleep(900);
  await page.evaluate(() => document.querySelector('.hero-xD2Bo .description-hxlWz').click());
  await sleep(1200);
  assert(await ficha(), 'card opened by click');
  await page.keyboard.press('Escape'); await sleep(500);
  eq(await ficha(), null, 'closed');
});

await s.check('F6', `(${ENGINE}) an age rating among the genres (PG-13) leaves the pills and shows as a badge by the facts; the card too`, async () => {
  await page.evaluate(() => {
    const hero = document.querySelector('.hero-xD2Bo');
    const l = document.createElement('div'); l.className = 'links-GQ67V links-r016z'; l.id = 'test-links';
    l.innerHTML = '<div class="label-OYVH9">Genres</div><div class="pills-IY6AP"><a class="pill-dDgpt" href="#/discover">PG-13</a><a class="pill-dDgpt" href="#/discover">Drama</a></div>';
    hero.insertBefore(l, hero.querySelector('.spacer-nRrcv'));
  });
  await sleep(900);
  const f = await page.evaluate(() => { const p = document.querySelector('#test-links .pill-dDgpt'); const d = document.querySelectorAll('#test-links .pill-dDgpt')[1]; const b = document.querySelector('.hero-xD2Bo .facts-BdLyr .etv-age-badge'); return { pill: getComputedStyle(p).display, drama: getComputedStyle(d).display, badge: b && b.textContent, shown: !!b && b.getBoundingClientRect().width > 0 }; });
  eq(f.pill, 'none', 'pill hidden'); assert(f.drama !== 'none', 'Drama stays'); eq(f.badge, 'PG-13', 'badge'); assert(f.shown, 'badge visible');
  await page.evaluate(() => document.getElementById('etv-more-btn').click());
  await sleep(1200);
  const c = await page.evaluate(() => { const host = Array.from(document.querySelectorAll('body *')).find((e) => e.shadowRoot && e.shadowRoot.getElementById('etv-ficha')); const f = host && host.shadowRoot.getElementById('etv-ficha'); return f ? { age: (f.querySelector('.etv-age') || {}).textContent || '', pills: Array.from(f.querySelectorAll('.etv-ficha-pill')).map((x) => x.textContent) } : null; });
  assert(c, 'card open');
  await page.keyboard.press('Escape'); await sleep(500);
  assert(!c.pills.includes('PG-13'), 'not among the card genres ' + JSON.stringify(c));
});

await s.check('F8', `(${ENGINE}) compact card: facts and genres sit beside the title; a long overview takes the free height`, async () => {
  await page.evaluate(() => document.getElementById('etv-more-btn').click());
  await sleep(1200);
  const f = await page.evaluate((t) => {
    const host = Array.from(document.querySelectorAll('body *')).find((e) => e.shadowRoot && e.shadowRoot.getElementById('etv-ficha'));
    const c = host.shadowRoot.getElementById('etv-ficha');
    const head = (c.querySelector('.etv-ficha-logo') || c.querySelector('.etv-ficha-title')).getBoundingClientRect();
    const facts = c.querySelector('.etv-ficha-facts').getBoundingClientRect();
    const box = c.querySelector('.etv-ficha-desc');
    box.querySelector('p').textContent = t + t + t;
    const r = box.getBoundingClientRect(); const main = c.querySelector('.etv-ficha-main').getBoundingClientRect();
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return { beside: facts.left > head.right && facts.top < head.bottom, boxH: r.height / rem, inside: r.bottom <= main.bottom + 1 && main.bottom <= innerHeight, font: parseFloat(getComputedStyle(box).fontSize) / rem };
  }, LONG);
  await page.keyboard.press('Escape'); await sleep(500);
  assert(f.beside, 'facts beside the title ' + JSON.stringify(f));
  assert(f.boxH > 16 && f.inside, 'overview uses the free height and stays on screen ' + JSON.stringify(f));
  assert(f.font >= 1.45, 'bigger overview font ' + JSON.stringify(f));
});

await s.check('F7', `(${ENGINE}) the card closes by itself when the route changes under it`, async () => {
  await page.evaluate(() => document.getElementById('etv-more-btn').click());
  await sleep(1200);
  assert(await ficha(), 'card open');
  await page.evaluate(() => { location.hash = '#/'; });
  await sleep(1200);
  eq(await ficha(), null, 'card closed after navigation');
});

await s.check('F9', `(${ENGINE}) beta.35: "La saga" / "Más como esta" opens a page of posters; Back closes it; a poster opens that title`, async () => {
  await page.evaluate((h) => { location.hash = h; }, detailHash);
  let btn = null;
  for (let i = 0; i < 30 && !btn; i++) { await sleep(500); btn = await page.evaluate(() => { const b = document.getElementById('etv-related-btn'); return b ? b.textContent : null; }); }
  if (!btn) blocked('no button: the public services (Wikidata, Cinemeta) were not reachable from this machine, or the fixture title has nothing related');
  assert(/^(La saga \(\d+\)|Más como esta|The saga \(\d+\)|More like this)$/.test(btn), 'label ' + btn);
  await page.evaluate(() => { const b = document.getElementById('etv-related-btn'); b.focus(); b.click(); });
  await sleep(1500);
  const rel = () => page.evaluate(() => {
    const host = Array.from(document.querySelectorAll('body *')).find((e) => e.shadowRoot && e.shadowRoot.getElementById('etv-related'));
    const r = host && host.shadowRoot.getElementById('etv-related');
    if (!r) return null;
    const a = host.shadowRoot.activeElement;
    return { rows: Array.from(r.querySelectorAll('.etv-rel-h')).map((x) => x.textContent), cards: r.querySelectorAll('.etv-rel-card').length, current: r.querySelectorAll('.etv-rel-current').length, active: a ? a.className : '' };
  });
  const r = await rel();
  assert(r && r.cards > 0 && /etv-rel-card/.test(r.active), JSON.stringify(r));
  if (/La saga|The saga/.test(btn)) eq(r.current, 1, 'the current title is marked in the saga');
  await page.keyboard.press('ArrowRight'); await sleep(300);
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'GoBack', keyCode: 461, bubbles: true })));
  await sleep(600);
  eq(await rel(), null, 'closed by Back');
  eq(await page.evaluate(() => location.hash), detailHash, 'still on the title');
  return btn + ' · ' + r.rows.join(' / ') + ' · ' + r.cards + ' posters';
});

await s.check('P-no-errors', `(${ENGINE}) no page errors`, async () => { eq(col.errors.length, 0, JSON.stringify(col.errors.slice(0, 3))); });
await S.close();
s.finish();
