// beta.7/beta.8 look (TV_CSS in src/ui/styles.ts, src/ui/profiles.ts, src/ui/pinpad.ts), both engines.
// - Picker: only "Who's watching?" (data-etv-title shown in place of Stremio's title), the profiles and the remote hint.
// - PIN dialog: a rounded card with "Enter PIN", the profile name, four dots and the pad; no avatar, no close button, no outline ring.
// - Side menu, posters and search bar: gold focus (the profile ring's colour) instead of an outline.
// The picker and the PIN dialog are copies of the real UserProfiles / Profile / ModalDialog / PinCodeModal / PinCode markup with the
// hashed class names of the built main.css (guarded by tools/check-build.mjs); the Board is the real one.
import { suite, assert, eq } from '../lib/t.mjs';
import { dpad, shot } from '../lib/browser.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { lifecycleSession } from '../lib/beta3.mjs';

const s = suite('beta7-look');
const sleep = (page, ms) => page.waitForTimeout(ms);
const S = await lifecycleSession({ webos: false });
const { page, col } = S;
const GOLD = 'rgb(245, 180, 60)';
const dpadMode = async () => { await page.keyboard.press('Shift'); await sleep(page, 150); };

const PICKER = (title) => {
  const prof = (name, pin, master, sel) => `<div class="profile-CVQEQ${sel ? ' selected-AkQbf' : ''}"><div class="avatar-wrapper-RF9tz"><div class="avatar-o1eb2" style="background:#e8578f"></div>${pin ? '<div class="lock-badge-gDtdf"></div>' : ''}</div><div class="content-aNTYg"><div class="header-RQ7al">${name}</div>${master ? '<div class="label-xRSMw">Admin</div>' : ''}</div></div>`;
  return `<div class="user-profiles-container-llpXq"><div class="content-xzzw_"><div class="title-container-xsU5x">${title}</div><div class="profiles-wrapper-yBQ2K">${prof('P1', true, true, true)}${prof('P2', false, false, false)}</div><div class="actions-ljJQ5"><div class="button-qHKRT" tabindex="0"><div class="label-INhnc">Log out</div></div></div></div></div>`;
};
const PIN = `<div class="modal-container-OuxEF" style="position:absolute;left:0;top:0;right:0;bottom:0"><div class="modal-dialog-container-DZMKq"><div class="modal-dialog-background-vZpB_"></div><div class="close-button-container-cmxAp" tabindex="0"></div><div class="modal-dialog-content-Xgv7Z"><div class="body-container-H80dD"><div class="code-modal-j_wR5"><div class="avatar-QL9Dk"></div><div class="name-TrMxT">P1</div><div class="title-U9YEP">Enter PIN</div><div class="wrapper-ewWSD"><div class="pin-code-cHc1y"><div class="field-UwpOs active-L7A57"></div><div class="field-UwpOs"></div><div class="field-UwpOs"></div><div class="field-UwpOs"></div><input class="input-HMpas" type="text" inputmode="numeric" autofocus></div></div></div></div></div></div></div>`;

async function showPicker() {
  await page.evaluate((html) => {
    const app = document.getElementById('app'); if (app) app.style.display = 'none';
    const host = document.createElement('div'); host.id = 'test-picker-host'; host.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;background:#0c0c10';
    host.innerHTML = html; document.body.appendChild(host);
  }, PICKER('Switch profile'));
  for (let k = 0; k < 30; k++) { if (await page.evaluate(() => !!document.querySelector('#test-picker-host [data-etv-title]'))) break; await sleep(page, 50); }
}
async function hidePicker() {
  await page.evaluate(() => { for (const id of ['test-picker-host', 'test-modals']) { const e = document.getElementById(id); if (e) e.remove(); } const app = document.getElementById('app'); if (app) app.style.display = ''; });
  await sleep(page, 300);
}

await s.check('N1', `(${ENGINE}) picker: only the question, the profiles and the hint; Stremio's title text, Log out and the ADMIN label are not shown`, async () => {
  await showPicker();
  const f = await page.evaluate(() => {
    const t = document.querySelector('#test-picker-host .title-container-xsU5x');
    const vis = (sel) => { const e = document.querySelector('#test-picker-host ' + sel); return !!e && e.offsetWidth > 0 && e.offsetHeight > 0 && getComputedStyle(e).visibility !== 'hidden'; };
    return { attr: t.getAttribute('data-etv-title'), before: getComputedStyle(t, '::before').content, fontSize: parseFloat(getComputedStyle(t).fontSize),
      actions: vis('.actions-ljJQ5'), admin: vis('.label-xRSMw'), hint: vis('.etv-picker-hint'), tiles: document.querySelectorAll('#test-picker-host .profile-CVQEQ').length };
  });
  assert(f.attr === "Who's watching?" || f.attr === '¿Quién está viendo?', 'title attribute ' + f.attr);
  eq(f.before, JSON.stringify(f.attr), '::before shows the question');
  eq(f.fontSize, 0, "Stremio's own title text is hidden");
  eq([f.actions, f.admin, f.hint, f.tiles], [false, false, true, 2]);
  await dpadMode();
  await shot(page, `beta7-picker-${ENGINE}`);
  return f.attr;
});

await s.check('N2', `(${ENGINE}) PIN dialog: rounded card, "Enter PIN" then the profile name, four dot fields, the pad last; no avatar, no close button, no scrollbar`, async () => {
  await page.evaluate((html) => {
    const mc = document.createElement('div'); mc.id = 'test-modals'; mc.className = 'modals-container'; mc.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:10';
    mc.innerHTML = html; document.body.appendChild(mc);
    const inp = mc.querySelector('input'); const fields = mc.querySelectorAll('.field-UwpOs');
    inp.addEventListener('input', () => { const v = inp.value.replace(/\D/g, '').slice(0, 4); inp.value = v; fields.forEach((x, i) => { x.textContent = v[i] ? '•' : ''; }); });
    inp.focus();
  }, PIN);
  for (let k = 0; k < 30; k++) { if (await page.evaluate(() => !!document.querySelector('[data-etv-pin]') && !!document.querySelector('#test-modals .etv-pinpad'))) break; await sleep(page, 50); }
  await sleep(page, 800); // Stremio's own transitions on the dialog settle
  const f = await page.evaluate(() => {
    const d = document.querySelector('#test-modals .modal-dialog-container-DZMKq'); const cs = getComputedStyle(d);
    const top = (sel) => { const e = document.querySelector('#test-modals ' + sel); return e ? Math.round(e.getBoundingClientRect().top) : null; };
    const field = getComputedStyle(document.querySelector('#test-modals .field-UwpOs'));
    const content = document.querySelector('#test-modals .modal-dialog-content-Xgv7Z');
    return { marked: d.hasAttribute('data-etv-pin'), radius: parseFloat(cs.borderTopLeftRadius), rs: cs.borderTopLeftRadius + ' pad ' + cs.paddingTop, rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
      avatar: getComputedStyle(document.querySelector('#test-modals .avatar-QL9Dk')).display, close: getComputedStyle(document.querySelector('#test-modals .close-button-container-cmxAp')).display,
      order: [top('.title-U9YEP'), top('.name-TrMxT'), top('.pin-code-cHc1y'), top('.etv-pinpad')], fieldW: parseFloat(field.width), fieldR: field.borderTopLeftRadius,
      scroll: content.scrollHeight - content.clientHeight };
  });
  eq(f.marked, true, 'dialog marked data-etv-pin');
  assert(f.radius >= 1.2 * f.rem, 'card radius ' + f.rs + ' rem ' + f.rem);
  eq([f.avatar, f.close], ['none', 'none']);
  assert(f.order.every((v, i) => i === 0 || v > f.order[i - 1]), 'order title < name < dots < pad: ' + f.order);
  assert(f.fieldW <= 1.5 * f.rem && f.fieldR === '50%', 'fields are dots: ' + f.fieldW + ' ' + f.fieldR);
  assert(f.scroll <= 1, 'dialog content scrolls by ' + f.scroll + ' px (a scrollbar line)');
  return `order ${f.order.join('<')}`;
});

await s.check('N3', `(${ENGINE}) PIN pad: the focused key is filled gold with dark text and has no outline ring; a typed digit fills its dot`, async () => {
  await dpadMode();
  const k1 = await page.evaluate(() => { const a = window.__etv.active(); return a && a.getAttribute('data-key'); });
  eq(k1, '1', 'focus on key 1');
  await page.keyboard.press('Enter'); await sleep(page, 200);
  await dpad(page, 'ArrowRight');
  const f = await page.evaluate(() => {
    const a = window.__etv.active(); const cs = getComputedStyle(a);
    const dots = Array.from(document.querySelectorAll('#test-modals .field-UwpOs')).map((x) => getComputedStyle(x).backgroundColor);
    return { key: a.getAttribute('data-key'), bg: cs.backgroundColor, color: cs.color, outline: cs.outlineStyle, shadow: cs.boxShadow, dots };
  });
  eq(f.key, '2');
  eq(f.bg, GOLD);
  eq(f.color, 'rgb(26, 20, 8)');
  eq(f.outline, 'none');
  eq(f.dots[0], GOLD, 'first dot filled');
  assert(f.dots[1] !== GOLD, 'second dot empty');
  await shot(page, `beta7-pin-${ENGINE}`);
  await hidePicker();
});

await s.check('N4', `(${ENGINE}) side menu: the focused entry has no outline; its icon sits in a gold circle and its label is gold`, async () => {
  await dpadMode();
  await page.evaluate(() => document.querySelector('[class*="nav-tab-button-container-"]').focus());
  await sleep(page, 300);
  const f = await page.evaluate(() => {
    const a = document.activeElement; const cs = getComputedStyle(a);
    const icon = getComputedStyle(a.querySelector('.icon-TzPrK')); const label = a.querySelector('.label-BCz2f');
    return { nav: /nav-tab-button-container-/.test(a.className), outline: cs.outlineStyle, iconBg: icon.backgroundColor, iconColor: icon.color, iconShadow: icon.boxShadow,
      label: label ? [getComputedStyle(label).opacity, getComputedStyle(label).color] : null };
  });
  eq(f.nav, true);
  eq(f.outline, 'none');
  eq(f.iconBg, GOLD);
  eq(f.iconColor, 'rgb(26, 20, 8)');
  assert(f.iconShadow.indexOf(GOLD) >= 0, 'icon circle ' + f.iconShadow);
  eq(f.label, ['1', GOLD]);
  await shot(page, `beta7-menu-${ENGINE}`);
});

await s.check('N5', `(${ENGINE}) posters: the focused item has no outline around poster + title; the poster gets the gold glow`, async () => {
  await page.evaluate(() => document.querySelectorAll('[class*="meta-item-container-"] a')[1].focus());
  await sleep(page, 300);
  const f = await page.evaluate(() => {
    const a = document.activeElement; const p = a.closest('[class*="meta-item-container-"]').querySelector('.poster-container-qkw48');
    const other = document.querySelectorAll('[class*="meta-item-container-"] .poster-container-qkw48')[3];
    return { outline: getComputedStyle(a).outlineStyle, shadow: getComputedStyle(a).boxShadow, ring: getComputedStyle(p).boxShadow, otherRing: getComputedStyle(other).boxShadow };
  });
  eq(f.outline, 'none');
  eq(f.shadow, 'none');
  // beta.21: a gold glow, not a hard ring
  assert(/245, 180, 60/.test(f.ring) && !/ 0px 0px 0px [1-9]/.test(' ' + f.ring), 'poster glow ' + f.ring);
  assert(f.otherRing.indexOf(GOLD) < 0, 'unfocused poster has a ring: ' + f.otherRing);
  await shot(page, `beta7-poster-${ENGINE}`);
});

await s.check('N6', `(${ENGINE}) search bar: on focus a solid gold fill, no border, no outline`, async () => {
  await page.evaluate(() => document.querySelector('.search-bar-container-asfq1 [class*="search-input-"]').focus());
  await sleep(page, 300);
  const f = await page.evaluate(() => {
    const bar = document.querySelector('.search-bar-container-asfq1'); const a = document.activeElement;
    return { inside: bar.contains(a), outline: getComputedStyle(a).outlineStyle, shadow: getComputedStyle(bar).boxShadow, bg: getComputedStyle(bar).backgroundImage, bgc: getComputedStyle(bar).backgroundColor };
  });
  eq(f.inside, true);
  eq(f.outline, 'none');
  // beta.21: filled solid gold, no border line
  assert(!/inset/.test(f.shadow) && f.shadow.indexOf(GOLD + ' 0px 0px 0px') < 0, 'no border ' + f.shadow);
  eq(f.bgc, GOLD, 'gold fill');
  await shot(page, `beta7-search-${ENGINE}`);
});

await s.check('N7', `(${ENGINE}) every focus indicator is gold: the global D-pad fill on a details-page button is gold, never the old teal`, async () => {
  await page.evaluate(() => document.querySelectorAll('[class*="meta-item-container-"] a')[1].focus());
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /#\/detail\//.test(location.hash), null, { timeout: 20000 });
  await sleep(page, 2500);
  await dpadMode();
  const f = await page.evaluate(() => {
    const b = Array.from(document.querySelectorAll('a[href],[tabindex="0"],button')).find((e) => e.offsetWidth > 0 && !e.closest('[class*="meta-item-container-"]') && !e.closest('[class*="nav-tab-button"]') && !e.closest('[class*="search-bar"]'));
    b.focus();
    const cs = getComputedStyle(b);
    const teal = Array.from(document.styleSheets).some((ss) => { try { return Array.from(ss.cssRules).some((r) => /2ec4b6|46, 196, 182/i.test(r.cssText)); } catch (e) { return false; } });
    return { outline: cs.outlineStyle, bg: cs.backgroundColor, teal };
  });
  // beta.21: filled gold, no outline
  assert(f.outline === 'none' && f.bg === GOLD, 'fill ' + JSON.stringify(f));
  eq(f.teal, false, 'a stylesheet still has the old teal');
  const tog = await page.evaluate(() => { const d = document.createElement('div'); d.className = 'toggle-container-lZfHP checked'; d.innerHTML = '<div class="toggle-toOWM"></div>'; document.body.appendChild(d); const c = getComputedStyle(d.firstChild).backgroundColor; d.remove(); return c; });
  eq(tog, GOLD, 'a switched-on toggle is gold');
  await shot(page, `beta8-details-${ENGINE}`);
  await page.evaluate(() => history.back()); await sleep(page, 1500);
});

await s.check('N-no-errors', `(${ENGINE}) no page errors or CSP violations`, async () => {
  assert(col.errors.length === 0, JSON.stringify(col.errors.slice(0, 2)));
  assert(col.csp.length === 0, JSON.stringify(col.csp.slice(0, 2)));
});
await S.close();
s.finish();
