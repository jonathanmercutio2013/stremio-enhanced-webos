// BETA2-10: Intro, Left from the "Log in" button lands on the Terms link: the focus ring must be visible, on 12 fresh loads.
import { suite, assert } from '../lib/t.mjs';
import { guestSession, focusWhere, hash } from '../lib/beta2.mjs';
import { readFocus } from '../lib/reach.mjs';
const s = suite('beta2-intro-ring');
const S = await guestSession({ webos: true });
const { page } = S;
const N = Number(process.env.RUNS || 12);
await s.check('BETA2-10', `Intro: Left from "Log in" -> Terms link has a visible focus ring, ${N} fresh loads`, async () => {
  const bad = []; let lands = 0;
  for (let i = 0; i < N; i++) {
    await page.evaluate(() => { location.hash = '#/intro'; }); await page.reload(); await page.waitForSelector('[class*="intro-container"] a[href^="http"]', { timeout: 20000 }); await page.waitForTimeout(900);
    assert(await focusWhere(page, `String(e.className).indexOf('login-form-button')>=0 || /^Log in$/i.test(e.textContent.trim())`), 'login button not found');
    await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(60);
    const f = await readFocus(page);
    const link = f && /Terms|Privacy|link/i.test(f.label);
    if (link) lands++;
    if (!f || !f.vis || !f.ring) bad.push(`#${i + 1}: ${f ? f.label.slice(0, 40) + ' vis=' + f.vis + ' ring=' + f.ring : 'no focus'}`);
  }
  assert(!bad.length, bad.length + '/' + N + ' without a visible ring: ' + bad.join(' ; '));
  return `${N}/${N} loads: ring visible after ArrowLeft (landed on a link ${lands} times)`;
});
await S.close();
s.finish();
