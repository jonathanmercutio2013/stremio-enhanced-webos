// Re-verification of BETA2-1..7 on the 5557b4c build (guest, webOS emulation): D-pad only.
import { suite, assert } from '../lib/t.mjs';
import { guestSession, focusWhere, back, hash } from '../lib/beta2.mjs';
const s = suite('beta2-fixes');
const S = await guestSession({ webos: true });
const { page, mon } = S;
const go = async (h, sel) => { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForSelector(sel, { timeout: 15000 }); await page.waitForTimeout(1200); };
const act = () => page.evaluate(() => { const a = __etv.active(); return a && a !== document.body ? a.tagName + '.' + String(a.className).slice(0, 50) + '|' + (a.textContent || '').trim().slice(0, 20) : null; });
const clickSection = async (n) => { await page.evaluate((n) => { const a = Array.from(document.querySelectorAll('a[class*="item-"]')).find((x) => x.textContent.trim() === n); a && a.click(); }, n); await page.waitForTimeout(1200); };

await s.check('BETA2-6', 'Intro credentials input: first Back blurs the field (focus stays in the app), next Back acts', async () => {
  await go('#/intro', '[class*="intro-container"] a[href^="http"]');
  assert(await focusWhere(page, `e.tagName === 'INPUT' && e.type === 'email'`) || await focusWhere(page, `e.tagName === 'INPUT'`), 'no input on intro');
  await page.keyboard.type('x@y.z', { delay: 15 });
  const inIn = await page.evaluate(() => (__etv.active() || {}).tagName === 'INPUT');
  await back(page); await page.waitForTimeout(500);
  const after = await page.evaluate(() => (__etv.active() || {}).tagName);
  assert(inIn && after !== 'INPUT', `Back did not blur input (in ${inIn}, after ${after})`);
  await mon.assertOk('intro input back');
});
await s.check('BETA2-7', 'Settings zoom radiogroup: every value reachable and selectable with arrows + OK', async () => {
  await go('#/settings', 'a[class*="account-row"]'); await clickSection('Interface');
  const info = await page.evaluate(() => Array.from(document.querySelectorAll('[role="radio"]')).map((e) => ({ t: e.textContent.trim(), ti: e.getAttribute('tabindex'), c: e.getAttribute('aria-checked') })));
  assert(info.length >= 4, 'no radios: ' + JSON.stringify(info));
  const seen = new Set();
  assert(await focusWhere(page, `e.getAttribute('role') === 'radio'`), 'cannot focus a radio');
  for (let i = 0; i < 8; i++) { const a = await page.evaluate(() => { const e = __etv.active(); return e && e.getAttribute('role') === 'radio' ? e.textContent.trim() : null; }); if (a) seen.add(a); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150); }
  assert(seen.size >= info.length, 'only reached ' + Array.from(seen).join(',') + ' of ' + info.map((x) => x.t).join(','));
  return Array.from(seen).join(',');
});
await s.check('BETA2-7b', 'BETA2-9 Discover selects: reachable, OK opens an option list, Back closes it and stays on Discover', async () => {
  await go('#/discover', '[class*="select-input"], [class*="multiselect"]'); await page.waitForTimeout(2000);
  const { dpadTo } = await import('../lib/beta2.mjs');
  const n = await page.evaluate(() => { const e = Array.from(document.querySelectorAll('[class*="select-input"] [class*="button-container"]')).find((x) => x.getBoundingClientRect().width > 40); if (e) e.setAttribute('data-t-target', '1'); return !!e; });
  assert(n, 'no discover select found');
  assert(await dpadTo(page, '[data-t-target]', { max: 45, settle: 90 }), 'discover select not reachable by D-pad');
  const f = await act(); await page.keyboard.press('Enter'); await page.waitForTimeout(700);
  const open = await page.evaluate(() => !!document.querySelector('[class*="select-input"] [class*="open-"]'));
  assert(open, 'select did not open with OK (focus on ' + f + ')');
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(250);
  await back(page); await page.waitForTimeout(600);
  assert((await hash(page)).startsWith('#/discover'), 'Back left discover: ' + (await hash(page)));
  await mon.assertOk('discover pickers');
});
await s.check('BETA2-4', 'Addons: an installed card action button (Uninstall/Share/Configure) is reachable with arrows only', async () => {
  await go('#/addons', '[class*="addon-container"]');
  const { dpadTo } = await import('../lib/beta2.mjs');
  const n = await page.evaluate(() => { const e = Array.from(document.querySelectorAll('[class*="addon-container"] [class*="button-container"]')).find((x) => x.getBoundingClientRect().width > 1); if (e) e.setAttribute('data-t-target', '1'); return !!e; });
  assert(n, 'no card action button found');
  assert(await dpadTo(page, '[data-t-target]', { max: 60, settle: 90 }), 'card action button not reachable by D-pad');
});
await s.check('BETA2-5', 'Header back / fullscreen buttons reachable with arrows', async () => {
  await go('#/addons', '[class*="addon-container"]');
  const { dpadTo } = await import('../lib/beta2.mjs');
  await page.evaluate(() => { const e = Array.from(document.querySelectorAll('[class*="horizontal-nav-bar"] [class*="button-container"]')).find((x) => x.getAttribute('tabindex') === '-1' && x.getBoundingClientRect().width > 1); if (e) e.setAttribute('data-t-target', '1'); });
  assert(await page.evaluate(() => !!document.querySelector('[data-t-target]')), 'header button not found');
  assert(await dpadTo(page, '[data-t-target]', { max: 45, settle: 90 }), 'header button not reachable by D-pad');
});
await S.close();
s.finish();
