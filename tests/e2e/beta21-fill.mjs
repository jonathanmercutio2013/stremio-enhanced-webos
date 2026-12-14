// beta.21, both engines.
// - Player: every control (bar buttons, seek bar, menus) and the "Up next" popup (Watch now / Dismiss) are FILLED solid gold with
//   dark text when focused, never a gold line (lib/fillaudit.mjs).
// - Detail column of an episode (still + 6-line description + buttons) fits without a scrollbar: the description loses lines
//   (6 down to 3) until the column fits; the column never draws a scrollbar.
import { suite, assert } from '../lib/t.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { guestSession, MEDIAID_STUB, routeTracks } from '../lib/beta2.mjs';
import { shot } from '../lib/browser.mjs';
import { fillAudit } from '../lib/fillaudit.mjs';

const s = suite('beta21-fill');
const S = await guestSession({ webos: true, extraInit: MEDIAID_STUB });
const { page } = S;
await routeTracks(S.context);
const sleep = (ms) => page.waitForTimeout(ms);
const LONG = 'A long journey across the planet, its landscapes and the people who live there, told episode by episode. '.repeat(10);

await s.check('P1', `(${ENGINE}) player bar, menus and the Up next popup: filled gold, dark text, no gold lines`, async () => {
  await page.keyboard.press('Shift');
  await page.evaluate(() => { location.hash = '#/detail/series/fxs1/fxs1:1:1'; });
  await page.waitForSelector('a[href^="#/player/"]', { timeout: 30000 });
  await sleep(1500);
  // Stremio's player starts its video only if streamingServer.settings is not 'Loading' when its load effect runs; the
  // startup reload of the streaming server keeps it Loading ~2 s on Windows (refused localhost port). Wait it out, as a
  // person would never open a stream in that window.
  for (let i = 0; i < 100; i++) {
    const st = await page.evaluate(async () => { try { const ss = await window.services.core.transport.getState('streaming_server'); return ss.settings ? ss.settings.type : 'none'; } catch (e) { return 'none'; } });
    if (st !== 'Loading') break;
    await sleep(200);
  }
  await sleep(300);
  await page.evaluate(() => document.querySelector('a[href^="#/player/"]').focus());
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.hash.startsWith('#/player'), null, { timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('video') && document.querySelector('video').currentTime > 0.3, null, { timeout: 30000 });
  await page.evaluate(() => { const v = document.querySelector('video'); v.pause(); });
  const show = () => page.evaluate(() => { const pc = document.querySelector('[class*="player-container"]'); pc.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); });
  const res = {};
  await show(); await sleep(400);
  res.bar = await fillAudit(page, '[class*="player-container"]', ', [class*="control-bar-button-"], [class*="slider-container"], [class*="player-button"]');
  // Up next popup: seek close to the end (the fixture has episode 2)
  await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = Math.max(0, v.duration - 6); });
  await page.waitForFunction(() => document.querySelector('[class*="next-video-popup-container"]'), null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => document.querySelector('video').pause());
  const hasPopup = await page.evaluate(() => !!document.querySelector('[class*="next-video-popup-container"]'));
  if (hasPopup) {
    res.popup = await fillAudit(page, '[class*="next-video-popup-container"]', ', [class*="button-container"]');
    await page.evaluate(() => { const b = document.querySelector('[class*="next-video-popup-container"] [class*="play-button"]'); b && b.focus(); });
    await shot(page, `beta21-nextpopup-${ENGINE}`);
  }
  const n = Object.values(res).reduce((a, b) => a + b.length, 0);
  console.log('PLAYER ' + JSON.stringify(res));
  assert(hasPopup, 'Up next popup did not open');
  assert(n === 0, JSON.stringify(res));
});

await s.check('H1', `(${ENGINE}) episode detail: long description + still fit the column without a scrollbar (3..6 lines)`, async () => {
  await page.evaluate(() => { location.hash = '#/detail/series/fxs1/fxs1%3A1%3A2'; });
  await page.waitForFunction(() => document.querySelector('.hero-xD2Bo .description-hxlWz'), null, { timeout: 30000 });
  await sleep(1500);
  // a tall episode: big still, long text
  await page.evaluate((t) => {
    document.querySelector('.hero-xD2Bo .description-hxlWz').textContent = t;
    const st = document.querySelector('.hero-xD2Bo [class*="still-"]'); if (st) { st.style.width = '24rem'; }
    const ph = document.createElement('div'); ph.className = 'etv-test-tall'; ph.style.cssText = 'height:16rem;flex:none'; document.querySelector('.hero-xD2Bo').insertBefore(ph, document.querySelector('.hero-xD2Bo').firstChild);
  }, LONG);
  await sleep(1200);
  const r = await page.evaluate(() => { const d = document.querySelector('.hero-xD2Bo .description-hxlWz'); const col = d.closest('.hero-ZcW1c'); const sb = getComputedStyle(col, '::-webkit-scrollbar'); const act = col.querySelector('.actions-vSzfT').getBoundingClientRect(); return { lines: Math.round(d.clientHeight / parseFloat(getComputedStyle(d).lineHeight)), fits: col.scrollHeight <= col.clientHeight + 1, sbw: col.offsetWidth - col.clientWidth, sbCss: sb.width, actBottom: Math.round(act.bottom), colBottom: Math.round(col.getBoundingClientRect().bottom), more: !!document.getElementById('etv-more-btn') }; });
  assert(r.lines >= 3 && r.lines < 6, 'description trimmed below 6 lines: ' + JSON.stringify(r));
  assert(r.fits && r.sbw === 0 && r.actBottom <= r.colBottom && r.more, 'fits, no scrollbar, buttons visible, See more kept: ' + JSON.stringify(r));
  await shot(page, `beta21-hero-${ENGINE}`);
  // back to a short page: the clamp returns to 6
  await page.evaluate(() => { document.querySelector('.etv-test-tall').remove(); document.querySelector('.hero-xD2Bo [class*="still-"]').style.width = ''; });
  await page.evaluate(() => window.dispatchEvent(new Event('resize'))); await sleep(800);
  const back = await page.evaluate(() => { const d = document.querySelector('.hero-xD2Bo .description-hxlWz'); return Math.round(d.clientHeight / parseFloat(getComputedStyle(d).lineHeight)); });
  assert(back >= 5, 'more room gives the lines back: ' + back);
});

await S.close();
s.finish();
