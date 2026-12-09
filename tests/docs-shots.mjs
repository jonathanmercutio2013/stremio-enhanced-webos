// README screenshots (docs/screenshots/*.jpg), 1920x1080, Chromium 79 engine, guest mode (public Cinemeta catalog, no account).
// The picker and the PIN screen use generic profile names and plain colour avatars. Nothing personal is shown.
// Run: cd tests && ENGINE=79 node docs-shots.mjs
import fs from 'node:fs';
import path from 'node:path';
import { lifecycleSession } from './lib/beta3.mjs';
import { ROOT } from './lib/paths.mjs';

const OUT = path.join(ROOT, 'docs', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const S = await lifecycleSession({ webos: false });
const { page } = S;
const sleep = (ms) => page.waitForTimeout(ms);
const snap = async (n) => { await sleep(500); await page.screenshot({ path: path.join(OUT, n + '.jpg'), type: 'jpeg', quality: 82 }); console.log('shot', n); };
// The "streaming server is not available" banner is a desktop notice: not part of the look.
const noToasts = () => page.evaluate(() => {
  if (!document.getElementById('docs-shots-css')) {
    const st = document.createElement('style'); st.id = 'docs-shots-css';
    st.textContent = '[class*="toast"],[class*="streaming-server-warning"],[class*="warning-container"]{display:none !important}';
    document.head.appendChild(st);
  }
});
await noToasts();
await page.keyboard.press('Shift'); await sleep(300);

// Picker + PIN: copies of Stremio's markup with the built class names (as in tests/e2e/beta7-look.mjs).
await page.evaluate(() => {
  const app = document.getElementById('app'); app.style.display = 'none';
  const host = document.createElement('div'); host.id = 'docs-picker'; host.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;background:#0c0c10';
  const prof = (name, color, pin, sel) => `<div class="profile-CVQEQ${sel ? ' selected-AkQbf' : ''}"><div class="avatar-wrapper-RF9tz"><div class="avatar-o1eb2" style="background:${color}"></div>${pin ? '<div class="lock-badge-gDtdf"><svg class="lock-icon-FU_3h" viewBox="0 0 24 24"><path fill="currentColor" d="M6 10V8a6 6 0 1 1 12 0v2h1v12H5V10zm2 0h8V8a4 4 0 1 0-8 0z"/></svg></div>' : ''}</div><div class="content-aNTYg"><div class="header-RQ7al">${name}</div></div></div>`;
  host.innerHTML = `<div class="user-profiles-container-llpXq"><div class="content-xzzw_"><div class="title-container-xsU5x">Switch profile</div><div class="profiles-wrapper-yBQ2K">${prof('Adults', '#e8578f', true, true)}${prof('Kids', '#7fcfae', false, false)}</div><div class="actions-ljJQ5"></div></div></div>`;
  document.body.appendChild(host);
});
await sleep(1500);
await snap('01-profiles');
await page.evaluate(() => {
  const mc = document.createElement('div'); mc.id = 'docs-modals'; mc.className = 'modals-container'; mc.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:10';
  mc.innerHTML = '<div class="modal-container-OuxEF" style="position:absolute;left:0;top:0;right:0;bottom:0"><div class="modal-dialog-container-DZMKq"><div class="modal-dialog-background-vZpB_"></div><div class="close-button-container-cmxAp"></div><div class="modal-dialog-content-Xgv7Z"><div class="body-container-H80dD"><div class="code-modal-j_wR5"><div class="avatar-QL9Dk"></div><div class="name-TrMxT">Adults</div><div class="title-U9YEP">Enter PIN</div><div class="wrapper-ewWSD"><div class="pin-code-cHc1y"><div class="field-UwpOs active-L7A57"></div><div class="field-UwpOs"></div><div class="field-UwpOs"></div><div class="field-UwpOs"></div><input class="input-HMpas" type="text" inputmode="numeric"></div></div></div></div></div></div></div>';
  document.body.appendChild(mc);
  const inp = mc.querySelector('input'); const fields = mc.querySelectorAll('.field-UwpOs');
  inp.addEventListener('input', () => { const v = inp.value.replace(/\D/g, '').slice(0, 4); inp.value = v; fields.forEach((f, i) => { f.textContent = v[i] ? '•' : ''; }); });
  inp.focus();
});
await sleep(1500);
await page.keyboard.press('Enter'); await sleep(200); await page.keyboard.press('ArrowDown'); await sleep(300);
await snap('02-pin');
await page.evaluate(() => { for (const id of ['docs-picker', 'docs-modals']) document.getElementById(id).remove(); document.getElementById('app').style.display = ''; });
await sleep(800);

// Board: side menu, poster, search bar focus.
await page.evaluate(() => document.querySelector('[class*="nav-tab-button-container-"]').focus());
await snap('03-home-menu');
await page.evaluate(() => document.querySelectorAll('[class*="meta-item-container-"] a')[2].focus());
await snap('04-home-poster');
await page.evaluate(() => document.querySelector('.search-bar-container-asfq1 [class*="search-input-"]').focus());
await snap('05-search');
// Details page of the focused poster.
await page.evaluate(() => document.querySelectorAll('[class*="meta-item-container-"] a')[2].focus());
await page.keyboard.press('Enter');
await page.waitForFunction(() => /#\/detail\//.test(location.hash), null, { timeout: 20000 }).catch(() => {});
await sleep(4000);
await noToasts();
await snap('06-details');
// Settings with a focused control.
await page.evaluate(() => { location.hash = '#/settings'; });
await sleep(3000);
await noToasts();
await page.keyboard.press('Shift');
await page.evaluate(() => { const c = Array.from(document.querySelectorAll('[class*="settings-content"] [tabindex], [class*="settings-content"] a[href], [class*="settings-content"] button')).find((e) => e.offsetWidth > 0); if (c) c.focus(); });
await snap('07-settings');
await S.close();
process.exit(0);
