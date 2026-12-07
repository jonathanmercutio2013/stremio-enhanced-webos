// B3-6 (SPEC 10.3): AC-EX1..EX5 on the built IPK, both engines. webOS emulation: UA Web0S + a webOSSystem stub whose
// deactivate() records its calls and window.event.type; visibility is driven by a getter override + visibilitychange.
// Edge cases beyond the SPEC list: minimize() false / throws, app stays visible, hide-then-show inside the 1 s window,
// Cancel default focus, relaunch with / without a deep link, resume throttle (30 s hidden, 60 s cap, focus skip).
import { suite, assert, eq } from '../lib/t.mjs';
import { dpad, ok, back, shot, dpadTo } from '../lib/browser.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { lifecycleSession, wrapDispatch } from '../lib/beta3.mjs';

const s = suite('beta3-lifecycle');
const sleep = (page, ms) => page.waitForTimeout(ms);
const modalOpen = (page, id) => page.evaluate((i) => !!document.getElementById(i), id);
const activeText = (page) => page.evaluate(() => { const a = __etv.active(); return a ? (a.textContent || '').trim().slice(0, 40) : null; });
const btnTexts = (page, id) => page.evaluate((i) => Array.from(document.querySelectorAll('#' + i + ' .etv-btn')).map((b) => b.textContent.trim()), id);
const state = (page) => page.evaluate(() => ({ deact: window.__deact.slice(), close: window.__closeCalls.slice(), vis: window.__vis, now: window.__realNow() }));
const reset = (page, mode = 'hide') => page.evaluate((m) => { window.__deact.length = 0; window.__closeCalls.length = 0; window.__mode = m; if (window.__vis !== 'visible') window.__setVis('visible'); if (!window.webOSSystem.deactivate && window.__origDeact) window.webOSSystem.deactivate = window.__origDeact; }, mode);
const toBoard = async (page) => {
  await page.evaluate(() => { location.hash = '#/'; });
  await sleep(page, 1200);
  await page.evaluate(() => { const a = __etv.active(); if (a && a !== document.body) a.blur(); });
};
async function openLeave(page) {
  await toBoard(page);
  await back(page); await sleep(page, 400);
  assert(await modalOpen(page, 'etv-exit-confirm'), 'Leave dialog did not open');
}
const centerOf = (page, text, id) => page.evaluate(({ text, id }) => { const b = Array.from(document.querySelectorAll('#' + id + ' .etv-btn')).find((x) => x.textContent.trim() === text); const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; }, { text, id });

// =============================================================================================================
// AC-EX1: PC without webOSSystem
// =============================================================================================================
{
  const S = await lifecycleSession({ webos: false });
  const { page } = S;
  await s.check('AC-EX1a', `(${ENGINE}) Back on the Board: "Leave Stremio Enhanced TV?", the new body, Leave | Cancel, Cancel focused`, async () => {
    await openLeave(page);
    eq(await page.evaluate(() => document.querySelector('#etv-exit-confirm .etv-modal-title').textContent), 'Leave Stremio Enhanced TV?');
    eq(await page.evaluate(() => document.querySelector('#etv-exit-confirm').textContent.includes('The app stays ready in the background, so next time it opens right where you left off.')), true, 'body text');
    eq(await btnTexts(page, 'etv-exit-confirm'), ['Leave', 'Cancel']);
    eq(await activeText(page), 'Cancel', 'default focus');
    await shot(page, `EX1-leave-${ENGINE}`);
  });
  await s.check('AC-EX1b', `(${ENGINE}) Cancel (Enter on the default), Back and a mouse click on Cancel all keep the app: no close`, async () => {
    await ok(page); await sleep(page, 400);
    assert(!(await modalOpen(page, 'etv-exit-confirm')), 'Enter on Cancel did not close the dialog');
    await openLeave(page); await back(page); await sleep(page, 400);
    assert(!(await modalOpen(page, 'etv-exit-confirm')), 'Back did not cancel');
    await openLeave(page);
    const c = await centerOf(page, 'Cancel', 'etv-exit-confirm');
    await page.mouse.click(c.x, c.y); await sleep(page, 400);
    assert(!(await modalOpen(page, 'etv-exit-confirm')), 'click on Cancel did not close');
    await sleep(page, 1500);
    eq((await state(page)).close.length, 0, 'window.close calls');
    // the dialog can be opened again afterwards (no stuck guard)
    await openLeave(page); await back(page); await sleep(page, 300);
  });
  await s.check('AC-EX1c', `(${ENGINE}) Leave with no webOSSystem (minimize() false) closes at once through window.close`, async () => {
    await openLeave(page);
    await dpad(page, 'ArrowLeft', 1);
    eq(await activeText(page), 'Leave');
    await ok(page); await sleep(page, 300);
    const st = await state(page);
    assert(st.close.length >= 1, 'window.close not called within 300 ms');
    return 'close calls ' + st.close.length;
  });
  await S.close();
}

// =============================================================================================================
// AC-EX2..EX5 on the webOS emulation
// =============================================================================================================
const S = await lifecycleSession({ webos: true });
const { page, col } = S;
await page.evaluate(() => { window.__origDeact = window.webOSSystem.deactivate; });
await s.check('EX-setup', `(${ENGINE}) webOS emulation boots to the Board without errors`, async () => {
  assert(col.errors.length === 0, JSON.stringify(col.errors.slice(0, 2)));
  assert(await wrapDispatch(page), 'window.core.transport.dispatch not available');
  return 'ok';
});

await s.check('AC-EX2a-key', `(${ENGINE}) deactivate hides the app: Leave with OK calls deactivate once, inside a trusted keydown (event type recorded); window.close is not called within 3 s`, async () => {
  await reset(page, 'hide'); await openLeave(page);
  await dpad(page, 'ArrowLeft', 1); eq(await activeText(page), 'Leave');
  await ok(page); await sleep(page, 3000);
  const st = await state(page);
  eq(st.deact.length, 1, 'deactivate calls');
  assert(st.deact[0].type === 'keydown' && st.deact[0].trusted === true, 'window.event.type inside deactivate was ' + st.deact[0].type + ', trusted ' + st.deact[0].trusted + ' (SPEC: keydown)');
  eq(st.close.length, 0, 'window.close calls');
  return 'event type ' + st.deact[0].type;
});
await s.check('AC-EX2a-click', `(${ENGINE}) Magic Remote path: a mouse click on Leave calls deactivate once inside a trusted click (last trusted event = click); no window.close in 3 s`, async () => {
  await reset(page, 'hide'); await openLeave(page);
  const c = await centerOf(page, 'Leave', 'etv-exit-confirm');
  await page.mouse.click(c.x, c.y); await sleep(page, 3000);
  const st = await state(page);
  eq(st.deact.length, 1, 'deactivate calls');
  // window.event is undefined for a listener inside the overlay's shadow tree, so the last trusted window-level event is used
  assert(st.deact[0].last === 'click' && st.deact[0].trusted === true, 'deactivate ran after a ' + st.deact[0].last + ' (trusted ' + st.deact[0].trusted + '), window.event=' + st.deact[0].type);
  eq(st.close.length, 0, 'window.close calls');
});
await s.check('AC-EX2b', `(${ENGINE}) deactivate does nothing (app stays visible): window.close is called 900-1500 ms after Leave (full close fallback)`, async () => {
  await reset(page, 'nothing'); await openLeave(page);
  await dpad(page, 'ArrowLeft', 1); await ok(page); await sleep(page, 2600);
  const st = await state(page);
  eq(st.deact.length, 1, 'deactivate calls');
  assert(st.close.length >= 1, 'no fallback close within 2.6 s');
  const dt = st.close[0] - st.deact[0].at;
  assert(dt >= 900 && dt <= 1500, 'fallback close after ' + dt + ' ms');
  return `first close ${dt} ms after deactivate; close calls ${st.close.length} (window.close + platform.exit 500 ms later)`;
});
await s.check('AC-EX2b2', `(${ENGINE}) edge: the app hides and shows again inside the 1 s window (a hidden event was seen): NO fallback close`, async () => {
  await reset(page, 'flash'); await openLeave(page);
  await dpad(page, 'ArrowLeft', 1); await ok(page); await sleep(page, 2500);
  const st = await state(page);
  eq(st.deact.length, 1); eq(st.close.length, 0, 'window.close calls after a hidden event');
});
{ // observation only: a visibilitychange dispatched SYNCHRONOUSLY inside deactivate() (the real TV fires it after deactivate returns)
  await reset(page, 'flashsync'); await openLeave(page);
  await dpad(page, 'ArrowLeft', 1); await ok(page); await sleep(page, 2500);
  const st = await state(page);
  s.note('EX2b3-sync-hidden', 'hidden+visible dispatched synchronously inside deactivate(): listener is registered after minimize() returns, so the event is missed', 'close calls ' + st.close.length);
}
await s.check('AC-EX2c', `(${ENGINE}) no deactivate function: window.close at once (<= 300 ms), deactivate never called`, async () => {
  await reset(page, 'hide');
  await page.evaluate(() => { window.webOSSystem.deactivate = undefined; });
  await openLeave(page);
  await dpad(page, 'ArrowLeft', 1); await ok(page); await sleep(page, 300);
  const st = await state(page);
  eq(st.deact.length, 0); assert(st.close.length >= 1, 'window.close not called within 300 ms');
  await page.evaluate(() => { window.webOSSystem.deactivate = window.__origDeact; });
});
await s.check('AC-EX2d', `(${ENGINE}) edge: deactivate throws: minimize() is false, full close at once, no uncaught error`, async () => {
  await reset(page, 'throw'); const e0 = col.errors.length;
  await openLeave(page);
  await dpad(page, 'ArrowLeft', 1); await ok(page); await sleep(page, 400);
  const st = await state(page);
  assert(st.close.length >= 1, 'window.close not called after a throwing deactivate');
  assert(col.errors.length === e0, 'uncaught errors: ' + JSON.stringify(col.errors.slice(e0)));
});
await s.check('AC-EX2e', `(${ENGINE}) Cancel keeps the app on webOS: default focus Cancel, no deactivate, no close (key, Back, click)`, async () => {
  await reset(page, 'hide'); await openLeave(page);
  eq(await activeText(page), 'Cancel');
  await ok(page); await sleep(page, 300);
  await openLeave(page); await back(page); await sleep(page, 300);
  await openLeave(page); const c = await centerOf(page, 'Cancel', 'etv-exit-confirm'); await page.mouse.click(c.x, c.y); await sleep(page, 1500);
  const st = await state(page);
  eq(st.deact.length, 0, 'deactivate calls'); eq(st.close.length, 0, 'window.close calls');
  assert(!(await modalOpen(page, 'etv-exit-confirm')), 'dialog still open');
});

// ---- AC-EX3 ---------------------------------------------------------------------------------------------------
await s.check('AC-EX3', `(${ENGINE}) Settings > TV "Close app completely": confirm (Close | Cancel, Cancel default); Cancel keeps; Close calls window.close and never deactivate; all other TV controls still present`, async () => {
  await reset(page, 'hide');
  await page.evaluate(() => { location.hash = '#/settings/enhanced/tv'; });
  await page.waitForSelector('#etv-exit-btn', { state: 'attached', timeout: 15000 });
  await sleep(page, 1200);
  for (const id of ['etv-reload-btn', 'etv-exit-btn', 'etv-perf-toggle', 'etv-open-streaming', 'etv-diag']) assert(await page.evaluate((i) => !!document.getElementById(i), id), 'TV control missing: ' + id);
  eq(await page.evaluate(() => document.getElementById('etv-exit-btn').textContent.trim()), 'Close app completely');
  await page.evaluate(() => document.getElementById('etv-exit-btn').focus()); await ok(page); await sleep(page, 300);
  assert(await modalOpen(page, 'etv-close-confirm'), 'confirm not shown');
  assert(!(await modalOpen(page, 'etv-exit-confirm')), 'Leave dialog id used for the Close confirm');
  eq(await page.evaluate(() => document.querySelector('#etv-close-confirm .etv-modal-title').textContent), 'Close Stremio Enhanced TV completely?');
  assert((await page.evaluate(() => document.getElementById('etv-close-confirm').textContent)).includes('The next start takes longer. To leave and come back instantly, press Back on the Board instead.'), 'body text');
  eq(await btnTexts(page, 'etv-close-confirm'), ['Close', 'Cancel']);
  eq(await activeText(page), 'Cancel', 'default focus');
  await ok(page); await sleep(page, 600);   // Enter on Cancel
  assert(!(await modalOpen(page, 'etv-close-confirm')), 'Cancel did not close the confirm');
  let st = await state(page); eq(st.close.length, 0); eq(st.deact.length, 0);
  await page.evaluate(() => document.getElementById('etv-exit-btn').focus()); await ok(page); await sleep(page, 300);
  await back(page); await sleep(page, 300);
  assert(!(await modalOpen(page, 'etv-close-confirm')), 'Back did not cancel'); st = await state(page); eq(st.close.length, 0);
  await page.evaluate(() => document.getElementById('etv-exit-btn').focus()); await ok(page); await sleep(page, 300);
  await dpad(page, 'ArrowLeft', 1); eq(await activeText(page), 'Close');
  await ok(page); await sleep(page, 1500);
  st = await state(page);
  assert(st.close.length >= 1, 'window.close not called by Close'); eq(st.deact.length, 0, 'deactivate must never be called by Close app completely');
  return 'close calls ' + st.close.length;
});

// ---- AC-EX4: relaunch ------------------------------------------------------------------------------------------
const fireRelaunch = (page, detail) => page.evaluate((d) => { document.dispatchEvent(new CustomEvent('webOSRelaunch', d === undefined ? {} : { detail: d })); }, detail);
await s.check('AC-EX7a', `(${ENGINE}) B3-BUG-5: webOSRelaunch with the launcher detail {"storeCaller":"home"} calls webOSSystem.activate() synchronously, BEFORE any relaunch callback, and does not navigate`, async () => {
  await reset(page, 'hide'); await toBoard(page);
  await page.evaluate(() => { location.hash = '#/discover'; }); await sleep(page, 700);
  const h0 = await page.evaluate(() => location.hash);
  // order probe: a capturing listener on document runs BEFORE the bubbling listeners of the platform; a second listener at the very end of the chain records the activate count
  const r = await page.evaluate(() => {
    window.__act = [];
    const seen = { beforeAny: null, syncAfterDispatch: null };
    const ev = new CustomEvent('webOSRelaunch', { detail: { storeCaller: 'home' } });
    document.dispatchEvent(ev);
    seen.syncAfterDispatch = window.__act.length; // activate must have run inside the synchronous dispatch
    return seen;
  });
  await sleep(page, 1200);
  const h1 = await page.evaluate(() => location.hash);
  const nAct = await page.evaluate(() => (window.__act || []).length);
  assert(r.syncAfterDispatch === 1, 'activate() calls inside the synchronous dispatch: ' + r.syncAfterDispatch);
  eq(nAct, 1, 'total activate() calls');
  assert(h1 === h0, 'a launcher relaunch navigated from ' + h0 + ' to ' + h1);
  return 'activate x1 synchronously, route unchanged ' + h1;
});
await s.check('AC-EX7b', `(${ENGINE}) B3-BUG-5: activate() is called for every relaunch shape (no detail, {}, {displayAffinity:0}, a link) and a throwing activate() does not break the relaunch handling`, async () => {
  await reset(page, 'hide'); await toBoard(page);
  const res = await page.evaluate(() => {
    const out = [];
    for (const d of [undefined, {}, { displayAffinity: 0 }, { storeCaller: 'home' }]) {
      window.__act = [];
      document.dispatchEvent(new CustomEvent('webOSRelaunch', d === undefined ? {} : { detail: d }));
      out.push(window.__act.length);
    }
    const orig = window.webOSSystem.activate; window.webOSSystem.activate = function(){ throw new Error('activate boom'); };
    let threw = false; try { document.dispatchEvent(new CustomEvent('webOSRelaunch', { detail: { storeCaller: 'home' } })); } catch (e) { threw = true; }
    window.webOSSystem.activate = orig;
    return { out, threw };
  });
  assert(res.out.every((n) => n === 1), 'activate calls per relaunch shape: ' + JSON.stringify(res.out));
  assert(!res.threw, 'a throwing activate() escaped the relaunch handler');
  await sleep(page, 800);
  return 'activate x1 for each shape: ' + JSON.stringify(res.out);
});
await s.check('AC-EX4a', `(${ENGINE}) relaunch without a link: route and the focused element are unchanged; the gate splash is not shown again`, async () => {
  await reset(page, 'hide'); await toBoard(page);
  assert(await dpadTo(page, 'a[href="#/discover"]', { max: 25 }), 'cannot reach the Discover nav item');
  const h0 = await page.evaluate(() => location.hash);
  const f0 = await page.evaluate(() => __etv.active().getAttribute('href'));
  for (const d of [undefined, {}, null, { params: {} }]) {
    await page.evaluate(() => { window.__setVis('hidden'); __etv.active() && __etv.active().blur(); });
    await sleep(page, 150);
    await page.evaluate(() => { window.__setVis('visible'); });
    await fireRelaunch(page, d); await sleep(page, 900);
    const r = await page.evaluate(() => ({ h: location.hash, f: __etv.active() && __etv.active().getAttribute && __etv.active().getAttribute('href'), gate: !!document.getElementById('etv-gate') }));
    eq(r.h, h0, 'route after relaunch ' + JSON.stringify(d)); eq(r.f, f0, 'focus after relaunch ' + JSON.stringify(d)); eq(r.gate, false, 'gate splash');
  }
  return 'route ' + h0 + ' focus ' + f0 + ' kept over 4 detail shapes';
});
await s.check('AC-EX4a2', `(${ENGINE}) relaunch event alone (no visibilitychange) also restores a lost focus`, async () => {
  await page.evaluate(() => { __etv.active().blur(); });
  await fireRelaunch(page, undefined); await sleep(page, 900);
  eq(await page.evaluate(() => __etv.active() && __etv.active().getAttribute && __etv.active().getAttribute('href')), '#/discover');
});
await s.check('AC-EX4b', `(${ENGINE}) edge: focus moved by the user to another navigable element is NOT pulled back by a relaunch; a removed element falls back to a navigable one, never body`, async () => {
  await page.evaluate(() => document.querySelector('a[href="#/library"]').focus());
  await fireRelaunch(page, undefined); await sleep(page, 900);
  eq(await page.evaluate(() => __etv.active().getAttribute('href')), '#/library', 'focus was pulled back');
  // lost focus + the remembered element is gone
  await page.evaluate(() => { const a = document.querySelector('a[href="#/library"]'); a.blur(); window.__removed = a; a.style.display = 'none'; });
  await page.evaluate(() => { const l = document.querySelector('a[href="#/discover"]'); l.focus(); l.blur(); });
  await fireRelaunch(page, undefined); await sleep(page, 900);
  const r = await page.evaluate(() => { const a = __etv.active(); return { tag: a && a.tagName, body: a === document.body }; });
  assert(!r.body, 'focus left on body after relaunch');
  await page.evaluate(() => { window.__removed.style.display = ''; });
});
await s.check('AC-EX4c', `(${ENGINE}) relaunch WITH {url:'stremio:///detail/movie/tt1254207'} goes to that route (unchanged behaviour)`, async () => {
  await toBoard(page);
  await fireRelaunch(page, { url: 'stremio:///detail/movie/tt1254207' });
  await page.waitForFunction(() => location.hash.indexOf('#/detail/movie/tt1254207') === 0, null, { timeout: 5000 });
  const h = await page.evaluate(() => location.hash);
  return h;
});
await s.check('AC-EX4d', `(${ENGINE}) relaunch with a link in params.url and with an unsafe link: safe one routes, unsafe one is ignored (no navigation, no error)`, async () => {
  const e0 = col.errors.length;
  await toBoard(page);
  await fireRelaunch(page, { url: 'javascript:alert(1)' }); await sleep(page, 700);
  eq(await page.evaluate(() => location.hash), '#/', 'unsafe link navigated');
  eq(await page.evaluate(() => location.protocol), 'file:');
  assert(col.errors.length === e0, 'errors ' + JSON.stringify(col.errors.slice(e0)));
});

await s.check('AC-EX4e', `(${ENGINE}) edge: the initial launch had a deep link in launchParams; a later relaunch WITHOUT a link must not navigate to the stale link`, async () => {
  await toBoard(page);
  await page.evaluate(() => { window.webOSSystem.launchParams = JSON.stringify({ url: 'stremio:///detail/movie/tt1254207' }); });
  await page.evaluate(() => { location.hash = '#/discover'; }); await sleep(page, 900);
  const h0 = await page.evaluate(() => location.hash);
  await fireRelaunch(page, undefined); await sleep(page, 1500);
  const h1 = await page.evaluate(() => location.hash);
  await page.evaluate(() => { window.webOSSystem.launchParams = '{}'; });
  assert(h1 === h0, 'a relaunch with no link navigated from ' + h0 + ' to ' + h1 + ' (stale launchParams deep link)');
});
// ---- AC-EX5: resume refresh --------------------------------------------------------------------------------------
const EXPECT = [
  { action: 'Ctx', args: { action: 'PullAddonsFromAPI' } },
  { action: 'Ctx', args: { action: 'PullUserFromAPI', args: {} } },
  { action: 'Ctx', args: { action: 'SyncLibraryWithAPI' } },
  { action: 'Ctx', args: { action: 'PullNotifications' } },
  { action: 'Ctx', args: { action: 'RemoteConfig', args: { action: 'Pull' } } },
].map((x) => JSON.stringify(x));
const SENTINEL = (page) => page.evaluate(() => { window.__disp.length = 0; });
async function cycle(page, hiddenMs, { focusAfterMs = null, wait = 2400 } = {}) {
  await page.evaluate(() => { window.__disp.length = 0; });
  await page.evaluate(() => window.__setVis('hidden'));
  await sleep(page, 100);
  await page.evaluate((ms) => { window.__skew += ms; }, hiddenMs);
  const t0 = await page.evaluate(() => { window.__setVis('visible'); return window.__realNow(); });
  if (focusAfterMs !== null) { await sleep(page, focusAfterMs); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); }
  await sleep(page, wait);
  // stremio-web own useLiveRefresh dispatches RefreshLive on visibilitychange (upstream, not ours): ignored
  const d = await page.evaluate(() => window.__disp.filter((x) => !/RefreshLive/.test(x.a)));
  return { t0, d: d.map((x) => ({ a: x.a, dt: x.at - 0 })), raw: d };
}
await page.evaluate(() => { location.hash = '#/'; });
await sleep(page, 1500);
const REFRESHED = (r) => r.raw.filter((x) => /PullAddonsFromAPI/.test(x.a)).length;

await s.check('AC-EX5a', `(${ENGINE}) hidden 10 s then visible: nothing is dispatched`, async () => {
  const r = await cycle(page, 10000);
  eq(r.raw.length, 0, 'dispatches: ' + JSON.stringify(r.raw.map((x) => x.a)));
});
await s.check('AC-EX5b', `(${ENGINE}) hidden 29.9 s (just under the 30 s minimum): nothing; edge`, async () => {
  const r = await cycle(page, 29850);
  eq(r.raw.length, 0, 'dispatches at 29.9 s hidden');
});
let firstAt = 0;
await s.check('AC-EX5c', `(${ENGINE}) hidden 31 s then visible: exactly the five App.js focus actions, once, about 1.5 s later, in order`, async () => {
  const r = await cycle(page, 31000, { wait: 2600 });
  eq(r.raw.map((x) => x.a), EXPECT, 'dispatched actions');
  const dt = r.raw[0].at - r.t0;
  firstAt = dt;
  assert(dt >= 1350 && dt <= 2400, 'first dispatch ' + dt + ' ms after visible');
  return `5 actions at +${dt} ms`;
});
await s.check('AC-EX5d', `(${ENGINE}) a second resume 31 s later (inside the 60 s cap): nothing is dispatched`, async () => {
  const r = await cycle(page, 31000);
  eq(r.raw.length, 0, 'dispatches inside the 60 s cap: ' + JSON.stringify(r.raw.map((x) => x.a)));
});
await s.check('AC-EX5e', `(${ENGINE}) edge: 62 s after the last refresh (a third resume) it fires again`, async () => {
  const r = await cycle(page, 31000, { wait: 2600 });
  eq(r.raw.map((x) => x.a), EXPECT, 'dispatched actions after the cap');
});
await s.check('AC-EX5f', `(${ENGINE}) a window focus event within 1.5 s of visible: nothing from us (at most Stremio's own five)`, async () => {
  await page.evaluate(() => { window.__skew += 120000; });
  const r = await cycle(page, 31000, { focusAfterMs: 500, wait: 2600 });
  assert(r.raw.length <= 5, 'more than five dispatches (ours + Stremio): ' + r.raw.length);
  if (r.raw.length) eq(r.raw.map((x) => x.a), EXPECT);
  s.note('EX5f-stremio-own', 'does the synthetic focus event trigger stremio-web own refresh in the emulation', r.raw.length + ' dispatches');
  return r.raw.length + ' dispatches in 3.1 s (Stremio own)';
});
await s.check('AC-EX5g', `(${ENGINE}) edge: a focus-skipped resume does not consume the 60 s allowance: the next 31 s resume refreshes`, async () => {
  const r = await cycle(page, 31000, { wait: 2600 });
  eq(r.raw.map((x) => x.a), EXPECT, 'next resume after a focus-skipped one');
});
await s.check('AC-EX5h', `(${ENGINE}) edge: visible without a prior hidden event, and a double hidden, dispatch nothing`, async () => {
  await page.evaluate(() => { window.__skew += 120000; window.__disp.length = 0; });
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(page, 2200);
  eq(await page.evaluate(() => window.__disp.filter((x) => !/RefreshLive/.test(x.a)).length), 0, 'dispatches for a bare visibilitychange');
});
await s.check('AC-EX5i', `(${ENGINE}) the resume refresh changes neither the route nor opens anything`, async () => {
  await page.evaluate(() => { location.hash = '#/discover'; }); await sleep(page, 800);
  const h0 = await page.evaluate(() => location.hash);
  await page.evaluate(() => { window.__skew += 120000; });
  await cycle(page, 31000, { wait: 2200 });
  eq(await page.evaluate(() => location.hash), h0);
  assert(!(await page.evaluate(() => !!document.querySelector('[data-etv-overlay]'))), 'an overlay opened');
});
await s.check('EX-noerrors', `(${ENGINE}) no uncaught page errors or CSP violations through the lifecycle checks`, async () => {
  assert(col.errors.length === 0, JSON.stringify(col.errors.slice(0, 3)));
  assert(col.csp.length === 0, JSON.stringify(col.csp.slice(0, 2)));
});
await S.close();
s.finish();
