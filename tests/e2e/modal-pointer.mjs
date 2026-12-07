// Mouse clicks outside an open Enhanced modal. Chromium 108 has `inert` (overlays.ts sets it on #app); Chromium 79 does not,
// so there the page behind the modal must still not react to pointer clicks (or at least the modal must survive them).
import { suite, assert } from '../lib/t.mjs';
import { launch, openApp, shot, back, hash } from '../lib/browser.mjs';
import { ENGINE } from '../lib/paths.mjs';

const s = suite('modal-pointer');
const { browser, context } = await launch({ initScript: `try{ localStorage.setItem('enhancedtv.uiScale','1'); }catch(e){}` });
const { page, col } = await openApp(context);
await page.waitForTimeout(2500);

const modalOpen = () => page.evaluate(() => !!document.getElementById('etv-exit-confirm'));
const inertState = () => page.evaluate(() => ({ attr: document.getElementById('app').hasAttribute('inert'), supported: 'inert' in HTMLElement.prototype }));
const center = (sel) => page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; }, sel);

await s.check('AC-PTR-1', `(${ENGINE}) exit prompt open: a mouse click on a nav link behind it must not navigate`, async () => {
  await page.evaluate(() => __etv.active() && __etv.active().blur());
  await back(page); await page.waitForTimeout(500);
  assert(await modalOpen(), 'exit prompt did not open');
  const inert = await inertState();
  const h0 = await hash(page);
  const c = await center('a[href="#/discover"]');
  const top = await page.evaluate(({ x, y }) => { const e = document.elementFromPoint(x, y); return e && (e.closest('#etv-overlay-root') ? 'overlay' : e.tagName + '.' + String(e.className).slice(0, 30)); }, c);
  await page.mouse.click(c.x, c.y); await page.waitForTimeout(800);
  const h1 = await hash(page);
  const still = await modalOpen();
  await shot(page, 'PTR-click-outside');
  assert(h1 === h0, `click behind the modal navigated: ${h0} -> ${h1} (elementFromPoint was ${top}; inert ${JSON.stringify(inert)})`);
  return `route unchanged (${h0 || '(empty)'}); modal still open: ${still}; elementFromPoint=${top}; inert=${JSON.stringify(inert)}`;
});

await s.check('AC-PTR-2', `(${ENGINE}) a click on a catalog card behind the exit prompt does not open the title page`, async () => {
  if (!(await modalOpen())) { await back(page); await page.waitForTimeout(400); }
  const sel = '[class*="meta-item-link"]';
  const c = await center(sel);
  const h0 = await hash(page);
  await page.mouse.click(c.x, c.y); await page.waitForTimeout(900);
  const h1 = await hash(page);
  assert(h1 === h0, `catalog click behind the modal navigated: ${h0} -> ${h1}`);
  return 'route unchanged; modal open: ' + (await modalOpen());
});

await s.check('AC-PTR-3', `(${ENGINE}) the modal's own buttons work with the mouse (Cancel closes it)`, async () => {
  if (!(await modalOpen())) { await back(page); await page.waitForTimeout(400); }
  const btn = await page.evaluate(() => { const b = Array.from(document.querySelectorAll('#etv-exit-confirm .etv-btn')).find((x) => /cancel/i.test(x.textContent)); const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; });
  await page.mouse.click(btn.x, btn.y); await page.waitForTimeout(500);
  assert(!(await modalOpen()), 'Cancel by mouse did not close the exit prompt');
  assert((await page.evaluate(() => document.getElementById('app').hasAttribute('inert'))) === false, '#app still inert after closing');
  return 'ok';
});

await s.check('AC-PTR-noerrors', `(${ENGINE}) no page errors during the pointer checks`, () => {
  assert(col.errors.length === 0, col.errors.join(' | '));
  return '0 errors';
});
await browser.close();
s.finish();
