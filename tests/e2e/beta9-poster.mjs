// beta.9 (src/ui/styles.ts, src/ui/keys.ts, src/ui/profiles.ts), both engines.
// - No green left: the theme's action colour (play circle, primary buttons, progress) is the gold.
// - Profile picker: the top bar (logo, avatar) is hidden while the picker is on screen.
// - Only the poster you are on has the ring: a poster left "hovered" (sleeping pointer) or "selected" has none in D-pad mode.
// - Posters with a menu: short OK opens the title, holding OK opens the poster's menu with focus on its first option; Back closes it.
//   The X and the menu button are bigger. A focused poster with a menu shows the "Hold OK" hint.
import { suite, assert, eq } from '../lib/t.mjs';
import { shot } from '../lib/browser.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { lifecycleSession } from '../lib/beta3.mjs';

const s = suite('beta9-poster');
const sleep = (ms) => page.waitForTimeout(ms);
const S = await lifecycleSession({ webos: false });
const { page, col } = S;
const GOLD = 'rgb(245, 180, 60)';
const dpadMode = async () => { await page.keyboard.press('Shift'); await sleep(150); };
await dpadMode();

await s.check('P1', `(${ENGINE}) no green: the action colour is gold, the text caret is gold`, async () => {
  const f = await page.evaluate(() => {
    const v = getComputedStyle(document.body).getPropertyValue('--action-background-color').trim();
    const i = document.createElement('input'); document.body.appendChild(i); const caret = getComputedStyle(i).caretColor; i.remove();
    return { v, caret };
  });
  assert(/^#f5b43c$/i.test(f.v) || f.v === 'rgb(245, 180, 60)', 'action colour ' + f.v);
  eq(f.caret, GOLD, 'caret');
});

await s.check('P2', `(${ENGINE}) picker on screen: the top bar (logo, avatar) is hidden; it comes back after`, async () => {
  const vis = () => page.evaluate(() => { const b = document.querySelector('[class*="horizontal-nav-bar-container-"]'); return b ? getComputedStyle(b).visibility : 'none'; });
  eq(await vis(), 'visible', 'bar before');
  await page.evaluate(() => {
    const host = document.createElement('div'); host.id = 'test-picker-host'; host.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;background:#0c0c10;z-index:5';
    host.innerHTML = '<div class="user-profiles-container-llpXq"><div class="content-xzzw_"><div class="title-container-xsU5x">Switch profile</div><div class="profiles-wrapper-yBQ2K"><div class="profile-CVQEQ"><div class="avatar-wrapper-RF9tz"><div class="avatar-o1eb2"></div></div><div class="content-aNTYg"><div class="header-RQ7al">P1</div></div></div></div></div></div>';
    document.body.appendChild(host);
  });
  await sleep(600);
  eq(await vis(), 'hidden', 'bar with the picker');
  await page.evaluate(() => document.getElementById('test-picker-host').remove());
  await sleep(600);
  eq(await vis(), 'visible', 'bar after');
});

await s.check('P3', `(${ENGINE}) a poster left "hovered" or "selected" has no ring in D-pad mode; the focused one has the gold ring`, async () => {
  const f = await page.evaluate(() => {
    const items = document.querySelectorAll('[class*="meta-item-container-"]');
    items[0].querySelector('a').focus();
    items[3].classList.add('hovered'); items[4].classList.add('selected');
    const bs = (i) => getComputedStyle(items[i].querySelector('[class*="poster-container-"]')).boxShadow;
    const r = { focused: bs(0), hovered: bs(3), selected: bs(4) };
    items[3].classList.remove('hovered'); items[4].classList.remove('selected');
    return r;
  });
  assert(f.focused.indexOf(GOLD) >= 0, 'focused ' + f.focused);
  eq(f.hovered, 'none', 'hovered');
  eq(f.selected, 'none', 'selected');
});

// Poster with a menu. In guest mode no real poster has a menu (Continue Watching and the Library menu need an account), so this is
// a copy of MetaItem's markup with the built class names: the menu button opens on click (adds .active and its options, as
// Stremio's Popup does) and closes on Escape. The link is a real anchor to a details page.
await s.check('P4', `(${ENGINE}) poster with a menu: holding OK opens it with focus on the first option, Down moves in it, Back closes it; bigger buttons and the "Hold OK" hint`, async () => {
  await page.evaluate(() => {
    const row = document.querySelector('[class*="meta-item-container-"]').parentElement;
    const href = document.querySelector('[class*="meta-item-container-"] a').getAttribute('href');
    const real = document.querySelectorAll('[class*="meta-item-container-"]')[1];
    const c = real.cloneNode(true); c.id = 'test-menu-item';
    c.querySelector('a').setAttribute('href', href);
    const pc = c.querySelector('[class*="poster-container-"]');
    pc.insertAdjacentHTML('afterbegin', '<div class="dismiss-icon-layer-BWztF"><svg class="dismiss-icon-db3fv" viewBox="0 0 24 24"><path fill="currentColor" d="M5 6.4 6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12z"/></svg><div class="dismiss-icon-backdrop-MkuLQ"></div></div>');
    const tb = c.querySelector('[class*="title-bar-container-"]'); if (tb) tb.classList.add('has-menu-hOl6r');
    c.insertAdjacentHTML('beforeend', '<div tabindex="-1" class="label-container-XOyzm menu-label-container-ChuX8"><svg class="icon-gh1t9" viewBox="0 0 24 24"><circle cx="12" cy="5" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="19" r="2" fill="currentColor"/></svg></div>');
    row.insertBefore(c, row.firstChild);
    const lab = c.querySelector('.menu-label-container-ChuX8');
    const close = () => { lab.classList.remove('active'); const m = lab.querySelector('.menu-container-B6cqK'); if (m) m.remove(); };
    lab.addEventListener('click', () => {
      if (lab.classList.contains('active')) { close(); return; }
      lab.classList.add('active');
      const m = document.createElement('div'); m.className = 'menu-container-B6cqK menu-direction-bottom-left-Dvtqk';
      m.innerHTML = ['Play', 'Details', 'Dismiss'].map((t) => `<div tabindex="0" class="option-container-mO9yW button-container-zVLH6"><div class="label-AR_l8">${t}</div></div>`).join('');
      lab.appendChild(m);
    });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && lab.classList.contains('active')) close(); }, true);
  });
  await dpadMode();
  await page.evaluate(() => document.querySelector('#test-menu-item a').focus());
  await sleep(300);
  const f = await page.evaluate(() => {
    const c = document.getElementById('test-menu-item');
    const w = (sel) => Math.round(c.querySelector(sel).getBoundingClientRect().width);
    return { attr: c.getAttribute('data-etv-hint'), after: getComputedStyle(c.querySelector('.poster-container-qkw48'), '::after').content, menuW: w('.menu-label-container-ChuX8'), xW: w('.dismiss-icon-layer-BWztF'), rem: parseFloat(getComputedStyle(document.documentElement).fontSize) };
  });
  assert(f.attr && f.after.indexOf(f.attr) >= 0, 'hint ' + JSON.stringify(f));
  assert(f.menuW >= 2.3 * f.rem && f.xW >= 2.5 * f.rem, 'button sizes ' + JSON.stringify(f));
  await page.evaluate(() => { const t = document.querySelector('[class*="toast"],[class*="warning-container"]'); if (t) t.style.display = 'none'; });
  await shot(page, `beta9-focus-${ENGINE}`);
  await page.keyboard.down('Enter'); await sleep(900); await page.keyboard.up('Enter');
  await sleep(500);
  const st = () => page.evaluate(() => { const a = document.activeElement; const lab = document.querySelector('#test-menu-item .menu-label-container-ChuX8'); return { open: lab.classList.contains('active'), opt: a && a.closest('.option-container-mO9yW') ? a.textContent.trim() : '', hash: location.hash }; });
  const m = await st();
  assert(m.open && m.opt === 'Play' && !/detail/.test(m.hash), 'after hold ' + JSON.stringify(m));
  await shot(page, `beta9-menu-${ENGINE}`);
  await page.keyboard.press('ArrowDown'); await sleep(250);
  const m2 = await st();
  eq(m2.opt, 'Details', 'Down in the menu');
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'GoBack', keyCode: 461, bubbles: true })));
  await sleep(600);
  const m3 = await st();
  eq(m3.open, false, 'Back closes the menu');
});

await s.check('P5', `(${ENGINE}) poster with a menu: a short OK opens the title`, async () => {
  await page.evaluate(() => document.querySelector('#test-menu-item a').focus());
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /#\/detail\//.test(location.hash), null, { timeout: 15000 });
  await page.evaluate(() => history.back()); await sleep(1200);
});

await s.check('P-no-errors', `(${ENGINE}) no page errors or CSP violations`, async () => {
  assert(col.errors.length === 0, JSON.stringify(col.errors.slice(0, 2)));
  assert(col.csp.length === 0, JSON.stringify(col.csp.slice(0, 2)));
});
await S.close();
s.finish();
