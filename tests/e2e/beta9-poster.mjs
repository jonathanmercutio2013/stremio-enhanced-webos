// beta.9 (src/ui/styles.ts, src/ui/keys.ts, src/ui/profiles.ts), both engines.
// - No green left: the theme's action colour (play circle, primary buttons, progress) is the gold.
// - Profile picker: the top bar (logo, avatar) is hidden while the picker is on screen.
// - Only the poster you are on has the ring: a poster left "hovered" (sleeping pointer) or "selected" has none in D-pad mode.
// - beta.11: posters as in Stremio Enhanced (OK opens; the menu is for the pointer; Back closes it); bigger X and menu button.
// - beta.11: no full-screen button, no player "more" button, a ring on the slider handle, round player buttons, the source info card.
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

await s.check('P3', `(${ENGINE}) a poster left "hovered" or "selected" has no ring in D-pad mode; the focused one has the gold glow`, async () => {
  const f = await page.evaluate(() => {
    const items = document.querySelectorAll('[class*="meta-item-container-"]');
    items[0].querySelector('a').focus();
    items[3].classList.add('hovered'); items[4].classList.add('selected');
    const bs = (i) => getComputedStyle(items[i].querySelector('[class*="poster-container-"]')).boxShadow;
    const r = { focused: bs(0), hovered: bs(3), selected: bs(4) };
    items[3].classList.remove('hovered'); items[4].classList.remove('selected');
    return r;
  });
  // beta.21: a gold glow (blurred), not a hard ring
  assert(/245, 180, 60/.test(f.focused) && !/ 0px 0px 0px [1-9]/.test(' ' + f.focused), 'focused glow ' + f.focused);
  eq(f.hovered, 'none', 'hovered');
  eq(f.selected, 'none', 'selected');
});

// beta.11: posters work as in Stremio Enhanced: OK opens the title at once, even when held; the ⋮ menu is for the pointer.
// A poster menu opened with the pointer (Stremio's own layer, copied here) closes with Back.
await s.check('P4', `(${ENGINE}) OK on a poster opens the title even when held (no hold menu, no hint); bigger X and menu button`, async () => {
  await page.evaluate(() => {
    const real = document.querySelectorAll('[class*="meta-item-container-"]')[1];
    const c = real.cloneNode(true); c.id = 'test-menu-item';
    c.querySelector('[class*="poster-container-"]').insertAdjacentHTML('afterbegin', '<div class="dismiss-icon-layer-BWztF"><svg class="dismiss-icon-db3fv" viewBox="0 0 24 24"></svg><div class="dismiss-icon-backdrop-MkuLQ"></div></div>');
    c.insertAdjacentHTML('beforeend', '<button type="button" tabindex="-1" aria-haspopup="menu" aria-label="T" title="T" class="trigger-AimsT menu-label-container-ChuX8"><svg class="icon-gh1t9" viewBox="0 0 24 24"></svg></button>');
    real.parentElement.insertBefore(c, real.parentElement.firstChild);
    const lab = c.querySelector('.menu-label-container-ChuX8');
    lab.addEventListener('click', () => {
      if (lab.classList.contains('active')) return;
      lab.classList.add('active');
      const layer = document.createElement('div'); layer.id = 'test-layer'; layer.className = 'layer-MnZ5V';
      layer.innerHTML = '<div class="menu-container-EUaqA" role="menu" aria-label="T" style="top:300px;left:300px"><button type="button" tabindex="-1" class="option-container-iHl6R"><div class="label-SN0nf">Detalles</div></button></div>';
      layer.addEventListener('mousedown', (e) => { if (e.target === layer) { lab.classList.remove('active'); layer.remove(); } });
      document.body.appendChild(layer);
    });
  });
  await dpadMode();
  await page.evaluate(() => document.querySelector('#test-menu-item a').focus());
  await sleep(300);
  const f = await page.evaluate(() => {
    const c = document.getElementById('test-menu-item');
    const w = (sel) => Math.round(c.querySelector(sel).getBoundingClientRect().width);
    return { hint: c.hasAttribute('data-etv-hint'), after: getComputedStyle(c.querySelector('.poster-container-qkw48'), '::after').content, menuW: w('.menu-label-container-ChuX8'), xW: w('.dismiss-icon-layer-BWztF'), rem: parseFloat(getComputedStyle(document.documentElement).fontSize) };
  });
  assert(!f.hint && (f.after === 'none' || f.after === 'normal' || f.after === ''), 'no hint ' + JSON.stringify(f));
  assert(f.menuW >= 2.3 * f.rem && f.xW >= 2.5 * f.rem, 'button sizes ' + JSON.stringify(f));
  await page.keyboard.down('Enter');
  await page.waitForFunction(() => /#\/detail\//.test(location.hash), null, { timeout: 15000 });
  await sleep(1600); await page.keyboard.up('Enter');
  eq(await page.evaluate(() => document.querySelectorAll('.layer-MnZ5V').length), 0, 'no menu');
  await page.evaluate(() => history.back()); await sleep(1500);
});

await s.check('P5', `(${ENGINE}) a poster menu opened with the pointer closes with Back`, async () => {
  const there = await page.evaluate(() => !!document.querySelector('#test-menu-item .menu-label-container-ChuX8'));
  assert(there, 'test poster gone after back');
  await page.evaluate(() => document.querySelector('#test-menu-item .menu-label-container-ChuX8').click());
  await sleep(200);
  eq(await page.evaluate(() => document.querySelectorAll('.layer-MnZ5V').length), 1, 'menu open');
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'GoBack', keyCode: 461, bubbles: true })));
  await sleep(400);
  eq(await page.evaluate(() => document.querySelectorAll('.layer-MnZ5V').length), 0, 'Back closed it');
});

// beta.11: no full-screen button; the player's "more" button and its menu are hidden; sliders show a ring on the handle.
await s.check('P6', `(${ENGINE}) no full-screen button; player "more" button hidden; a focused slider has no box and a gold-filled handle`, async () => {
  const f = await page.evaluate(() => {
    const fsBtn = Array.from(document.querySelectorAll('.horizontal-nav-bar-container-Y_zvK .buttons-container-Oc5z1 > .button-container-xT9_L:not(.menu-button-container-DtW4v)'));
    const fsShown = fsBtn.filter((b) => getComputedStyle(b).display !== 'none').length;
    const host = document.createElement('div'); host.id = 'test-player';
    host.innerHTML = '<div class="control-bar-container-xsWA7"><div class="seek-bar-container-JGGTa"><div class="slider-container-nJz5F" tabindex="0" style="width:600px;height:30px"><div class="layer-aC5Vt"><div class="track-gItfW"></div><div class="thumb-PiTF5" style="--thumb-size:16px"></div></div></div></div><div class="control-bar-buttons-container-SWhkU"><div class="control-bar-buttons-menu-container-M6L0_"><div class="control-bar-button-FQUsj" tabindex="-1"><svg class="icon-qy6I6"></svg></div><div class="control-bar-button-FQUsj" tabindex="-1"><svg class="icon-qy6I6"></svg></div></div></div></div><div class="options-menu-container-qlzLt">x</div>';
    document.body.appendChild(host);
    const btns = host.querySelectorAll('.control-bar-button-FQUsj');
    const sl = host.querySelector('.slider-container-nJz5F'); sl.focus(); const focused = document.activeElement === sl;
    return { focused, fsBtns: fsBtn.length, fsShown, moreShown: getComputedStyle(btns[1]).display, otherShown: getComputedStyle(btns[0]).display, menuShown: getComputedStyle(host.querySelector('.options-menu-container-qlzLt')).display };
  });
  await sleep(300);
  Object.assign(f, await page.evaluate(() => { const host = document.getElementById('test-player'); const sl = host.querySelector('.slider-container-nJz5F'); return { outline: getComputedStyle(sl).outlineStyle, thumb: getComputedStyle(host.querySelector('.thumb-PiTF5')).boxShadow, thumbBg: getComputedStyle(host.querySelector('.thumb-PiTF5')).backgroundColor, slBg: getComputedStyle(sl).backgroundColor }; }));
  await page.evaluate(() => document.querySelector('#test-player .control-bar-button-FQUsj').focus());
  await sleep(300);
  Object.assign(f, await page.evaluate(() => { const b = document.querySelector('#test-player .control-bar-button-FQUsj'); const r = { btnBg: getComputedStyle(b).backgroundColor, btnRadius: getComputedStyle(b).borderRadius }; document.getElementById('test-player').remove(); return r; }));
  eq(f.fsShown, 0, 'full-screen button shown');
  eq(f.moreShown, 'none', 'more button'); assert(f.otherShown !== 'none', 'other player buttons stay');
  eq(f.menuShown, 'none', 'options menu');
  eq(f.outline, 'none', 'slider box');
  // beta.21: the handle is filled gold with a glow; the bar itself is not filled
  assert(f.thumbBg === GOLD && /245, 180, 60/.test(f.thumb) && !/ 0px 0px 0px [1-9]/.test(' ' + f.thumb) && f.slBg === 'rgba(0, 0, 0, 0)', 'handle fill ' + JSON.stringify(f) + ' focused=' + f.focused);
  eq(f.btnBg, GOLD, 'focused player button'); assert(f.btnRadius === '50%', 'round ' + f.btnRadius);
});

// beta.11: the source list: bigger text, and a card that explains the focused source's tags.
await s.check('P7', `(${ENGINE}) source list: bigger text; focusing a source shows the card explaining FHD, AVC, AAC 2.0, size, Mbps, library, languages`, async () => {
  await page.evaluate(() => {
    const p = document.createElement('div'); p.id = 'test-streams'; p.className = 'streams-SXFDX panel-Jlsyf';
    p.style.cssText = 'position:fixed;right:20px;top:90px;bottom:20px;z-index:20;background:#222';
    const row = (n, d) => `<a tabindex="0" title="AIOStreams" class="label-container-XOyzm stream-gtKed button-container-zVLH6" href="#/player/test"><div class="info-IdvHz"><div class="heading-JyqnU"><div class="name-U5NNK">${n}</div></div><div class="description-sgfNX" style="white-space:pre-line">${d}</div></div></a>`;
    p.innerHTML = '<div class="body-uc6EM"><div class="groups-Bse8u"><div class="group-rAk1r">' + row('⚡ FHD\n◆⬖◇◇◇', '📼 AVC 🎥 HDR10\n🎵 AAC 🎧 2.0\n💾 3.06 GB · 2.9 ᴹᵇᵖˢ 🕒 464d\n🔧 [RD] Library\n🔊 🇪🇸 · 🇬🇧 [💬 🇪🇸]') + row('4K', '🎵 DTS 5.1\n💾 20 GB') + '</div></div></div>';
    document.body.appendChild(p);
  });
  await dpadMode();
  await page.evaluate(() => document.querySelector('#test-streams a').focus());
  await sleep(300);
  const f = await page.evaluate(() => {
    const a = document.querySelector('#test-streams a');
    const card = document.getElementById('etv-stream-info');
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return { rem, nameFs: parseFloat(getComputedStyle(a.querySelector('.name-U5NNK')).fontSize), descFs: parseFloat(getComputedStyle(a.querySelector('.description-sgfNX')).fontSize), panelW: Math.round(document.getElementById('test-streams').getBoundingClientRect().width), shown: card ? getComputedStyle(card).display : 'none', tags: card ? Array.from(card.querySelectorAll('.etv-si-tag')).map((t) => t.textContent) : [], text: card ? card.innerText : '', cardRight: card ? Math.round(card.getBoundingClientRect().right) : 0, panelLeft: Math.round(document.getElementById('test-streams').getBoundingClientRect().left) };
  });
  assert(f.nameFs >= 1.4 * f.rem && f.descFs >= 1.15 * f.rem, 'font sizes ' + JSON.stringify(f));
  assert(f.panelW >= 38 * f.rem, 'panel width ' + f.panelW);
  eq(f.shown, 'block', 'card');
  for (const t of ['FHD', 'AVC', 'HDR10', 'AAC', '2.0', '3.06 GB', '2.9 Mbps', '464d', '⚡', '[RD] Library', '★', '🔊', '💬']) assert(f.tags.indexOf(t) >= 0, 'tag ' + t + ' in ' + f.tags.join(','));
  assert(f.cardRight <= f.panelLeft, 'card beside the list');
  assert(/Mbps/.test(f.text) && /(Real-Debrid)/.test(f.text), 'text ' + f.text.slice(0, 200));
  await page.evaluate(() => { const t = document.querySelector('[class*="toast"],[class*="warning-container"]'); if (t) t.style.display = 'none'; });
  await sleep(3000);
  await shot(page, `beta11-streams-${ENGINE}`);
  await page.evaluate(() => document.querySelectorAll('#test-streams a')[1].focus()); await sleep(300);
  const g = await page.evaluate(() => { const c = document.getElementById('etv-stream-info'); return { tags: Array.from(c.querySelectorAll('.etv-si-tag')).map((t) => t.textContent), warn: c.querySelectorAll('.etv-si-warn').length }; });
  assert(g.tags.indexOf('4K') >= 0 && g.tags.indexOf('DTS') >= 0 && g.warn >= 1, 'second source ' + JSON.stringify(g));
  await page.evaluate(() => document.querySelector('[class*="meta-item-container-"] a').focus());
  await sleep(200);
  eq(await page.evaluate(() => getComputedStyle(document.getElementById('etv-stream-info')).display), 'none', 'card hides when leaving the list');
  await page.evaluate(() => document.getElementById('test-streams').remove());
});

await s.check('P-no-errors', `(${ENGINE}) no page errors or CSP violations`, async () => {
  assert(col.errors.length === 0, JSON.stringify(col.errors.slice(0, 2)));
  assert(col.csp.length === 0, JSON.stringify(col.csp.slice(0, 2)));
});
await S.close();
s.finish();
