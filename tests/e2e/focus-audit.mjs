// beta.20: every D-pad focus target must light up like See more: fully opaque, with solid gold (#f5b43c) as a fill, ring or glow.
import { suite, assert } from '../lib/t.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { lifecycleSession } from '../lib/beta3.mjs';

const s = suite('focus-audit');
const S = await lifecycleSession({ webos: false });
const { page, col } = S;
const sleep = (ms) => page.waitForTimeout(ms);
await page.keyboard.press('Shift'); await sleep(150);

const audit = () => page.evaluate(() => {
  const GOLD = /245,\s*180,\s*60(?!,\s*0\.[0-4])/;
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(e).visibility !== 'hidden'; };
  if (!document.getElementById('audit-nt')) { const st = document.createElement('style'); st.id = 'audit-nt'; st.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }'; document.head.appendChild(st); }
  const INFO = '.imdb-RkdxN, .pill-dDgpt, .pill-NOEIy, input[type="file"]';
  const els = Array.from(document.querySelectorAll('a[href], button, [tabindex="0"], input, select')).filter((e) => vis(e) && !e.closest('[data-etv-hide]') && !e.disabled && !e.matches(INFO));
  const bad = [];
  for (const e of els.slice(0, 120)) {
    e.focus({ preventScroll: true });
    if (document.activeElement !== e) continue;
    let op = 1; for (let p = e; p && p !== document.body; p = p.parentElement) op *= parseFloat(getComputedStyle(p).opacity);
    const nodes = [e].concat(Array.from(e.querySelectorAll('*')).slice(0, 40));
    const after = getComputedStyle(e, '::after'); const before = getComputedStyle(e, '::before');
    let gold = nodes.some((n) => { const c = getComputedStyle(n); return GOLD.test(c.backgroundColor) || GOLD.test(c.boxShadow) || (c.outlineStyle !== 'none' && GOLD.test(c.outlineColor)) || GOLD.test(c.borderTopColor) && parseFloat(c.borderTopWidth) >= 2; });
    gold = gold || GOLD.test(after.backgroundColor) || GOLD.test(after.boxShadow) || GOLD.test(before.boxShadow) || GOLD.test(before.backgroundColor);
    // a container lit with focus-within (the search bar) counts
    for (let p = e.parentElement, i = 0; p && i < 4 && !gold; p = p.parentElement, i++) { const c = getComputedStyle(p); if (GOLD.test(c.boxShadow) && /inset/.test(c.boxShadow)) gold = true; }
    // the poster cards light the poster container (focus-within)
    const card = e.closest('[class*="meta-item-container-"]');
    if (card) { const pc = card.querySelector('[class*="poster-container-"]'); if (pc && GOLD.test(getComputedStyle(pc).boxShadow + getComputedStyle(pc).outlineColor + getComputedStyle(pc).borderTopColor)) gold = true; }
    if (op < 0.95 || !gold) bad.push({ el: (e.tagName + '.' + String(e.className).split(' ')[0]).slice(0, 60), label: (e.getAttribute('aria-label') || e.getAttribute('title') || e.textContent || '').trim().slice(0, 24), op: Math.round(op * 100) / 100, gold });
  }
  document.activeElement && document.activeElement.blur();
  const seen = {}; return bad.filter((b) => { const k = b.el + b.op + b.gold; if (seen[k]) return false; seen[k] = 1; return true; });
});

const pages = [['board', '#/'], ['discover', '#/discover'], ['library', '#/library'], ['calendar', '#/calendar'], ['settings', '#/settings'], ['search', '#/search']];
const all = {};
for (const [name, hash] of pages) {
  await page.evaluate((h) => { location.hash = h; }, hash); await sleep(2500);
  all[name] = await audit();
}
await page.evaluate(() => { location.hash = '#/'; }); await sleep(2500);
await page.evaluate(() => document.querySelectorAll('[class*="meta-item-container-"] a')[2].focus());
await page.keyboard.press('Enter');
await page.waitForFunction(() => /#\/detail\//.test(location.hash) && document.querySelector('.hero-xD2Bo'), null, { timeout: 30000 }).catch(() => {});
await sleep(3000);
all.detail = await audit();
all.back = await page.evaluate(() => {
  const b = document.querySelector('.back-button-container-lDB1N');
  if (!b) return [{ el: 'no back button' }];
  b.style.setProperty('opacity', '0.6'); // what Stremio applies on the TV
  b.focus();
  const cs = getComputedStyle(b); const r = (cs.opacity === '1' && /245, 180, 60/.test(cs.backgroundColor)) ? [] : [{ el: 'back', op: cs.opacity, bg: cs.backgroundColor }];
  b.style.removeProperty('opacity'); return r;
});
console.log('AUDIT ' + JSON.stringify(all));
await s.check('A1', `(${ENGINE}) every focus target is fully opaque and lit in solid gold`, async () => {
  const n = Object.values(all).reduce((a, b) => a + b.length, 0);
  assert(n === 0, JSON.stringify(all));
});
await S.close();
s.finish();
