// Shared helpers for the beta.2 suites (guest session + fixture addon + INV-SB monitor).
import { launch, openApp, back, hash, dpadTo, remote } from './browser.mjs';
import { startFixture, installFixture } from './fixture.mjs';
import { INV_INIT, FAKE_BRIDGE, WEBOS_UA, monitor, noticeInfo } from './inv.mjs';

export { noticeInfo, WEBOS_UA, FAKE_BRIDGE, INV_INIT };

export async function guestSession({ webos = false, extraInit = '', fixture = true } = {}) {
  const fx = fixture ? await startFixture() : null;
  const initScript = (webos ? FAKE_BRIDGE : '') + INV_INIT + extraInit;
  const { browser, context } = await launch({ initScript, userAgent: webos ? WEBOS_UA : undefined });
  const { page, col, info } = await openApp(context, '');
  const mon = monitor(context, page, info.url);
  await page.waitForTimeout(2000);
  if (fx) { await installFixture(page, fx); await page.waitForTimeout(400); }
  const close = async () => { try { await browser.close(); } catch { /* ignore */ } if (fx) fx.close(); };
  return { fx, browser, context, page, col, info, mon, close };
}

export const sleep = (page, ms) => page.waitForTimeout(ms);
export const active = (page) => page.evaluate(() => { const a = __etv.active(); return a && a !== document.body ? { tag: a.tagName, cls: String(a.className).slice(0, 60), id: a.id, text: (a.textContent || '').trim().slice(0, 40), href: a.getAttribute && a.getAttribute('href') } : null; });

/** Marks the first visible element for which `pred` (a function body string, element `e` in scope) is truthy, focuses it. Returns false if none. */
export async function focusWhere(page, predSrc) {
  return page.evaluate((src) => {
    const f = new Function('e', 'return (' + src + ')');
    const el = Array.from(document.querySelectorAll('a, button, input, [tabindex], [class*="button-container"]')).find((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && f(e); });
    if (!el) return false;
    el.focus({ preventScroll: true });
    return __etv.active() === el;
  }, predSrc);
}

export async function pressOk(page) { await page.keyboard.press('Enter'); await page.waitForTimeout(500); }

export async function waitNotice(page, timeout = 4000) {
  const t0 = Date.now();
  for (;;) {
    const n = await noticeInfo(page);
    if (n) return n;
    if (Date.now() - t0 > timeout) return null;
    await page.waitForTimeout(100);
  }
}

export async function closeNotice(page, how = 'back') {
  if (how === 'back') await back(page); else await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  return !(await noticeInfo(page));
}

export { dpadTo, back, hash, remote };

/** Opens the fixture's playable stream through the Details page with the D-pad and waits for the player + a loaded video. */
export async function playFixture(page, route = '#/detail/movie/fx1/fx1') {
  await page.evaluate((r) => { location.hash = r; }, route);
  await page.waitForSelector('a[class*="stream-"]', { timeout: 20000 });
  await page.waitForTimeout(600);
  // wait for streaming server settings, as the existing player suite does
  for (let i = 0; i < 60; i++) {
    const t = await page.evaluate(async () => { try { const st = await window.core.getState('streaming_server'); return st && st.settings && st.settings.type; } catch (e) { return 'ERR'; } });
    if (t && t !== 'Loading') break;
    await page.waitForTimeout(500);
  }
  // reaching the list with the D-pad is checked by the details suites; here it is only the way in
  if (!(await dpadTo(page, 'a[href^="#/player/"]', { max: 30 })) && !(await page.evaluate(() => {
    const e = Array.from(document.querySelectorAll('[class*="streams-"] a[class*="stream-"], a[href^="#/player/"]')).find((x) => x.getBoundingClientRect().width > 1);
    if (e) e.focus();
    return !!e && document.activeElement === e;
  }))) throw new Error('no playable stream to focus');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.hash.startsWith('#/player'), null, { timeout: 15000 });
  await page.waitForSelector('video', { state: 'attached', timeout: 30000 });
}
export const vstate = (page) => page.evaluate(() => { const v = document.querySelector('video'); return v && { t: v.currentTime, paused: v.paused, rs: v.readyState, dur: v.duration, muted: v.muted }; });
export const dump = (page) => page.evaluate(() => {
  const a = __etv.active();
  const c = document.querySelector('[class*="player-container"]');
  return { hash: location.hash, hidden: !!document.querySelector('[class*="player-container"][class*="overlayHidden"]'), dpad: document.documentElement.classList.contains('etv-dpad'),
    act: a && a !== document.body ? (a.tagName + '.' + String(a.className).replace(/-\w{5}\b/g, '').slice(0, 50) + '|' + (a.getAttribute('title') || '') + '|' + (a.textContent || '').trim().slice(0, 20)) : 'body', menus: !!c };
});

// webOS emulation extras: media id stub + the streaming-server tracks endpoint (2 audio + 2 text tracks, as the spec's AC-P2b).
export const MEDIAID_STUB = `(function(){ var n = 0; try { Object.defineProperty(HTMLMediaElement.prototype, 'mediaId', { get: function(){ return this.__mid || '<invalid mediaId>'; }, configurable: true }); document.addEventListener('loadstart', function(e){ if (e.target && e.target.tagName === 'VIDEO') e.target.__mid = null; }, true); document.addEventListener('loadedmetadata', function(e){ if (e.target && e.target.tagName === 'VIDEO') e.target.__mid = 'media-test-' + (++n); }, true); } catch(e){} })();`;
export const TRACKS = [
  { type: 'audio', id: 1, lang: 'eng', label: 'English 5.1', codec: 'AAC' },
  { type: 'audio', id: 2, lang: 'spa', label: 'Spanish 2.0', codec: 'AAC' },
  { type: 'text', id: 3, lang: 'eng', label: 'English CC', codec: 'SRT' },
  { type: 'text', id: 4, lang: 'spa', label: 'Spanish', codec: 'SRT' },
];
export async function routeTracks(context) {
  if (String(process.env.ENGINE) === '79') { // puppeteer 2.0 request interception breaks cross-origin fetches of the page: serve /tracks from a real local server instead
    const http = await import('node:http');
    const srv = http.createServer((req, res) => { res.writeHead((req.url.indexOf("/tracks/") === 0) ? 200 : 404, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }); res.end((req.url.indexOf("/tracks/") === 0) ? JSON.stringify(TRACKS) : '{}'); });
    await new Promise((ok, no) => { srv.once('error', no); srv.listen(11470, '127.0.0.1', ok); });
    srv.unref();
    return;
  }
  await context.route('http://127.0.0.1:11470/tracks/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(TRACKS) }));
}
export const menuDump = (page) => page.evaluate(() => {
  const roots = Array.from(document.querySelectorAll('[class*="player-container"] [class*="menu-layer"], [class*="player-container"] [class*="side-drawer-layer"], .modals-container > [class*="bottom-sheet"], [class*="portal-layer"]')).filter((e) => e.getBoundingClientRect().width > 1);
  return roots.map((r) => String(r.className).replace(/-\w{5}\b/g, '') + ' :: ' + Array.from(r.querySelectorAll('*')).filter((e) => /option|button|stepper|selected|column|item|season|episode|slider/.test(String(e.className)) && e.getBoundingClientRect().width > 1 && !e.querySelector('[class*="option"],[class*="button"]')).slice(0, 40).map((e) => String(e.className).replace(/-\w{5}\b/g, '').slice(0, 45) + '|' + (e.textContent || '').trim().slice(0, 14)).join(' ; '));
});
