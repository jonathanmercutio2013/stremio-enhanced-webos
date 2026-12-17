// beta.32: a Stremio pop-up (the seasonal promo) that takes the focus gives it back when it closes.
import { suite, assert, eq } from '../lib/t.mjs';
import { launch, openApp } from '../lib/browser.mjs';
import { ENGINE } from '../lib/paths.mjs';

const s = suite('beta32-popup-focus');
const { browser, context } = await launch();
const { page, col } = await openApp(context);
await page.waitForTimeout(6000);
const popup = (focusIt) => page.evaluate((f) => {
  const d = document.createElement('div'); d.id = 't-pop'; d.innerHTML = '<div tabindex="0" style="width:80px;height:40px">x</div>';
  document.querySelector('.modals-container').appendChild(d);
  if (f) d.firstChild.focus(); else document.activeElement.blur();
}, focusIt);
const close = () => page.evaluate(() => document.getElementById('t-pop').remove());
const where = () => page.evaluate(() => { const a = document.activeElement; return !a || a === document.body ? 'body' : a.getAttribute('href') || a.className; });

for (const [id, focusIt, name] of [['F1', true, 'the pop-up had the focus'], ['F2', false, 'the pop-up only took it away']]) {
  await s.check(id, `(${ENGINE}) ${name}: after it closes the same poster is focused`, async () => {
    const want = await page.evaluate(() => { const a = document.querySelectorAll('[class*="meta-item-link"]')[2]; a.focus(); return a.getAttribute('href'); });
    await popup(focusIt); await page.waitForTimeout(700);
    assert((await where()) !== want, 'focus moved under an open pop-up');
    await close(); await page.waitForTimeout(900);
    eq(await where(), want);
  });
}
await s.check('F3', `(${ENGINE}) a search field left without focus (keyboard closed) is not focused again`, async () => {
  await page.evaluate(() => { location.hash = '#/search'; }); await page.waitForTimeout(2500);
  await page.evaluate(() => { const i = document.querySelector('[class*="search-bar-container"] input'); i.focus(); i.blur(); });
  await page.waitForTimeout(1200);
  assert(!(await page.evaluate(() => document.activeElement.tagName === 'INPUT')), 'the keyboard would open again');
  eq(col.errors.length, 0);
});
await browser.close();
s.finish();
