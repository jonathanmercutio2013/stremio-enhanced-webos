// beta.33 (P22), both engines: a subtitle re-timed by Enhanced (src/ui/subsync.ts) is listed first in Stremio's menu, takes
// the place of the original the settings picked, and its own text (not the original file) is what shows on screen.
import { suite, assert, eq } from '../lib/t.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { waitBoard } from '../lib/browser.mjs';
import { guestSession } from '../lib/beta2.mjs';

const s = suite('beta33-subsync');
const S = await guestSession({ webos: false });
const { page } = S;
const sleep = (ms) => page.waitForTimeout(ms);
const ID = 'fxsub';

const reload = async () => {
  await page.reload({ waitUntil: 'load' });
  await waitBoard(page);
  await page.waitForFunction(() => window.__etvEarly && typeof window.__etvEarly.coreReadyMs === 'number', null, { timeout: 70000 });
  // the player needs streamingServer.settings out of 'Loading' (startup reconnect after the reload; see beta21-fill)
  for (let i = 0; i < 150; i++) {
    const st = await page.evaluate(async () => { const ss = await window.services.core.transport.getState('streaming_server'); return ss.settings ? ss.settings.type : 'none'; });
    if (st !== 'Loading') break;
    await sleep(200);
  }
  await sleep(1500);
};
const playing = async () => {
  await page.waitForFunction(() => { const v = document.querySelector('video'); return location.hash.startsWith('#/player') && v && v.currentTime > 1; }, null, { timeout: 40000, polling: 200 });
  // the clip lasts 24 s: hold it once there is progress to save, or it would end while the menus are checked
  await page.waitForFunction(() => document.querySelector('video').currentTime > 3.2, null, { timeout: 20000 });
  await page.evaluate(() => document.querySelector('video').pause());
  await sleep(2000); // subtitles of the addon
};
const openDetail = async (path) => {
  await page.evaluate(() => { location.hash = '#/board'; });
  await sleep(800);
  await page.evaluate((p) => { location.hash = '#/detail/' + p; }, path);
  await page.waitForFunction(() => document.querySelectorAll('[class*="streams-"] a[class*="stream-"]').length >= 1, null, { timeout: 30000 });
  await sleep(1500);
};
const play = async (path = `movie/${ID}/${ID}`) => {
  await openDetail(path);
  await page.evaluate(() => document.querySelector('[class*="streams-"] a[class*="stream-"]').focus());
  await page.keyboard.press('Enter');
  await playing();
};
const resume = async () => {
  await reload();
  await openDetail(`movie/${ID}/${ID}`);
  const ok = await page.evaluate(() => { const p = document.querySelector('[class*="actions-"] [class*="play-button-"]'); if (p) p.focus(); return !!p; });
  assert(ok, 'no Resume button');
  await page.keyboard.press('Enter');
  try { await playing(); } catch (e) { throw new Error('Resume did not play: ' + await page.evaluate(() => { const v = document.querySelector('video'); return location.hash.slice(0, 12) + ' t=' + (v && v.currentTime) + ' paused=' + (v && v.paused) + ' ' + document.body.innerText.replace(/\s+/g, ' ').slice(0, 200); })); }
};
const leave = async () => {
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => location.hash.startsWith('#/detail'), null, { timeout: 20000 });
  await sleep(2000);
};
const openMenu = async () => {
  if (!await page.evaluate(() => !!document.querySelector('[class*="subtitles-menu"]'))) await page.keyboard.press('s');
  await page.waitForFunction(() => document.querySelector('[class*="subtitles-menu"] [class*="languages-list"]'), null, { timeout: 10000 });
  await sleep(300);
};
const closeMenu = async () => {
  await page.keyboard.press('s');
  await page.waitForFunction(() => !document.querySelector('[class*="subtitles-menu"]'), null, { timeout: 5000 });
};
const menu = async () => {
  await openMenu();
  return page.evaluate(() => {
    const t = (e, sel) => (e ? (e.querySelector(sel) || e).textContent.trim() : null);
    const langs = Array.from(document.querySelectorAll('[class*="languages-list"] [class*="language-option"]'));
    const vars = Array.from(document.querySelectorAll('[class*="variants-list"] [class*="variant-option"]'));
    return { langs: langs.map((e) => t(e, '[class*="language-label"]')), lang: t(langs.find((e) => e.classList.contains('selected')), '[class*="language-label"]'), variants: vars.length, variant: t(vars.find((e) => e.classList.contains('selected')), '[class*="variant-label"]'), index: vars.findIndex((e) => e.classList.contains('selected')) };
  });
};
const pickLang = async (re) => { await openMenu(); await page.evaluate((r) => Array.from(document.querySelectorAll('[class*="languages-list"] [class*="language-option"]')).find((e) => new RegExp(r).test(e.textContent)).click(), re); await sleep(600); };
const pickVariant = async (text) => {
  await page.waitForFunction((x) => Array.from(document.querySelectorAll('[class*="variants-list"] [class*="variant-label"]')).some((e) => e.textContent.trim() === x), text, { timeout: 15000 });
  await page.evaluate((x) => Array.from(document.querySelectorAll('[class*="variants-list"] [class*="variant-label"]')).find((e) => e.textContent.trim() === x).closest('[class*="variant-option"]').click(), text);
  await sleep(600);
};

const synced = (text) => page.evaluate(async (txt) => {
  const p = await window.services.core.transport.getState('player');
  const list = p.subtitles.filter((t) => /^(es|spa|spl|spn|en|eng)/i.test(t.lang)).map((t) => ({
    ...t, id: 'etv-sync_' + t.id, url: 'etv-sync:' + t.url, label: t.label || t.url, origin: 'Sincronizado', syncedFrom: t.id, subGroup: 0,
    content: '1\n00:00:00,200 --> 00:00:30,000\n' + txt + '\n',
  }));
  window.__etvSyncedSubs = list;
  window.dispatchEvent(new Event('etv-synced-subs'));
  return list.length;
}, text);

await s.check('Y1', `(${ENGINE}) the settings' subtitle moves to its re-timed copy, which is first in the menu and is what shows`, async () => {
  await page.evaluate(() => { localStorage.setItem('enhancedtv.subtitleLangs', 'es-en'); localStorage.removeItem('enhancedtv.tracks'); localStorage.removeItem('streams'); });
  await reload();
  await play();
  const before = await menu();
  await closeMenu();
  const n = await synced('TEXTO SINCRONIZADO');
  assert(n > 0, 'no Spanish/English subtitles in the fixture');
  await sleep(1500);
  const after = await menu();
  eq(after.lang, before.lang, 'same language');
  eq(after.index, 0, 'the re-timed copy is selected and listed first');
  assert(!/etv-sync/.test(String(after.variant)), 'menu shows the internal link: ' + after.variant);
  await closeMenu();
  await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = 5; });
  await page.waitForFunction(() => document.body.innerText.includes('TEXTO SINCRONIZADO'), null, { timeout: 10000 });
  return JSON.stringify({ before, after, n });
});

await s.check('Y2', `(${ENGINE}) a subtitle picked by hand is left alone when re-timed copies arrive later`, async () => {
  await pickLang('^English$');
  const vars = await page.evaluate(() => Array.from(document.querySelectorAll('[class*="variants-list"] [class*="variant-option"]')).length);
  await page.evaluate(() => { const v = document.querySelectorAll('[class*="variants-list"] [class*="variant-option"]'); v[v.length - 1].click(); });
  await sleep(800);
  const picked = await menu();
  await closeMenu();
  await synced('OTRA COPIA');
  await sleep(1500);
  const now = await menu();
  await closeMenu();
  eq(now.lang, picked.lang, 'language kept');
  eq(now.variant, picked.variant, 'hand-picked variant kept');
  return JSON.stringify({ vars, picked: picked.variant, now: now.variant });
});

s.finish();
await S.close();
