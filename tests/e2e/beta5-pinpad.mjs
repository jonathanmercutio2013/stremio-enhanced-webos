// beta.5: on-screen PIN pad (src/ui/pinpad.ts), both engines. A synthetic PinCode (PinCode.tsx markup: wrapper > pin-code > 4 fields
// + ONE text input) is injected with the REAL hashed class names read from the built main.js, and its input behaves like the
// React component: onChange keeps digits only (max 4) and the controlled value is written back.
import fs from 'node:fs';
import path from 'node:path';
import { suite, assert, eq } from '../lib/t.mjs';
import { dpad, ok, back, shot } from '../lib/browser.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { lifecycleSession, pickerClasses, injectPicker, removePicker, removePin } from '../lib/beta3.mjs';

const s = suite('beta5-pinpad');
const sleep = (page, ms) => page.waitForTimeout(ms);
const S = await lifecycleSession({ webos: false });
const { page, col, info } = S;
const cls = pickerClasses(info.appDir);
const mainJs = fs.readFileSync(path.join(info.appDir, 'stremio-web-6.1.3', 'scripts', 'main.js'), 'utf8');
const m = /wrapper:"(wrapper-[\w-]+)","pin-code":"(pin-code-[\w-]+)",field:"(field-[\w-]+)",active:"(active-[\w-]+)",small:"(small-[\w-]+)",input:"(input-[\w-]+)"/.exec(mainJs);
if (!m) throw new Error('PinCode class map not found in main.js');
const pc = { wrapper: m[1], pin: m[2], field: m[3], active: m[4], small: m[5], input: m[6] };
s.note('PP-classes', 'PinCode class names used (from main.js)', JSON.stringify(pc));

/** Injects PinCode components. where 'modal': one PinCode inside a code-modal (profile PIN screen, autoFocus like the real modal).
 *  where 'settings': `count` small PinCodes in a plain page section (Settings → profile security). */
const injectPinCode = (pg, { where = 'modal', count = 1, small = false, autoFocus = false }) => pg.evaluate(({ cls, pc, where, count, small, autoFocus }) => {
  window.__pinChanges = window.__pinChanges || [];
  const make = (idx) => {
    const wrapper = document.createElement('div'); wrapper.className = pc.wrapper; wrapper.id = 'test-pc-' + idx;
    const box = document.createElement('div'); box.className = pc.pin;
    const fields = [];
    for (let i = 0; i < 4; i++) { const f = document.createElement('div'); f.className = pc.field + (small ? ' ' + pc.small : ''); box.appendChild(f); fields.push(f); }
    const inp = document.createElement('input'); inp.className = pc.input; inp.type = 'text'; inp.inputMode = 'numeric'; inp.pattern = '[0-9]*'; inp.id = 'test-pc-input-' + idx;
    let state = '';
    // React-like controlled input: onChange keeps digits (max 4), then the value is written back from state.
    inp.addEventListener('input', () => {
      state = inp.value.replace(/\D/g, '').slice(0, 4);
      window.__pinChanges.push(idx + ':' + state);
      inp.value = state;
      fields.forEach((f, i) => { f.textContent = state[i] ? '•' : ''; });
    });
    box.appendChild(inp); wrapper.appendChild(box);
    return { wrapper, inp };
  };
  if (where === 'modal') {
    let mc = document.getElementById('test-modals');
    if (!mc) { mc = document.createElement('div'); mc.id = 'test-modals'; mc.className = 'modals-container'; mc.style.cssText = 'position:fixed;inset:0;z-index:10;'; document.body.appendChild(mc); }
    const modal = document.createElement('div'); modal.id = 'test-pin'; modal.className = cls.code;
    modal.style.cssText = 'position:absolute;left:560px;top:120px;width:800px;padding:30px;background:#222;color:#fff;display:flex;flex-direction:column;align-items:center';
    const title = document.createElement('div'); title.textContent = 'Enter PIN'; modal.appendChild(title);
    const { wrapper, inp } = make(0); modal.appendChild(wrapper);
    modal.addEventListener('keydown', (e) => { if (e.key === 'Escape') modal.remove(); });
    mc.appendChild(modal);
    if (autoFocus) inp.focus();
  } else {
    const host = document.createElement('div'); host.id = 'test-settings-host';
    host.style.cssText = 'position:fixed;inset:0;z-index:5;background:#101010;color:#fff;display:flex;flex-direction:column;align-items:center;padding-top:40px';
    for (let i = 0; i < count; i++) { const label = document.createElement('div'); label.textContent = i ? 'Confirm PIN' : 'PIN'; host.appendChild(label); host.appendChild(make(i).wrapper); }
    document.body.appendChild(host);
    const app = document.getElementById('app'); if (app) app.style.display = 'none';
  }
}, { cls, pc, where, count, small, autoFocus });

const removeSettings = (pg) => pg.evaluate(() => { const h = document.getElementById('test-settings-host'); if (h) h.remove(); const app = document.getElementById('app'); if (app) app.style.display = ''; });
const activeKey = (pg) => pg.evaluate(() => { const a = window.__etv.active(); return a && a.getAttribute ? (a.getAttribute('data-key') || (a.id ? '#' + a.id : a.tagName)) : null; });
const val = (pg, i = 0) => pg.evaluate((i) => document.getElementById('test-pc-input-' + i).value, i);

async function waitKey(max = 1200) {
  const t0 = Date.now(); let k = null;
  while (Date.now() - t0 < max) { k = await activeKey(page); if (k === '1') break; await sleep(page, 25); }
  return { k, ms: Date.now() - t0 };
}

// ---- PP1: the PIN screen gets a pad and no keyboard ---------------------------------------------------------------
await s.check('PP1', `(${ENGINE}) PIN screen (real PinCode markup): a 12-key pad appears inside the PIN screen, focus lands on key 1 within 300 ms, the field is readonly with inputmode=none and out of D-pad navigation`, async () => {
  await removePicker(page); await removePin(page);
  await injectPicker(page, { cls, tiles: [{}, { selected: true, locked: true }, {}] });
  await sleep(page, 700);
  await injectPinCode(page, { where: 'modal', autoFocus: true });
  const { k, ms } = await waitKey();
  eq(k, '1', 'focus not on pad key 1');
  assert(ms <= 300, 'pad focus took ' + ms + ' ms');
  const st = await page.evaluate(() => {
    const modal = document.getElementById('test-pin'); const pad = modal.querySelector('.etv-pinpad'); const inp = document.getElementById('test-pc-input-0');
    return { inModal: !!pad, keys: pad ? Array.from(pad.querySelectorAll('button')).map((b) => b.getAttribute('data-key')) : [],
      readOnly: inp.readOnly, inputmode: inp.getAttribute('inputmode'), skip: inp.hasAttribute('data-etv-skip'), tabIndex: inp.tabIndex,
      cols: pad ? getComputedStyle(pad).gridTemplateColumns.split(' ').length : 0,
      spacer: pad ? Array.from(pad.children).map((c) => c.tagName + (c.hasAttribute('tabindex') ? '+tab' : ''))[9] : null };
  });
  eq(st.inModal, true, 'pad not inside the PIN screen');
  // beta.7: bottom row [empty, 0, delete]; the empty cell is a plain div that never takes focus
  eq(st.keys, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'back']);
  eq(st.spacer, 'DIV', 'bottom-left cell is not a non-focusable spacer');
  eq([st.readOnly, st.inputmode, st.skip, st.tabIndex], [true, 'none', true, -1]);
  eq(st.cols, 3, 'pad is not a 3-column grid');
  await shot(page, 'beta5-pinpad-' + ENGINE);
  return `focused in ${ms} ms`;
});

// ---- PP2: D-pad + OK types, max 4 digits, Delete --------------------------------------------------------
await s.check('PP2', `(${ENGINE}) D-pad and OK on the pad type digits through the field's own onChange (max 4); Delete removes one at a time down to empty; no shortcut fires`, async () => {
  const h0 = await page.evaluate(() => location.hash);
  await page.evaluate(() => { window.__pinChanges = []; });
  await ok(page); eq(await val(page), '1');
  await dpad(page, 'ArrowRight'); eq(await activeKey(page), '2');
  await ok(page); eq(await val(page), '12');
  await dpad(page, 'ArrowDown'); eq(await activeKey(page), '5');
  await ok(page); await dpad(page, 'ArrowDown'); eq(await activeKey(page), '8');
  await ok(page); eq(await val(page), '1258');
  await dpad(page, 'ArrowDown'); eq(await activeKey(page), '0');
  await ok(page); eq(await val(page), '1258', 'a 5th digit was accepted');
  await dpad(page, 'ArrowRight'); eq(await activeKey(page), 'back');
  await ok(page); eq(await val(page), '125');
  await ok(page); await ok(page); await ok(page); eq(await val(page), '');
  await ok(page); eq(await val(page), '', 'delete on an empty field');
  const changes = await page.evaluate(() => window.__pinChanges);
  eq(changes.slice(0, 8), ['0:1', '0:12', '0:125', '0:1258', '0:125', '0:12', '0:1', '0:']);
  eq(await page.evaluate(() => location.hash), h0, 'a pad key acted as a shortcut');
});

// ---- PP3: remote number keys, Backspace, refocus ------------------------------------------------------------------
await s.check('PP3', `(${ENGINE}) the remote's number keys and Backspace work while the pad has focus; focus that lands on the field (Stremio's refocus after a wrong PIN, a pointer click) goes back to key 1`, async () => {
  const h0 = await page.evaluate(() => location.hash);
  for (const d of ['4', '0', '7']) await page.keyboard.press(d);
  await sleep(page, 100);
  eq(await val(page), '407');
  await page.keyboard.press('Backspace'); await sleep(page, 100);
  eq(await val(page), '40');
  await page.evaluate(() => document.getElementById('test-pc-input-0').focus());
  await sleep(page, 100);
  eq(await activeKey(page), '1', 'focus stayed on the field');
  eq(await page.evaluate(() => location.hash), h0, 'a number key acted as a shortcut');
});

// ---- PP4: Back still closes the PIN screen ------------------------------------------------------------------------
await s.check('PP4', `(${ENGINE}) Back with focus on the pad closes the PIN screen (as before); the pad goes with it and focus returns to the picker`, async () => {
  await back(page); await sleep(page, 900);
  const st = await page.evaluate(() => ({ modal: !!document.getElementById('test-pin'), pads: document.querySelectorAll('.etv-pinpad').length, inPicker: !!(document.getElementById('test-picker-host') && document.getElementById('test-picker-host').contains(window.__etv.active())) }));
  eq(st, { modal: false, pads: 0, inPicker: true });
  await removePicker(page); await removePin(page);
});

// ---- PP5: Settings with PIN + confirm (small) ---------------------------------------------------------------------
await s.check('PP5', `(${ENGINE}) Settings-style form with PIN and Confirm PIN (small PinCodes): two small pads; after the 4th digit of the first, focus moves to the second pad; a removed PinCode loses its pad`, async () => {
  await injectPinCode(page, { where: 'settings', count: 2, small: true });
  await sleep(page, 300);
  const st = await page.evaluate(() => Array.from(document.querySelectorAll('.etv-pinpad')).map((p) => p.classList.contains('etv-pinpad-small')));
  eq(st, [true, true]);
  await shot(page, 'beta5-pinpad-settings-' + ENGINE);
  await page.evaluate(() => document.querySelector('.etv-pinpad button[data-key="1"]').focus());
  for (const d of ['2', '4', '6', '8']) await page.keyboard.press(d);
  await sleep(page, 150);
  eq(await val(page, 0), '2468');
  const onSecond = await page.evaluate(() => { const pads = document.querySelectorAll('.etv-pinpad'); return pads[1].contains(window.__etv.active()) && window.__etv.active().getAttribute('data-key'); });
  eq(onSecond, '1', 'focus did not move to the confirm pad');
  for (const d of ['2', '4', '6', '8']) await page.keyboard.press(d);
  await sleep(page, 150);
  eq(await val(page, 1), '2468');
  await page.evaluate(() => document.getElementById('test-pc-0').remove());
  await sleep(page, 200);
  eq(await page.evaluate(() => document.querySelectorAll('.etv-pinpad').length), 1, 'orphan pad left behind');
  await removeSettings(page);
});

// ---- PP6: a PIN screen without PinCode markup still works as in beta.3 ---------------------------------------------
await s.check('PP6', `(${ENGINE}) a PIN screen without Stremio's PinCode markup gets no pad and keeps the beta.3 behaviour (its input is focused)`, async () => {
  await injectPicker(page, { cls, tiles: [{}, { selected: true }, {}] });
  await sleep(page, 600);
  await page.evaluate(({ cls }) => {
    const mc = document.createElement('div'); mc.id = 'test-modals'; mc.className = 'modals-container'; mc.style.cssText = 'position:fixed;inset:0;z-index:10;'; document.body.appendChild(mc);
    const mm = document.createElement('div'); mm.id = 'test-pin'; mm.className = cls.code; mm.style.cssText = 'position:absolute;left:600px;top:300px;width:700px;height:300px;background:#222';
    const i = document.createElement('input'); i.type = 'text'; i.id = 'plain-pin'; mm.appendChild(i); mc.appendChild(mm);
  }, { cls });
  await sleep(page, 700);
  eq(await page.evaluate(() => [window.__etv.active().id, document.querySelectorAll('.etv-pinpad').length, document.getElementById('plain-pin').readOnly]), ['plain-pin', 0, false]);
  await removePin(page); await removePicker(page);
});

await s.check('PP-no-errors', `(${ENGINE}) no page errors or CSP violations`, async () => { assert(col.errors.length === 0, JSON.stringify(col.errors.slice(0, 2))); assert(col.csp.length === 0, JSON.stringify(col.csp.slice(0, 2))); });

await S.close();
s.finish();
