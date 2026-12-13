// beta.20/21: every D-pad focus target lights up like See more: fully opaque, FILLED solid gold (#f5b43c) with dark text, and no gold
// line anywhere (outline, border, inset or hard ring). Posters glow; reading boxes get a gold tint. See lib/fillaudit.mjs.
import { suite, assert } from '../lib/t.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { lifecycleSession } from '../lib/beta3.mjs';
import { fillAudit } from '../lib/fillaudit.mjs';

const s = suite('focus-audit');
const S = await lifecycleSession({ webos: false });
const { page, col } = S;
const sleep = (ms) => page.waitForTimeout(ms);
await page.keyboard.press('Shift'); await sleep(150);

const audit = () => fillAudit(page);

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
await s.check('A1', `(${ENGINE}) every focus target is fully opaque, filled solid gold with dark text, no gold lines`, async () => {
  const n = Object.values(all).reduce((a, b) => a + b.length, 0);
  assert(n === 0, JSON.stringify(all));
});
await S.close();
s.finish();
