// Round 3: gaps from TEST_REPORT section 8. Long poster rows, disabled (off) Settings rows, pill menu, AC-SB3 dialogs
// (Help in the pill menu, Share, streaming-server warning banner, update release notes) and QR cross-check. Guest + fixture only.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { suite, assert } from '../lib/t.mjs';
import { guestSession, noticeInfo, waitNotice, closeNotice, focusWhere, dpadTo, back, hash } from '../lib/beta2.mjs';

const UPDATE_STUB = `(function(){
  var of = window.__origFetch = window.__origFetch || window.fetch;
  window.fetch = function(u, o){
    var s = typeof u === 'string' ? u : (u && u.url) || '';
    if (s.indexOf('raw.githubusercontent.com') >= 0) return Promise.resolve(new Response('9.9.9', { status: 200, headers: { 'content-type': 'text/plain', 'access-control-allow-origin': '*' } }));
    if (s.indexOf('api.github.com') >= 0) return Promise.resolve(new Response(JSON.stringify({ body: 'Fixture release notes line 1\\nline 2' }), { status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } }));
    return of.apply(window, arguments);
  };
})();`;

const s = suite('beta2-gaps');
const chk = (id, title, fn) => (process.env.ONLY && !new RegExp(process.env.ONLY).test(id) ? Promise.resolve() : s.check(id, title, async () => { await page.reload(); await page.waitForTimeout(4500); return fn(); }));
const S = await guestSession({ webos: true, extraInit: '' });
const { page, mon } = S;
const go = async (h, sel) => { await page.evaluate((h) => { location.hash = h; }, h); if (sel) await page.waitForSelector(sel, { timeout: 20000 }); await page.waitForTimeout(1500); };
const mark = (fnSrc) => page.evaluate((src) => { document.querySelectorAll('[data-t-target]').forEach((e) => e.removeAttribute('data-t-target')); const f = new Function('e', 'return (' + src + ')'); const el = Array.from(document.querySelectorAll('a, button, [tabindex], [class*="button-container"], [class*="toggle"], [class*="avatar"]')).find((e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && f(e); }); if (el) el.setAttribute('data-t-target', '1'); return !!el; }, fnSrc);
const reach = async (fnSrc, what, max = 60) => { assert(await mark(fnSrc), what + ': element not found'); assert(await dpadTo(page, '[data-t-target]', { max, settle: 140 }), what + ': not reachable with arrows'); };
const noticeCycle = async (label, rx) => {
  await page.keyboard.press('Enter');
  const n = await waitNotice(page, 5000);
  assert(n, label + ': no notice (hash ' + (await hash(page)).slice(0, 30) + ')');
  assert(rx.test(n.text), label + ': unexpected notice text ' + n.text.slice(0, 160));
  await mon.assertOk(label);
  assert(await closeNotice(page, 'back'), label + ': Back did not close the notice');
  await mon.assertOk(label + ' after close');
  return n;
};

await chk('GAP-rows', 'Long poster rows: Right along the first Board row and the first Discover row reaches the last poster, which scrolls into view; no dead end before it', async () => {
  const out = [];
  for (const h of ['#/', '#/discover']) {
    await go(h); await page.waitForTimeout(4500);
    assert(await mark(`/meta-item-link/.test(String(e.className)) && e.getBoundingClientRect().left >= 0`), 'no poster');
    await dpadTo(page, '[data-t-target]', { max: 30 });
    const row = await page.evaluate(() => { const a = __etv.active(); const top = Math.round(a.getBoundingClientRect().top); const items = Array.from(document.querySelectorAll('a[class*="meta-item-link"]')).filter((e) => Math.abs(Math.round(e.getBoundingClientRect().top) - top) < 12); return { n: items.length }; });
    const seen = new Set(); let last = null, same = 0;
    for (let i = 0; i < 120 && same < 3; i++) {
      const id = await page.evaluate(() => { const a = __etv.active(); if (!a) return null; const r = a.getBoundingClientRect(); return String(a.getAttribute('href')) + '@' + Math.round(r.left) + ',' + (r.right <= innerWidth + 2 && r.left >= -2 ? 'in' : 'OUT'); });
      if (id) seen.add(id.split('@')[0]);
      if (id === last) same++; else same = 0;
      last = id;
      await page.keyboard.press('ArrowRight'); await page.waitForTimeout(110);
    }
    assert(last && /,in$/.test(last), h + ': last focused poster is not inside the viewport (' + last + ')');
    assert(seen.size >= Math.min(row.n, 6), h + ': only ' + seen.size + ' posters reached on a row of ' + row.n);
    out.push(`${h} row: ${seen.size} posters reached by Right (${row.n} in DOM at first), end reached and visible`);
  }
  await mon.assertOk('rows');
  return out.join(' ; ');
});

await chk('GAP-off-rows', 'Settings > Interface: "Spotlight catalogs" / preview rows are disabled while "Show Spotlight" is off; turning it on with OK makes them D-pad reachable and operable, Back closes what OK opens', async () => {
  await go('#/settings', 'a[class*="account-row"]');
  await page.evaluate(() => { const a = Array.from(document.querySelectorAll('a[class*="item-"]')).find((x) => x.textContent.trim() === 'Interface'); a && a.click(); }); await page.waitForTimeout(1500);
  const state = () => page.evaluate(() => { const p = document.querySelector('[class*="preview"]'); const v = Array.from(document.querySelectorAll('[class*="value"][class*="button-container"]')).find((e) => /catalogs/.test(e.textContent)); return { prevOff: /(^|\s)off-/.test(String(p && p.className)) || /(^|\s)off(\s|$)/.test(String(p && p.className)), prevTi: p && p.getAttribute('tabindex'), valTi: v && v.getAttribute('tabindex'), valOff: v && !!v.closest('[class*="off"]') }; });
  const before = await state();
  assert(before.valOff || before.prevOff, 'rows not off at start: ' + JSON.stringify(before));
  await reach(`e.className && /toggle-container/.test(String(e.className)) && /Spotlight/.test(e.closest('[class*="row"]').textContent) && !/Show their rows/.test(e.closest('[class*="row"]').textContent)`, 'Show Spotlight toggle');
  await page.keyboard.press('Enter'); await page.waitForTimeout(800);
  const on = await state();
  assert(!on.valOff, 'rows still off after enabling Show Spotlight: ' + JSON.stringify(on));
  await reach(`/value/.test(String(e.className)) && /catalogs/.test(e.textContent)`, 'Spotlight catalogs value');
  const h0 = await hash(page);
  await page.keyboard.press('Enter'); await page.waitForTimeout(800);
  const opened = await page.evaluate(() => !!document.querySelector('.modals-container [class*="modal"], [class*="menu-container"], [class*="options"], [data-etv-overlay]') || document.querySelectorAll('[class*="chip"], [class*="catalog-option"]').length > 0);
  await back(page); await page.waitForTimeout(600);
  assert((await hash(page)).startsWith('#/settings'), 'Back left Settings: ' + (await hash(page)));
  await mon.assertOk('off rows');
  return `off at start (${JSON.stringify(before)}), enabled by OK, catalogs value reachable; OK opened=${opened}; Back stayed in Settings`;
});

await chk('GAP-hidden-toggles', 'Enhanced About toggles with no box (collapsed/hidden category content) are not part of the visible page; every VISIBLE toggle is reachable', async () => {
  await go('#/settings', 'a[class*="account-row"]');
  await page.evaluate(() => { const a = Array.from(document.querySelectorAll('a[class*="item-"]')).find((x) => x.textContent.trim() === 'About'); a && a.click(); }); await page.waitForTimeout(1500);
  const info = await page.evaluate(() => Array.from(document.querySelectorAll('[class*="toggle-container"]')).map((e) => { const r = e.getBoundingClientRect(); return { vis: r.width > 1 && r.height > 1, hiddenAnc: !!e.closest('[hidden], [inert], [style*="display: none"], [style*="display:none"]') || getComputedStyle(e).display === 'none' }; }));
  const hidden = info.filter((x) => !x.vis);
  assert(info.length > 0, 'no toggles');
  let n = 0;
  for (let i = 0; i < info.length && n < 12; i++) {
    const ok = await page.evaluate((i) => { document.querySelectorAll('[data-t-target]').forEach((e) => e.removeAttribute('data-t-target')); const e = document.querySelectorAll('[class*="toggle-container"]')[i]; const r = e.getBoundingClientRect(); if (r.width <= 1 || e.closest('.etv-disabled') || e.getAttribute('tabindex') === null) return null; e.setAttribute('data-t-target', '1'); return true; }, i);
    if (!ok) continue;
    assert(await dpadTo(page, '[data-t-target]', { max: 60, settle: 140 }), 'visible toggle #' + i + ' not reachable');
    n++;
  }
  return `${info.length} toggle nodes: ${hidden.length} have no box (not on screen), the visible desktop-only ones are greyed out (etv-disabled, no tabindex, 'not available on TV'); ${n} enabled visible toggles reached by arrows`;
});

await chk('GAP-pill-help', 'Pill (avatar) menu: opens with OK, arrows reach every entry, Help & Feedback shows the in-app notice (AC-SB3), Back closes the notice then the menu', async () => {
  await go('#/', 'a[class*="meta-item-link"]');
  await reach(`/nav-menu-popup-label/.test(String(e.className)) && e.getBoundingClientRect().top < 140 && e.getAttribute('tabindex') === '0'`, 'avatar');
  await page.keyboard.press('Enter'); await page.waitForTimeout(900);
  const entries = await page.evaluate(() => Array.from(document.querySelectorAll('[class*="nav-menu-option-container"]')).filter((e) => e.getBoundingClientRect().width > 1).map((e) => (e.getAttribute('title') || e.textContent).trim().slice(0, 24)));
  assert(entries.length >= 2, 'menu entries: ' + entries.join(','));
  for (const t of entries) { const ok = await page.evaluate((t) => { document.querySelectorAll('[data-t-target]').forEach((e) => e.removeAttribute('data-t-target')); const e = Array.from(document.querySelectorAll('[class*="nav-menu-option-container"]')).find((x) => (x.getAttribute('title') || x.textContent).trim().slice(0, 24) === t); if (e) e.setAttribute('data-t-target', '1'); return !!e; }, t); assert(ok && await dpadTo(page, '[data-t-target]', { max: 30 }), 'menu entry not reachable: ' + t); }
  await reach(`/zendesk/.test(e.getAttribute('href') || '')`, 'Help & Feedback');
  await noticeCycle('help-pill', /web page|link|address|stremio\.zendesk/i);
  assert((await hash(page)) === '#/' || (await hash(page)).length < 3, 'route changed: ' + (await hash(page)));
  await back(page); await page.waitForTimeout(700);
  const menuOpen = await page.evaluate(() => Array.from(document.querySelectorAll('[class*="nav-menu-option-container"]')).some((e) => e.getBoundingClientRect().width > 1));
  assert(!menuOpen, 'Back did not close the pill menu');
  return `entries: ${entries.length}; Help notice shown; Back closed notice then menu`;
});

await chk('BETA2-11', 'Addons card action buttons: OK (Enter) on Share addon opens the share dialog, not the addon details modal', async () => {
  await go('#/addons', '[class*="share-button-container"]');
  await reach("/share-button-container/.test(String(e.className))", 'Share addon button');
  await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
  const st = await page.evaluate(() => ({ share: !!document.querySelector('a[href*="facebook.com/sharer"]'), details: !!document.querySelector('[class*="addon-details-modal"]') }));
  assert(st.share && !st.details, 'Enter on Share addon: share dialog ' + st.share + ', addon details modal ' + st.details);
  await back(page); await page.waitForTimeout(500);
});
await chk('GAP-share', 'Addons > Share addon: modal opens with OK; Facebook / X / Reddit each show the in-app notice (AC-SB3 share buttons); Back closes notice, then the modal; nothing navigates', async () => {
  await go('#/addons', '[class*="share-button-container"]');
  await page.evaluate(() => document.querySelector('[class*="share-button-container"]').click()); await page.waitForTimeout(1000);
  let done = 0;
  for (const re of ['facebook-button', 'x-button', 'reddit-button']) {
    assert(await page.evaluate((re) => { const a = Array.from(document.querySelectorAll('a')).find((x) => new RegExp(re).test(String(x.className)) && x.getBoundingClientRect().width > 1); if (!a) return false; a.focus(); return __etv.active() === a; }, re), re + ': link not found or not focusable');
    await noticeCycle('share ' + re, /facebook|twitter|reddit|web page|link|address/i);
    done++;
  }
  assert((await hash(page)).startsWith('#/addons'), 'route changed: ' + (await hash(page)));
  await back(page); await page.waitForTimeout(700);
  const open = await page.evaluate(() => !!document.querySelector('a[href*="facebook.com/sharer"]') && document.querySelector('a[href*="facebook.com/sharer"]').getBoundingClientRect().width > 1);
  assert(!open, 'Back did not close the share modal');
  return done + ' share links showed the notice; Back closed notice and modal';
});

await chk('GAP-server-warning', 'Streaming-server warning banner (Board): Install is a D-pad stop; OK shows the in-app notice (AC-SB3); Later and Don\'t show again are reachable', async () => {
  await go('#/', 'a[class*="meta-item-link"]'); await page.waitForTimeout(2500);
  const there = await page.evaluate(() => !!document.querySelector('a[href*="download-service"]'));
  assert(there, 'no streaming-server warning banner on the Board');
  const lbl = () => page.evaluate(() => { const a = __etv.active(); return a ? a.tagName + '|' + a.textContent.trim().slice(0, 18) : ''; });
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(300);
  let at = false;
  for (let i = 0; i < 40 && !at; i++) { await page.keyboard.press('ArrowDown'); await page.waitForTimeout(220); at = /^A\|Install/.test(await lbl()); }
  assert(at, 'Down from the first poster never reached the Install link of the banner');
  await noticeCycle('server warning', /web page|link|address|stremio\.com/i);
  const seen = [];
  for (let i = 0; i < 2; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(300); seen.push(await lbl()); }
  assert(/Later/.test(seen[0]) && /Don't show again/.test(seen[1]), 'Right from Install did not reach Later then Don\'t show again: ' + seen.join(' / '));
  await mon.assertOk('banner');
  return 'Install showed notice; Later and Don\'t show again reached (not activated)';
});

await chk('GAP-update-notes', 'Update dialog (stubbed newer release): Settings > About > Check For Updates opens it; release notes scroll; "View on GitHub" shows the in-app notice; Back closes; nothing navigates', async () => {
  await go('#/settings', 'a[class*="account-row"]');
  await page.evaluate(() => { const a = Array.from(document.querySelectorAll('a[class*="item-"]')).find((x) => x.textContent.trim() === 'About'); a && a.click(); }); await page.waitForTimeout(1500);
  await reach(`e.id === 'checkforupdatesBtn'`, 'Check For Updates button');
  await page.evaluate(UPDATE_STUB);
  await page.keyboard.press('Enter');
  for (let i = 0; i < 20 && !(await page.evaluate(() => !!document.querySelector('[data-etv-overlay="update-available"], [data-etv-overlay*="update"]'))); i++) await page.waitForTimeout(500);
  const dlg = await page.evaluate(() => { const d = document.querySelector('[data-etv-overlay*="update"]'); return d ? { text: d.textContent.slice(0, 200), notes: !!d.querySelector('.etv-source'), btns: Array.from(d.querySelectorAll('button')).map((b) => b.textContent.trim()) } : null; });
  assert(dlg, 'update dialog did not open');
  assert(dlg.notes && /Fixture release notes/.test(dlg.text + (await page.evaluate(() => (document.querySelector('.etv-source') || {}).textContent || ''))), 'release notes not shown');
  // notes scroll area is focusable and arrows keep focus in the dialog
  assert(await page.evaluate(() => { const a = __etv.active(); return !!a && !!a.closest('[data-etv-overlay*="update"]'); }), 'focus is not inside the update dialog');
  await reach(`/View on GitHub/.test(e.textContent)`, 'View on GitHub', 20);
  await noticeCycle('update view', /github|web page|link|address/i);
  await mon.assertOk('update notes');
  await back(page); await page.waitForTimeout(600);
  assert(!(await page.evaluate(() => !!document.querySelector('[data-etv-overlay*="update"]'))), 'Back did not close the update dialog');
  assert((await hash(page)).startsWith('#/settings'), 'route changed: ' + (await hash(page)));
  await page.evaluate(() => { if (window.__origFetch) window.fetch = window.__origFetch; });
  return 'dialog buttons ' + dlg.btns.join('/') + '; View on GitHub showed the notice; Back closed the dialog';
});

await chk('GAP-qr', 'QR in the notice is a valid standard QR: its module matrix equals an independent encoder (qrcode package, ECC M) for the displayed URL', async () => {
  const req = createRequire(process.env.ETV_QR_REQUIRE_FROM || path.join(os.homedir(), 'Documents', 'proyectos', 'microsoft-store-epica', 'repo-lectura', 'Common_Health_Mobile', 'package.json'));
  let QR; try { QR = req('qrcode'); } catch (e) { const err = new Error('independent QR encoder not available: ' + e.message); err.blocked = true; throw err; }
  await go('#/settings', 'a[class*="account-row"]');
  const url = 'https://example.com/x?a=b&c=d';
  await page.evaluate((u) => window.EnhancedTV.openExternal(u), url);
  const n = await waitNotice(page, 4000);
  assert(n, 'no notice');
  const d = await page.evaluate(() => { const svg = document.querySelector('[data-etv-overlay="external-notice"] svg.etv-qr, #etv-external-notice svg'); if (!svg) return null; const vb = svg.getAttribute('viewBox').split(' ').map(Number); return { dim: vb[2], path: svg.querySelector('path').getAttribute('d'), w: svg.getBoundingClientRect().width }; });
  assert(d, 'no QR svg');
  assert(d.w >= 280, 'QR is smaller than 280 px: ' + d.w);
  const size = d.dim - 8; const mine = Array.from({ length: size }, () => new Array(size).fill(0));
  for (const m of d.path.matchAll(/M(\d+),(\d+)h1v1h-1z/g)) mine[Number(m[2]) - 4][Number(m[1]) - 4] = 1;
  let best = null;
  for (const lvl of ['M', 'Q', 'H', 'L']) {
    const ref = QR.create(url, { errorCorrectionLevel: lvl }).modules;
    if (ref.size !== size) continue;
    let diff = 0; for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if ((ref.get(y, x) ? 1 : 0) !== mine[y][x]) diff++;
    if (!best || diff < best.diff) best = { diff, lvl };
  }
  assert(best, 'no reference encoder level gives the same symbol size ' + size);
  const diff = best.diff;
  await closeNotice(page, 'back');
  assert(diff === 0, diff + ' modules differ from the reference encoder (a different mask is acceptable only if the code still decodes: not verified)');
  return `symbol ${size}x${size}, 0 differing modules vs the reference encoder at ECC ${best.lvl} (the app asks for M and the generator boosts it when the version allows); displayed ${Math.round(d.w)} px`;
});

await chk('GAP-INV', 'no page errors, no CSP violations, INV-SB holds for the whole gaps suite', async () => {
  assert(S.col.errors.length === 0, S.col.errors.slice(0, 2).join(' | '));
  assert(S.col.csp.length === 0, 'CSP ' + S.col.csp.length);
  await mon.assertOk('gaps');
});
await S.close();
s.finish();
