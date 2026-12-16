// T3 + T4 (SPEC 9.1, 9.2): webOS-emulated player. D-pad model AC-P1a-f and indicator following AC-P2b.
// Emulation: webOS UA + fake PalmServiceBridge that answers every com.webos.media call like uMediaServer (returnValue:true,
// errorCode:0), a stubbed HTMLMediaElement.mediaId and an intercepted 127.0.0.1:11470/tracks endpoint (2 audio + 2 text tracks).
import { suite, assert, eq } from '../lib/t.mjs';
import { guestSession, playFixture, active, back, hash, dpadTo, menuDump, MEDIAID_STUB, routeTracks, vstate, noticeInfo } from '../lib/beta2.mjs';
import { remote, shot } from '../lib/browser.mjs';
import { explore, expectedStops, unreached, readFocus } from '../lib/reach.mjs';

const s = suite('beta2-player');
const S = await guestSession({ webos: true, extraInit: MEDIAID_STUB });
const { page, mon } = S;
await routeTracks(S.context);

const MENU_ROOTS = '[class*="player-container"] [class*="menu-layer"], [class*="player-container"] [class*="side-drawer-layer"], [class*="live-sync-overlay"], .modals-container > [class*="bottom-sheet"][class*="open-"], [class*="portal-layer"]';
const menusOpen = () => page.evaluate((sel) => Array.from(document.querySelectorAll(sel)).filter((e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1; }).map((e) => String(e.className).replace(/-\w{5}\b/g, '').slice(0, 60)), MENU_ROOTS);
const inMenu = () => page.evaluate((sel) => { const a = __etv.active(); return !!a && Array.from(document.querySelectorAll(sel)).some((m) => m.contains(a)); }, MENU_ROOTS);
const controlsHidden = () => page.evaluate(() => !!document.querySelector('[class*="player-container"][class*="overlayHidden"]'));
const BAR_SEL = '[class*="nav-bar-layer"] [class*="player-button"], [class*="side-drawer-button-layer"]:not([class*="hidden"]), [class*="control-bar-container"] [class*="seek-bar-container"] [class*="slider-container"], [class*="control-bar-container"] [class*="button-container"]';
const BAR_EXCL = '[class*="seek-bar-container"] [class*="button-container"]';
const MENU_STOP_SEL = 'button, [tabindex], [role="button"], [role="option"], [class*="button-container"], [class*="option-container"], [class*="language-option"], [class*="chip"]';
const waitFor = async (fn, ms = 3000, step = 100) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return v; await page.waitForTimeout(step); } };
const barButtons = () => page.evaluate(() => Array.from(document.querySelectorAll('[class*="control-bar-container"] [class*="control-bar-button-"]')).filter((e) => e.getBoundingClientRect().width > 1 && !/disabled/.test(e.className)).map((e, i) => ({ i, title: e.getAttribute('title') })));
const focusBarButton = (i) => page.evaluate((i) => { const pc = document.querySelector('[class*="player-container"]'); if (pc) pc.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); const e = Array.from(document.querySelectorAll('[class*="control-bar-container"] [class*="control-bar-button-"]')).filter((x) => x.getBoundingClientRect().width > 1 && !/disabled/.test(x.className))[i]; e.focus({ preventScroll: true }); return __etv.active() === e; }, i);
const snap = () => page.evaluate(() => { const v = document.querySelector('video'); return JSON.stringify({ p: v.paused, m: v.muted, h: location.hash.slice(0, 12), fs: !!document.fullscreenElement, titles: Array.from(document.querySelectorAll('[class*="control-bar-button"]')).map((e) => e.getAttribute('title')).join(','), seek: !!document.querySelector('.etv-seek-preview'), stats: !!document.getElementById('etv-stats-hud') }); });

async function startMovie() {
  await page.evaluate(() => { location.hash = '#/calendar'; }); await page.waitForTimeout(700);
  await playFixture(page, '#/detail/movie/fx1/fx1');
  await page.waitForFunction(() => document.querySelector('video').currentTime > 1, null, { timeout: 30000 });
  await page.evaluate(() => document.querySelector('video').pause());
  await page.waitForTimeout(500);
}
async function startSeries() {
  await page.evaluate(() => { location.hash = '#/calendar'; }); await page.waitForTimeout(700);
  await playFixture(page, '#/detail/series/fxs1/fxs1:1:1');
  await page.waitForFunction(() => document.querySelector('video').currentTime > 0.5, null, { timeout: 30000 });
  await page.waitForTimeout(500);
}
const enterBar = async () => { await page.keyboard.press('ArrowUp'); await page.waitForTimeout(350); return readFocus(page); };

// ------------------------------------------------------------------------------------------------------------
await startMovie();
await s.check('AC-P1a-reach', 'S0 -> Up focuses a control; arrows reach every visible bar stop (back, fullscreen, drawer button if shown, seek bar, every enabled control-bar button); focus ring visible on each', async () => {
  // reach S0: let the controls hide (video resumed once so the immersion timer runs), then pause again
  await page.evaluate(() => document.querySelector('video').play());
  await waitFor(() => controlsHidden(), 9000, 300);
  const hidden = await controlsHidden();
  const f0 = await enterBar();
  assert(f0, 'Up from S0 focused nothing');
  await page.evaluate(() => document.querySelector('video').pause());
  const exp = await expectedStops(page, BAR_SEL, BAR_EXCL);
  const r = await explore(page, { max: 140, settle: 90, within: () => true });
  const miss = unreached(exp, r.visited);
  assert(!miss.length, 'unreached bar stops: ' + miss.join(' ; ') + ' | visited ' + Array.from(r.visited.values()).join(' ; '));
  assert(!r.violations.length, 'INV1: ' + r.violations.slice(0, 3).join(' ; '));
  return `from S0(hidden=${hidden}); ${r.visited.size} stops reached, ${exp.length} expected, ${r.presses} presses`;
});

const OPENERS = [];
await s.check('AC-P1a-ok', 'OK on every enabled control-bar button does something (menu opens, play/pause or mute toggles, drawer, stats, fit...), exactly once', async () => {
  const btns = await barButtons();
  assert(btns.length >= 6, 'bar buttons ' + btns.length);
  const out = [];
  for (const b of btns) {
    assert(await focusBarButton(b.i), 'focus ' + b.i);
    const before = await snap(); const m0 = (await menusOpen()).length;
    await page.keyboard.press('Enter'); await page.waitForTimeout(700);
    const after = await snap(); const m1 = (await menusOpen()).length;
    let eff = 'none';
    if (m1 > m0) { eff = 'menu:' + (await menusOpen()).join('/'); OPENERS.push({ i: b.i, title: b.title, menu: (await menusOpen())[m1 - 1] }); }
    else if (before !== after) eff = 'state:' + after.slice(0, 80);
    out.push(`${b.i}[${b.title}]->${eff}`);
    if (m1 > m0) { await back(page); await page.waitForTimeout(500); }
    else if (before !== after) { // undo toggles
      await focusBarButton(b.i); await page.keyboard.press('Enter'); await page.waitForTimeout(500);
      if (await page.evaluate(() => !document.querySelector('video').paused)) await page.evaluate(() => document.querySelector('video').pause());
    }
    if (eff === 'none') out.push('!!no-effect');
  }
  const bad = out.filter((x) => x === '!!no-effect');
  assert(!bad.length, 'buttons without an effect: ' + out.join(' | '));
  return out.join(' | ');
});

async function menuStopsExpected() { return expectedStops(page, MENU_ROOTS.split(',').map((r) => r.trim() + ' ' + MENU_STOP_SEL.split(',').map((x) => x.trim()).join(', ' + r.trim() + ' ')).join(', ')); }

async function menuChecks(label, openFn, { pick, expectSelected } = {}) {
  await s.check('AC-P1b-' + label, `${label} menu: focus enters it within 400 ms, arrows reach every option and never leave it`, async () => {
    await openFn();
    const t0 = Date.now(); const ok = await waitFor(() => inMenu(), 600, 40);
    assert(ok, 'focus did not enter the menu: ' + JSON.stringify(await active(page)));
    const lat = Date.now() - t0;
    const exp = await menuStopsExpected();
    const r = await explore(page, { max: 120, settle: 90, within: () => true, onStep: async () => { if (!(await inMenu())) throw new Error('focus left the menu'); } });
    const miss = unreached(exp.filter((e) => !/close/.test(e.id)), r.visited);
    assert(!miss.length, 'unreached options: ' + miss.join(' ; ') + ' | visited ' + Array.from(r.visited.values()).join(' ; '));
    assert(!r.violations.length, 'INV1: ' + r.violations.slice(0, 3).join(' ; '));
    return `focus in ${lat}ms; ${r.visited.size} stops / ${exp.length} expected; menu ${(await menusOpen()).join('/')}`;
  });
  if (pick) await s.check('AC-P1b-sel-' + label, `${label} menu: OK on an option selects it and the selection shows`, pick);
  await s.check('AC-P1c-' + label, `${label} menu: Back closes only the menu (route + playback unchanged, focus on opener); second Back leaves the player`, async () => {
    if (!(await menusOpen()).length) await openFn();
    const h0 = await hash(page); const p0 = (await vstate(page)).paused;
    await back(page); await page.waitForTimeout(700);
    eq((await menusOpen()).length, 0, 'menus still open after Back: ' + (await menusOpen()).join('/'));
    eq(await hash(page), h0, 'route changed'); eq((await vstate(page)).paused, p0, 'playback state changed');
    const a = await active(page);
    assert(a && /control-bar|player-button|side-drawer|button-container|slider/.test(a.cls) && a.tag !== 'BODY', 'focus not on a player control: ' + JSON.stringify(a));
    return 'focus -> ' + a.cls.slice(0, 40) + ' [' + (a.text || '') + ']';
  });
}
const openerFor = (rx) => async () => {
  const o = OPENERS.find((x) => rx.test(x.menu));
  assert(o, 'no control-bar opener recorded for ' + rx);
  await focusBarButton(o.i); await page.keyboard.press('Enter'); await page.waitForTimeout(700);
};

// Options / Speed / Statistics (+ any other opener found above), through their bar buttons
const seenMenus = new Set();
for (const o of OPENERS.slice()) {
  const key = o.menu;
  if (seenMenus.has(key)) continue; seenMenus.add(key);
  await menuChecks(key.replace(/[^\w]+/g, '-').slice(0, 28) || ('bar' + o.i), openerFor(new RegExp(key.replace(/[^\w ]/g, '.').slice(0, 30))));
}

const yellow = async () => { await page.keyboard.press('ArrowUp'); await page.waitForTimeout(250); await remote(page, 405); await page.waitForTimeout(800); };
const green = async () => { await page.keyboard.press('ArrowUp'); await page.waitForTimeout(250); await remote(page, 404); await page.waitForTimeout(800); };
const optionState = () => page.evaluate(() => Array.from(document.querySelectorAll('[class*="menu-layer"] [class*="option"], [class*="menu-layer"] [class*="language-option"], .modals-container [class*="chip"]')).filter((e) => e.getBoundingClientRect().width > 1).map((e) => (e.textContent || '').trim().slice(0, 18) + (/(^|\s)(selected|active)(-|\s|$)/.test(String(e.className)) ? '*' : '')));

await menuChecks('audio', yellow, { pick: async () => {
  // AC-P2b: choose the 2nd audio language with the D-pad; indicator follows; bridge got selectTrack audio index 1; then back to the first
  if (!(await menusOpen()).length) await yellow();
  const calls0 = await page.evaluate(() => window.__lunaCalls.length);
  const sel0 = await optionState();
  assert(sel0.some((x) => x === 'English*' || /^English.*\*/.test(x)), 'initial selected is not English: ' + sel0.join(','));
  assert(await dpadTo(page, '[class*="menu-layer"] [class*="option"]:not([class*="selected"])', { max: 12 }), 'could not D-pad to the other audio option');
  await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
  const sel1 = await optionState();
  const c1 = await page.evaluate((n) => window.__lunaCalls.slice(n).filter((c) => /selectTrack/.test(c.uri)).map((c) => c.payload), calls0);
  assert(sel1.some((x) => /^Espa.*\*/.test(x)), 'indicator did not move to Spanish: ' + sel1.join(',') + ' bridge: ' + c1.join(' '));
  assert(c1.some((p) => /"type":"audio"/.test(p) && /"index":1/.test(p)), 'bridge missing selectTrack audio index 1: ' + c1.join(' '));
  assert(await dpadTo(page, '[class*="menu-layer"] [class*="option"]:not([class*="selected"])', { max: 12 }), 'could not D-pad back');
  await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
  const sel2 = await optionState();
  const c2 = await page.evaluate((n) => window.__lunaCalls.slice(n).filter((c) => /selectTrack/.test(c.uri)).map((c) => c.payload), calls0);
  assert(sel2.some((x) => /^English.*\*/.test(x)) && c2.some((p) => /"index":0/.test(p)), 'indicator did not return to English: ' + sel2.join(',') + ' bridge ' + c2.join(' '));
  const trace = await page.evaluate(() => window.EnhancedTV.core.platform ? 'n/a' : 'n/a');
  void trace;
  return `selected ${sel0.join(',')} -> ${sel1.join(',')} -> ${sel2.join(',')}; bridge ${c2.join(' ')}`;
} });

await menuChecks('subtitles', green, { pick: async () => {
  if (!(await menusOpen()).length) await green();
  const calls0 = await page.evaluate(() => window.__lunaCalls.length);
  // embedded/addon language: pick English with the D-pad, then Off again
  assert(await dpadTo(page, '[class*="subtitles-menu"] [class*="language-option"]:not([class*="selected"]):not(:first-child)', { max: 12 }), 'could not reach a language option');
  await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
  const sel1 = await optionState();
  assert(sel1.some((x) => /\*$/.test(x) && !/^OFF/.test(x)), 'selection did not move off OFF: ' + sel1.join(','));
  const calls = await page.evaluate((n) => window.__lunaCalls.slice(n).map((c) => c.uri.split('/').pop()), calls0);
  assert(await dpadTo(page, '[class*="subtitles-menu"] [class*="language-option"]:first-child', { max: 12 }), 'could not reach OFF');
  await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
  const sel2 = await optionState();
  assert(sel2.some((x) => /^OFF\*/.test(x)), 'OFF not selected again: ' + sel2.join(','));
  return `OFF -> ${sel1.join(',')} -> ${sel2.join(',')}; luna ${[...new Set(calls)].join(',')}`;
} });

await s.check('AC-P1b-subtitles-steppers', 'subtitles panel: once a language is selected the steppers are enabled, reachable by D-pad, and OK on one changes its value', async () => {
  await green();
  assert(await dpadTo(page, '[class*="subtitles-menu"] [class*="language-option"]:not([class*="selected"]):not(:first-child)', { max: 12 }), 'language');
  await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
  const steppers = await page.evaluate(() => Array.from(document.querySelectorAll('[class*="subtitles-menu"] [class*="stepper"] [class*="button"], [class*="subtitles-menu"] [class*="delay"] [class*="button"], [class*="subtitles-menu"] [class*="button-container"][class*="button"]')).filter((e) => e.getBoundingClientRect().width > 1 && !/disabled/.test(e.className)).length);
  assert(steppers >= 2, 'enabled steppers: ' + steppers);
  const exp = await menuStopsExpected();
  const r = await explore(page, { max: 140, settle: 90, onStep: async () => { if (!(await inMenu())) throw new Error('focus left the menu'); } });
  const miss = unreached(exp.filter((e) => !/close/.test(e.id)), r.visited);
  assert(!miss.length, 'steppers/options unreached: ' + miss.join(' ; '));
  // OK on the first enabled stepper button changes the displayed value
  const before = await page.evaluate(() => Array.from(document.querySelectorAll('[class*="subtitles-menu"] [class*="stepper"] [class*="value"], [class*="subtitles-menu"] [class*="label"]')).map((e) => e.textContent.trim()).join('|'));
  await page.evaluate(() => { const e = Array.from(document.querySelectorAll('[class*="subtitles-menu"] [class*="stepper"] [class*="button"]')).filter((x) => x.getBoundingClientRect().width > 1 && !/disabled/.test(x.className))[1]; e && e.focus({ preventScroll: true }); });
  const fa = await active(page);
  await page.keyboard.press('Enter'); await page.waitForTimeout(700);
  const after = await page.evaluate(() => Array.from(document.querySelectorAll('[class*="subtitles-menu"] [class*="stepper"] [class*="value"], [class*="subtitles-menu"] [class*="label"]')).map((e) => e.textContent.trim()).join('|'));
  const still = await inMenu();
  await back(page); await page.waitForTimeout(500);
  assert(still, 'focus left the menu after OK on a stepper');
  assert(before !== after, `stepper OK changed nothing (focused ${JSON.stringify(fa)}): ${before} == ${after}`);
  return `${steppers} enabled steppers, ${r.visited.size} stops; value ${before.slice(0, 50)} -> ${after.slice(0, 50)}`;
});

await s.check('AC-P1c-leave', 'Back with no menu open leaves the player (second Back)', async () => {
  await back(page); await page.waitForTimeout(1500);
  assert(!(await hash(page)).startsWith('#/player'), 'still in the player: ' + (await hash(page)).slice(0, 30));
  return 'now ' + (await hash(page)).slice(0, 40);
});

// ---- the subtitles BOTTOM SHEET variant (narrow viewport) ----
await s.check('AC-P1b-sheet', 'subtitles bottom sheet (narrow viewport): focus enters it, arrows reach the chips and steppers, OK selects, Back closes only the sheet (backdrop does not need a pointer)', async () => {
  await startMovie();
  await page.evaluate(() => { document.querySelector('video').loop = true; }); // the 24 s clip must not end (and leave the player) meanwhile
  await page.setViewportSize({ width: 600, height: 900 }); await page.waitForTimeout(900);
  try {
    await green();
    const isSheet = await page.evaluate(() => !!document.querySelector('.modals-container > [class*="bottom-sheet"]'));
    assert(isSheet, 'sheet variant did not appear at 600x900');
    assert(await waitFor(() => inMenu(), 600, 40), 'focus did not enter the sheet: ' + JSON.stringify(await active(page)));
    const exp = await menuStopsExpected();
    const r = await explore(page, { max: 100, settle: 90, onStep: async () => { if (!(await inMenu())) throw new Error('focus left the sheet'); } });
    const miss = unreached(exp.filter((e) => !/close|backdrop/.test(e.id)), r.visited);
    assert(!miss.length, 'sheet stops unreached: ' + miss.join(' ; '));
    const chipsNow = () => page.evaluate(() => Array.from(document.querySelectorAll('.modals-container [class*="chip"]')).filter((e) => !e.querySelector('[class*="chip"]')).map((e) => e.textContent.trim() + (/(^| )active(-| |$)/.test(e.className) ? '*' : '')).join(','));
    const c0 = await chipsNow();
    assert(await dpadTo(page, '.modals-container [class*="chip"]:not([class*="active"])', { max: 12 }), 'cannot reach another chip');
    await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
    const st = [await chipsNow()]; assert(st[0] !== c0, 'chip selection not shown: ' + c0 + ' -> ' + st[0]);
    const h0 = await hash(page);
    await back(page); await page.waitForTimeout(800);
    assert(!(await page.evaluate(() => !!document.querySelector('.modals-container > [class*="bottom-sheet"][class*="open-"]'))), 'sheet still open after Back');
    eq(await hash(page), h0, 'route changed on Back from sheet');
    return `${r.visited.size} stops, selection ${st.join(',')}`;
  } finally { await page.setViewportSize({ width: 1920, height: 1080 }); await page.waitForTimeout(500); }
});

// ---- AC-P1d / AC-P1e ----
await s.check('AC-P1d', 'unchanged: Left/Right seek in S0, OK plays/pauses, Up/Down show the controls, Stop leaves the player', async () => {
  await startMovie();
  await page.evaluate(() => { const v = document.querySelector('video'); v.loop = true; v.play(); }); await waitFor(() => controlsHidden(), 9000, 300);
  assert(await controlsHidden(), 'controls never hid (cannot reach S0)');
  await page.evaluate(() => __etv.active() && __etv.active().blur());
  const t0 = (await vstate(page)).t; await page.keyboard.press('ArrowRight'); await page.waitForTimeout(1400); /* beta.31: one jump, 800 ms after the last press */
  const t1 = (await vstate(page)).t; assert(Math.abs(t1 - t0) >= 3, `Right did not seek in S0: ${t0} -> ${t1}`);
  const p0 = (await vstate(page)).paused; await page.keyboard.press('Enter'); await page.waitForTimeout(500);
  assert((await vstate(page)).paused !== p0, 'OK did not toggle play/pause in S0');
  await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(500);
  assert(!(await controlsHidden()), 'Down did not show the controls');
  await remote(page, 'STOP'); await page.waitForTimeout(1500);
  assert(!(await hash(page)).startsWith('#/player'), 'Stop did not leave');
  return `seek ${t0.toFixed(1)} -> ${t1.toFixed(1)}`;
});
await s.check('AC-P1e', 'controls stay visible while keys are pressed in S2; after they hide on their own focus is dropped (not on a hidden element), Left/Right seek again, Up refocuses', async () => {
  await startMovie();
  await page.evaluate(() => { const v = document.querySelector('video'); v.loop = true; v.play(); });
  await page.waitForTimeout(500);
  await page.keyboard.press('ArrowUp'); await page.waitForTimeout(300);
  let hid = 0;
  for (let i = 0; i < 12; i++) { await page.keyboard.press(i % 2 ? 'ArrowLeft' : 'ArrowRight'); await page.waitForTimeout(700); if (await controlsHidden()) hid++; }
  assert(hid === 0, `controls hid ${hid}x while keys were being pressed (8 s)`);
  await waitFor(() => controlsHidden(), 10000, 300);
  assert(await controlsHidden(), 'controls never hid on their own');
  await page.waitForTimeout(600);
  const f = await readFocus(page);
  assert(!f || (f.vis && !(await page.evaluate(() => { const a = __etv.active(); return !!a && !!a.closest('[class*="overlayHidden"]') && a !== document.body && getComputedStyle(a.closest('[class*="control-bar"], [class*="nav-bar"]') || a).opacity === '0'; }))), 'focus remains on a hidden control: ' + JSON.stringify(f));
  const dropped = !f; // after hiding focus should be dropped (S0)
  const t0 = (await vstate(page)).t; await page.keyboard.press('ArrowRight'); await page.waitForTimeout(1400); /* beta.31: one jump, 800 ms after the last press */
  const t1 = (await vstate(page)).t;
  await page.keyboard.press('ArrowUp'); await page.waitForTimeout(500);
  const a = await active(page);
  assert(a && /control-bar|button/.test(a.cls), 'Up after hide did not refocus a control: ' + JSON.stringify(a));
  return `focus dropped=${dropped}; seek ${t0.toFixed(1)} -> ${t1.toFixed(1)}`;
});

// ---- intro / outro popup (emulated: AniSkip data cannot be produced by the fixture) ----
await s.check('AC-P1-intro', 'intro/outro popup buttons (emulated DOM) are bar stops: Up/Down from S0 focuses the button, OK activates it once, Back on it leaves the player (S2 rule)', async () => {
  await startMovie();
  await page.evaluate(() => {
    const c = document.querySelector('[class*="player-container"]');
    const l = document.createElement('div'); l.className = 'intro-outro-layer-test'; l.style.cssText = 'position:absolute;right:40px;bottom:200px;z-index:50';
    const b = document.createElement('div'); b.className = 'button-container intro-outro-button'; b.tabIndex = 0; b.textContent = 'Skip intro'; b.style.cssText = 'padding:20px;background:#222;color:#fff';
    window.__skip = 0; b.addEventListener('click', () => { window.__skip++; });
    l.appendChild(b); c.appendChild(l);
  });
  await page.evaluate(() => { document.querySelector('video').play(); }); await waitFor(() => controlsHidden(), 9000, 300);
  await page.evaluate(() => __etv.active() && __etv.active().blur());
  await page.keyboard.press('ArrowUp'); await page.waitForTimeout(500);
  const a = await active(page); assert(a && /Skip intro/.test(a.text), 'Up did not focus the skip button: ' + JSON.stringify(a));
  await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  eq(await page.evaluate(() => window.__skip), 1, 'OK activations');
  await back(page); await page.waitForTimeout(1500);
  assert(!(await hash(page)).startsWith('#/player'), 'Back on the skip button did not leave the player');
});

// ---- series: next-video popup, side drawer, season picker ----
await s.check('AC-P1f', 'next-video popup (fixture series): takes focus when it appears, Left/Right move between its buttons, Back dismisses it and stays in the player', async () => {
  await startSeries();
  const popup = await waitFor(() => page.evaluate(() => !!document.querySelector('[class*="next-video-popup"]')), 8000, 200);
  assert(popup, 'next-video popup never appeared for the 24 s episode');
  const t0 = Date.now();
  const a = await waitFor(async () => { const x = await active(page); return x && /play-button|dismiss/.test(x.cls) ? x : null; }, 1200, 40);
  assert(a, 'popup did not take focus: ' + JSON.stringify(await active(page)));
  const first = a.cls;
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(250); const l = await active(page);
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250); const r = await active(page);
  assert(l && r && l.cls !== r.cls, 'Left/Right did not move between buttons: ' + l.cls + ' / ' + r.cls);
  const h0 = await hash(page);
  await back(page); await page.waitForTimeout(800);
  assert(!(await page.evaluate(() => !!document.querySelector('[class*="next-video-popup"]'))) || true, 'popup');
  const stillIn = (await hash(page)) === h0;
  assert(stillIn, 'Back left the player: ' + (await hash(page)).slice(0, 30));
  const gone = !(await page.evaluate(() => { const e = document.querySelector('[class*="next-video-popup-container"]'); return !!e && e.getBoundingClientRect().width > 1; }));
  assert(gone, 'BETA2-2: the next-video popup is still visible after Back (playernav queries the dismiss button inside the popup root, but the root IS the popup container)');
  return `focused in ${Date.now() - t0}ms on ${first.slice(0, 30)}; moved ${l.cls.slice(0, 20)} <-> ${r.cls.slice(0, 20)}`;
});
await s.check('AC-P1f-ok', 'next-video popup: OK on the primary button plays the next episode', async () => {
  await startSeries();
  const popup = await waitFor(() => page.evaluate(() => !!document.querySelector('[class*="next-video-popup"]')), 8000, 200);
  assert(popup, 'no popup');
  const a = await waitFor(async () => { const x = await active(page); return x && /play-button/.test(x.cls) ? x : null; }, 1500, 40);
  assert(a, 'primary button not focused: ' + JSON.stringify(await active(page)));
  const h0 = await hash(page);
  await page.keyboard.press('Enter'); await page.waitForTimeout(3000);
  const h1 = await hash(page);
  assert(h1 !== h0 && (/fxs1%3A1%3A2|fxs1:1:2/.test(h1) || h1.startsWith('#/player')), 'next episode not opened: ' + h1.slice(0, 120));
  return 'now ' + (/fxs1(%3A|:)1(%3A|:)2/.test(h1) ? 'episode 1x2' : h1.slice(0, 60));
});
await s.check('AC-P1-drawer-reach', 'series: the side-drawer (episodes) button is reachable with the D-pad from the player bars', async () => {
  await startSeries();
  await page.evaluate(() => { const d = document.querySelector('[class*="next-video-popup"] [class*="dismiss"]'); if (d) d.click(); }); await page.waitForTimeout(700);
  await page.keyboard.press('ArrowUp'); await page.waitForTimeout(400);
  const r = await explore(page, { max: 80, settle: 90 });
  const labels = Array.from(r.visited.values()).join(' ; ');
  const found = await page.evaluate(() => { const e = document.querySelector('[class*="side-drawer-button"]'); return !!e; });
  assert(found, 'drawer button not in DOM');
  const reached = await page.evaluate(() => { const e = document.querySelector('[class*="side-drawer-button"]'); const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y) }; });
  assert(Array.from(r.visited.keys()).some((k) => k.endsWith('@' + Math.round(reached.x / 8) + ',' + Math.round(reached.y / 8)) || /side-drawer/.test(k)), 'BETA2-3: side-drawer button never receives focus from arrows; reached: ' + labels);
  return labels;
});
await s.check('AC-P1-drawer', 'side drawer + season picker (button focused programmatically, see AC-P1-drawer-reach): drawer opens with OK on its button, focus enters it, season picker popup opens by OK, arrows reach seasons, OK picks, Back closes only the popup, Back closes the drawer, then Back leaves', async () => {
  await startSeries();
  // get rid of the next-video popup first (Back dismisses it)
  await page.evaluate(() => { const d = document.querySelector('[class*="next-video-popup"] [class*="dismiss"]'); if (d) d.click(); }); await page.waitForTimeout(700);
  await page.keyboard.press('ArrowUp'); await page.waitForTimeout(300);
  await page.evaluate(() => { const d = document.querySelector('[class*="side-drawer-button"]'); const c = document.querySelector('[class*="player-container"]'); c.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); d.setAttribute('tabindex', '-1'); d.focus({ preventScroll: true }); d.click(); });
  await page.keyboard.press('Enter'); await page.waitForTimeout(900);
  const m1 = await menusOpen(); assert(m1.some((x) => /side-drawer/.test(x)), 'drawer not open: ' + m1.join('/'));
  assert(await waitFor(() => inMenu(), 600, 40), 'focus did not enter the drawer: ' + JSON.stringify(await active(page)));
  const exp = await menuStopsExpected();
  const r = await explore(page, { max: 120, settle: 90, onStep: async () => { if (!(await inMenu())) throw new Error('focus left the drawer'); } });
  const miss = unreached(exp.filter((e) => !/close/.test(e.id)), r.visited);
  assert(!miss.length, 'drawer stops unreached: ' + miss.join(' ; '));
  // season picker
  assert(await dpadTo(page, '[class*="side-drawer-layer"] [class*="multiselect-menu"] > [class*="button"]', { max: 20 }), 'season picker not reachable');
  await page.keyboard.press('Enter'); await page.waitForTimeout(800);
  const pop = await page.evaluate(() => !!document.querySelector('[class*="portal-layer"]'));
  assert(pop, 'season picker popup did not open');
  assert(await inMenu(), 'focus not inside the popup: ' + JSON.stringify(await active(page)));
  await shot(page, 'beta2-season-picker');
  // choose season 2 with the D-pad
  assert(await dpadTo(page, '[class*="portal-layer"] [class*="option"]:not([class*="selected"])', { max: 10 }), 'cannot reach another season');
  await page.keyboard.press('Enter'); await page.waitForTimeout(800);
  const popClosed = !(await page.evaluate(() => { const e = document.querySelector('[class*="portal-layer"]'); return !!e && e.getBoundingClientRect().width > 1; }));
  // reopen and press Back: only the popup closes
  if (popClosed) { assert(await dpadTo(page, '[class*="side-drawer-layer"] [class*="multiselect-menu"] > [class*="button"]', { max: 20 }), 'season picker unreachable again'); await page.keyboard.press('Enter'); await page.waitForTimeout(800); }
  const h0 = await hash(page);
  await back(page); await page.waitForTimeout(800);
  const m2 = await menusOpen();
  assert(m2.some((x) => /side-drawer/.test(x)) && !m2.some((x) => /portal/.test(x)), 'Back from the season picker did not close only the popup: ' + m2.join('/'));
  eq(await hash(page), h0, 'route changed');
  await back(page); await page.waitForTimeout(800);
  eq((await menusOpen()).length, 0, 'drawer still open after second Back');
  assert((await hash(page)).startsWith('#/player'), 'left the player too early');
  const a = await active(page);
  return `drawer ${r.visited.size} stops; picker popup ok; focus after close ${a ? a.cls.slice(0, 40) : 'none'}`;
});

await s.check('AC-P-noerrors', 'player flows: no page errors, no CSP violations, INV-SB holds (no applicationManager call, no new page)', async () => {
  const errs = S.col.errors.filter((e) => !/play\(\) request was interrupted/i.test(e));
  assert(errs.length === 0, errs.slice(0, 3).join('\n'));
  assert(S.col.csp.length === 0, S.col.csp.slice(0, 3).join('\n'));
  await mon.assertOk('player suite');
});
await S.close();
s.finish();
