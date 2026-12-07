// Runtime checks: AC-R1, R2, R4, plugin API surface, services.core alias, UI scale, performance mode, CSP enforcement.
import fs from 'node:fs';
import path from 'node:path';
import { suite, assert, eq } from '../lib/t.mjs';
import { launch, openApp, waitBoard, shot, hash } from '../lib/browser.mjs';
import { ARTIFACTS } from '../lib/paths.mjs';
import { saveNet } from '../lib/net.mjs';

const s = suite('boot');
const { browser, context } = await launch();
const { page, col } = await openApp(context);
await page.waitForTimeout(5000);

await s.check('AC-R1a', 'boots to the Board with live catalogs and no uncaught page errors', async () => {
  await page.waitForFunction(() => document.querySelectorAll('[class*="meta-item-link"]').length > 10, null, { timeout: 45000 }).catch(() => {});
  const n = await page.evaluate(() => document.querySelectorAll('[class*="meta-item-link"]').length);
  assert(n > 10, 'only ' + n + ' catalog items rendered');
  assert(col.errors.length === 0, 'page errors: ' + col.errors.join('\n'));
  assert(!(await page.evaluate(() => !!document.getElementById('etv-gate'))), 'gate splash still up');
  await shot(page, 'R1-board');
  return `${n} catalog items rendered, 0 pageerror events`;
});
await s.check('AC-R1b', 'window.core exists; core init OK (WASM from data URL in a Blob worker)', async () => {
  const r = await page.evaluate(async () => {
    const st = await window.core.getState('ctx').catch((e) => 'ERR ' + e);
    const main = await fetch('stremio-web-6.1.3/scripts/main.js').then((x) => x.status).catch((e) => 'fetch-file-blocked');
    return { hasCore: typeof window.core, dispatch: typeof window.core.dispatch, ctxKeys: st && typeof st === 'object' ? Object.keys(st).slice(0, 3) : st, main };
  });
  assert(r.hasCore === 'object' && r.ctxKeys[0] === 'profile', JSON.stringify(r));
  const workers = page.workers().map((w) => w.url());
  assert(workers.some((u) => u.startsWith('blob:')), 'no blob: worker among ' + JSON.stringify(workers));
  assert(!workers.some((u) => /^file:/.test(u)), 'file: worker used');
  const coreErrors = col.console.filter((c) => /panic|RuntimeError|CompileError|WebAssembly\.(instantiate|compile)/i.test(c.text));
  assert(!coreErrors.length, 'wasm errors: ' + JSON.stringify(coreErrors.slice(0, 2)));
  return JSON.stringify({ workers, ...r });
});
await s.check('AC-R1c', 'no CSP violations during boot', () => {
  assert(col.csp.length === 0, col.csp.join('\n'));
  return '0 CSP violation console messages';
});
await s.check('AC-R1d', 'initial focus on the Board is on a visible element (SPEC 3.3: first nav item)', async () => {
  const f = await page.evaluate(() => {
    const a = __etv.active();
    if (!a || a === document.body) return { none: true };
    const cs = getComputedStyle(a); const r = a.getBoundingClientRect();
    return { tag: a.tagName, cls: String(a.className).slice(0, 60), type: a.type, opacity: cs.opacity, w: r.width, h: r.height, href: a.getAttribute('href'), hash: location.hash };
  });
  assert(!f.none, 'no element focused');
  assert(f.opacity !== '0' && f.type !== 'file', 'initial focus is on an invisible element: ' + JSON.stringify(f));
  assert(f.href === '#/' || /nav/.test(f.cls), 'initial focus is not the first nav item: ' + JSON.stringify(f));
  return JSON.stringify(f);
});

await s.check('API-1', 'window.StremioEnhancedAPI has exactly the SPEC 4.7 keys', async () => {
  const want = ['info', 'warn', 'error', 'getSetting', 'getSettings', 'saveSetting', 'registerSettings', 'getRegisteredSettings', 'clearRegisteredSettings', 'onSettingsSaved',
    'showAlert', 'showPrompt', 'applyTheme', 'setHardwareAcceleration', 'getHardwareAcceleration', 'launchExternalPlayer', 'getExternalPlayerPaths',
    'isAvailable', 'getBackendInfo', 'command', 'setProperty', 'getProperty', 'stop', 'getPlaybackStats', 'getChapters', 'getPlayerPrefs', 'setShaderPreset', 'setThumbnailPreview', 'setChapterMarkers', 'setFrameInterpolation', 'setAspectRatio', 'requestThumbnail', 'onChaptersUpdated', 'onThumbnailReady',
    'mpv', 'shell', 'player',
    'enqueueDownloads', 'getDownloads', 'retryDownload', 'getAllDownloaded', 'scanImportable', 'importDownloaded', 'getDiskSpace', 'cancelDownload', 'showDownload', 'getDownloadsPath', 'chooseDownloadFolder', 'getDownloaded', 'deleteDownloaded', 'getLibraryServerUrl', 'onDownloadProgress'];
  const got = await page.evaluate(() => Object.keys(window.StremioEnhancedAPI));
  const missing = want.filter((k) => !got.includes(k)), extra = got.filter((k) => !want.includes(k));
  assert(!missing.length && !extra.length, `missing ${missing} extra ${extra}`);
  return `${got.length} keys match`;
});
await s.check('API-2', 'impossible functions resolve/reject as specified and never throw synchronously', async () => {
  const r = await page.evaluate(async () => {
    const A = window.StremioEnhancedAPI, out = {};
    const settle = async (n, f) => { try { const v = await f(); out[n] = { ok: v }; } catch (e) { out[n] = { err: String(e && e.message || e) }; } };
    const dl = ['enqueueDownloads', 'getDownloads', 'retryDownload', 'getAllDownloaded', 'scanImportable', 'importDownloaded', 'getDiskSpace', 'cancelDownload', 'showDownload', 'getDownloadsPath', 'chooseDownloadFolder', 'getDownloaded', 'deleteDownloaded', 'getLibraryServerUrl'];
    for (const n of dl) await settle(n, () => A[n]());
    await settle('onDownloadProgress', () => A.onDownloadProgress(() => {}));
    await settle('isAvailable', () => A.isAvailable());
    await settle('setHW', () => A.setHardwareAcceleration(false));
    await settle('getHW', () => A.getHardwareAcceleration());
    await settle('launchExternalPlayer', () => A.launchExternalPlayer({}));
    await settle('getExternalPlayerPaths', () => A.getExternalPlayerPaths());
    await settle('getChapters', () => A.getChapters());
    await settle('shell.setShaderPreset', () => A.shell.setShaderPreset('x'));
    await settle('shell.requestThumbnail', () => A.shell.requestThumbnail(1));
    await settle('shell.getPlaybackStats', () => A.shell.getPlaybackStats());
    await settle('mpv.set unknown', () => A.mpv.set('nonexistent-prop', 1));
    await settle('mpv.command unknown', () => A.mpv.command('nonexistent-cmd'));
    await settle('player.getState', () => A.player.getState());
    await settle('setAspectRatio', () => A.setAspectRatio('16:9'));
    await settle('getPlayerPrefs', () => A.getPlayerPrefs());
    return out;
  });
  for (const n of ['enqueueDownloads', 'getDownloads', 'retryDownload', 'getAllDownloaded', 'scanImportable', 'importDownloaded', 'getDiskSpace', 'cancelDownload', 'showDownload', 'getDownloadsPath', 'chooseDownloadFolder', 'getDownloaded', 'deleteDownloaded', 'getLibraryServerUrl']) {
    assert(r[n].err === 'Downloads are not available on webOS', n + ' -> ' + JSON.stringify(r[n]));
  }
  assert(r.isAvailable.ok === false, 'isAvailable ' + JSON.stringify(r.isAvailable));
  eq(r.getHW.ok, true); eq(r.setHW.ok, true);
  assert(r.launchExternalPlayer.ok && r.launchExternalPlayer.ok.success === false, JSON.stringify(r.launchExternalPlayer));
  eq(r.getChapters.ok, []);
  eq(r['shell.setShaderPreset'].ok, false);
  eq(r['shell.requestThumbnail'].ok, null);
  assert(r['player.getState'].ok && 'paused' in r['player.getState'].ok, 'player.getState keys: ' + JSON.stringify(r['player.getState']));
  const keys = Object.keys(r['player.getState'].ok).sort();
  const wantKeys = ['paused', 'time', 'duration', 'seeking', 'ended', 'path', 'tracks', 'sid', 'aid', 'vid', 'secondarySid'].sort();
  eq(keys, wantKeys, 'player.getState keys');
  return 'ok; getState keys=' + keys.join(',');
});
await s.check('S06', 'window.services.core alias: non-enumerable, transport.getState works (AniSkip compat)', async () => {
  const r = await page.evaluate(async () => {
    const d = Object.getOwnPropertyDescriptor(window.services, 'core');
    const st = await window.services.core.transport.getState('ctx');
    return { enumerable: d && d.enumerable, keys: Object.keys(window.services.core), hasProfile: !!st.profile, has: typeof window.services.core.dispatch };
  });
  assert(r.enumerable === false && r.hasProfile && r.keys.includes('transport'), JSON.stringify(r));
  return JSON.stringify(r);
});
await s.check('S05', 'history patch: pushState/replaceState fire hashchange (SPEC S05)', async () => {
  const r = await page.evaluate(() => new Promise((res) => {
    let n = 0; const f = () => { n++; };
    window.addEventListener('hashchange', f);
    history.pushState({}, '', '#/library'); history.replaceState({}, '', '#/');
    setTimeout(() => { window.removeEventListener('hashchange', f); res(n); }, 300);
  }));
  assert(r >= 1, 'no hashchange from pushState/replaceState (' + r + ')');
  return r + ' hashchange events';
});

// ---- CSP enforcement -----------------------------------------------------------------------------------
await s.check('AC-X2b', 'CSP is enforced: remote <script>, <object>/<embed>, <base>, form-action and non-whitelisted frames are blocked; inline script/eval allowed (plugin parity)', async () => {
  const before = col.csp.length;
  const r = await page.evaluate(async () => {
    const o = {};
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    // remote script
    const sc = document.createElement('script'); sc.src = 'https://example.com/x.js'; let loaded = 'pending'; sc.onload = () => { loaded = 'loaded'; }; sc.onerror = () => { loaded = 'blocked'; }; document.head.appendChild(sc);
    // object
    const ob = document.createElement('object'); ob.data = 'https://example.com/x.swf'; let objDone = 'pending'; ob.onerror = () => { objDone = 'blocked'; }; document.body.appendChild(ob);
    // base
    const b = document.createElement('base'); b.href = 'https://evil.example/'; document.head.appendChild(b); const a = document.createElement('a'); a.setAttribute('href', 'z'); o.baseResolved = a.href; b.remove();
    // frame not whitelisted
    const fr = document.createElement('iframe'); fr.src = 'https://example.com/'; let frameLoaded = 'pending'; fr.onload = () => { frameLoaded = 'loaded'; }; document.body.appendChild(fr);
    // inline script + eval allowed
    const inl = document.createElement('script'); inl.textContent = 'window.__inlineRan = 1;'; document.body.appendChild(inl);
    try { o.eval = (0, eval)('1+1'); } catch (e) { o.eval = 'ERR ' + e.message; }
    try { o.fnCtor = new Function('return 3')(); } catch (e) { o.fnCtor = 'ERR ' + e.message; }
    await wait(1500);
    o.script = loaded; o.inline = window.__inlineRan; o.frame = frameLoaded;
    fr.remove(); ob.remove(); sc.remove(); inl.remove();
    return o;
  });
  assert(r.script === 'blocked', 'remote script not blocked: ' + JSON.stringify(r));
  assert(r.inline === 1 && r.eval === 2 && r.fnCtor === 3, 'inline/eval blocked (plugins would break): ' + JSON.stringify(r));
  assert(!/^https:\/\/evil\.example/.test(r.baseResolved), '<base> hijack worked: ' + r.baseResolved);
  const newCsp = col.csp.slice(before);
  assert(newCsp.some((m) => /frame/i.test(m)), 'no frame-src violation reported for the non-whitelisted iframe: ' + newCsp.map((m) => m.slice(0, 80)).join(' | '));
  assert(newCsp.length >= 2, 'expected CSP violation console messages for the blocked items, got ' + newCsp.length);
  col.csp.length = before; // expected violations are not product errors
  return JSON.stringify(r) + ' ; violations reported: ' + newCsp.length + ' e.g. ' + newCsp[0].slice(0, 160);
});

// ---- UI scale / performance mode -----------------------------------------------------------------------
await s.check('SC-1', 'default device-local UI scale is 125% (CSS zoom 1.25, pref 1.25)', async () => {
  const r = await page.evaluate(() => ({ zoom: getComputedStyle(document.documentElement).zoom, pref: localStorage.getItem('enhancedtv.uiScale'), fn: window.EnhancedTV.uiScale() }));
  assert(r.zoom === '1.25' && r.pref === '1.25' && Number(r.fn) === 1.25, JSON.stringify(r));
  return JSON.stringify(r);
});
await s.check('SC-2', 'changing the TV UI scale re-applies zoom and does NOT touch the synced Stremio profile settings', async () => {
  const snap = () => page.evaluate(async () => { const st = await window.core.getState('ctx'); return JSON.stringify(st.profile.settings); });
  const before = await snap();
  const lsBefore = await page.evaluate(() => localStorage.getItem('profile'));
  await page.evaluate(() => { location.hash = '#/settings/enhanced/tv'; });
  await page.waitForSelector('#etv-scale-btn', { state: 'attached', timeout: 15000 });
  await page.evaluate(() => document.getElementById('etv-scale-btn').click());
  await page.waitForSelector('#etv-option-list .etv-option-row[data-value="1.5"]');
  await page.evaluate(() => document.querySelector('#etv-option-list .etv-option-row[data-value="1.5"]').click());
  await page.waitForTimeout(600);
  const r = await page.evaluate(() => ({ zoom: getComputedStyle(document.documentElement).zoom, pref: localStorage.getItem('enhancedtv.uiScale') }));
  assert(r.zoom === '1.5' && r.pref === '1.5', 'scale not applied: ' + JSON.stringify(r));
  const after = await snap();
  eq(after, before, 'profile settings changed after TV scale change');
  const lsAfter = await page.evaluate(() => localStorage.getItem('profile'));
  eq(lsAfter, lsBefore, 'localStorage.profile changed');
  assert(JSON.parse(before).interfaceScale === 100, 'interfaceScale in profile is not the untouched 100');
  // restore 125%
  await page.evaluate(() => document.getElementById('etv-scale-btn').click());
  await page.waitForSelector('#etv-option-list .etv-option-row[data-value="1.25"]');
  await page.evaluate(() => document.querySelector('#etv-option-list .etv-option-row[data-value="1.25"]').click());
  await page.waitForTimeout(400);
  return JSON.stringify(r) + ' profile settings identical before/after';
});
await s.check('SC-3', 'Stremio synced Interface scale and TV scale multiply (150% x 125%)', async () => {
  const st = await page.evaluate(async () => (await window.core.getState('ctx')).profile.settings);
  await page.evaluate((s) => window.core.dispatch({ action: 'Ctx', args: { action: 'UpdateSettings', args: { ...s, interfaceScale: 150 } } }), st);
  await page.waitForTimeout(800);
  const z = await page.evaluate(() => getComputedStyle(document.documentElement).zoom);
  await page.evaluate((s) => window.core.dispatch({ action: 'Ctx', args: { action: 'UpdateSettings', args: { ...s, interfaceScale: 100 } } }), st);
  await page.waitForTimeout(500);
  assert(Math.abs(Number(z) - 1.875) < 0.01, 'zoom with 150% x 125% = ' + z + ' (expected 1.875)');
  return 'zoom ' + z;
});
await s.check('PERF-1', 'performance mode default on: html.etv-perf, no backdrop-filter anywhere, no CSS animations/transitions running', async () => {
  await page.evaluate(() => { location.hash = '#/'; });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => {
    const cls = document.documentElement.classList.contains('etv-perf');
    let bf = 0, anim = 0, trans = 0, total = 0; const animated = [];
    for (const e of document.querySelectorAll('*')) {
      const cs = getComputedStyle(e); total++;
      if (cs.backdropFilter && cs.backdropFilter !== 'none') bf++;
      if (cs.animationName && cs.animationName !== 'none' && parseFloat(cs.animationDuration) > 0.01) { anim++; animated.push(String(e.className).slice(0, 50) + ':' + cs.animationName); }
      if (cs.transitionDuration && cs.transitionDuration.split(',').some((d) => parseFloat(d) > 0.01)) trans++;
    }
    return { cls, bf, anim, animated: animated.slice(0, 8), trans, total, pref: localStorage.getItem('enhancedtv.perfMode') };
  });
  assert(r.cls && r.pref === 'true', JSON.stringify(r));
  assert(r.bf === 0 && r.anim === 0 && r.trans === 0, 'perf mode leaves backdrop-filter/animation/transition active: ' + JSON.stringify(r));
  return JSON.stringify(r);
});
await s.check('PERF-2', 'performance mode toggle (TV page) turns the class off/on and persists', async () => {
  await page.evaluate(() => { location.hash = '#/settings/enhanced/tv'; });
  await page.waitForSelector('#etv-perf-toggle', { state: 'attached', timeout: 15000 });
  await page.evaluate(() => document.getElementById('etv-perf-toggle').click());
  const off = await page.evaluate(() => ({ cls: document.documentElement.classList.contains('etv-perf'), pref: localStorage.getItem('enhancedtv.perfMode') }));
  assert(!off.cls && off.pref === 'false', JSON.stringify(off));
  const bfOff = await page.evaluate(() => Array.from(document.querySelectorAll('*')).filter((e) => { const b = getComputedStyle(e).backdropFilter; return b && b !== 'none'; }).length);
  await page.evaluate(() => document.getElementById('etv-perf-toggle').click());
  const on = await page.evaluate(() => ({ cls: document.documentElement.classList.contains('etv-perf'), pref: localStorage.getItem('enhancedtv.perfMode') }));
  assert(on.cls && on.pref === 'true', JSON.stringify(on));
  return `off -> ${JSON.stringify(off)} (backdrop-filter elements on this page with perf off: ${bfOff}); on -> ${JSON.stringify(on)}`;
});

// ---- Reload persistence ----------------------------------------------------------------------------------
await s.check('AC-R4', 'reload keeps the Stremio profile/settings and all Enhanced keys', async () => {
  const st = await page.evaluate(async () => (await window.core.getState('ctx')).profile.settings);
  await page.evaluate((s) => window.core.dispatch({ action: 'Ctx', args: { action: 'UpdateSettings', args: { ...s, subtitlesSize: 150, hideSpoilers: true } } }), st);
  await page.waitForTimeout(1200);
  await page.evaluate(() => { localStorage.setItem('enhanced_list_columns', '1'); localStorage.setItem('enhanced_list_width', 'wide'); localStorage.setItem('enhancedtv.aspectRatio', '4:3'); });
  const keysBefore = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => /^(enhancedtv\.|enhanced_|enabledPlugins|currentTheme|checkForUpdatesOnStartup|profile$)/.test(k)).map((k) => [k, localStorage.getItem(k)])));
  assert(keysBefore.profile, 'profile was not persisted to localStorage after UpdateSettings');
  await page.reload({ waitUntil: 'load' });
  await waitBoard(page);
  await page.waitForTimeout(2500);
  const keysAfter = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => /^(enhancedtv\.|enhanced_|enabledPlugins|currentTheme|checkForUpdatesOnStartup|profile$)/.test(k)).map((k) => [k, localStorage.getItem(k)])));
  const settings = await page.evaluate(async () => { const x = (await window.core.getState('ctx')).profile.settings; return { subtitlesSize: x.subtitlesSize, hideSpoilers: x.hideSpoilers }; });
  const diffKeys = Object.keys({ ...keysBefore, ...keysAfter }).filter((k) => k !== 'profile' && keysBefore[k] !== keysAfter[k]); // profile is compared by its settings below (addon lastModified refreshes asynchronously)
  const jd = (a, b) => { try { const A = JSON.parse(a), B = JSON.parse(b); const out = []; const walk = (x, y, p) => { if (JSON.stringify(x) === JSON.stringify(y)) return; if (x && y && typeof x === 'object' && typeof y === 'object') { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], p + '.' + k); } else out.push(p + ': ' + JSON.stringify(x) + ' -> ' + JSON.stringify(y)); }; walk(A, B, ''); return out.slice(0, 6).join(' ; '); } catch { return 'n/a'; } };
  assert(diffKeys.length === 0, 'enhanced/profile keys differ after reload: ' + diffKeys.map((k) => k + ' [' + jd(keysBefore[k], keysAfter[k]) + ']').join(' | '));
  eq(settings, { subtitlesSize: 150, hideSpoilers: true });
  await page.evaluate((s) => window.core.dispatch({ action: 'Ctx', args: { action: 'UpdateSettings', args: { ...s, subtitlesSize: 100, hideSpoilers: false } } }), st);
  await page.waitForTimeout(500);
  return 'keys kept: ' + Object.keys(keysAfter).join(',') + '; settings after reload ' + JSON.stringify(settings);
});
await s.check('AC-R1e', 'no page errors and no CSP violations over the whole boot suite', () => {
  assert(col.errors.length === 0, col.errors.join('\n'));
  assert(col.csp.length === 0, col.csp.join('\n'));
  return '0 pageerror, 0 CSP violation (excluding the deliberate violations of AC-X2b)';
});
saveNet('boot', col);
await browser.close();

// ---- Gate (AC-R2) in current Chromium 108 with WebAssembly.validate stubbed -----------------------------
{
  const { browser: b2, context: c2 } = await launch({ initScript: "Object.defineProperty(navigator, 'userAgent', { get: function () { return 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/78.0.3904.108 Safari/537.36'; } });" });
  const { page: p2, col: col2 } = await openApp(c2, '', { waitBoard: false, waitUntil: 'commit' });
  await p2.waitForTimeout(3000);
  await s.check('AC-R2', 'gate: with navigator.userAgent stubbed to Chrome/78 (below the 79 floor) the unsupported screen shows and enhanced-tv does nothing', async () => {
    const r = await p2.evaluate(() => ({
      msg: document.getElementById('etv-gate-unsupported')?.textContent, flag: window.__ETV_UNSUPPORTED__,
      api: typeof window.StremioEnhancedAPI, etv: typeof window.EnhancedTV, core: typeof window.core, style: !!document.getElementById('etv-tv-style'),
      appChildren: document.getElementById('app')?.children.length, htmlCls: document.documentElement.className,
      scripts: Array.from(document.scripts).map((x) => x.src.split('/').slice(-2).join('/')),
    }));
    assert(/too old/.test(r.msg || '') && /webOS TV 6/.test(r.msg) && /Chromium 79/.test(r.msg) && /Chromium 78/.test(r.msg), 'message: ' + r.msg);
    assert(r.flag === true && r.api === 'undefined' && r.etv === 'undefined' && r.core === 'undefined', 'enhanced-tv/stremio ran: ' + JSON.stringify(r));
    assert(!r.appChildren, '#app rendered');
    assert(!/etv-(?!nogap|nofv|noscaleprop|noar)/.test(r.htmlCls), 'enhanced-tv touched <html> (beyond the gate capability classes): ' + r.htmlCls);
    assert(col2.errors.length === 0, 'page errors: ' + col2.errors.join('\n'));
    const text = await p2.evaluate(() => getComputedStyle(document.getElementById('etv-gate')).position);
    try { const cdp = await c2.newCDPSession(p2); const { data } = await Promise.race([cdp.send('Page.captureScreenshot'), new Promise((_, rej) => setTimeout(() => rej(new Error('shot timeout')), 8000))]); fs.mkdirSync(path.join(ARTIFACTS, 'shots'), { recursive: true }); fs.writeFileSync(path.join(ARTIFACTS, 'shots', 'R2-gate-stubbed.png'), Buffer.from(data, 'base64')); } catch (e) { /* screenshot is best effort */ }
    return JSON.stringify(r);
  });
  await b2.close();
}
s.finish();
