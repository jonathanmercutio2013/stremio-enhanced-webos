// beta.23 (src/ui/update.ts, src/core/updater.ts), both engines. The upstream release check is stubbed to 9.9.9.
// - The startup notice says it is the desktop version, that the TV app updates through Homebrew Channel, and offers
//   "Not now" (focused first), "Don't show for this version" and "View on GitHub".
// - "Don't show for this version" (chosen with the D-pad) keeps the version in enhancedtv.updateSkip: the startup notice
//   stays away after a reload, while Settings > About > Check For Updates still shows it.
// - The notice follows the app language (Spanish profile -> Spanish text).
// - The reviewed upstream base is 1.3.1.
import { suite, assert } from '../lib/t.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { guestSession } from '../lib/beta2.mjs';
import { dpadTo } from '../lib/browser.mjs';

const STUB = `(function(){
  var of = window.fetch;
  window.fetch = function(u, o){
    var s = typeof u === 'string' ? u : (u && u.url) || '';
    if (s.indexOf('raw.githubusercontent.com/REVENGE977') >= 0) return Promise.resolve(new Response('9.9.9', { status: 200, headers: { 'content-type': 'text/plain', 'access-control-allow-origin': '*' } }));
    if (s.indexOf('api.github.com/repos/REVENGE977') >= 0) return Promise.resolve(new Response(JSON.stringify({ body: 'Fixture release notes' }), { status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } }));
    return of.apply(window, arguments);
  };
})();`;

const s = suite('beta23-update');
const S = await guestSession({ webos: true, extraInit: STUB });
const { page } = S;
const sleep = (ms) => page.waitForTimeout(ms);
const dlg = () => page.evaluate(() => { const d = document.querySelector('[data-etv-overlay="update-available"]'); return d ? { text: d.textContent, btns: Array.from(d.querySelectorAll('.etv-btn')).map((b) => b.textContent.trim()), focus: ((window.__etv.active() || {}).textContent || '').trim() } : null; });
const waitDlg = async (ms) => { for (let t = 0; t < ms; t += 500) { const d = await dlg(); if (d) return d; await sleep(500); } return null; };
const pressBtn = async (rx) => {
  await page.evaluate((src) => { document.querySelectorAll('[data-t-target]').forEach((e) => e.removeAttribute('data-t-target')); const b = Array.from(document.querySelectorAll('[data-etv-overlay="update-available"] .etv-btn')).find((x) => new RegExp(src).test(x.textContent)); if (b) b.setAttribute('data-t-target', '1'); }, rx.source);
  assert(await dpadTo(page, '[data-t-target]', { max: 10 }), 'button not reachable with arrows: ' + rx);
  await page.keyboard.press('Enter'); await sleep(800);
};
const manualCheck = async () => {
  await page.evaluate(() => { location.hash = '#/settings'; }); await sleep(2500);
  await page.evaluate(() => { const a = Array.from(document.querySelectorAll('a[class*="item-"]')).find((x) => /^(About|Acerca de)$/.test(x.textContent.trim())); a && a.click(); }); await sleep(1200);
  await page.evaluate(() => document.getElementById('checkforupdatesBtn').click());
  return waitDlg(10000);
};

await s.check('U1', `(${ENGINE}) the startup notice explains the desktop release, Homebrew Channel, three choices, "Not now" focused`, async () => {
  await page.evaluate(() => localStorage.removeItem('enhancedtv.updateSkip'));
  await page.reload(); let d = await waitDlg(15000); await sleep(700); d = (await dlg()) || d;
  assert(d, 'no startup notice');
  assert(/desktop/i.test(d.text) && /Homebrew Channel/.test(d.text) && /1\.3\.1/.test(d.text) && !/ares-install/.test(d.text), 'text ' + d.text.slice(0, 300));
  assert(d.btns.length === 3 && /Not now/.test(d.btns[0]) && /Don't show for this version/.test(d.btns[1]) && /View on GitHub/.test(d.btns[2]), 'buttons ' + JSON.stringify(d.btns));
  assert(/Not now/.test(d.focus), 'focus ' + d.focus);
  return 'buttons ' + d.btns.join(' / ');
});

await s.check('U2', `(${ENGINE}) "Don't show for this version" keeps it silent at startup; Check For Updates still shows it`, async () => {
  await pressBtn(/Don't show for this version/);
  assert(!(await dlg()), 'notice still open');
  assert((await page.evaluate(() => localStorage.getItem('enhancedtv.updateSkip'))) === '9.9.9', 'skip not stored');
  await page.reload(); await sleep(11000);
  assert(!(await dlg()), 'startup notice shown again for a silenced version');
  const d = await manualCheck();
  assert(d, 'Check For Updates did not show the notice');
  await pressBtn(/Not now/);
  assert(!(await dlg()), 'Not now did not close it');
});

await s.check('U3', `(${ENGINE}) a Spanish profile gets the notice in Spanish`, async () => {
  await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('profile') || '{}'); p.settings = Object.assign({}, p.settings, { interfaceLanguage: 'spa' }); localStorage.setItem('profile', JSON.stringify(p)); });
  // still on Settings > About from U2: press Check For Updates again (navigating would let the core rewrite the profile)
  await page.evaluate(() => document.getElementById('checkforupdatesBtn').click());
  const d = await waitDlg(10000);
  assert(d, 'no notice');
  assert(/para PC/.test(d.text) && /Homebrew Channel/.test(d.text) && /Ahora no/.test(d.btns[0]) && /No mostrar para esta versión/.test(d.btns[1]), 'text ' + d.text.slice(0, 200) + ' ' + JSON.stringify(d.btns));
  await pressBtn(/Ahora no/);
});

await page.evaluate(() => { localStorage.removeItem('enhancedtv.updateSkip'); });
await S.close();
s.finish();
