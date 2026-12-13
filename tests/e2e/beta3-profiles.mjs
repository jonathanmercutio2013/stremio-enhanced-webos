// B3-6 (SPEC 10.4): AC-PF1..PF4 on the built app, both engines. A synthetic picker / PIN screen is injected OUTSIDE #app with the
// REAL hashed class names read from the built main.css. AC-PF5 (real account on PC) is opt-in and not run here (BLOCKED, see the check).
import { suite, assert, eq, blocked } from '../lib/t.mjs';
import { dpad, ok, back, shot } from '../lib/browser.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { lifecycleSession, pickerClasses, injectPicker, removePicker, tileIndexFocused, injectPin, removePin, workerProbeInit, appCopy, dropAppCopies, openAt } from '../lib/beta3.mjs';
import { launch } from '../lib/browser.mjs';

const s = suite('beta3-profiles');
const sleep = (page, ms) => page.waitForTimeout(ms);
const S = await lifecycleSession({ webos: false });
const { page, col, info } = S;
const cls = pickerClasses(info.appDir);
s.note('PF-classes', 'hashed class names used (from main.css)', JSON.stringify(cls));

/** Polls the focused tile; returns { idx, ms } of the first time focus is inside the picker (ms from the call). */
async function waitFocus(max = 1500) {
  const t0 = Date.now();
  for (;;) {
    const idx = await tileIndexFocused(page);
    if (typeof idx === 'number' || idx === 'logout') return { idx, ms: Date.now() - t0 };
    if (Date.now() - t0 > max) return { idx, ms: Date.now() - t0 };
    await sleep(page, 25);
  }
}
const ring = (pg) => pg.evaluate(() => {
  const a = window.__etv.active(); if (!a || a === document.body) return null;
  const cs = getComputedStyle(a);
  // beta.6/beta.21: a profile tile shows its focus as a circle around the avatar (avatar-wrapper::before), not as an outline
  const aw = a.querySelector('[class*="avatar-wrapper-"]');
  const be = aw ? getComputedStyle(aw, '::before') : null;
  // beta.21: a solid gold disc behind the avatar (::before filled)
  const circle = be && be.backgroundColor === 'rgb(245, 180, 60)' ? 'circle disc ' + be.backgroundColor
    : be && be.borderTopStyle === 'solid' && parseFloat(be.borderTopWidth) >= 3 ? 'circle ' + be.borderTopWidth + ' ' + be.borderTopColor : null;
  return { outline: circle || (cs.outlineStyle + ' ' + cs.outlineWidth), dpad: document.documentElement.classList.contains('etv-dpad') };
});
async function fresh(tiles) {
  await removePicker(page); await removePin(page);
  await page.evaluate(() => { window.__tileClicks = []; const a = window.__etv.active(); if (a && a !== document.body) a.blur(); });
  await sleep(page, 400);
  await injectPicker(page, { cls, tiles });
}

await s.check('AC-PF1a', `(${ENGINE}) picker appears (second tile selected): focus lands on the second tile within 300 ms of the first frame, with the focus ring`, async () => {
  await fresh([{ name: 'a' }, { selected: true }, { name: 'c' }]);
  const r = await waitFocus();
  eq(r.idx, 1, 'focused tile');
  assert(r.ms <= 300, 'focus took ' + r.ms + ' ms');
  await dpad(page, 'ArrowRight', 0);
  await page.keyboard.press('Shift'); // a key switches the app to D-pad mode (class etv-dpad) for the ring check
  await sleep(page, 150);
  const rg = await ring(page);
  assert(rg && /solid [2-9]px|solid \d\dpx|double|^circle/.test(rg.outline) && rg.dpad, 'no ring: ' + JSON.stringify(rg));
  await shot(page, `PF1-${ENGINE}`);
  return `tile 1 in ${r.ms} ms, ring ${rg.outline}`;
});
await s.check('AC-PF1b', `(${ENGINE}) no selected tile, first tile locked: focus goes to the first UNLOCKED tile (index 1)`, async () => {
  await fresh([{ locked: true }, {}, {}]);
  const r = await waitFocus(); eq(r.idx, 1);
});
await s.check('AC-PF1c', `(${ENGINE}) selected tile that is also locked is skipped; all tiles locked falls back to the first tile`, async () => {
  await fresh([{ locked: true }, { selected: true, locked: true }, {}]);
  eq((await waitFocus()).idx, 2, 'selected+locked must be skipped');
  await fresh([{ locked: true }, { locked: true }, { selected: true, locked: true }]);
  eq((await waitFocus()).idx, 0, 'all locked -> first tile');
});
await s.check('AC-PF1d', `(${ENGINE}) arrows move between tiles, Down reaches Log out, OK on a tile fires its click exactly once`, async () => {
  await fresh([{}, { selected: true }, {}]);
  eq((await waitFocus()).idx, 1);
  await dpad(page, 'ArrowRight'); eq(await tileIndexFocused(page), 2, 'right');
  await dpad(page, 'ArrowLeft', 2); eq(await tileIndexFocused(page), 0, 'left x2');
  await dpad(page, 'ArrowRight'); eq(await tileIndexFocused(page), 1);
  await dpad(page, 'ArrowDown'); eq(await tileIndexFocused(page), 'logout', 'down');
  await dpad(page, 'ArrowUp'); assert(typeof (await tileIndexFocused(page)) === 'number', 'up from Log out');
  await page.evaluate(() => { window.__tileClicks.length = 0; });
  await ok(page); await sleep(page, 300);
  const c = await page.evaluate(() => window.__tileClicks.slice());
  eq(c.length, 1, 'clicks on OK: ' + JSON.stringify(c));
});
await s.check('AC-PF1e', `(${ENGINE}) the watcher never moves focus back once the user moved: 3 s later, after a DOM mutation inside the picker, and after focus went to Log out`, async () => {
  await fresh([{}, { selected: true }, {}]);
  eq((await waitFocus()).idx, 1);
  await dpad(page, 'ArrowRight'); eq(await tileIndexFocused(page), 2);
  await sleep(page, 3000); eq(await tileIndexFocused(page), 2, 'moved back after 3 s');
  await page.evaluate(() => { const row = document.querySelector('#test-picker-host div div'); const d = document.createElement('i'); row.appendChild(d); setTimeout(() => d.remove(), 100); });
  await sleep(page, 800); eq(await tileIndexFocused(page), 2, 'moved back after a mutation');
  await dpad(page, 'ArrowDown'); eq(await tileIndexFocused(page), 'logout');
  await sleep(page, 2500); eq(await tileIndexFocused(page), 'logout', 'moved back from Log out');
});
await s.check('AC-PF1f', `(${ENGINE}) edge: a picker that is removed and mounted again (profile lock after a resume) gets focus again; a hidden picker is never focused`, async () => {
  await fresh([{}, { selected: true }, {}]);
  eq((await waitFocus()).idx, 1);
  await removePicker(page); await sleep(page, 1200);
  await injectPicker(page, { cls, tiles: [{}, {}, { selected: true }] });
  const r = await waitFocus(); eq(r.idx, 2, 're-mounted picker was not focused');
  assert(r.ms <= 300, 'took ' + r.ms);
  // hidden from the start: injected with display:none, never focused
  await removePicker(page); await sleep(page, 600);
  await page.evaluate(({ cls }) => { const h = document.createElement('div'); h.id = 'test-picker-host'; h.style.display = 'none'; const c = document.createElement('div'); c.className = cls.container; const t = document.createElement('div'); t.className = cls.tile; t.textContent = 'T0'; c.appendChild(t); h.appendChild(c); document.body.appendChild(h); }, { cls });
  await sleep(page, 2000);
  assert(typeof (await tileIndexFocused(page)) !== 'number', 'a display:none picker received focus');
  // observation: showing it by a style change only (no DOM mutation) is not noticed by the childList observer
  await page.evaluate(() => { document.getElementById('test-picker-host').style.display = ''; });
  const o = await waitFocus(2500);
  s.note('PF1f-style-toggle', 'picker shown by a style change only (no childList mutation)', 'focus ' + o.idx + ' after ' + o.ms + ' ms (Stremio mounts/unmounts the picker, so this does not occur in the real app)');
});
await s.check('AC-PF1g', `(${ENGINE}) edge: an Enhanced dialog is open when the picker appears: focus stays in the dialog; after it closes the picker gets focus`, async () => {
  await removePicker(page); await sleep(page, 300);
  await page.evaluate(() => { window.__dlg = window.StremioEnhancedAPI.showAlert('info', 'Test', 'hello', ['OK', 'Cancel']); });
  await sleep(page, 400);
  await injectPicker(page, { cls, tiles: [{}, { selected: true }, {}] });
  await sleep(page, 1200);
  const during = await tileIndexFocused(page);
  assert(typeof during !== 'number' && during !== 'logout', 'picker stole focus from an open dialog: ' + during);
  await back(page); await sleep(page, 200);
  const r = await waitFocus(2500);
  eq(r.idx, 1, 'picker did not get focus after the dialog closed (' + r.ms + ' ms)');
  return 'focus on the picker ' + r.ms + ' ms after the dialog closed';
});

// ---- AC-PF2: PIN screen ------------------------------------------------------------------------------------------
await s.check('AC-PF2a', `(${ENGINE}) PIN screen like the real PinCodeModal (one text input): the input is focused within 300 ms of appearing; digits type into it, no shortcut fires`, async () => {
  await fresh([{}, { selected: true }, {}]);
  eq((await waitFocus()).idx, 1);
  const h0 = await page.evaluate(() => location.hash);
  await injectPin(page, { cls, inputs: 1 });
  const t0 = Date.now(); let on = null;
  while (Date.now() - t0 < 1200) { on = await page.evaluate(() => { const a = window.__etv.active(); return a && a.id; }); if (on === 'test-pin-0') break; await sleep(page, 25); }
  const ms = Date.now() - t0;
  eq(on, 'test-pin-0', 'PIN input not focused within 1.2 s');
  assert(ms <= 300, 'PIN focus took ' + ms + ' ms');
  for (const d of ['1', '2', '3', '4']) await page.keyboard.press(d);
  await sleep(page, 200);
  eq(await page.evaluate(() => document.getElementById('test-pin-0').value), '1234');
  eq(await page.evaluate(() => location.hash), h0, 'a digit key acted as a shortcut');
  return `focused in ${ms} ms, typed 4 digits`;
});
await s.check('AC-PF2b', `(${ENGINE}) PIN screen with 4 digit inputs (SPEC wording): the first EMPTY input is focused; Stremio's own autoFocus wins when it already did it`, async () => {
  await fresh([{}, { selected: true }, {}]);
  eq((await waitFocus()).idx, 1);
  await injectPin(page, { cls, inputs: 4 });
  await sleep(page, 700);
  eq(await page.evaluate(() => window.__etv.active().id), 'test-pin-0');
  await removePin(page);
  await injectPin(page, { cls, inputs: 4, autoFocusFirst: true });
  await sleep(page, 700);
  eq(await page.evaluate(() => window.__etv.active().id), 'test-pin-0', 'autoFocus case');
  await page.keyboard.type('12'); await sleep(page, 150);
  // the second input is where focus would go next; the picker watcher must not interfere while the user types
  await page.evaluate(() => document.getElementById('test-pin-1').focus());
  await sleep(page, 1500);
  eq(await page.evaluate(() => window.__etv.active().id), 'test-pin-1', 'watcher moved focus while the user was in the PIN screen');
});
await s.check('AC-PF2c', `(${ENGINE}) Back closes the PIN screen and focus returns to the tile that opened it`, async () => {
  await fresh([{}, { selected: true }, {}]);
  eq((await waitFocus()).idx, 1);
  await dpad(page, 'ArrowRight'); eq(await tileIndexFocused(page), 2);
  await page.evaluate(({ cls }) => {
    // tile click opens the PIN screen; Escape closes it (ModalDialog onCloseRequest)
    const tile = document.querySelectorAll('#test-picker-host .' + cls.tile)[2]; // by class: the synthetic picker has the real nesting since beta.6
    tile.addEventListener('click', () => {
      const mc = document.getElementById('test-modals') || (() => { const m = document.createElement('div'); m.id = 'test-modals'; m.className = 'modals-container'; m.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:10'; document.body.appendChild(m); return m; })();
      const m = document.createElement('div'); m.id = 'test-pin'; m.className = cls.code; m.style.cssText = 'position:absolute;left:600px;top:300px;width:700px;height:400px;background:#222';
      const i = document.createElement('input'); i.type = 'text'; i.id = 'test-pin-0'; i.style.cssText = 'font-size:40px'; m.appendChild(i); mc.appendChild(m);
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape') m.remove(); });
    });
  }, { cls });
  await ok(page); await sleep(page, 700);
  eq(await page.evaluate(() => window.__etv.active().id), 'test-pin-0', 'PIN not focused');
  await back(page); await sleep(page, 1000);
  assert(!(await page.evaluate(() => !!document.getElementById('test-pin'))), 'Back did not close the PIN screen');
  eq(await tileIndexFocused(page), 2, 'focus did not return to the opener tile');
});

// ---- AC-PF3 ------------------------------------------------------------------------------------------------------------
await s.check('AC-PF3', `(${ENGINE}) picker removed: focus lands on a visible Board nav item, never on body; the picker can come back and gets focus again`, async () => {
  await page.evaluate(() => { location.hash = '#/'; });
  await fresh([{}, { selected: true }, {}]);
  eq((await waitFocus()).idx, 1);
  await removePicker(page); await removePin(page);
  await sleep(page, 1500);
  const r = await page.evaluate(() => { const a = window.__etv.active(); if (!a || a === document.body) return null; const b = a.getBoundingClientRect(); return { tag: a.tagName, href: a.getAttribute('href'), vis: b.width > 0 && b.height > 0 }; });
  assert(r && r.vis, 'focus after the picker closed: ' + JSON.stringify(r));
  await injectPicker(page, { cls, tiles: [{}, {}, { selected: true }] });
  const again = await waitFocus(); eq(again.idx, 2, 'picker reappearing did not re-focus');
  await removePicker(page);
  return 'settled on ' + r.tag + ' ' + r.href;
});
await s.check('AC-PF2-no-errors', `(${ENGINE}) no page errors or CSP violations`, async () => { assert(col.errors.length === 0, JSON.stringify(col.errors.slice(0, 2))); assert(col.csp.length === 0, JSON.stringify(col.csp.slice(0, 2))); });
await S.close();

// ---- AC-PF4: boot after the old 20.8 s limit ----------------------------------------------------------------------
await s.check('AC-PF4', `(${ENGINE}) boot delayed ~45 s (early worker never answers): the Board gets focus when it appears, after more than 20.8 s, and is never left on body`, async () => {
  const app = await appCopy('pf4');
  const { browser, context } = await launch({ args: ['--allow-file-access-from-files'], initScript: workerProbeInit({ stubFirst: true }) + `try{localStorage.setItem('enhancedtv.uiScale','1');}catch(e){}` });
  try {
    const page = await context.newPage();
    const t0 = Date.now();
    await page.goto(app.url, { waitUntil: 'load' });
    let boardAt = 0, focusAt = 0, focusEl = null;
    while (Date.now() - t0 < 110000) {
      const st = await page.evaluate(() => { const a = window.__etv && window.__etv.active(); return { board: document.querySelectorAll('[class*="meta-item-link"], [class*="nav-tab-button"]').length > 0, body: !a || a === document.body, tag: a && a.tagName, href: a && a.getAttribute && a.getAttribute('href'), gate: !!document.getElementById('etv-gate') }; });
      if (st.board && !boardAt) boardAt = Date.now() - t0;
      if (boardAt && !st.body) { focusAt = Date.now() - t0; focusEl = st.tag + ' ' + st.href; break; }
      await sleep(page, 250);
    }
    assert(boardAt > 20800, 'the Board appeared at ' + boardAt + ' ms (test needs it after 20.8 s)');
    assert(focusAt > 0, 'focus never left body (Board at ' + boardAt + ' ms)');
    assert(focusAt - boardAt <= 3000, `focus came ${focusAt - boardAt} ms after the Board`);
    return `Board at ${(boardAt / 1000).toFixed(1)} s, focus on ${focusEl} at ${(focusAt / 1000).toFixed(1)} s`;
  } finally { await browser.close(); dropAppCopies(); }
});

await s.check('AC-PF5', 'real account on PC (opt-in, SR rules): picker autofocus without a key press', async () => {
  blocked('opt-in only (needs ETV_SECRETS_FILE and a login). Not run in this suite; the same property is measured on the real TV with the configured profile (SR-11, TV-3).');
});
s.finish();
