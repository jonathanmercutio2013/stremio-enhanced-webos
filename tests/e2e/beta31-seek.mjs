// beta.31 (P21), both engines, at the TV's 1.25 interface scale: moving in time with the remote, the back/forward buttons
// and the pointer. Counts the real jumps of the <video> ('seeking' events): each one reloads the stream on a TV.
import { suite, assert, eq } from '../lib/t.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { guestSession } from '../lib/beta2.mjs';
import { shot } from '../lib/browser.mjs';

const s = suite('beta31-seek');
const S = await guestSession({ webos: false });
const { page } = S;
const sleep = (ms) => page.waitForTimeout(ms);
const BAR = '[class*="seek-bar-container"] [class*="slider-container"]';

// the clip lasts 24 s: steps of 3 s, so several fit
await page.evaluate(async () => {
  localStorage.setItem('enhancedtv.uiScale', '1.25'); window.EnhancedTV.reapplyScale();
  const ctx = await window.services.core.transport.getState('ctx');
  window.services.core.transport.dispatch({ action: 'Ctx', args: { action: 'UpdateSettings', args: { ...ctx.profile.settings, seekTimeDuration: 3000 } } });
});
await sleep(800);
await page.evaluate(() => { location.hash = '#/detail/movie/fxsub/fxsub'; });
await page.waitForFunction(() => document.querySelector('[class*="streams-"] a[class*="stream-"]'), null, { timeout: 30000 });
await sleep(1500);
await page.evaluate(() => document.querySelector('[class*="streams-"] a[class*="stream-"]').focus());
await page.keyboard.press('Enter');
await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; }, null, { timeout: 40000 });
await page.evaluate(() => { const v = document.querySelector('video'); v.pause(); window.__seeks = 0; v.addEventListener('seeking', () => { window.__seeks++; }); });
await sleep(800);

const at = async (t) => { await page.evaluate((x) => { document.querySelector('video').currentTime = x; }, t); await sleep(1800); await page.evaluate(() => { window.__seeks = 0; }); };
const st = () => page.evaluate((bar) => {
  const v = document.querySelector('video'); const p = document.querySelector('.etv-seek-preview'); const a = document.activeElement;
  return { t: Math.round(v.currentTime * 10) / 10, seeks: window.__seeks, paused: v.paused, preview: p ? p.textContent : null, pending: p ? p.dataset.pending : null, onBar: !!a && a === document.querySelector(bar), focus: a ? a.getAttribute('title') || String(a.className).slice(0, 30) : null, hash: location.hash.slice(0, 8) };
}, BAR);
const near = (a, b, tol, what) => assert(Math.abs(a - b) <= tol, `${what}: ${a}, expected about ${b}`);

await s.check('K1', `(${ENGINE}) three presses of Right add up, the preview says where, and the video jumps once`, async () => {
  await at(5);
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await sleep(150); }
  const a = await st();
  eq(a.seeks, 0, 'jumps while pressing'); assert(/00:00:14/.test(a.preview) && /\+9 s/.test(a.preview), 'preview: ' + a.preview);
  // in the page is not enough: the bar's container used to clip it away
  const clip = await page.evaluate(() => { const p = document.querySelector('.etv-seek-preview'); const r = p.getBoundingClientRect(); for (let e = p.parentElement; e && e !== document.body; e = e.parentElement) { const b = e.getBoundingClientRect(); if (getComputedStyle(e).overflow !== 'visible' && (r.top < b.top - 1 || r.bottom > b.bottom + 1 || r.left < b.left - 1 || r.right > b.right + 1)) return String(e.className); } return null; });
  eq(clip, null, 'preview clipped by');
  await sleep(1300);
  const b = await st();
  eq(b.seeks, 1, 'jumps'); near(b.t, 14, 0.4, 'time'); eq(b.onBar, true, 'focus on the seek bar'); eq(b.paused, true, 'still paused');
  return JSON.stringify({ a, b });
});

await s.check('K2', `(${ENGINE}) OK while choosing jumps at once and does not change play/pause; Back gives up and stays in the player`, async () => {
  await at(12);
  await page.keyboard.press('ArrowLeft'); await sleep(100); await page.keyboard.press('ArrowLeft'); await sleep(100);
  await page.keyboard.press('Enter'); await sleep(350);
  const a = await st();
  eq(a.seeks, 1, 'jumps after OK'); near(a.t, 6, 0.4, 'time'); eq(a.paused, true, 'paused');
  await sleep(1800); await page.evaluate(() => { window.__seeks = 0; });
  await page.keyboard.press('ArrowRight'); await sleep(150);
  eq((await st()).pending, 'true', 'choosing');
  await page.keyboard.press('GoBack').catch(() => {});
  await page.evaluate(() => { if (document.querySelector('.etv-seek-preview[data-pending="true"]')) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'GoBack', keyCode: 461, which: 461, bubbles: true, cancelable: true })); });
  await sleep(1300);
  const b = await st();
  eq(b.seeks, 0, 'jumps after Back'); near(b.t, 6, 0.4, 'time'); eq(b.hash, '#/player', 'route');
  return JSON.stringify({ a, b });
});

await s.check('K3', `(${ENGINE}) a held key keeps moving and jumps once, after the release`, async () => {
  await at(1);
  const r = await page.evaluate(async () => {
    const t = document.activeElement || document.body; const key = (type, repeat) => t.dispatchEvent(new KeyboardEvent(type, { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39, which: 39, bubbles: true, cancelable: true, repeat }));
    key('keydown', false); for (let i = 0; i < 18; i++) { await new Promise((x) => setTimeout(x, 60)); key('keydown', true); }
    const p = document.querySelector('.etv-seek-preview'); const during = { seeks: window.__seeks, preview: p && p.textContent }; key('keyup', false); return during;
  });
  eq(r.seeks, 0, 'jumps while held');
  await sleep(1400);
  const b = await st();
  eq(b.seeks, 1, 'jumps'); assert(b.t >= 13, 'moved to ' + b.t);
  return JSON.stringify({ r, b });
});

await s.check('K4', `(${ENGINE}) Up shows the controls on the seek bar; Down goes to play, with the back / forward buttons at its sides, which add up too`, async () => {
  await at(12);
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.keyboard.press('ArrowUp'); await sleep(300);
  eq((await st()).onBar, true, 'seek bar focused');
  await page.keyboard.press('ArrowDown'); await sleep(200);
  const play = await st();
  await page.keyboard.press('ArrowLeft'); await sleep(200);
  const back = await st();
  eq(back.focus, '−3 s', 'left of play');
  await page.keyboard.press('Enter'); await sleep(150); await page.keyboard.press('Enter'); await sleep(150);
  const mid = await st();
  eq(mid.seeks, 0, 'jumps while pressing'); assert(/−6 s/.test(mid.preview), 'preview: ' + mid.preview);
  await sleep(1300);
  const b = await st();
  eq(b.seeks, 1, 'jumps'); near(b.t, 6, 0.4, 'time'); eq(b.focus, '−3 s', 'focus stays on the button');
  await page.keyboard.press('ArrowRight'); await sleep(150); await page.keyboard.press('ArrowRight'); await sleep(150);
  eq((await st()).focus, '+3 s', 'right of play');
  return JSON.stringify({ play: play.focus, mid, b });
});

await s.check('K5', `(${ENGINE}) pointer at the 1.25 scale: a click lands where it is made (a quarter, half, three quarters)`, async () => {
  const out = [];
  for (const f of [0.25, 0.5, 0.75]) {
    const r = await page.evaluate((bar) => { const e = document.querySelector(bar); const b = e.getBoundingClientRect(); const z = b.width * 1.25 > innerWidth ? 1 : (b.left + b.width) * 1.25 <= innerWidth + 1 ? 1.25 : 1; return { l: b.left * z, t: b.top * z, w: b.width * z, h: b.height * z, under: null, z }; }, BAR);
    const x = r.l + r.w * f, y = r.t + r.h / 2;
    await page.mouse.move(x, y - 2); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up(); await sleep(1900);
    const t = (await st()).t; near(t, 24 * f, 0.5, 'click at ' + f * 100 + '%'); out.push(t);
  }
  return out.join(', ') + ' s of 24';
});

// a picture of the preview: steps back and forth keep it up while the screenshot is taken, then it is cancelled
await page.evaluate(() => { let n = 0; const go = (d) => window.dispatchEvent(new CustomEvent('etv-seek', { detail: d })); go({ action: 'step', direction: -1 }); window.__keep = setInterval(() => go({ action: 'step', direction: n++ % 2 ? -1 : 1 }), 200); });
await sleep(700); await shot(page, 'beta31-preview');
await page.evaluate(() => { clearInterval(window.__keep); window.dispatchEvent(new CustomEvent('etv-seek', { detail: { action: 'cancel' } })); });
s.finish();
await S.close();
