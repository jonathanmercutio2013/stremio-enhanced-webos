// beta.22 (stremio-web patch P14 + src/ui/tvpick.ts), both engines. LG 2021 forced (enhancedtv.codecYear), UHD panel.
// - The source list's addon selector gets a "TV recommended" choice (shown even with a single addon) with its count.
// - Built from the TV's own codec scan (forced here to what the LG 2021 reports: E-AC-3/AC-3 yes, TrueHD/DTS no): only
//   sources it plays, best first: DD+ Atmos (4K, then 1080p), DD+ 5.1, DD 5.1, AAC 5.1, then stereo / no audio named.
//   TrueHD-only, DTS-only and web-page sources are left out; a note says what the scan found. "All" shows everything.
// - Chosen with the D-pad; the choice is remembered for the next title; a title with no recommended source shows All.
import { suite, assert, eq } from '../lib/t.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { guestSession } from '../lib/beta2.mjs';
import { shot } from '../lib/browser.mjs';

const s = suite('beta22-tvpick');
const S = await guestSession({ webos: false, extraInit: "try { localStorage.setItem('enhancedtv.codecYear', '2021'); localStorage.setItem('enhancedtv.codecUhd', 'true'); localStorage.setItem('enhancedtv.tvCaps', JSON.stringify({ hevc: true, av1: true, vp9: true, dv: true, eac3: true, ac3: true, truehd: false, dts: false })); localStorage.removeItem('enhancedtv.streamsPick'); } catch (e) {}\n" });
const { page } = S;
const sleep = (ms) => page.waitForTimeout(ms);
const LABEL = /TV recommended|Recomendado TV/;
// the LG 2021 scan: E-AC-3/AC-3 yes, TrueHD and DTS no -> TrueHD Atmos and DTS-only are out; stereo / no audio named go last
const EXPECTED = ['E DDP Atmos 4K', 'H DDP Atmos 1080', 'F DDP 5.1', 'C DD 5.1', 'I AAC 5.1', 'A Stereo', 'G No audio info'];
const rows = () => page.evaluate(() => Array.from(document.querySelectorAll('[class*="streams-"] a[class*="stream-"]')).filter((a) => a.offsetParent !== null).map((a) => { const n = a.querySelector('[class*="name-"]'); return (n ? n.textContent : a.textContent).trim(); }));
const menuLabel = () => page.evaluate(() => { const m = document.querySelector('[class*="streams-"] [class*="multiselect-menu"]'); return m ? m.textContent.trim() : null; });
const openTitle = async (id) => {
  await page.evaluate((id) => { location.hash = `#/detail/movie/${id}/${id}`; }, id);
  await page.waitForSelector('[class*="streams-"] a[class*="stream-"]', { timeout: 30000 });
  await sleep(1500);
};

await page.keyboard.press('Shift');
const focusMenu = () => page.evaluate(() => { const b = document.querySelector('[class*="streams-"] [class*="multiselect-menu"] [role="button"]'); b.focus(); return !!b; });
await s.check('T1', `(${ENGINE}) the selector offers "TV recommended", even with one addon`, async () => {
  await openTitle('fxa1');
  assert(await menuLabel() !== null, 'no addon selector shown');
  await focusMenu(); await page.keyboard.press('Enter'); await sleep(600);
  const opts = await page.evaluate(() => Array.from(document.querySelectorAll('[role="listbox"] [class*="option"]')).map((o) => o.textContent.trim()));
  assert(opts.length === 3 && LABEL.test(opts[1]), 'options ' + JSON.stringify(opts));
  await shot(page, `beta22-menu-${ENGINE}`);
  // choose All: closes the menu. The list opens with the focus on the selector or already on the current option
  // (the popup's own autofocus, seen since beta.29), so go by the option, not by a fixed number of presses.
  const onAll = () => page.evaluate(() => { const a = document.activeElement; return !!a && a === document.querySelector('[role="listbox"] [role="option"]'); });
  for (let i = 0; i < 4 && !(await onAll()); i++) { await page.keyboard.press('ArrowDown'); await sleep(250); }
  assert(await onAll(), 'D-pad did not reach the All option');
  await page.keyboard.press('Enter'); await sleep(600);
});

await s.check('T2', `(${ENGINE}) chosen with the D-pad: only sources the TV plays, Atmos in DD+ first, a note with the scan`, async () => {
  const before = await rows();
  assert(before.length === 9, 'All shows every playable source: ' + JSON.stringify(before));
  await focusMenu();
  await page.keyboard.press('Enter'); await sleep(500);
  let hit = false;
  for (let i = 0; i < 6 && !hit; i++) {
    hit = await page.evaluate((re) => { const a = document.activeElement; return !!a && new RegExp(re).test(a.textContent || ''); }, LABEL.source);
    if (!hit) { await page.keyboard.press('ArrowDown'); await sleep(250); }
  }
  assert(hit, 'D-pad did not reach the TV recommended option');
  await page.keyboard.press('Enter'); await sleep(900);
  const got = await rows();
  eq(JSON.stringify(got), JSON.stringify(EXPECTED), 'TV recommended order');
  assert(LABEL.test(await menuLabel()), 'selector label ' + (await menuLabel()));
  const note = await page.evaluate(() => { const n = document.getElementById('etv-tvpick-note'); return n ? n.textContent : ''; });
  assert(/TrueHD/.test(note) && /DTS/.test(note) && /E-?AC-?3|DD\+/.test(note), 'scan note ' + note);
  await shot(page, `beta22-list-${ENGINE}`);
});

await s.check('T3', `(${ENGINE}) remembered for the next title; a title without recommended sources shows All`, async () => {
  eq(await page.evaluate(() => localStorage.getItem('enhancedtv.streamsPick')), 'ETV_TV', 'stored choice');
  await openTitle('fx1');
  const plain = await rows();
  assert(plain.length >= 1, 'fx1 lists its sources (All): ' + JSON.stringify(plain));
  await openTitle('fxa1');
  eq(JSON.stringify(await rows()), JSON.stringify(EXPECTED), 'TV recommended kept');
});

await s.check('T4', `(${ENGINE}) scoring: E-AC-3 JOC is Atmos, 4K first; TrueHD-only, DTS-only and web pages out; TrueHD + AC3 kept below`, async () => {
  const r = await page.evaluate(() => {
    const f = (t) => window.EnhancedTV.tvRecommend({ url: 'http://x/v.mkv', name: 'n', title: t });
    return { atmos4k: f('2160p DDP5.1 Atmos'), dtsOnly: f('2160p DTS-HD MA 7.1'), web: window.EnhancedTV.tvRecommend({ externalUrl: 'https://e', title: 'DD+ Atmos' }), joc: f('1080p E-AC-3 JOC 5.1'),
      thdOnly: f('2160p TrueHD Atmos 7.1'), thdPlusAc3: f('2160p TrueHD Atmos 7.1 / AC3 5.1'), atmosRemux: f('2160p REMUX Atmos'), atmosWeb: f('2160p WEB-DL Atmos'), fhd: f('FHD DD+ 5.1'), p720: f('720p DD+ 5.1') };
  });
  assert(r.atmos4k > r.joc && r.joc >= 100 && r.dtsOnly === 0 && r.web === 0, JSON.stringify(r));
  assert(r.thdOnly === 0 && r.thdPlusAc3 > 0 && r.thdPlusAc3 < r.joc && r.atmosWeb > r.atmosRemux && r.fhd > r.p720, 'TrueHD / FHD rules ' + JSON.stringify(r));
  // back to All for the remaining suites' sake
  await page.evaluate(() => localStorage.removeItem('enhancedtv.streamsPick'));
});

await S.close();
s.finish();
