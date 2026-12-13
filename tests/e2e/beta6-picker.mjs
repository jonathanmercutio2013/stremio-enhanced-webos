// beta.6: profile picker styling (TV_CSS in src/ui/styles.ts) and its remote hint (src/ui/profiles.ts), both engines.
// A synthetic picker with Profile.tsx / UserProfiles.tsx markup and the REAL hashed class names from the built main.css is injected
// outside #app (tests/lib/beta3.mjs injectPicker).
import { suite, assert, eq } from '../lib/t.mjs';
import { dpad, shot } from '../lib/browser.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { lifecycleSession, pickerClasses, injectPicker, removePicker, tileIndexFocused } from '../lib/beta3.mjs';

const s = suite('beta6-picker');
const sleep = (page, ms) => page.waitForTimeout(ms);
const S = await lifecycleSession({ webos: false });
const { page, col, info } = S;
const cls = pickerClasses(info.appDir);
const GOLD = 'rgb(245, 180, 60)';

/** Ring and size facts for tile i: avatar box, ::before border, tile outline and opacity. */
const tileFacts = (pg, i) => pg.evaluate((i) => {
  const t = document.querySelectorAll('#test-picker-host [class*="profile-"][tabindex]')[i];
  if (!t) return null;
  const av = t.querySelector('[class*="avatar-"]:not([class*="avatar-wrapper-"])');
  const aw = t.querySelector('[class*="avatar-wrapper-"]');
  const r = av.getBoundingClientRect();
  const be = getComputedStyle(aw, '::before');
  const ts = getComputedStyle(t);
  return { w: Math.round(r.width), h: Math.round(r.height), radius: getComputedStyle(av).borderTopLeftRadius, // beta.21: the focused/hovered tile shows a solid gold disc behind the avatar (::before filled, it sticks out by -top px);
    // unfocused tiles keep the thin neutral border ring
    ringW: be.backgroundColor === 'rgb(245, 180, 60)' ? -parseFloat(be.top) : parseFloat(be.borderTopWidth), ringColor: be.backgroundColor === 'rgb(245, 180, 60)' ? be.backgroundColor : be.borderTopColor,
    ringContent: be.content, clip: getComputedStyle(aw).overflow + '/' + ts.overflow, outline: ts.outlineStyle, opacity: parseFloat(ts.opacity), rem: parseFloat(getComputedStyle(document.documentElement).fontSize) };
}, i);
async function fresh(tiles) {
  await removePicker(page);
  await page.evaluate(() => { window.__tileClicks = []; const a = window.__etv.active(); if (a && a !== document.body) a.blur(); });
  await sleep(page, 300);
  await injectPicker(page, { cls, tiles });
  for (let k = 0; k < 20 && typeof (await tileIndexFocused(page)) !== 'number'; k++) await sleep(page, 50);
}
const dpadMode = async () => { await page.keyboard.press('Shift'); await sleep(page, 150); };

await s.check('PK1', `(${ENGINE}) avatars are big circles: 14rem wide and tall (about 10% of the screen width at the TV's 125% scale), border-radius 50%`, async () => {
  await fresh([{ selected: true, label: true }, {}, {}]);
  const f = await tileFacts(page, 1);
  assert(f, 'no tile');
  assert(Math.abs(f.w - 14 * f.rem) <= 2 && Math.abs(f.h - 14 * f.rem) <= 2, 'avatar ' + f.w + 'x' + f.h + ' at rem ' + f.rem);
  eq(f.radius, '50%');
  return `${f.w}x${f.h} px (rem ${f.rem})`;
});
await s.check('PK2', `(${ENGINE}) D-pad: the focused tile gets the solid gold disc behind its avatar (::before, sticks out >= 4 px), no rectangular outline; others keep a thin neutral ring`, async () => {
  await fresh([{ selected: true, label: true }, {}, {}]);
  await dpadMode();
  eq(await tileIndexFocused(page), 0, 'focused tile');
  const a = await tileFacts(page, 0);
  const b = await tileFacts(page, 1);
  assert(a.ringW >= 4 && a.ringColor === GOLD, 'focused ring ' + a.ringW + ' ' + a.ringColor);
  eq(a.outline, 'none', 'outline on the focused tile');
  eq(a.clip, 'visible/visible', 'avatar wrapper / tile overflow (Stremio sets overflow:hidden everywhere: the ring would be cut to a square)');
  eq(a.opacity, 1, 'focused opacity');
  assert(b.ringW > 0 && b.ringW < 3 && b.ringColor !== GOLD, 'unfocused ring ' + b.ringW + ' ' + b.ringColor);
  await shot(page, `beta6-picker-dpad-${ENGINE}`);
  return `focused ${a.ringW}px ${a.ringColor}; others ${b.ringW}px`;
});
await s.check('PK3', `(${ENGINE}) Right moves the ring to the next tile, Left brings it back`, async () => {
  await fresh([{ selected: true }, {}, {}]);
  await dpadMode();
  await dpad(page, 'ArrowRight');
  eq(await tileIndexFocused(page), 1);
  const [a, b] = [await tileFacts(page, 0), await tileFacts(page, 1)];
  assert(b.ringColor === GOLD && a.ringColor !== GOLD, 'ring did not move: ' + a.ringColor + ' / ' + b.ringColor);
  await dpad(page, 'ArrowLeft');
  eq(await tileIndexFocused(page), 0);
  eq((await tileFacts(page, 0)).ringColor, GOLD);
});
await s.check('PK4', `(${ENGINE}) Magic Remote (pointer): hovering a tile shows the gold ring on it; a locked tile never gets it`, async () => {
  await fresh([{ selected: true }, {}, { locked: true }]);
  const box = async (i) => page.evaluate((i) => { const r = document.querySelectorAll('#test-picker-host [class*="profile-"][tabindex]')[i].querySelector('[class*="avatar-wrapper-"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, i);
  const b1 = await box(1);
  await page.mouse.move(b1.x - 40, b1.y - 40); await page.mouse.move(b1.x, b1.y, { steps: 4 }); await sleep(page, 200);
  const pointer = await page.evaluate(() => document.documentElement.classList.contains('etv-pointer'));
  assert(pointer, 'pointer mode not on after a mouse move');
  const f1 = await tileFacts(page, 1);
  assert(f1.ringColor === GOLD && f1.ringW >= 4, 'hovered ring ' + f1.ringW + ' ' + f1.ringColor);
  await shot(page, `beta6-picker-pointer-${ENGINE}`);
  const b2 = await box(2);
  await page.mouse.move(b2.x, b2.y, { steps: 4 }); await sleep(page, 200);
  const f2 = await tileFacts(page, 2);
  assert(f2.ringColor !== GOLD, 'locked tile got the ring');
  await page.mouse.move(5, 5); await dpadMode();
});
await s.check('PK5', `(${ENGINE}) the remote hint sits at the end of the picker's content column, once, visible, in the TV's language`, async () => {
  await fresh([{ selected: true }, {}]);
  await sleep(page, 200);
  const h = await page.evaluate(() => {
    const all = document.querySelectorAll('#test-picker-host .etv-picker-hint');
    const el = all[0];
    if (!el) return { n: 0 };
    const r = el.getBoundingClientRect();
    const lo = document.getElementById('test-logout').getBoundingClientRect();
    return { n: all.length, last: el.parentElement.lastElementChild === el, parentIsContent: /(^|\s)content-/.test(el.parentElement.className), below: r.top >= lo.bottom, vis: r.width > 0 && r.height > 0, text: el.textContent, lang: navigator.language };
  });
  eq(h.n, 1, 'hint count');
  assert(h.last && h.parentIsContent && h.below && h.vis, JSON.stringify(h));
  const es = /^es/i.test(h.lang);
  assert(es ? /flechas.*OK.*Magic Remote/.test(h.text) : /arrow keys.*OK.*Magic Remote/.test(h.text), 'hint text for ' + h.lang + ': ' + h.text);
  // a mutation in the picker does not add a second hint
  await page.evaluate(() => { const row = document.querySelector('#test-picker-host [class*="profiles-wrapper-"]'); const i = document.createElement('i'); row.appendChild(i); setTimeout(() => i.remove(), 50); });
  await sleep(page, 300);
  eq(await page.evaluate(() => document.querySelectorAll('.etv-picker-hint').length), 1, 'hints after a mutation');
  return h.lang + ': ' + h.text;
});
await s.check('PK6', `(${ENGINE}) hint language: Stremio's interface language wins (es-ES -> Spanish even with an English TV), then the TV's (es-CO -> Spanish)`, async () => {
  const run = (ui, nav) => page.evaluate(({ ui, nav }) => {
    const orig = Storage.prototype.getItem;
    Object.defineProperty(navigator, 'language', { configurable: true, get: () => nav });
    Storage.prototype.getItem = function (k) { return k === 'profile' ? (ui === null ? null : JSON.stringify({ settings: { interfaceLanguage: ui } })) : orig.call(this, k); };
    window.__restoreLang = () => { Storage.prototype.getItem = orig; delete navigator.language; };
  }, { ui, nav });
  const hint = async () => { for (let k = 0; k < 20; k++) { const t = await page.evaluate(() => { const h = document.querySelector('.etv-picker-hint'); return h && h.textContent; }); if (t) return t; await sleep(page, 50); } return null; };
  const out = [];
  for (const [ui, nav, want] of [['es-ES', 'en-US', 'es'], [null, 'es-CO', 'es'], ['eng', 'es-CO', 'en'], [null, 'en-US', 'en']]) {
    await removePicker(page);
    await run(ui, nav);
    try {
      await injectPicker(page, { cls, tiles: [{ selected: true }, {}] });
      const t = await hint();
      assert(want === 'es' ? /^Usa las flechas/.test(t) : /^Use the arrow keys/.test(t), `ui ${ui} nav ${nav}: ${t}`);
      out.push(`${ui}/${nav}->${want}`);
    } finally { await page.evaluate(() => window.__restoreLang && window.__restoreLang()); }
  }
  return out.join(', ');
});
await s.check('PK-no-errors', `(${ENGINE}) no page errors or CSP violations`, async () => {
  await removePicker(page);
  assert(col.errors.length === 0, JSON.stringify(col.errors.slice(0, 2)));
  assert(col.csp.length === 0, JSON.stringify(col.csp.slice(0, 2)));
});
await S.close();
s.finish();
