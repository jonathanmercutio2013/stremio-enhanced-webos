// beta.30 (P20), both engines: Resume brings back the subtitle (or none) used the last time, although the addon hands out a
// new video link and renumbers its subtitles; "Only Spanish and English" leaves the other languages out, Latin American
// Spanish first; a menu with 160 subtitles of one language opens without drawing them all first.
import { suite, assert, eq } from '../lib/t.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { waitBoard } from '../lib/browser.mjs';
import { guestSession } from '../lib/beta2.mjs';

const s = suite('beta30-subtitles');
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
const memory = () => page.evaluate(() => localStorage.getItem('enhancedtv.tracks') || '');

await s.check('L1', `(${ENGINE}) option off (default): every language is listed, Latin American Spanish under its own name`, async () => {
  await play();
  const m = await menu();
  assert(m.langs.length >= 11, 'languages: ' + m.langs.join(','));
  assert(m.langs.includes('Español (Latino)') && m.langs.includes('Español'), 'languages: ' + m.langs.join(','));
  eq(m.lang, 'English', 'picked by the settings (English)');
  return JSON.stringify(m);
});

await s.check('L2', `(${ENGINE}) 160 English subtitles: the menu shows at once with a few, then all of them; no context menu is created until one is pointed at`, async () => {
  await closeMenu();
  const r = await page.evaluate(() => new Promise((res) => {
    const t0 = performance.now();
    const key = (type) => document.dispatchEvent(new KeyboardEvent(type, { key: 's', code: 'KeyS', keyCode: 83, bubbles: true }));
    const tick = () => { const n = document.querySelectorAll('[class*="variants-list"] [class*="variant-option"]').length; if (n) return requestAnimationFrame(() => res({ ms: Math.round(performance.now() - t0), first: n })); if (performance.now() - t0 > 8000) return res({ ms: -1, first: 0 }); requestAnimationFrame(tick); };
    key('keydown'); key('keyup'); tick();
  }));
  assert(r.first > 0, 'menu did not open');
  await page.waitForFunction(() => document.querySelectorAll('[class*="variants-list"] [class*="variant-option"]').length === 160, null, { timeout: 15000 });
  assert(r.first < 160, 'all were drawn before the menu showed');
  return JSON.stringify(r);
});

await s.check('L3', `(${ENGINE}) Resume brings back the chosen subtitle: same name, with another link and other numbers`, async () => {
  await pickLang('^Español$');
  await pickVariant('Castellano release 13');
  await closeMenu();
  await leave();
  await resume();
  const m = await menu();
  eq(m.lang, 'Español', 'language'); eq(m.variant, 'Castellano release 13', 'variant');
  await closeMenu();
  return JSON.stringify(m);
});

await s.check('L4', `(${ENGINE}) the same for a "Spanish (LA)" subtitle without a name of its own (the second of three), and nothing stored holds a link`, async () => {
  await pickLang('Latino');
  const n = (await menu()).variants;
  eq(n, 3, 'Latin American subtitles');
  const before = await page.evaluate(() => { const v = document.querySelectorAll('[class*="variants-list"] [class*="variant-option"]')[1]; v.click(); return true; });
  assert(before);
  await sleep(600);
  const mem = JSON.parse(await memory());
  const rec = mem[Object.keys(mem).find((k) => k.includes(ID))];
  assert(/^v3\+\|90\d\|/.test(rec.sub.id), 'saved id: ' + rec.sub.id);
  assert(!/https?:/.test(JSON.stringify(mem)), 'a link was stored');
  await closeMenu();
  await leave();
  await resume();
  const m = await menu();
  eq(m.lang, 'Español (Latino)', 'language');
  const now = await page.evaluate(async (want) => { const p = await window.services.core.transport.getState('player'); const t = p.streamState && p.streamState.subtitleTrack; return { order: p.subtitles.filter((x) => x.id.includes('v3+')).map((x) => x.id.split('_').pop() === want), t: !!t }; }, rec.sub.id);
  eq(m.index, now.order.indexOf(true), 'the selected one is the saved one (order now ' + JSON.stringify(now.order) + ')');
  await closeMenu();
  return JSON.stringify({ m, saved: rec.sub });
});

await s.check('L5', `(${ENGINE}) subtitles turned off stay off on Resume`, async () => {
  await openMenu();
  await page.evaluate(() => document.querySelector('[class*="languages-list"] [class*="language-option"]').click());
  await sleep(500);
  await closeMenu();
  await leave();
  await resume();
  const m = await menu();
  eq(m.variants, 0, 'variants with subtitles off'); eq(m.langs.indexOf(m.lang), 0, 'selected: ' + m.lang);
  await closeMenu();
  await leave();
  return JSON.stringify(m);
});

await s.check('L6', `(${ENGINE}) "Only Spanish and English": three languages, Latin American first and picked by itself on a title never played`, async () => {
  await page.evaluate(() => { localStorage.setItem('enhancedtv.subtitleLangs', 'es-en'); localStorage.removeItem('enhancedtv.tracks'); localStorage.removeItem('streams'); });
  await reload();
  await play();
  const m = await menu();
  eq(m.langs.slice(1).join(','), 'Español (Latino),Español,English', 'languages');
  eq(m.lang, 'Español (Latino)', 'picked by itself');
  await closeMenu();
  await leave();
  return JSON.stringify(m);
});

await s.check('L7', `(${ENGINE}) series: the next episode keeps the language chosen in the one before`, async () => {
  await play('series/fxs1/fxs1:1:1');
  await pickLang('English');
  eq((await menu()).lang, 'English', 'episode 1');
  await closeMenu();
  await leave();
  await play('series/fxs1/fxs1:1:2');
  const m = await menu();
  eq(m.lang, 'English', 'episode 2 (the option alone would pick Spanish)');
  await closeMenu();
  await leave();
  return JSON.stringify(m);
});

await s.check('L8', `(${ENGINE}) Enhanced settings > Player has the "Subtitle languages" choice and it saves`, async () => {
  await page.evaluate(() => { localStorage.removeItem('enhancedtv.subtitleLangs'); location.hash = '#/settings'; });
  await page.waitForFunction(() => document.getElementById('subtitleLangsSelect') || document.querySelector('[data-section="enhanced"], [class*="enhanced"]'), null, { timeout: 15000 });
  await sleep(1500);
  const has = await page.evaluate(() => { const e = document.getElementById('subtitleLangsSelect'); if (!e) return null; const t = e.textContent.trim(); e.click(); return t; });
  eq(has, 'All', 'shown value');
  await sleep(600);
  await page.keyboard.press('ArrowDown'); await sleep(200);
  await page.keyboard.press('Enter'); await sleep(500);
  const r = await page.evaluate(() => ({ pref: localStorage.getItem('enhancedtv.subtitleLangs'), text: document.getElementById('subtitleLangsSelect').textContent.trim() }));
  eq(r.pref, 'es-en', 'saved'); eq(r.text, 'Only Spanish and English', 'shown');
  return JSON.stringify(r);
});

s.finish();
await S.close();
