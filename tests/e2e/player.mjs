// Playback through Stremio's real player route with a locally generated WebM served with Range (SPEC AC-P1, AC-P2):
// colour/media keys, Red panel, Stats HUD, aspect ratio, volume persistence, audio/subtitle menus, Back from the player.
import { suite, assert, eq } from '../lib/t.mjs';
import { launch, openApp, waitBoard, shot, focused, dpad, ok, back, remote, hash, collect, appInfo } from '../lib/browser.mjs';
import { ensureWebm, serveMedia } from '../lib/media.mjs';
import { saveNet } from '../lib/net.mjs';

const s = suite('player');
const webm = await ensureWebm();
const VTT = 'WEBVTT\n\n00:00:01.000 --> 00:00:06.000\nHello subtitle one\n\n00:00:07.000 --> 00:00:12.000\nSecond cue here\n';
const SRT = '1\n00:00:01,000 --> 00:00:06,000\nSecondary line A\n\n2\n00:00:07,000 --> 00:00:12,000\nSecondary line B\n';
const media = await serveMedia({ 'test.webm': { path: webm }, 'sub.vtt': { text: VTT, type: 'text/vtt' }, 'sub.srt': { text: SRT, type: 'application/x-subrip' } });
const info = await appInfo();
const SCALE1 = `try{ if(!localStorage.getItem('enhancedtv.uiScale')) localStorage.setItem('enhancedtv.uiScale','1'); }catch(e){}`;

async function openPlayer(page, { subtitles, state = 'visible' } = {}) {
  const stream = { url: media.url('test.webm'), ...(subtitles ? { subtitles } : {}) };
  const enc = await page.evaluate((st) => window.EnhancedTV.core.stremio.encodeStream(st), stream);
  assert(typeof enc === 'string' && enc.length > 5, 'encodeStream returned ' + enc);
  // Stremio's Player load effect does not re-run once the streaming-server settings arrive, so wait for them first.
  for (let i = 0; i < 60; i++) {
    const t = await page.evaluate(async () => { try { const st = await window.core.getState('streaming_server'); return st && st.settings && st.settings.type; } catch (e) { return 'ERR'; } });
    if (t && t !== 'Loading') break;
    await page.waitForTimeout(500);
  }
  await page.evaluate((e) => { location.hash = '#/player/' + encodeURIComponent(e); }, enc);
  await page.waitForSelector('video', { state, timeout: 30000 });
  return enc;
}
const vstate = (page) => page.evaluate(() => { const v = document.querySelector('video'); return v && { t: v.currentTime, paused: v.paused, dur: v.duration, rs: v.readyState, w: v.videoWidth, h: v.videoHeight, vol: v.volume, muted: v.muted, rate: v.playbackRate, err: v.error && v.error.code, ended: v.ended, rect: (() => { const r = v.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })() }; });
const overlayHas = (page, id) => page.evaluate((i) => !!document.getElementById(i), id);

async function suiteFor(label, launchOpts, extraChecks) {
  const { browser, context } = await launch(launchOpts);
  const page = await context.newPage();
  const col = collect(page);
  await page.goto(info.url, { waitUntil: 'load' });
  await waitBoard(page);
  await page.waitForTimeout(2500);
  try { await extraChecks({ page, col, context }); } finally { saveNet('player-' + label, col); await browser.close(); }
}

await suiteFor('html', { initScript: SCALE1 }, async ({ page, col }) => {
  await page.evaluate(() => { localStorage.removeItem('stremio_enhanced_volume_state'); });
  await page.evaluate(() => { location.hash = '#/calendar'; });
  await page.waitForTimeout(1000);
  const nonPlayerHash = '#/calendar';

  await s.check('AC-P1a', 'WebM over HTTP+Range via #/player/<core.encodeStream({url})>: currentTime passes 3 s and advances, no Stremio error overlay', async () => {
    await openPlayer(page);
    await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 3; }, null, { timeout: 45000 });
    const a = await vstate(page); await page.waitForTimeout(1500); const b = await vstate(page);
    assert(a.t > 3 && b.t > a.t && !b.paused && b.w === 480 && b.h === 270 && !b.err, JSON.stringify({ a, b }));
    const errTxt = await page.evaluate(() => { const e = document.querySelector('[class*="error-container"], [class*="player-container"] [class*="error"]'); return e ? e.textContent : null; });
    assert(!errTxt, 'player error overlay: ' + errTxt);
    const rangeHits = media.hits.filter((h) => h.name === 'test.webm' && h.range).length;
    await shot(page, 'P1-playing');
    return `t ${a.t.toFixed(2)} -> ${b.t.toFixed(2)}; ${b.w}x${b.h}; dur ${b.dur}; range requests ${rangeHits}; impl=` + (await page.evaluate(() => document.querySelector('video') ? 'HTMLVideo' : '?'));
  });

  await s.check('AC-P-fit', 'default aspect ratio: the <video> box fills the player container (stock stremio-video sets width/height 100% + object-fit contain); a 480x270 stream must not sit at its native size in a corner', async () => {
    const r = await page.evaluate(() => { const v = document.querySelector('video'); const b = v.getBoundingClientRect(); const p = v.parentElement.getBoundingClientRect(); return { video: [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)], container: [Math.round(p.width), Math.round(p.height)], inlineStyle: v.getAttribute('style'), etvAspect: v.getAttribute('data-etv-aspect'), pref: localStorage.getItem('enhancedtv.aspectRatio') }; });
    assert(r.video[2] >= r.container[0] - 2 && r.video[3] >= r.container[1] - 2, 'video box ' + JSON.stringify(r.video) + ' does not fill container ' + JSON.stringify(r.container) + '; inline style="' + r.inlineStyle + '" (src/ui/player.ts clearAspectStyles removes width/height/object-fit that stremio-video set)');
    return JSON.stringify(r);
  });

  await s.check('AC-P1b', 'Blue key opens the Stats overlay with non-empty resolution, buffer, implementation; Blue again closes it', async () => {
    await remote(page, 'BLUE'); await page.waitForTimeout(1500);
    assert(await overlayHas(page, 'etv-stats-hud'), 'stats HUD not shown');
    const kv = await page.evaluate(() => { const g = document.getElementById('etv-stats-body'); const o = {}; const c = Array.from(g.children); for (let i = 0; i < c.length; i += 2) o[c[i].textContent] = c[i + 1] && c[i + 1].textContent; return o; });
    const res = Object.entries(kv).find(([k]) => /resolution/i.test(k));
    assert(res && /480\s*[x×]\s*270/.test(res[1]), 'resolution row: ' + JSON.stringify(kv));
    assert(Object.entries(kv).some(([k, v]) => /implementation|player/i.test(k) && v), 'no implementation row: ' + JSON.stringify(kv));
    await shot(page, 'P1-stats');
    const t1 = await page.evaluate(() => document.getElementById('etv-stats-body').textContent); await page.waitForTimeout(2200);
    const t2 = await page.evaluate(() => document.getElementById('etv-stats-body').textContent);
    assert(t1 !== t2, 'stats not live-updating');
    await remote(page, 'BLUE'); await page.waitForTimeout(400);
    assert(!(await overlayHas(page, 'etv-stats-hud')), 'Blue did not close stats');
    return JSON.stringify(kv);
  });

  await s.check('AC-P1c', 'Red key opens the Enhanced panel; changing the aspect ratio alters the video box; Crop uses object-fit cover; persisted; Shift+A cycles with toast', async () => {
    const before = (await vstate(page)).rect;
    await remote(page, 'RED'); await page.waitForTimeout(500);
    assert(await overlayHas(page, 'etv-player-panel'), 'panel not shown');
    await shot(page, 'P1-red-panel');
    const rows = await page.evaluate(() => Array.from(document.querySelectorAll('#etv-player-panel .etv-panel-row')).map((r) => r.id + ':' + r.textContent.trim().slice(0, 40)));
    assert(rows.length >= 4, 'panel rows ' + rows);
    await page.evaluate(() => document.getElementById('etv-panel-aspect').focus()); await ok(page);
    await page.waitForSelector('#etv-option-list');
    const pick = async (v) => { await page.evaluate((v) => document.querySelector(`#etv-option-list .etv-option-row[data-value="${v}"]`).focus(), v); await ok(page); await page.waitForTimeout(500); };
    await pick('4:3');
    const r43 = (await vstate(page)).rect;
    const pref = await page.evaluate(() => localStorage.getItem('enhancedtv.aspectRatio'));
    // the "video box" must change vs default (video is 16:9 (480x270) so 4:3 differs)
    assert(JSON.stringify(r43) !== JSON.stringify(before) && pref === '4:3' && Math.abs(r43.w / r43.h - 4 / 3) < 0.05, `4:3 box ${JSON.stringify(r43)} vs default ${JSON.stringify(before)} pref=${pref}`);
    await page.evaluate(() => document.getElementById('etv-panel-aspect').focus()); await ok(page); await page.waitForSelector('#etv-option-list');
    await pick('fill');
    const fit = await page.evaluate(() => getComputedStyle(document.querySelector('video')).objectFit);
    assert(fit === 'cover', 'Crop to Fill object-fit=' + fit);
    await page.evaluate(() => document.getElementById('etv-panel-aspect').focus()); await ok(page); await page.waitForSelector('#etv-option-list');
    await pick('default');
    const rd = (await vstate(page)).rect;
    eq(rd, before, 'default restores the original box');
    await back(page); await page.waitForTimeout(300);
    assert(!(await overlayHas(page, 'etv-player-panel')), 'Back did not close the panel');
    assert((await hash(page)).startsWith('#/player'), 'Back closing the panel left the player');
    // Shift+A
    await page.keyboard.press('Shift+A'); await page.waitForTimeout(500);
    const p2 = await page.evaluate(() => ({ pref: localStorage.getItem('enhancedtv.aspectRatio'), toast: Array.from(document.querySelectorAll('.etv-toast, [class*="toast-item"]')).map((t) => t.textContent).join('|') }));
    assert(p2.pref && p2.pref !== 'default' && p2.toast, 'Shift+A: ' + JSON.stringify(p2));
    await page.evaluate(() => localStorage.setItem('enhancedtv.aspectRatio', 'default'));
    return `default ${JSON.stringify(before)} -> 4:3 ${JSON.stringify(r43)}; crop=${fit}; shift+A -> ${JSON.stringify(p2)}`;
  });

  await s.check('AC-P1d', 'Volume persistence round-trip (stremio_enhanced_volume_state): set -> stored -> new player instance restores it', async () => {
    await page.evaluate(() => { const v = document.querySelector('video'); v.volume = 0.37; v.muted = false; });
    await page.waitForTimeout(600);
    const st = await page.evaluate(() => localStorage.getItem('stremio_enhanced_volume_state'));
    const o = JSON.parse(st);
    assert(Math.abs(o.volume - 0.37) < 0.01, 'stored ' + st);
    await page.evaluate(() => { location.hash = '#/library'; });
    await page.waitForTimeout(800);
    await openPlayer(page);
    await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.readyState >= 2; }, null, { timeout: 30000 });
    await page.waitForTimeout(1200);
    const v = await vstate(page);
    assert(Math.abs(v.vol - 0.37) < 0.01, 'volume after reopen ' + v.vol);
    return `stored ${st}; restored ${v.vol}`;
  });

  await s.check('AC-N5a', 'media keys: Pause(19)/Play(415) change state only when needed; FF(417)/RW(412) seek; OK toggles play/pause when controls hidden', async () => {
    await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 2; }, null, { timeout: 30000 });
    await page.mouse.move(5, 5); // keep pointer out
    await page.evaluate(() => __etv.active() && __etv.active().blur()); // arrive like a real stream pick (focused card removed -> body)
    await remote(page, 'PAUSE'); await page.waitForTimeout(500);
    let v = await vstate(page); assert(v.paused, 'Pause key did not pause');
    await remote(page, 'PAUSE'); await page.waitForTimeout(400);
    v = await vstate(page); assert(v.paused, 'second Pause must not toggle back (only when state differs)');
    await remote(page, 'PLAY'); await page.waitForTimeout(500);
    v = await vstate(page); assert(!v.paused, 'Play key did not resume');
    await remote(page, 'PLAY'); await page.waitForTimeout(400);
    v = await vstate(page); assert(!v.paused, 'second Play must not toggle');
    const t0 = (await vstate(page)).t;
    await remote(page, 'FF'); await page.waitForTimeout(700);
    const t1 = (await vstate(page)).t;
    assert(t1 > t0 + 4, `FF did not seek forward: ${t0} -> ${t1}`);
    await remote(page, 'RW'); await page.waitForTimeout(700);
    const t2 = (await vstate(page)).t;
    assert(t2 < t1 - 4, `RW did not seek backward: ${t1} -> ${t2}`);
    // OK toggles when controls hidden
    await page.waitForTimeout(4500);
    const hidden = await page.evaluate(() => !!document.querySelector('[class*="player-container"][class*="overlayHidden"]'));
    const before = (await vstate(page)).paused;
    await ok(page); await page.waitForTimeout(500);
    const after = (await vstate(page)).paused;
    await ok(page); await page.waitForTimeout(400);
    assert(hidden ? before !== after : true, `OK with hidden=${hidden}: paused ${before} -> ${after}`);
    return `seek ${t0.toFixed(1)} -> FF ${t1.toFixed(1)} -> RW ${t2.toFixed(1)}; controlsHidden=${hidden}; OK toggled ${before}->${after}`;
  });

  await s.check('AC-N5b', 'Green(404)/Yellow(405) open the subtitles/audio menus (Stremio side menus); Back closes the menu before leaving the player', async () => {
    await openPlayer(page, { subtitles: [{ id: 'ext1', url: media.url('sub.vtt'), lang: 'eng' }] });
    await page.waitForFunction(() => document.querySelector('video')?.currentTime > 2, null, { timeout: 30000 });
    await page.evaluate(() => __etv.active() && __etv.active().blur());
    const menuCount = () => page.evaluate(() => document.querySelectorAll('[class*="menu-layer"], [class*="side-drawer"], [class*="menu-container"][class*="player"], [class*="control-bar-buttons-menu-container"] [class*="menu"]').length);
    const m0 = await menuCount();
    await remote(page, 'GREEN'); await page.waitForTimeout(900);
    const shotG = await shot(page, 'P1-green-subtitles');
    const m1 = await page.evaluate(() => ({ txt: Array.from(document.querySelectorAll('[class*="menu-layer"], [class*="side-drawer"]')).map((e) => e.textContent.slice(0, 80)).join('|'), n: document.querySelectorAll('[class*="menu-layer"], [class*="side-drawer"]').length }));
    assert(m1.n > 0, 'Green key did not open any menu layer: ' + JSON.stringify(m1));
    await back(page); await page.waitForTimeout(600);
    const stillPlayer = (await hash(page)).startsWith('#/player');
    const m2 = await page.evaluate(() => document.querySelectorAll('[class*="menu-layer"], [class*="side-drawer"]').length);
    assert(stillPlayer && m2 === 0, `Back should close only the menu: player=${stillPlayer} menus=${m2}`);
    // Yellow (audio menu): the generated fixture has no audio track (Playwright's ffmpeg has no audio encoders), Stremio disables the
    // audio menu without tracks, so that half is BLOCKED here and must be verified on a TV with real media.
    return `green menu: ${m1.txt.slice(0, 60)} ; yellow/audio menu: BLOCKED (no audio track in fixture)`;
  });

  await s.check('AC-N5c', 'Up/Down with controls hidden show the controls and focus a control-bar button', async () => {
    await page.evaluate(() => { location.hash = '#/calendar'; }); await page.waitForTimeout(800);
    await openPlayer(page);
    await page.waitForFunction(() => document.querySelector('video')?.currentTime > 1, null, { timeout: 30000 });
    await page.evaluate(() => __etv.active() && __etv.active().blur());
    await page.waitForTimeout(5500);
    const hidden = await page.evaluate(() => !!document.querySelector('[class*="player-container"][class*="overlayHidden"]'));
    await page.keyboard.press('ArrowUp'); await page.waitForTimeout(700);
    const st = await page.evaluate(() => ({ hiddenNow: !!document.querySelector('[class*="player-container"][class*="overlayHidden"]'), focus: __etv.active() && (__etv.active().className + '').slice(0, 60), tag: __etv.active() && __etv.active().tagName, inBar: !!(__etv.active() && __etv.active().closest('[class*="control-bar"]')) }));
    assert(hidden === true, 'controls were not hidden to begin with (cannot test); state=' + JSON.stringify(st));
    assert(!st.hiddenNow && st.inBar, 'ArrowUp: ' + JSON.stringify(st));
    await shot(page, 'P1-controls-focus');
    return JSON.stringify(st);
  });

  await s.check('AC-N3-step5', 'Back on the player (no overlay) leaves the player; Stop(413) also leaves (Stremio goes to the meta page or Board for a bare URL stream)', async () => {
    await page.evaluate(() => { location.hash = '#/calendar'; }); await page.waitForTimeout(800);
    await openPlayer(page);
    await page.waitForFunction(() => document.querySelector('video')?.currentTime > 1, null, { timeout: 30000 });
    await page.evaluate(() => __etv.active() && __etv.active().blur());
    await back(page); await page.waitForTimeout(1500);
    let h = await hash(page);
    assert(!h.startsWith('#/player'), 'Back did not leave the player: ' + h);
    const h1 = h;
    await page.evaluate(() => { location.hash = '#/calendar'; }); await page.waitForTimeout(800);
    await openPlayer(page);
    await page.waitForFunction(() => document.querySelector('video')?.currentTime > 1, null, { timeout: 30000 });
    await page.evaluate(() => __etv.active() && __etv.active().blur());
    await remote(page, 'STOP'); await page.waitForTimeout(1500);
    h = await hash(page);
    assert(!h.startsWith('#/player'), 'Stop did not leave the player: ' + h);
    return `Back -> "${h1}", Stop -> "${h}"`;
  });

  await s.check('AC-P3', 'secondary subtitles (P03): Red panel lists an external track; picking it renders the overlay text synced to time', async () => {
    await openPlayer(page, { subtitles: [{ id: 'ext1', url: media.url('sub.vtt'), lang: 'eng' }, { id: 'ext2', url: media.url('sub.srt'), lang: 'spa' }] });
    await page.waitForFunction(() => document.querySelector('video')?.currentTime > 1, null, { timeout: 30000 });
    await page.evaluate(() => __etv.active() && __etv.active().blur());
    await remote(page, 'RED'); await page.waitForTimeout(500);
    await page.evaluate(() => document.getElementById('etv-panel-secsubs').focus()); await ok(page);
    await page.waitForTimeout(1500);
    const lst = await page.evaluate(() => ({ overlay: document.querySelector('[data-etv-overlay="option-list"]')?.textContent, alert: document.querySelector('[data-etv-overlay="alert"]')?.textContent }));
    assert(lst.overlay, 'no option list for secondary subtitles: ' + JSON.stringify(lst));
    await shot(page, 'P3-secondary-list');
    const rows = await page.evaluate(() => Array.from(document.querySelectorAll('#etv-option-list .etv-option-row')).map((r) => r.getAttribute('data-value') + ':' + r.textContent.trim()));
    assert(rows.length >= 2, 'rows ' + rows);
    // pick the first non-"Off" entry
    await page.evaluate(() => { const r = Array.from(document.querySelectorAll('#etv-option-list .etv-option-row')).find((x) => !/off/i.test(x.textContent)); r.focus(); });
    await ok(page); await page.waitForTimeout(500);
    await back(page); await page.waitForTimeout(300);
    await page.waitForFunction(() => /Secondary line|Hello subtitle|Second cue/.test(document.getElementById('etv-secondary-subs')?.textContent || ''), null, { timeout: 15000 });
    const txt = await page.evaluate(() => document.getElementById('etv-secondary-subs').textContent);
    return `options ${rows.join(' | ')}; overlay "${txt}"`;
  });

  await s.check('AC-N5-focus-file-input', 'remote keys work when the player is entered from the Board with its initial focus: Red opens the Enhanced panel and FF seeks (initial focus must not be the hidden file input)', async () => {
    const pg = await page.context().newPage();
    await pg.goto(info.url, { waitUntil: 'load' }); await waitBoard(pg); await pg.waitForTimeout(2500);
    const active0 = await pg.evaluate(() => __etv.active().tagName + '.' + String(__etv.active().className).slice(0, 30));
    await openPlayer(pg);
    await pg.waitForFunction(() => document.querySelector('video')?.currentTime > 1, null, { timeout: 30000 });
    const active1 = await pg.evaluate(() => __etv.active().tagName + '.' + String(__etv.active().className).slice(0, 30));
    await remote(pg, 'RED'); await pg.waitForTimeout(800);
    const panel = await pg.evaluate(() => !!document.getElementById('etv-player-panel'));
    await back(pg); await pg.waitForTimeout(400);
    await remote(pg, 'PAUSE'); await pg.waitForTimeout(500);
    const t0 = (await vstate(pg)).t;
    await remote(pg, 'FF'); await pg.waitForTimeout(900);
    const t1 = (await vstate(pg)).t;
    await shot(pg, 'P-focus-file-input');
    await pg.close();
    assert(panel, `Red did nothing: focus at Board load was ${active0}, still ${active1} in the player`);
    assert(t1 > t0 + 4, `Red works but FF (417) does not seek while focus is on the hidden file input (${active1}): ${t0.toFixed(2)} -> ${t1.toFixed(2)}; Stremio's own shortcut handler ignores key events targeted at an <input>`);
    return `focus ${active0} -> ${active1}; panel opened; FF ${t0.toFixed(1)} -> ${t1.toFixed(1)}`;
  });

  await s.check('AC-N5-noerrors', 'player flows: no uncaught page errors, no CSP violations', () => {
    const errs = col.errors.filter((e) => !/play\(\) request was interrupted/i.test(e));
    assert(errs.length === 0, errs.join('\n'));
    assert(col.csp.length === 0, col.csp.join('\n'));
    return '0/0';
  });
});

// ---- AC-P2: webOS emulation ---------------------------------------------------------------------------------
const WEBOS_UA = 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 WebAppManager';
const FAKE_BRIDGE = `
  window.__lunaCalls = [];
  window.PalmServiceBridge = function () { var self = this; this.onservicecallback = null;
    this.call = function (uri, payload) { window.__lunaCalls.push({ uri: String(uri), payload: String(payload) }); };
    this.cancel = function () {}; };
  window.PalmSystem = window.PalmSystem || { identifier: 'io.github.jonathanmercutio2013.stremioenhancedtv', launchParams: '{}', platformBack: function () { window.__platformBack = (window.__platformBack || 0) + 1; }, activate: function () {}, deactivate: function () {}, setWindowProperty: function () {}, addBannerMessage: function () {}, show: function () {}, hide: function () {}, keyboardShow: function () {}, keyboardHide: function () {} };
  ${SCALE1}
`;
await suiteFor('webos', { userAgent: WEBOS_UA, initScript: FAKE_BRIDGE }, async ({ page, col }) => {
  await s.check('AC-P2a', 'webOS emulation: platform.isWebOS true, stremio-web reports platform "webos"->WebOsVideo selected (P4)', async () => {
    const r = await page.evaluate(() => ({ isWebOS: window.EnhancedTV.core.platform.isWebOS, chromium: window.EnhancedTV.core.platform.chromiumMajor, shim: typeof window.webOS?.service?.request, ua: navigator.userAgent.slice(0, 40) }));
    assert(r.isWebOS === true && r.shim === 'function', JSON.stringify(r));
    return JSON.stringify(r);
  });
  await s.check('AC-P2b', 'webOS emulation: player route selects WebOsVideo (Stats) and the bridge records luna://com.webos. calls (a fake bridge cannot decode media, so playback itself is a TV-only check)', async () => {
    await page.evaluate(() => { location.hash = '#/calendar'; });
    await page.waitForTimeout(800);
    await openPlayer(page, { state: 'attached' });
    await page.waitForTimeout(4000);
    const calls = await page.evaluate(() => window.__lunaCalls.map((c) => c.uri));
    const webos = calls.filter((u) => /^luna:\/\/com\.webos\./.test(u));
    assert(webos.length >= 1, 'no luna://com.webos. calls recorded; calls=' + JSON.stringify(calls.slice(0, 10)));
    await page.evaluate(() => __etv.active() && __etv.active().blur());
    await remote(page, 'BLUE'); await page.waitForTimeout(1500);
    const impl = await page.evaluate(() => { const g = document.getElementById('etv-stats-body'); if (!g) return null; const c = Array.from(g.children); for (let i = 0; i < c.length; i += 2) if (/implementation/i.test(c[i].textContent)) return c[i + 1].textContent; return g.textContent.slice(0, 200); });
    await shot(page, 'P2-webos-stats');
    assert(/WebOsVideo/i.test(impl || ''), 'stats implementation is "' + impl + '" (expected WebOsVideo)');
    return `luna calls: ${[...new Set(webos)].join(', ')}; implementation=${impl}`;
  });
  await s.check('AC-P2c', 'webOS emulation: luna calls reach the bridge with parameters (shim method/parameters/subscribe), no uncaught errors', async () => {
    const calls = await page.evaluate(() => window.__lunaCalls);
    assert(calls.every((c) => { try { JSON.parse(c.payload); return true; } catch { return false; } }), 'non-JSON payload: ' + JSON.stringify(calls.slice(0, 3)));
    assert(col.errors.length === 0, col.errors.join('\n'));
    assert(col.csp.length === 0, col.csp.join('\n'));
    return calls.slice(0, 6).map((c) => c.uri + ' ' + c.payload.slice(0, 60)).join(' ; ');
  });
});
media.close();
s.finish();
