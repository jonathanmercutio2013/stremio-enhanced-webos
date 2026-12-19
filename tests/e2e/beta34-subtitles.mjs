// beta.34 (P22 extended, P24), both engines: hearing-impaired notes are removed from the subtitle text before it is
// shown; a note ("No sincronizado") shows next to the source's name; the TV layer sees the player's tracks and can pick a
// subtitle, but never one over a choice made by hand.
import { suite, assert, eq } from '../lib/t.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { waitBoard } from '../lib/browser.mjs';
import { guestSession } from '../lib/beta2.mjs';

const s = suite('beta34-subtitles');
const S = await guestSession({ webos: false });
const { page } = S;
const sleep = (ms) => page.waitForTimeout(ms);
const ID = 'fxsub';

const reload = async () => {
  await page.reload({ waitUntil: 'load' });
  await waitBoard(page);
  await page.waitForFunction(() => window.__etvEarly && typeof window.__etvEarly.coreReadyMs === 'number', null, { timeout: 70000 });
  for (let i = 0; i < 150; i++) {
    const st = await page.evaluate(async () => { const ss = await window.services.core.transport.getState('streaming_server'); return ss.settings ? ss.settings.type : 'none'; });
    if (st !== 'Loading') break;
    await sleep(200);
  }
  await sleep(1500);
};
const play = async () => {
  await page.evaluate(() => { location.hash = '#/board'; });
  await sleep(800);
  await page.evaluate((p) => { location.hash = '#/detail/' + p; }, `movie/${ID}/${ID}`);
  await page.waitForFunction(() => document.querySelectorAll('[class*="streams-"] a[class*="stream-"]').length >= 1, null, { timeout: 30000 });
  await sleep(1500);
  await page.evaluate(() => document.querySelector('[class*="streams-"] a[class*="stream-"]').focus());
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => { const v = document.querySelector('video'); return location.hash.startsWith('#/player') && v && v.currentTime > 1; }, null, { timeout: 40000, polling: 200 });
  await page.waitForFunction(() => document.querySelector('video').currentTime > 3.2, null, { timeout: 20000 });
  await page.evaluate(() => document.querySelector('video').pause());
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
    return { lang: t(langs.find((e) => e.classList.contains('selected')), '[class*="language-label"]'), text: vars.map((e) => e.textContent.replace(/\s+/g, ' ').trim()), index: vars.findIndex((e) => e.classList.contains('selected')) };
  });
};
const publish = (content, notes) => page.evaluate(async ({ txt, withNotes }) => {
  const p = await window.services.core.transport.getState('player');
  const own = p.subtitles.filter((t) => /^(es|spa|spl|spn|en|eng)([-_ (]|$)|^(spanish|english)/i.test(t.lang));
  window.__etvSyncedSubs = own.map((t) => ({
    ...t, id: 'etv-sync_' + t.id, url: 'etv-sync:' + t.url, label: t.label || t.url, origin: 'Sincronizado', syncedFrom: t.id, subGroup: 0,
    content: '1\n00:00:00,200 --> 00:00:30,000\n' + txt + '\n',
  }));
  window.__etvSubNotes = withNotes ? Object.fromEntries(own.map((t) => [t.id, 'No sincronizado'])) : {};
  window.dispatchEvent(new Event('etv-synced-subs'));
  return own.map((t) => ({ id: t.id, lang: t.lang }));
}, { txt: content, withNotes: !!notes });

let tracks = [];
await s.check('Z1', `(${ENGINE}) hearing-impaired notes are gone from what shows on screen (P24, option on by default)`, async () => {
  await page.evaluate(() => { localStorage.setItem('enhancedtv.subtitleLangs', 'es-en'); localStorage.removeItem('enhancedtv.subNoSdh'); localStorage.removeItem('enhancedtv.tracks'); localStorage.removeItem('streams'); });
  await reload();
  await play();
  tracks = await publish('[PUERTA CRUJE]\nJUAN: HOLA AMIGO MIO', false);
  assert(tracks.length > 0, 'no Spanish/English subtitles in the fixture');
  await sleep(1500);
  await page.evaluate(() => { document.querySelector('video').currentTime = 5; });
  await page.waitForFunction(() => document.body.innerText.includes('HOLA AMIGO MIO'), null, { timeout: 10000 });
  const shown = await page.evaluate(() => document.body.innerText);
  assert(!/PUERTA CRUJE|JUAN:/.test(shown), 'notes still on screen');
  return 'ok';
});

await s.check('Z2', `(${ENGINE}) the note shows after the source's name in the menu`, async () => {
  await publish('HOLA AMIGO MIO', true);
  await sleep(1200);
  const m = await menu();
  await closeMenu();
  assert(m.text.some((x) => /No sincronizado/.test(x)), 'no note: ' + JSON.stringify(m.text));
  return JSON.stringify(m.text.slice(0, 4));
});

await s.check('Z3', `(${ENGINE}) the TV layer sees the tracks, and its pick applies when nothing was picked by hand`, async () => {
  const info = await page.evaluate(() => { const t = window.__etvPlayerTracks; return t ? { audio: Array.isArray(t.audio), embedded: Array.isArray(t.embedded) } : null; });
  assert(info && info.audio && info.embedded, 'no __etvPlayerTracks: ' + JSON.stringify(info));
  const en = tracks.find((t) => /^(en|eng)([-_ (]|$)|^english/i.test(t.lang));
  assert(en, 'no English track in the fixture');
  await page.evaluate((id) => window.dispatchEvent(new CustomEvent('etv-select-subtitle', { detail: { id } })), en.id);
  await sleep(1200);
  const m = await menu();
  await closeMenu();
  eq(m.lang, 'English', 'picked by the TV layer');
  return JSON.stringify({ info, lang: m.lang });
});

const es = tracks.find((t) => /^(es|spa|spl|spn)([-_ (]|$)|^spanish/i.test(t.lang));
await s.check('Z4', `(${ENGINE}) the TV layer may change its own pick (audio moved away from Spanish)`, async () => {
  assert(es, 'no Spanish track in the fixture');
  await page.evaluate((id) => window.dispatchEvent(new CustomEvent('etv-select-subtitle', { detail: { id } })), es.id);
  await sleep(1200);
  const m = await menu();
  await closeMenu();
  const dbg = await page.evaluate(() => JSON.stringify({ pt: window.__etvPlayerTracks && { e: window.__etvPlayerTracks.selectedEmbeddedId, x: window.__etvPlayerTracks.selectedExtraId } }));
  assert(/Español/.test(String(m.lang)), 'not changed: ' + m.lang + ' ' + dbg + ' wanted ' + es.id + ' first ' + JSON.stringify(tracks.slice(0, 3)));
  return m.lang;
});

await s.check('Z5', `(${ENGINE}) once a subtitle is picked by hand, a later pick from the TV layer is ignored`, async () => {
  await openMenu();
  await page.evaluate(() => Array.from(document.querySelectorAll('[class*="languages-list"] [class*="language-option"]')).find((e) => /^English$/.test(e.textContent.trim())).click());
  await sleep(600);
  await page.evaluate(() => { const v = document.querySelectorAll('[class*="variants-list"] [class*="variant-option"]'); v[v.length - 1].click(); });
  await sleep(800);
  await closeMenu();
  await page.evaluate((id) => window.dispatchEvent(new CustomEvent('etv-select-subtitle', { detail: { id } })), es.id);
  await sleep(1200);
  const m = await menu();
  await closeMenu();
  eq(m.lang, 'English', 'hand pick kept');
  return m.lang;
});

s.finish();
await S.close();
