// beta.26 (P17), both engines: the "Resume" button and the "last used" tag survive an addon handing out a new link.
// Debrid addons give a new URL each time, so the stream Stremio saved when it was played no longer equals today's one
// and the core flags nothing as last used. P17 finds the same source again (same torrent file, file name, or name and
// description from the same addon); when nothing matches, the button resumes with the stream Stremio saved.
import { suite, assert, eq } from '../lib/t.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { waitBoard } from '../lib/browser.mjs';
import { guestSession } from '../lib/beta2.mjs';

const s = suite('beta26-resume');
const S = await guestSession({ webos: false });
const { page } = S;
const sleep = (ms) => page.waitForTimeout(ms);
const ID = 'fxmany';

const openDetail = async () => {
  await page.evaluate(() => { location.hash = '#/board'; });
  await sleep(800);
  await page.evaluate((id) => { location.hash = '#/detail/movie/' + id + '/' + id; }, ID);
  try { await page.waitForFunction(() => document.querySelectorAll('[class*="streams-"] a[class*="stream-"]').length >= 20, null, { timeout: 30000 }); }
  catch (e) { throw new Error('streams not drawn: ' + await page.evaluate(() => location.hash + ' | ' + document.body.innerText.replace(/\s+/g, ' ').slice(0, 200))); }
  await sleep(1500);
};
const view = () => page.evaluate(() => {
  const p = document.querySelector('[class*="actions-"] [class*="primary-"]');
  const tagged = Array.from(document.querySelectorAll('[class*="streams-"] a[class*="stream-"][data-last-used]')).map((a) => (a.textContent.match(/Source (\d+)/) || [])[1]);
  return { button: !!p, href: p ? (p.getAttribute('href') || '').slice(0, 9) : null, text: p ? p.textContent.replace(/\s+/g, ' ').trim().slice(0, 40) : null, tagged };
});
const editSaved = (fn) => page.evaluate(({ id, fn }) => {
  const b = JSON.parse(localStorage.getItem('streams'));
  const p = b.items.find((x) => x[0].metaId === id);
  if (!p) return false;
  new Function('st', fn)(p[1].stream);
  localStorage.setItem('streams', JSON.stringify(b));
  return true;
}, { id: ID, fn });
const reload = async () => {
  await page.reload({ waitUntil: 'load' });
  try { await waitBoard(page); } catch (e) { throw new Error('board after reload: ' + await page.evaluate(() => location.hash + ' | ' + document.body.innerText.replace(/\s+/g, ' ').slice(0, 200))); }
  await page.waitForFunction(() => window.__etvEarly && typeof window.__etvEarly.coreReadyMs === 'number', null, { timeout: 70000 });
  await sleep(1500);
};

await s.check('R1', `(${ENGINE}) played source 7 for a few seconds: progress saved, Stremio's own last-used tag and Resume button`, async () => {
  await openDetail();
  await page.evaluate(() => { const a = Array.from(document.querySelectorAll('[class*="streams-"] a[class*="stream-"]')).find((x) => /Source 7\b/.test(x.textContent)); a.focus(); });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => { const v = document.querySelector('video'); return location.hash.startsWith('#/player') && v && v.currentTime > 3; }, null, { timeout: 40000, polling: 200 });
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => location.hash.startsWith('#/detail'), null, { timeout: 20000 });
  await sleep(2500);
  const st = await page.evaluate(async () => { const m = await window.services.core.transport.getState('meta_details'); const x = m.libraryItem && m.libraryItem.state; return x ? { off: x.timeOffset, dur: x.duration } : null; });
  assert(st && st.off > 0 && st.dur > 0, 'no progress saved: ' + JSON.stringify(st));
  const v = await view();
  eq(v.tagged.join(','), '7', 'tagged source');
  assert(v.button, 'no Resume button: ' + JSON.stringify(v));
  return 'offset ' + Math.round(st.off / 1000) + ' s of ' + Math.round(st.dur / 1000) + ' s; ' + JSON.stringify(v);
});

await s.check('R2', `(${ENGINE}) the saved link changed (as debrid links do): source 7 is still tagged and Resume still shows`, async () => {
  assert(await editSaved("st.url = st.url + '?expired=1';"), 'no saved stream for ' + ID);
  await reload();
  await openDetail();
  const v = await view();
  eq(v.tagged.join(','), '7', 'tagged source');
  assert(v.button, 'no Resume button: ' + JSON.stringify(v));
  assert(String(v.href).startsWith('#/player'), 'button href ' + v.href);
  return JSON.stringify(v);
});

await s.check('R5', `(${ENGINE}) beta.27: the title page opens on Resume (filled gold with a halo); away from it, Resume is a gold outline, not filled`, async () => {
  // R2 just opened the page without a key press: the Resume button must have taken the focus from the Back button
  try { await page.waitForFunction(() => { const p = document.querySelector('[class*="actions-"] [class*="play-button-"]'); return p && document.activeElement === p; }, null, { timeout: 8000, polling: 150 }); }
  catch (e) { throw new Error('Resume not focused; active: ' + await page.evaluate(() => { const a = document.activeElement; return a ? a.tagName + '.' + String(a.className).slice(0, 60) : 'none'; })); }
  const style = () => page.evaluate(() => { const p = document.querySelector('[class*="actions-"] [class*="play-button-"]'); const cs = getComputedStyle(p); return { focused: document.activeElement === p, bg: cs.backgroundColor, color: cs.color, shadow: cs.boxShadow }; });
  const on = await style();
  eq(on.bg, 'rgb(245, 180, 60)', 'focused background');
  assert(/rgba\(245, 180, 60, 0\.65\)/.test(on.shadow), 'focused halo: ' + on.shadow);
  await page.keyboard.press('ArrowRight');
  await sleep(400);
  const off = await style();
  assert(!off.focused, 'focus did not move');
  eq(off.bg, 'rgba(245, 180, 60, 0.12)', 'unfocused background (outline look)');
  eq(off.color, 'rgb(245, 180, 60)', 'unfocused text');
  assert(/inset/.test(off.shadow), 'unfocused gold ring: ' + off.shadow);
  await page.keyboard.press('ArrowLeft');
  await sleep(400);
  eq((await style()).focused, true, 'ArrowLeft back to Resume');
  return 'focused ' + JSON.stringify(on) + ' | unfocused ' + JSON.stringify(off);
});

await s.check('R3',`(${ENGINE}) the source is gone from today's list: no tag, Resume still shows (Stremio's saved stream)`, async () => {
  assert(await editSaved("delete st.title; st.description = 'Source 999';"), 'no saved stream');
  await reload();
  await openDetail();
  const v = await view();
  eq(v.tagged.length, 0, 'tagged: ' + v.tagged.join(','));
  assert(v.button && String(v.href).startsWith('#/player'), 'no Resume button: ' + JSON.stringify(v));
  return JSON.stringify(v);
});

await s.check('R4', `(${ENGINE}) no stream saved on this device at all (watched elsewhere): Resume plays the TV-recommended source`, async () => {
  await page.evaluate((id) => { const b = JSON.parse(localStorage.getItem('streams')); b.items = b.items.filter((x) => x[0].metaId !== id); localStorage.setItem('streams', JSON.stringify(b)); }, ID);
  await reload();
  const cw = await page.evaluate(async (id) => { const c = await window.services.core.transport.getState('continue_watching_preview'); const i = c.items.find((x) => x._id === id); return i ? !!(i.deepLinks && i.deepLinks.player) : 'missing'; }, ID);
  await openDetail();
  const v = await view();
  eq(v.tagged.length, 0, 'tagged');
  assert(v.button && String(v.href).startsWith('#/player'), 'no Resume button: ' + JSON.stringify(v));
  // the player needs streamingServer.settings out of 'Loading' (startup reconnect after the reload; see beta21-fill)
  for (let i = 0; i < 100; i++) {
    const st = await page.evaluate(async () => { try { const ss = await window.services.core.transport.getState('streaming_server'); return ss.settings ? ss.settings.type : 'none'; } catch (e) { return 'none'; } });
    if (st !== 'Loading') break;
    await sleep(200);
  }
  await sleep(300);
  await page.evaluate(() => document.querySelector('[class*="actions-"] [class*="primary-"]').focus());
  await page.keyboard.press('Enter');
  try { await page.waitForFunction(() => { const v = document.querySelector('video'); return location.hash.startsWith('#/player') && v && v.currentTime > 0; }, null, { timeout: 40000, polling: 200 }); }
  catch (e) { throw new Error('player: ' + await page.evaluate(() => location.hash.slice(0, 12) + ' video=' + !!document.querySelector('video') + ' | ' + document.body.innerText.replace(/\s+/g, ' ').slice(0, 160))); }
  const t0 = await page.evaluate(() => document.querySelector('video').currentTime);
  assert(t0 >= 2, 'did not resume at the saved time: ' + t0);
  await page.evaluate(() => history.back());
  await sleep(1500);
  return 'continue-watching player link: ' + cw + '; ' + JSON.stringify(v) + '; player started at ' + t0.toFixed(1) + ' s';
});

s.finish();
await S.close();
