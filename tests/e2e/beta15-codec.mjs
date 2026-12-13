// beta.15 (src/ui/codecfilter.ts, src/ui/styles.ts), both engines.
// - Source pre-filter by TV year: on a 2020-2022 or 2025 LG, sources whose only audio is DTS are hidden, with a note and a
//   Show/Hide button; sources with DTS plus another audio track stay; if every source is DTS, nothing is hidden.
//   On 2023/2024 (or not a TV) nothing is hidden. The year is forced here with localStorage enhancedtv.codecYear.
// - beta.16: compatibility order inside each provider (4K after the rest on a Full HD TV), with a note; no Addons entry
//   in the side menu and no "Install addons" button in the source list.
// - Scrollbars: vertical scroll areas show an accent-coloured thumb (screenshot of the source list).
import { suite, assert, eq } from '../lib/t.mjs';
import { shot } from '../lib/browser.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { lifecycleSession } from '../lib/beta3.mjs';

const s = suite('beta15-codec');
const S = await lifecycleSession({ webos: false });
const { page, col } = S;
const sleep = (ms) => page.waitForTimeout(ms);
const boot = async (year, uhd) => {
  await page.evaluate(({ y, u }) => { if (y) localStorage.setItem('enhancedtv.codecYear', String(y)); else localStorage.removeItem('enhancedtv.codecYear'); if (u === undefined) localStorage.removeItem('enhancedtv.codecUhd'); else localStorage.setItem('enhancedtv.codecUhd', String(u)); }, { y: year, u: uhd });
  await page.reload();
  // Only the app and the Enhanced layer are needed (the source panel is a fake): no wait for catalog posters (network).
  await page.waitForFunction(() => document.documentElement.classList.contains('etv-tv') && document.querySelector('[class*="horizontal-nav-bar-container-"]'), null, { timeout: 60000 });
  await sleep(1500);
  await page.keyboard.press('Shift'); await sleep(150);
};
const panel = (rows) => page.evaluate((rows) => {
  const old = document.getElementById('test-streams'); if (old) old.remove();
  const p = document.createElement('div'); p.id = 'test-streams'; p.className = 'streams-SXFDX panel-Jlsyf';
  p.style.cssText = 'position:fixed;right:20px;top:90px;bottom:20px;z-index:20;background:#222;display:flex;flex-direction:column';
  const row = (n, d, i) => `<a tabindex="0" id="r${i}" class="label-container-XOyzm stream-gtKed button-container-zVLH6" href="#/player/test${i}"><div class="info-IdvHz"><div class="heading-JyqnU"><div class="name-U5NNK">${n}</div></div><div class="description-sgfNX">${d}</div></div></a>`;
  p.innerHTML = '<div class="body-uc6EM" style="flex:1;overflow-y:auto"><div class="groups-Bse8u"><div class="group-rAk1r">' + rows.map((r, i) => row(r[0], r[1], i)).join('') + '</div></div></div>';
  document.body.appendChild(p);
}, rows);
const state = () => page.evaluate(() => {
  const vis = Array.from(document.querySelectorAll('#test-streams a.stream-gtKed')).map((a) => getComputedStyle(a).display !== 'none');
  const n = document.getElementById('etv-codec-note');
  const b = n && n.querySelector('.etv-codec-btn');
  return { vis, note: n ? n.querySelector('.etv-codec-text').textContent : null, btn: b ? b.textContent : null };
});
const MIX = [
  ['⚡ FHD', '🎵 AAC 🎧 2.0\n💾 3 GB'],
  ['⚡ 4K', '🎵 DTS 🎧 5.1\n💾 20 GB'],
  ['⚡ 4K', '🎵 DTS-HD MA | AC3 🎧 5.1\n💾 25 GB'],
  ['⚡ 4K', '🎵 TrueHD Atmos | DTS:X 🎧 7.1\n💾 40 GB'],
  ['⚡ FHD', '🎵 DD+ Atmos 🎧 5.1\n💾 6 GB'],
];

try {
await boot(2021);
await s.check('C1', `(${ENGINE}) LG 2021: DTS-only sources hidden (DTS + AC3 stays), a note with the count and a Show button`, async () => {
  await panel(MIX); await sleep(800);
  const f = await state();
  eq(JSON.stringify(f.vis), JSON.stringify([true, false, true, false, true]), 'visible rows');
  assert(/2/.test(f.note) && /2021/.test(f.note) && /DTS/.test(f.note), 'note ' + f.note);
  assert(/^(Show|Mostrar)$/.test(f.btn), 'button ' + f.btn);
});

await s.check('C2', `(${ENGINE}) Show (OK on it) reveals them, Hide hides them again; the D-pad reaches the button`, async () => {
  await page.evaluate(() => document.getElementById('r4').focus());
  await page.keyboard.press('ArrowDown'); await sleep(300);
  eq(await page.evaluate(() => document.activeElement && document.activeElement.className), 'etv-codec-btn', 'focus on the button');
  await page.keyboard.press('Enter'); await sleep(500);
  let f = await state();
  eq(JSON.stringify(f.vis), JSON.stringify([true, true, true, true, true]), 'all visible');
  assert(/^(Hide|Ocultar)$/.test(f.btn), 'button ' + f.btn);
  await sleep(300);
  const ring = await page.evaluate(() => { const cs = getComputedStyle(document.activeElement); return { outline: cs.outlineStyle, shadow: cs.boxShadow, bg: cs.backgroundColor }; });
  // beta.21: filled gold, no line (no outline, no hard-edged ring)
  assert(ring.outline === 'none' && ring.bg === 'rgb(245, 180, 60)' && !/255, 255, 255/.test(ring.shadow) && !/0px 0px 0px [1-9]/.test(ring.shadow), 'button focus is a gold fill, no line ' + JSON.stringify(ring));
  await page.evaluate(() => { const t = document.querySelector('[class*="toast"],[class*="warning-container"]'); if (t) t.style.display = 'none'; });
  await shot(page, `beta15-codec-${ENGINE}`);
  await page.keyboard.press('Enter'); await sleep(500);
  f = await state();
  eq(JSON.stringify(f.vis), JSON.stringify([true, false, true, false, true]), 'hidden again');
});

await s.check('C3', `(${ENGINE}) every source DTS-only: nothing hidden, a warning without a button`, async () => {
  await panel([MIX[1], MIX[3], ['⚡ FHD', '🎵 DTS 🎧 5.1']]); await sleep(800);
  const f = await state();
  assert(f.vis.every(Boolean), 'all visible ' + f.vis);
  assert(f.note && /DTS/.test(f.note) && f.btn === null, JSON.stringify(f));
});

await s.check('C4', `(${ENGINE}) scrollbars: the source list shows an accent thumb`, async () => {
  const many = []; for (let i = 0; i < 14; i++) many.push(['⚡ FHD ' + i, '🎵 AAC 🎧 2.0\n💾 3 GB\n🔧 [RD] Library']);
  await panel(many); await sleep(600);
  const f = await page.evaluate(() => {
    const b = document.querySelector('#test-streams .body-uc6EM');
    const rules = Array.from(document.styleSheets).flatMap((sh) => { try { return Array.from(sh.cssRules).map((r) => r.cssText); } catch { return []; } });
    return { overflow: b.scrollHeight > b.clientHeight, rule: rules.some((r) => /etv-tv ::-webkit-scrollbar-thumb/.test(r) && /accent-background-color/.test(r)) };
  });
  assert(f.overflow && f.rule, JSON.stringify(f));
  await shot(page, `beta15-scroll-${ENGINE}`);
});

await boot(2021, false);
await s.check('C7', `(${ENGINE}) Full HD TV: 4K sources go to the end of their provider (addon order kept otherwise), with a note`, async () => {
  await panel([['⚡ 4K A', '🎵 DD+ 🎧 5.1'], ['⚡ FHD B', '🎵 AAC 🎧 2.0'], ['⚡ 2160p C', '🎵 AAC'], ['⚡ 720p D', '🎵 AAC']]); await sleep(800);
  const f = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#test-streams a.stream-gtKed'));
    const visual = rows.slice().sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((a) => a.querySelector('.name-U5NNK').textContent.split(' ').pop());
    const n = document.getElementById('etv-codec-note');
    return { visual, note: n ? n.textContent : null, orders: rows.map((a) => a.style.order), disp: getComputedStyle(rows[0].parentElement).display, uhd: localStorage.getItem('enhancedtv.codecUhd') };
  });
  eq(f.visual.join(''), 'BDAC', 'visual order ' + JSON.stringify(f));
  assert(/Full HD/.test(f.note || ''), 'note ' + f.note);
  await page.evaluate(() => document.getElementById('test-streams').remove());
});
await boot(2021, true);
await s.check('C8', `(${ENGINE}) 4K TV: order unchanged; no Addons entry in the side menu; no "Install addons" button`, async () => {
  await panel([['⚡ 4K A', '🎵 DD+'], ['⚡ FHD B', '🎵 AAC'], ['⚡ 2160p C', '🎵 AAC']]); await sleep(800);
  const f = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#test-streams a.stream-gtKed'));
    const visual = rows.slice().sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((a) => a.querySelector('.name-U5NNK').textContent.split(' ').pop());
    const nav = document.querySelector('[class*="vertical-nav-bar-container-"] a[href="#/addons"]');
    const ib = document.createElement('a'); ib.className = 'install-button-yBclC button-container-zVLH6'; ib.href = '#/addons'; ib.textContent = 'Install addons';
    document.querySelector('#test-streams .body-uc6EM').appendChild(ib);
    return { visual, navShown: !!nav && getComputedStyle(nav).display !== 'none', navExists: !!nav, ib: getComputedStyle(ib).display, note: !!document.getElementById('etv-codec-note') };
  });
  eq(f.visual.join(''), 'ABC', 'order unchanged on a 4K TV');
  eq(f.note, false, 'no note');
  eq(f.navExists, true, 'the Addons nav entry exists in the DOM'); eq(f.navShown, false, 'Addons entry hidden');
  eq(f.ib, 'none', 'Install addons hidden');
  await page.evaluate(() => document.getElementById('test-streams').remove());
});
await boot(2023);
await s.check('C5', `(${ENGINE}) LG 2023: DTS plays, nothing hidden, no note`, async () => {
  await panel(MIX); await sleep(800);
  const f = await state();
  assert(f.vis.every(Boolean) && f.note === null, JSON.stringify(f));
});
await boot(0);
await s.check('C6', `(${ENGINE}) not a TV (year unknown): nothing hidden`, async () => {
  await panel(MIX); await sleep(800);
  const f = await state();
  assert(f.vis.every(Boolean) && f.note === null, JSON.stringify(f));
  await page.evaluate(() => document.getElementById('test-streams').remove());
});

} catch (e) { console.log('[FAIL] setup ' + String(e && e.message || e).slice(0, 200)); }
await s.check('P-no-errors', `(${ENGINE}) no page errors`, async () => { eq(col.errors.length, 0, JSON.stringify(col.errors.slice(0, 3))); });
await S.close();
s.finish();
