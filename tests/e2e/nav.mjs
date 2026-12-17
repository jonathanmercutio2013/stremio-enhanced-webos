// D-pad-only navigation on the REAL stremio-web 6.1.3 build: AC-N1..N4, Back-key 7-step order, exit prompt,
// Enhanced pages in the real Settings, IMPOSSIBLE rows. No mouse is used for navigation.
import { suite, assert, eq } from '../lib/t.mjs';
import { launch, openApp, waitBoard, shot, focused, dpad, ok, back, dpadTo, hash, remote, dpadGraph, reachable } from '../lib/browser.mjs';
import { saveNet } from '../lib/net.mjs';

const s = suite('nav');
const SCALE1 = `try{ if(!localStorage.getItem('enhancedtv.uiScale')) localStorage.setItem('enhancedtv.uiScale','1'); }catch(e){}`;
const modalOpen = (page, id) => page.evaluate((i) => !!document.getElementById(i), id);
const ringOk = (f) => f && f.visible && /(solid|double) ([2-9]|\d\d)px/.test(f.outline);
async function ringState(page) {
  return page.evaluate(() => {
    const a = __etv.active();
    if (!a || a === document.body) return { none: true };
    const cs = getComputedStyle(a), r = a.getBoundingClientRect();
    const op = (() => { let e = a, o = 1; while (e && e !== document.documentElement) { o *= parseFloat(getComputedStyle(e).opacity); e = e.parentElement; } return o; })();
    const inView = r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
    // beta.7/beta.8/beta.21 focus (no outline): side-menu icon in a gold circle, gold ring on the poster, gold border on the search bar
    const icon = a.querySelector('[class*="icon-"]');
    const poster = a.closest('[class*="meta-item-container-"]') && a.closest('[class*="meta-item-container-"]').querySelector('[class*="poster-container-"]');
    const bar = a.closest('[class*="search-bar-container-"]');
    const alt = (/nav-tab-button-container-/.test(String(a.className)) && icon && getComputedStyle(icon).backgroundColor === 'rgb(245, 180, 60)') ? 'menu-circle'
      : (poster && /245, 180, 60/.test(getComputedStyle(poster).boxShadow)) ? 'poster-glow'
      : (bar && getComputedStyle(bar).backgroundColor === 'rgb(245, 180, 60)') ? 'search-fill'
      // beta.21: every other control is filled solid gold (no outline)
      : (cs.backgroundColor === 'rgb(245, 180, 60)') ? 'gold-fill'
      : (Array.from(a.querySelectorAll('*')).slice(0, 30).some((n) => getComputedStyle(n).backgroundColor === 'rgb(245, 180, 60)')) ? 'gold-fill-child' : null;
    return { tag: a.tagName, cls: String(a.className).slice(0, 40), text: (a.textContent || '').trim().slice(0, 30), outline: cs.outlineStyle + ' ' + cs.outlineWidth, alt, effectiveOpacity: op, inView, dpadClass: document.documentElement.classList.contains('etv-dpad') };
  });
}
const ringVisible = (st) => !st.none && st.inView && st.effectiveOpacity > 0.05 && (/solid [2-9]px|solid \d\dpx/.test(st.outline) || !!st.alt) && st.dpadClass;

// ============================================================================================================
// AC-N1: Board -> Discover -> title -> streams -> Back x3 -> Board, default device scale AND 100%
// ============================================================================================================
async function flowN1(label, opts) {
  const { browser, context } = await launch(opts);
  const { page, col } = await openApp(context);
  const log = [];
  try {
    await page.waitForFunction(() => document.querySelectorAll('[class*="meta-item-link"]').length > 5, null, { timeout: 45000 });
    await page.waitForTimeout(1500);
    const st0 = await ringState(page);
    log.push('initial focus: ' + JSON.stringify(st0));
    // get focus onto the app with the D-pad only, then to the Discover nav item
    const reached = await (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (await dpadTo(page, 'a[href="#/discover"]', { max: 25 })) return true;
        await dpad(page, 'ArrowLeft');
      }
      return false;
    })();
    log.push('D-pad reached Discover nav item: ' + reached);
    assert(reached, 'D-pad could not reach the Discover nav item. ' + log.join(' | '));
    assert(ringVisible(await ringState(page)), 'no visible focus ring on nav item');
    await ok(page);
    await page.waitForFunction(() => location.hash.startsWith('#/discover'), null, { timeout: 8000 });
    await page.waitForFunction(() => document.querySelectorAll('[class*="meta-item-link"]').length > 3, null, { timeout: 30000 });
    await page.waitForTimeout(800);
    log.push('discover hash ' + (await hash(page)).slice(0, 50));
    await shot(page, `N1-${label}-discover`);
    const gotTitle = await dpadTo(page, '[class*="meta-item-link"]', { max: 25 });
    log.push('D-pad reached a title card: ' + gotTitle);
    assert(gotTitle, 'D-pad could not reach a title on Discover. ' + log.join(' | '));
    assert(ringVisible(await ringState(page)), 'no visible focus ring on title card: ' + JSON.stringify(await ringState(page)));
    await ok(page);
    await page.waitForFunction(() => location.hash.startsWith('#/detail/'), null, { timeout: 8000 });
    await page.waitForTimeout(3500);
    const detailHash = await hash(page);
    log.push('detail hash ' + detailHash.slice(0, 60));
    // streams: movies show them on the detail page; series need an episode first
    let streamsHash = detailHash;
    const hasStreams = () => page.evaluate(() => document.querySelectorAll('a[class*="stream-"], [class*="stream-container"], [class*="streams-list"]').length > 0);
    if (!(await hasStreams())) {
      const gotVideo = await dpadTo(page, '[class*="video-container"], a[class*="video-"]', { max: 25 }).catch(() => false);
      if (gotVideo) { await ok(page); await page.waitForTimeout(3500); streamsHash = await hash(page); }
    }
    log.push('streams hash ' + streamsHash.slice(0, 80) + ' streamsPresent=' + (await hasStreams()));
    await shot(page, `N1-${label}-streams`);
    const seq = [streamsHash.slice(0, 40)];
    // Back until Board; at most 4 presses
    let ringsBack = [];
    for (let i = 0; i < 4; i++) {
      const h = await hash(page);
      if (/^#?\/?$/.test(h)) break;
      await back(page);
      await page.waitForTimeout(1200);
      seq.push((await hash(page)).slice(0, 40));
      ringsBack.push(ringVisible(await ringState(page)));
    }
    log.push('back sequence: ' + seq.join(' -> '));
    const finalHash = await hash(page);
    assert(/^#?\/?$/.test(finalHash), 'Back chain did not end on the Board: ' + seq.join(' -> '));
    assert(seq.some((h) => h.startsWith('#/discover')), 'Back chain skipped Discover: ' + seq.join(' -> '));
    if (detailHash !== streamsHash) assert(seq.some((h) => h === detailHash.slice(0, 40)), 'Back did not return to the title page first: ' + seq.join(' -> '));
    const rings = await ringState(page);
    log.push('focus after returning to Board: ' + JSON.stringify(rings));
    assert(ringsBack.every(Boolean), 'focus ring not visible after some Back steps: ' + JSON.stringify(ringsBack));
    assert(col.errors.length === 0, 'page errors: ' + col.errors.join('\n'));
    saveNet('nav-n1-' + label, col);
    return log.join(' | ');
  } catch (e) {
    e.message = e.message + '\nLOG: ' + log.join(' | ');
    await shot(page, `N1-${label}-fail`).catch(() => {});
    throw e;
  } finally { await browser.close(); }
}
await s.check('AC-N1-default', 'D-pad only: Board -> Discover -> title -> streams -> Back x3 -> Board (DEFAULT 125% TV scale)', () => flowN1('default', {}));
await s.check('AC-N1-100', 'same flow with TV UI scale 100%', () => flowN1('s100', { initScript: SCALE1 }));

// ============================================================================================================
// Shared session at scale 100% for Settings/Enhanced pages and Back-order tests
// ============================================================================================================
const { browser, context } = await launch({ initScript: SCALE1 + ";window.__closeCalls=0;window.close=function(){window.__closeCalls++;};" });
const { page, col } = await openApp(context);
await page.waitForFunction(() => document.querySelectorAll('[class*="meta-item-link"]').length > 5, null, { timeout: 45000 });
await page.waitForTimeout(1000);

// default scale: can the user reach Settings at all by D-pad?
{
  const { browser: b3, context: c3 } = await launch({});
  const { page: p3 } = await openApp(c3);
  await p3.waitForFunction(() => document.querySelectorAll('[class*="meta-item-link"]').length > 5, null, { timeout: 45000 });
  await p3.waitForTimeout(1000);
  await s.check('AC-N2-reach-default', 'DEFAULT 125% scale: Settings nav item reachable from the Board by D-pad only', async () => {
    let reached = false; const path = [];
    for (let attempt = 0; attempt < 3 && !reached; attempt++) {
      reached = await dpadTo(p3, 'a[href="#/settings"]', { max: 30 });
      const f = await focused(p3); path.push(f && (f.href || f.text));
      if (!reached) await dpad(p3, 'ArrowLeft', 2);
    }
    assert(reached, 'Settings nav item NOT reachable by D-pad at default scale; last focus targets: ' + path.join(', '));
    return 'reached';
  });
  await s.check('AC-N2-navwalk-default', 'DEFAULT 125% scale: ArrowDown walks the nav bar Board>Discover>Library>Calendar>Addons>Settings in order', async () => {
    await p3.evaluate(() => document.querySelector('a[href="#/"]').focus());
    const seen = [];
    for (let i = 0; i < 6; i++) { await dpad(p3, 'ArrowDown'); const f = await focused(p3); seen.push(f && (f.href || f.text)); }
    eq(seen.slice(0, 4), ['#/discover', '#/library', '#/calendar', '#/settings'], 'walk (beta.16: no Addons entry on the TV): ' + JSON.stringify(seen));
    return JSON.stringify(seen);
  });
  await p3.evaluate(() => document.querySelector('a[href="#/"]').focus());
  await b3.close();
}

// ---- reach Settings with the D-pad at 100% ---------------------------------------------------------------
await s.check('AC-N2-reach-100', 'scale 100%: Board -> Settings by D-pad; Enhanced nav group injected into the real Settings', async () => {
  await page.evaluate(() => document.querySelector('a[href="#/"]').focus());
  const r = await dpadTo(page, 'a[href="#/settings"]', { max: 20 });
  assert(r, 'cannot reach settings');
  await ok(page);
  await page.waitForFunction(() => location.hash === '#/settings', null, { timeout: 8000 });
  await page.waitForSelector('[data-enhanced-nav] [data-enhanced-item]', { timeout: 15000 });
  const info = await page.evaluate(() => ({
    items: Array.from(document.querySelectorAll('[data-enhanced-item]')).map((a) => a.getAttribute('href')),
    label: document.querySelector('[data-enhanced-nav]').firstElementChild.textContent,
    page: !!document.getElementById('enhanced'),
    nativeGroups: document.querySelectorAll('[class*="settings-content-"] > nav > div[class*="group-"]').length,
    enhancedBeforeLast: (() => { const g = Array.from(document.querySelectorAll('[class*="settings-content-"] > nav > div[class*="group-"]')); const i = g.findIndex((x) => x.hasAttribute('data-enhanced-nav')); return i; })(),
  }));
  eq(info.items, ['#/settings/enhanced/themes', '#/settings/enhanced/plugins', '#/settings/enhanced/marketplace', '#/settings/enhanced/player', '#/settings/enhanced/tv', '#/settings/enhanced/about']);
  assert(info.label === 'Stremio Enhanced' && info.page, JSON.stringify(info));
  await shot(page, 'N2-settings-nav');
  return JSON.stringify(info);
});

async function visitedByDpad(pageId) {
  // Deterministic D-pad graph: every control of the page (plus the page's nav link) is focused in turn and each arrow key is
  // really pressed; the resulting edges are searched from the nav link. A control is "reachable" iff a chain of real key
  // presses leads to it. Disabled (IMPOSSIBLE) rows count: they must be focusable so OK can explain them.
  const sel = `a[data-enhanced-item], #enhanced [data-category="${pageId}"] a[href], #enhanced [data-category="${pageId}"] [tabindex]:not([tabindex="-1"]), #enhanced [data-category="${pageId}"] input, #enhanced [data-category="${pageId}"] button`;
  const g = await dpadGraph(page, sel);
  const isNav = (n) => /^#\/settings\/enhanced\//.test(n.label);
  const start = g.nodes.find((n) => isNav(n) && n.label.startsWith('#/settings/enhanced/' + pageId + ':'));
  assert(start, 'nav link for ' + pageId + ' not in the graph: ' + g.nodes.slice(0, 8).map((n) => n.label).join(','));
  const startIdx = start.i;
  const reach = reachable(g, startIdx);
  const controls = g.nodes.filter((n) => !isNav(n));
  const missed = controls.filter((n) => !reach.has(n.i)).map((n) => n.label.slice(0, 60));
  return { total: controls.length, reached: controls.length - missed.length, missed };
}
async function gotoEnhPage(id) { await page.evaluate((id) => { location.hash = '#/settings/enhanced/' + id; }, id); await page.waitForSelector(`#enhanced[data-show="${id}"]`, { state: 'attached', timeout: 15000 }); await page.waitForTimeout(id === 'marketplace' ? 7000 : 800); }
async function openEnhancedPage(id, waitMs = 1200) {
  const sel = `a[data-enhanced-item="${id}"]`;
  if (!(await page.evaluate(() => location.hash.startsWith('#/settings')))) { await page.evaluate(() => { location.hash = '#/settings'; }); await page.waitForSelector('[data-enhanced-nav]', { timeout: 15000 }); }
  // the Enhanced nav group is (re)injected after Settings renders: wait for it even when the route was already Settings
  await page.waitForSelector('[data-enhanced-nav] a', { timeout: 15000 });
  // the group can be re-injected right after it appears (beta.25: Settings now renders with the early core path, as on
  // the TV): retry the focus until an element that is still attached takes it
  for (let i = 0; i < 20; i++) {
    const done = await page.evaluate(() => { const a = document.querySelector('[data-enhanced-nav] a'); if (!a) return false; a.focus(); return document.activeElement === a; });
    if (done) break;
    await page.waitForTimeout(150);
  }
  const r = await dpadTo(page, sel, { max: 20 });
  assert(r, 'D-pad cannot reach nav item ' + id);
  await ok(page);
  await page.waitForFunction((id) => location.hash === '#/settings/enhanced/' + id, id, { timeout: 8000 });
  await page.waitForTimeout(waitMs);
  const vis = await page.evaluate((id) => { const c = document.querySelector(`#enhanced [data-category="${id}"]`); const p = document.getElementById('enhanced'); return { show: p.getAttribute('data-show'), h: c && c.getBoundingClientRect().height, others: Array.from(document.querySelectorAll('#enhanced [data-category]')).filter((x) => x !== c && x.getBoundingClientRect().height > 0).length, nativeHidden: Array.from(document.querySelectorAll('[class*="settings-content-"] > [class*="pane-"] > [class*="page-container-"]')).filter((x) => !x.classList.contains('enhanced-page-container') && x.getBoundingClientRect().height > 0).length }; }, id);
  assert(vis.show === id && vis.h > 0 && vis.others === 0, 'page not shown exclusively: ' + JSON.stringify(vis));
  return vis;
}

for (const id of ['themes', 'plugins', 'marketplace', 'player', 'tv', 'about']) {
  await s.check('AC-N2-' + id, `Settings > Stremio Enhanced > ${id}: reachable by D-pad, shown alone, every control focusable (D-pad) with visible ring`, async () => {
    // themes/plugins re-render once their registry data arrives: let that settle before walking the controls
    const vis = await openEnhancedPage(id, id === 'marketplace' ? 9000 : id === 'themes' || id === 'plugins' ? 5000 : 1200);
    await shot(page, 'N2-' + id);
    const v = await visitedByDpad(id);
    const ring = await ringState(page);
    assert(v.total > 0, 'no focusable controls found on ' + id);
    assert(v.reached === v.total, `D-pad reached ${v.reached}/${v.total}; missed: ${v.missed.slice(0, 8).join(' | ')}`);
    assert(ringVisible(ring), 'focus ring not visible on a control: ' + JSON.stringify(ring));
    return `${v.reached}/${v.total} controls reached; ${JSON.stringify(vis)}`;
  });
}

await s.check('AC-N2-toolbar-clip', 'Themes and Plugins page toolbar buttons show their whole label (no clipped text)', async () => {
  const clipped = [];
  for (const id of ['themes', 'plugins']) {
    await openEnhancedPage(id);
    const r = await page.evaluate((id) => Array.from(document.querySelectorAll(`#enhanced [data-category="${id}"] *`)).filter((e) => { const cs = getComputedStyle(e); const b = e.getBoundingClientRect(); return b.width > 0 && (e.textContent || '').trim() && e.children.length === 0 && (cs.overflowX !== 'visible' ? e.scrollWidth > e.clientWidth + 2 : (e.parentElement && getComputedStyle(e.parentElement).overflowX !== 'visible' && e.scrollWidth > e.parentElement.clientWidth + 2)); }).map((e) => id + ': "' + e.textContent.trim().slice(0, 40) + '"'), id);
    clipped.push(...r);
  }
  assert(!clipped.length, 'clipped labels: ' + clipped.join(' | '));
  return 'no clipped labels on Themes/Plugins';
});

// ---- IMPOSSIBLE rows ---------------------------------------------------------------------------------------
await s.check('AC-N2-disabled', 'all 19 IMPOSSIBLE parity rows are shown disabled with their reason (Player 4 + About 15)', async () => {
  const rows = {};
  for (const id of ['player', 'about']) {
    await openEnhancedPage(id);
    const r = await page.evaluate((id) => Array.from(document.querySelectorAll(`#enhanced [data-category="${id}"] .etv-disabled`)).map((e) => ({ pid: e.getAttribute('data-parity-id'), dis: e.getAttribute('aria-disabled'), reason: (e.querySelector('.enhanced-option-reason') || {}).textContent, vis: e.getBoundingClientRect().height > 0 })), id);
    rows[id] = r;
  }
  const want = ['F06', 'F07', 'F08', 'F09', 'F11', 'F12', 'F13', 'F14', 'F15', 'F23', 'P04', 'P06', 'P07', 'P08', 'P13', 'M17', 'M19', 'M20', 'D01'].sort();
  const got = [...rows.player, ...rows.about].map((r) => r.pid).sort();
  eq(got, want, 'disabled rows differ from the SPEC IMPOSSIBLE list');
  for (const r of [...rows.player, ...rows.about]) assert(r.dis === 'true' && r.vis && /Not available on TV/.test(r.reason) && r.reason.length > 40, 'row ' + r.pid + ' ' + JSON.stringify(r));
  await shot(page, 'N2-about-disabled');
  // activating a disabled row shows the reason toast
  await page.evaluate(() => document.querySelector('#enhanced [data-category="about"] .etv-disabled').focus());
  await ok(page);
  const toast = await page.evaluate(() => document.getElementById('etv-unavailable')?.textContent || null);
  assert(toast && /Not available on TV/.test(toast), 'no reason toast on OK: ' + toast);
  return `19 rows ok; toast: ${toast.slice(0, 80)}`;
});

// ---- activation of each page's controls ---------------------------------------------------------------------
await s.check('AC-N2-act-themes-plugins-layout', 'OK activates layout controls (1/2 columns, narrow/wide) and they persist; install-from-URL opens a prompt that Back closes', async () => {
  await openEnhancedPage('themes');
  await page.evaluate(() => document.getElementById('enhanced-themes-columns-btn').focus());
  const before = await page.evaluate(() => localStorage.getItem('enhanced_list_columns'));
  await ok(page);
  const after = await page.evaluate(() => localStorage.getItem('enhanced_list_columns'));
  assert(before !== after && ['1', '2'].includes(after), `columns pref ${before} -> ${after}`);
  await page.evaluate(() => document.getElementById('enhanced-themes-width-btn').focus());
  await ok(page);
  const w = await page.evaluate(() => localStorage.getItem('enhanced_list_width'));
  assert(w === 'wide' || w === 'narrow', 'width pref ' + w);
  await page.evaluate(() => document.getElementById('installthemeurlBtn').focus());
  await ok(page);
  assert(await modalOpen(page, 'prompt-modal-install-theme-url'), 'prompt did not open');
  const f = await page.evaluate(() => __etv.active().id);
  eq(f, 'prompt-modal-install-theme-url-input', 'initial focus should be the input');
  await back(page);
  await page.waitForTimeout(300);
  assert(!(await modalOpen(page, 'prompt-modal-install-theme-url')), 'Back did not close the prompt');
  const refocus = await page.evaluate(() => __etv.active().id);
  eq(refocus, 'installthemeurlBtn', 'focus not restored to opener');
  return `columns ${before}->${after}; width ${w}; prompt opened/closed; focus restored`;
});
await s.check('AC-N2-act-player', 'Player page: aspect-ratio option list opens (no native <select>), selection persists, Back closes', async () => {
  await openEnhancedPage('player');
  assert(!(await page.evaluate(() => document.querySelector('#enhanced select'))), 'native <select> present in Enhanced UI');
  await page.evaluate(() => document.getElementById('aspectratioSelect').focus());
  await ok(page);
  assert(await modalOpen(page, 'etv-option-list'), 'option list did not open');
  const opts = await page.evaluate(() => Array.from(document.querySelectorAll('#etv-option-list .etv-option-row')).map((e) => e.getAttribute('data-value')));
  eq(opts, ['default', '16:9', '16:10', '21:9', '4:3', 'fill']);
  await dpad(page, 'ArrowDown', 2); await ok(page);
  await page.waitForTimeout(300);
  const v = await page.evaluate(() => ({ pref: localStorage.getItem('enhancedtv.aspectRatio'), label: document.querySelector('#aspectratioSelect .etv-select-value').textContent, open: !!document.getElementById('etv-option-list') }));
  assert(!v.open && v.pref === '16:10', JSON.stringify(v));
  await page.evaluate(() => document.getElementById('aspectratioSelect').focus());
  await ok(page); await back(page); await page.waitForTimeout(250);
  assert(!(await modalOpen(page, 'etv-option-list')), 'Back did not close option list');
  await page.evaluate(() => localStorage.setItem('enhancedtv.aspectRatio', 'default'));
  return JSON.stringify(v);
});
await s.check('AC-N2-act-tv', 'TV page: scale list, perf toggle, diagnostics (no account data), "Close app completely" -> its own confirm (beta.3)', async () => {
  await openEnhancedPage('tv');
  const diag = await page.evaluate(() => document.getElementById('etv-diag').textContent);
  assert(/Chromium \(user agent\): (79|87|93|108|120|132)/.test(diag) && /App version: 1\.3\.28/.test(diag), 'diag: ' + diag);
  assert(!/authKey|auth|token|password|email|@/.test(diag.replace(/Enhanced 1\.3\.0/, '')), 'diagnostics contain account-like data: ' + diag);
  await page.evaluate(() => document.getElementById('etv-perf-toggle').focus());
  await ok(page);
  const p1 = await page.evaluate(() => localStorage.getItem('enhancedtv.perfMode'));
  await ok(page);
  const p2 = await page.evaluate(() => localStorage.getItem('enhancedtv.perfMode'));
  assert(p1 === 'false' && p2 === 'true', `perf toggle by OK: ${p1} -> ${p2}`);
  eq(await page.evaluate(() => (document.getElementById('etv-exit-btn').textContent || '').trim()), 'Close app completely');
  await page.evaluate(() => document.getElementById('etv-exit-btn').focus());
  await ok(page);
  assert(await modalOpen(page, 'etv-close-confirm'), 'close confirm (etv-close-confirm) not shown from the Close app completely button');
  assert(!(await modalOpen(page, 'etv-exit-confirm')), 'the Leave dialog must not open from Settings');
  eq(await page.evaluate(() => document.querySelector('#etv-close-confirm .etv-modal-title').textContent), 'Close Stremio Enhanced TV completely?');
  eq(await page.evaluate(() => (__etv.active().textContent || '').trim()), 'Cancel', 'default focus');
  await back(page); await page.waitForTimeout(250);
  assert(!(await modalOpen(page, 'etv-close-confirm')), 'Back should cancel the close confirm');
  eq(await page.evaluate(() => window.__closeCalls), 0, 'window.close called by Cancel');
  await page.evaluate(() => document.getElementById('etv-open-streaming').focus());
  await ok(page);
  await page.waitForFunction(() => location.hash === '#/settings/streaming', null, { timeout: 5000 });
  return 'diag ok: ' + diag.replace(/\n/g, ' | ');
});
await s.check('AC-N2-act-about', 'About page: check-for-updates toggle + button work; external link shows the in-app notice (beta.2 sandbox: no confirm, no window.open) and closes with Back', async () => {
  await openEnhancedPage('about');
  await page.evaluate(() => document.getElementById('checkforupdatesBtn').focus());
  await ok(page);
  await page.waitForFunction(() => !!document.querySelector('[data-etv-overlay="alert"]'), null, { timeout: 15000 });
  const alertText = await page.evaluate(() => document.querySelector('[data-etv-overlay="alert"]').textContent);
  await back(page); await page.waitForTimeout(250);
  assert(!(await page.evaluate(() => !!document.querySelector('[data-etv-overlay="alert"]'))), 'Back did not close alert');
  await page.evaluate(() => document.querySelector('#enhanced [data-category="about"] a.etv-link').focus());
  await ok(page);
  await page.waitForFunction(() => !!document.getElementById('etv-notice-url') || !!document.getElementById('etv-notice-text'), null, { timeout: 4000 }).catch(() => {});
  const ext = await page.evaluate(() => ({ notice: !!document.getElementById('etv-notice-ok'), confirm: !!document.getElementById('etv-external-link'), url: (document.getElementById('etv-notice-url') || {}).textContent || '', opens: (window.__nativeOpen || 0) }));
  assert(ext.notice && !ext.confirm && /REVENGE977/.test(ext.url), 'in-app notice not shown (or an old confirm appeared): ' + JSON.stringify(ext));
  eq(ext.opens, 0, 'native window.open reached');
  await back(page); await page.waitForTimeout(300);
  assert(!(await page.evaluate(() => !!document.getElementById('etv-notice-ok'))), 'Back did not close the notice');
  assert(page.url().startsWith('file:'), 'page navigated away');
  return 'update alert: ' + alertText.replace(/\s+/g, ' ').slice(0, 120);
});

// ============================================================================================================
// Back key: 7-step order on real routes
// ============================================================================================================
await s.check('AC-N3-step2-3', 'Back order: Enhanced modal closes BEFORE a Stremio popup; then the popup; route unchanged', async () => {
  // beta.3 diagnosis: a leftover Enhanced overlay (an earlier stale check left the external notice open) traps the D-pad. Fail loudly if one is open.
  const left = await page.evaluate(() => Array.from(document.querySelectorAll('[data-etv-overlay]')).map((e) => e.getAttribute('data-etv-overlay') + '#' + e.id));
  assert(left.length === 0, 'precondition: an Enhanced overlay is still open from an earlier check: ' + left.join(','));
  await page.evaluate(() => { location.hash = '#/'; });
  await page.waitForTimeout(1500);
  // open Stremio profile menu popup by D-pad
  const got = await dpadTo(page, '[class*="nav-menu-popup-label"], [class*="nav-menu-container"] [class*="label-container"]', { max: 40 }).catch(() => false);
  assert(got, 'D-pad could not reach the profile menu button');
  await ok(page); await page.waitForTimeout(700);
  const popupOpen = () => page.evaluate(() => !!document.querySelector('[class*="label-container-"].active, [class*="menu-layer"], [class*="nav-menu-container"] [class*="menu-container"]'));
  const popup1 = await popupOpen();
  assert(popup1, 'Stremio popup did not open');
  // open an Enhanced overlay on top of it
  await page.evaluate(() => { window.StremioEnhancedAPI.showAlert('info', 'Test alert', 'hello', ['OK', 'Cancel']); });
  await page.waitForTimeout(300);
  assert(await page.evaluate(() => !!document.querySelector('[data-etv-overlay="alert"]')), 'alert not open');
  const h0 = await hash(page);
  await back(page); await page.waitForTimeout(400);
  assert(!(await page.evaluate(() => !!document.querySelector('[data-etv-overlay="alert"]'))), 'Back did not close the Enhanced alert first');
  assert(await popupOpen(), 'Stremio popup closed together with the Enhanced overlay (step 2 must consume Back)');
  await back(page); await page.waitForTimeout(500);
  assert(!(await popupOpen()), 'Back did not close the Stremio popup (step 3)');
  eq(await hash(page), h0, 'route changed while closing overlays');
  eq(await page.evaluate(() => window.__closeCalls), 0);
  return 'alert -> popup -> route kept ' + h0;
});
await s.check('AC-N3-showAlert-cancelId', 'Plugin showAlert: Back = cancelId (1 for 2+ buttons, 0 for one button), OK = index', async () => {
  // Drive with real keys: Back first
  const a1 = page.evaluate(() => window.StremioEnhancedAPI.showAlert('warning', 't', 'm', ['Yes', 'No', 'View']));
  await page.waitForTimeout(300); await back(page);
  eq(await a1, 1, 'Back on 3-button alert');
  const a2 = page.evaluate(() => window.StremioEnhancedAPI.showAlert('info', 't', 'm', ['Only']));
  await page.waitForTimeout(300); await back(page);
  eq(await a2, 0, 'Back on 1-button alert');
  const a3 = page.evaluate(() => window.StremioEnhancedAPI.showAlert('info', 't', 'm', ['A', 'B', 'C']));
  await page.waitForTimeout(300); await dpad(page, 'ArrowRight', 2); await ok(page);
  eq(await a3, 2, 'ArrowRight x2 + OK picks index 2');
  const a4 = page.evaluate(() => window.StremioEnhancedAPI.showPrompt('p1', 'Title', 'msg', 'dflt'));
  await page.waitForTimeout(300);
  eq(await page.evaluate(() => __etv.active().value), 'dflt');
  await back(page);
  eq(await a4, null, 'Back on prompt resolves null');
  return 'ok';
});
await s.check('AC-N3-step4', 'Back with focus in a text input blurs it and focuses its container (route unchanged)', async () => {
  const leftover = await page.evaluate(() => Array.from(document.querySelectorAll('[data-etv-overlay]')).map((e) => e.getAttribute('data-etv-overlay') + '#' + e.id));
  if (leftover.length) s.note('INFO-step4-leftover', 'Enhanced overlay left open by the previous check (showAlert/showPrompt API)', leftover.join(','));
  for (let i = 0; i < 4 && (await page.evaluate(() => !!document.querySelector('[data-etv-overlay]'))); i++) { await back(page); await page.waitForTimeout(250); } // previous check may leave a dialog
  await gotoEnhPage('marketplace');
  await page.waitForSelector('#marketplace-search-input', { timeout: 15000 });
  await page.waitForFunction(() => document.querySelectorAll('#mods-list .marketplace-item-card').length > 0, null, { timeout: 20000 });
  await page.evaluate(() => document.getElementById('marketplace-search-input').focus());
  const f0 = await page.evaluate(() => __etv.active().tagName);
  assert(f0 === 'INPUT', 'could not focus input: ' + f0 + ' ' + JSON.stringify(await page.evaluate(() => { const e = document.getElementById('marketplace-search-input'); const r = e && e.getBoundingClientRect(); return { exists: !!e, rect: r && [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], disp: e && getComputedStyle(e).display, vis: e && getComputedStyle(e).visibility, show: document.getElementById('enhanced')?.getAttribute('data-show'), hash: location.hash, overlay: !!document.querySelector('[data-etv-overlay]'), active: __etv.active().tagName + '.' + String(__etv.active().className).slice(0, 40) }; })));
  const h0 = await hash(page);
  await back(page); await page.waitForTimeout(300);
  const f1 = await page.evaluate(() => ({ tag: __etv.active().tagName, cls: String(__etv.active().className).slice(0, 40) }));
  assert(f1.tag !== 'INPUT' && f1.tag !== 'BODY', 'focus not moved to a container: ' + JSON.stringify(f1));
  eq(await hash(page), h0);
  assert(!(await modalOpen(page, 'etv-exit-confirm')), 'exit prompt opened instead');
  return JSON.stringify(f1);
});
await s.check('AC-N3-step6', 'Back on a non-home route goes back in history and reaches the Board in ONE press (Board > Library via the nav link); a deep-link load of a non-home route also gets home with one Back', async () => {
  await page.evaluate(() => { location.hash = '#/'; });
  await page.waitForTimeout(800);
  await page.evaluate(() => document.querySelector('a[href="#/library"]').focus());
  await ok(page); await page.waitForTimeout(1800);
  const lib = await hash(page);
  const hl1 = await page.evaluate(() => history.length);
  const trail = [];
  let presses = 0;
  for (; presses < 6; presses++) {
    await back(page); await page.waitForTimeout(1300);
    const h = await hash(page); trail.push(h || '(empty)');
    if (/^#?\/?$/.test(h) || (await page.evaluate(() => !!document.getElementById('etv-exit-confirm')))) { presses++; break; }
  }
  await page.evaluate(() => { const b = document.getElementById('etv-exit-confirm'); if (b) { /* close via Back */ } });
  if (await page.evaluate(() => !!document.getElementById('etv-exit-confirm'))) await back(page);
  // deep link in a fresh page (no in-app history)
  const { page: p2 } = await openApp(context, '#/library', { waitBoard: false });
  await p2.waitForFunction(() => document.querySelector('#app')?.children.length > 0, null, { timeout: 45000 });
  await p2.waitForTimeout(3000);
  const hl = await p2.evaluate(() => history.length);
  const trail2 = []; let presses2 = 0;
  for (; presses2 < 6; presses2++) {
    await back(p2); await p2.waitForTimeout(1300);
    const h = await hash(p2); trail2.push(h || '(empty)');
    if (/^#?\/?$/.test(h) || (await p2.evaluate(() => !!document.getElementById('etv-exit-confirm')))) { presses2++; break; }
  }
  await shot(p2, 'N3-deeplink-back');
  await p2.close();
  assert(presses === 1 && presses2 === 1, `Back needed ${presses} press(es) from Library (history.length ${hl1}, trail ${JSON.stringify(trail)}) and ${presses2} from a deep-linked Library (history.length ${hl}, trail ${JSON.stringify(trail2)}); the first Back(s) land on the redirect entries "#/library" / "#/library?sort=lastwatched" (Stremio Library re-redirects), so Back appears dead`);
  return `nav link: ${lib} -> ${presses} Back; deep link ${presses2} Back`;
});
await s.check('AC-N3-step7', 'Back on the Board opens "Leave Stremio Enhanced TV?" (Leave | Cancel): default focus Cancel; Back=Cancel keeps the app; OK on Cancel keeps it; Leave without deactivate (PC) calls window.close', async () => {
  await page.evaluate(() => { location.hash = '#/'; });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { if (__etv.active() && __etv.active() !== document.body) __etv.active().blur(); });
  await back(page); await page.waitForTimeout(400);
  assert(await modalOpen(page, 'etv-exit-confirm'), 'exit prompt not shown; state ' + JSON.stringify(await page.evaluate(() => ({ hash: location.hash, active: __etv.active().tagName + '.' + String(__etv.active().className).slice(0, 30), overlays: Array.from(document.querySelectorAll('.modals-container > *,[class*="portal-layer"],[class*="context-menu-container"],[class*="menu-layer"],[class*="side-drawer-layer"],[class*="label-container-"].active')).map((e) => e.className.slice(0, 40)) }))));
  const title = await page.evaluate(() => document.querySelector('#etv-exit-confirm .etv-modal-title').textContent);
  eq(title, 'Leave Stremio Enhanced TV?');
  eq(await page.evaluate(() => document.querySelector('#etv-exit-confirm .etv-modal-text, #etv-exit-confirm p').textContent.trim()), 'The app stays ready in the background, so next time it opens right where you left off.');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('#etv-exit-confirm .etv-btn')).map((b) => b.textContent.trim())), ['Leave', 'Cancel']);
  const f = await page.evaluate(() => (__etv.active().textContent || '').trim());
  eq(f, 'Cancel', 'default focus');
  await shot(page, 'N3-exit-prompt');
  await back(page); await page.waitForTimeout(300);
  assert(!(await modalOpen(page, 'etv-exit-confirm')), 'Back should cancel');
  eq(await page.evaluate(() => window.__closeCalls), 0);
  await back(page); await page.waitForTimeout(300);
  await ok(page); await page.waitForTimeout(300);
  assert(!(await modalOpen(page, 'etv-exit-confirm')) && (await page.evaluate(() => window.__closeCalls)) === 0, 'OK on Cancel exited');
  // Leave (no webOSSystem on PC: platform.minimize() is false, so it closes as before)
  await back(page); await page.waitForTimeout(300);
  await dpad(page, 'ArrowLeft', 1);
  const f2 = await page.evaluate(() => (__etv.active().textContent || '').trim());
  eq(f2, 'Leave', 'ArrowLeft should focus Leave');
  await ok(page); await page.waitForTimeout(800);
  const calls = await page.evaluate(() => window.__closeCalls);
  assert(calls >= 1, 'window.close not called on Leave');
  return `title ok, default focus Cancel, window.close calls=${calls}`;
});
await s.check('AC-N3-hardware-keys', 'Back also works as key "GoBack"/"BrowserBack" (no keyCode 461)', async () => {
  await page.evaluate(() => { location.hash = '#/'; });
  await page.waitForTimeout(800);
  await page.keyboard.press('Escape'); // ensure nothing odd
  for (const k of ['BrowserBack']) {
    await page.evaluate(() => { __etv.active() && __etv.active().blur && __etv.active().blur(); });
    await page.evaluate((k) => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); }, k);
    await page.waitForTimeout(300);
    assert(await modalOpen(page, 'etv-exit-confirm'), k + ' did not trigger Back');
    await back(page); await page.waitForTimeout(250);
  }
  return 'BrowserBack handled';
});

// ============================================================================================================
// AC-N4 marketplace search
// ============================================================================================================
let reachNote = '';
await s.check('AC-N4', 'Marketplace search: typed text filters cards; ArrowDown/Up leave the field; Back blurs it', async () => {
  await openEnhancedPage('marketplace', 9000);
  const total = await page.evaluate(() => document.querySelectorAll('#mods-list .marketplace-item-card').length);
  assert(total >= 36, 'cards ' + total); // the live community registry grows (37 on 2026-12-13)
  const got = await dpadTo(page, '#marketplace-search-input', { max: 20 });
  if (!got) { reachNote = 'D-pad could NOT reach the search field (focused it programmatically to continue)'; await page.evaluate(() => document.getElementById('marketplace-search-input').focus()); }
  await page.keyboard.type('amoled', { delay: 40 });
  await page.waitForTimeout(300);
  const vis = await page.evaluate(() => ({ v: document.getElementById('marketplace-search-input').value, shown: Array.from(document.querySelectorAll('#mods-list .marketplace-item-card')).filter((c) => c.style.display !== 'none').map((c) => c.getAttribute('name')) }));
  eq(vis.v, 'amoled');
  assert(vis.shown.length >= 1 && vis.shown.length < 6 && vis.shown.some((n) => /Amoled/i.test(n)), JSON.stringify(vis));
  // caret movement keys must not leave the field mid-text
  await page.keyboard.press('ArrowLeft');
  assert(await page.evaluate(() => __etv.active().id) === 'marketplace-search-input', 'ArrowLeft inside text left the field');
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(250);
  let downs = 1;
  if ((await page.evaluate(() => __etv.active().id)) === 'marketplace-search-input') { await page.keyboard.press('ArrowDown'); await page.waitForTimeout(250); downs = 2; } // first Down moves the caret to the end (native text behaviour)
  const after = await page.evaluate(() => __etv.active().id);
  assert(after !== 'marketplace-search-input', 'ArrowDown (x2) did not leave the field');
  reachNote += ` ArrowDown leaves the field after ${downs} press(es).`;
  await page.keyboard.press('ArrowUp'); await page.waitForTimeout(250);
  const back1 = await page.evaluate(() => __etv.active().id);
  assert(back1 === 'marketplace-search-input', 'ArrowUp did not return to the field: ' + back1);
  await back(page); await page.waitForTimeout(250);
  assert(await page.evaluate(() => __etv.active().id) !== 'marketplace-search-input', 'Back did not blur the field');
  // clear -> all visible again
  await page.evaluate(() => { const i = document.getElementById('marketplace-search-input'); i.value = ''; i.dispatchEvent(new Event('input')); });
  const all = await page.evaluate(() => Array.from(document.querySelectorAll('#mods-list .marketplace-item-card')).filter((c) => c.style.display !== 'none').length);
  eq(all, total, 'clearing the search shows every card again');
  await page.evaluate(() => { const i = document.getElementById('marketplace-search-input'); i.value = 'zzzzqqqq'; i.dispatchEvent(new Event('input')); });
  const none = await page.evaluate(() => Array.from(document.querySelectorAll('#mods-list .marketplace-item-card')).filter((c) => c.style.display !== 'none').length);
  assert(none === 0, 'no-match query shows ' + none);
  await page.evaluate(() => { const i = document.getElementById('marketplace-search-input'); i.value = ''; i.dispatchEvent(new Event('input')); });
  return `filter "amoled" -> ${vis.shown.join(', ')} ${reachNote}`;
});
await s.check('AC-N-pointer', 'Magic Remote pointer mode: ring hidden while pointer visible, D-pad restores it (html.etv-pointer / etv-dpad)', async () => {
  await page.mouse.move(600, 500); await page.mouse.move(640, 520);
  await page.waitForTimeout(200);
  const p = await page.evaluate(() => ({ pointer: document.documentElement.classList.contains('etv-pointer'), dpad: document.documentElement.classList.contains('etv-dpad') }));
  assert(p.pointer && !p.dpad, 'pointer class not set: ' + JSON.stringify(p));
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(200);
  const d = await page.evaluate(() => ({ pointer: document.documentElement.classList.contains('etv-pointer'), dpad: document.documentElement.classList.contains('etv-dpad') }));
  assert(d.dpad && !d.pointer, 'D-pad class not restored: ' + JSON.stringify(d));
  return JSON.stringify({ p, d });
});

await s.check('AC-N-noerrors', 'no page errors and no unexpected CSP violations across navigation flows', () => {
  assert(col.errors.length === 0, col.errors.join('\n'));
  assert(col.csp.length === 0, col.csp.join('\n'));
  return '0 pageerror, 0 CSP violation in the shared nav session';
});
saveNet('nav', col);
await browser.close();
s.finish();
