// Shared D-pad navigation audit (SPEC 9.4): reach (INV2), focus ring / visible focus (INV1), Back on sampled stops (INV3),
// page errors + CSP + INV-SB (INV4). Only arrow keys and Back are pressed here (never OK), so it is safe on a real account.
import { explore, expectedStops, unreached, readFocus } from './reach.mjs';
import { back, hash } from './beta2.mjs';
import { dpadTo } from './browser.mjs';

export const STOP_SEL = 'a[href], button, input:not([type="file"]):not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"]), [role="button"], [role="link"], [role="tab"], [role="switch"], [role="checkbox"], [role="option"], [class*="button-container"]';
// meta cards and other long virtualized lists: only the first N are required
export const LIST_SEL = 'a[class*="meta-item"], [class*="meta-item-container"], [class*="addon-container"], [class*="video-"], a[class*="stream-"]';


/** Marks the first visible element whose label (same format as reach.mjs) equals `want` with data-t-target. */
export const markByLabel = (page, want) => page.evaluate((want) => {
  document.querySelectorAll('[data-t-target]').forEach((e) => e.removeAttribute('data-t-target'));
  const sels = 'a[href], button, input, select, textarea, [tabindex], [role], [class*="button-container"]';
  const el = Array.from(document.querySelectorAll(sels)).find((e) => {
    const id = e.tagName + '.' + String(e.className).replace(/-[\w-]{5}\b/g, '').replace(/\b(selected|active|focused|checked)\b/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) + '|' + (e.getAttribute('title') || e.getAttribute('href') || '').slice(0, 30) + '|' + (e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    const r = e.getBoundingClientRect();
    return id === want && r.width > 1 && r.height > 1;
  });
  if (!el) return false;
  el.setAttribute('data-t-target', '1');
  return true;
}, want);

/** A human would steer toward the element: directed D-pad attempt (greedy toward it, rotating when stuck). */
export async function verifyMissing(page, miss, limit = 15) {
  const still = [], recovered = [];
  for (const label of miss.slice(0, limit)) {
    if (!(await markByLabel(page, label))) continue; // gone (virtualized / re-rendered)
    const ok = await dpadTo(page, '[data-t-target]', { max: 45, settle: 90 });
    (ok ? recovered : still).push(label);
  }
  await page.evaluate(() => document.querySelectorAll('[data-t-target]').forEach((e) => e.removeAttribute('data-t-target')));
  return { still, recovered, unverified: miss.slice(limit) };
}

export async function settle(page, ms = 1500) { await page.waitForTimeout(ms); }

/** Presses ArrowDown until something is focused (the TV user does the same). */
export async function ensureFocus(page) {
  for (let i = 0; i < 4; i++) { const f = await readFocus(page); if (f && f.vis) return f; await page.keyboard.press('ArrowDown'); await page.waitForTimeout(250); }
  return readFocus(page);
}

/**
 * route: { name, hash, ready (css, optional), prep (async fn), extraExpectedExclude (css), maxPresses, backSample (n) }
 * Returns { reached, expected, missing, violations, escapes, presses, back: [..], stateAfter }
 */
export async function auditRoute(S, route, { backSample = 6, max = 400 } = {}) {
  const { page } = S;
  const res = { name: route.name, reached: 0, expected: 0, missing: [], violations: [], escapes: [], presses: 0, back: [], notes: [] };
  if (route.hash) { await page.evaluate((h) => { location.hash = h; }, route.hash); }
  if (route.ready) { try { await page.waitForSelector(route.ready, { timeout: 20000 }); } catch (e) { res.notes.push('ready selector timeout: ' + route.ready); } }
  await settle(page, route.settle || 1800);
  if (route.prep) await route.prep(page, res);
  const f0 = await ensureFocus(page);
  if (!f0) { res.violations.push('no focus could be established'); return res; }
  const sel = route.stopSel || STOP_SEL;
  const exp0 = await expectedStops(page, sel, route.exclude || null);
  const r = await explore(page, { max: route.max || max, settle: 60, noRing: route.noRing, hazard: !!S.hazard, listRe: /metalink|meta-item|addon-container|stream-|video-|round/, listMax: 45 });
  const expAfter = await expectedStops(page, sel, route.exclude || null); // after scrolling the page may have changed
  const all = exp0.concat(expAfter);
  // virtualized lists: only the first 30 list items are required
  const listIds = await page.evaluate((ls) => Array.from(document.querySelectorAll(ls)).map((e, i) => i), LIST_SEL);
  void listIds;
  let expected = all;
  const leaves = new Map(); for (const e of expected) leaves.set(e.id + '@' + e.at, e);
  expected = Array.from(leaves.values());
  const isList = (id) => /meta-item|metalink|addon-container|video |stream-|poster|catalog/.test(id);
  const listE = expected.filter((e) => isList(e.id)); const keep = expected.filter((e) => !isList(e.id));
  const required = keep.concat(listE.slice(0, 30));
  const miss0 = unreached(required, r.visited);
  const v = miss0.length ? await verifyMissing(page, miss0) : { still: [], recovered: [], unverified: [] };
  const miss = v.still.concat(v.unverified);
  res.recovered = v.recovered.length;
  res.reached = r.visited.size; res.expected = required.length; res.presses = r.presses;
  res.missing = miss; res.violations = r.violations; res.escapes = r.escapes;
  res.visitedLabels = Array.from(r.visited.values());
  // INV3: Back on sampled stops
  if (backSample > 0 && !route.noBack) {
    const labels = Array.from(r.visited.keys());
    const picks = [];
    for (let i = 0; i < Math.min(backSample, labels.length); i++) picks.push(labels[Math.floor((i * labels.length) / Math.min(backSample, labels.length))]);
    for (const sig of picks) {
      // refocus the stop by its label match
      if (route.hash) { await page.evaluate((h) => { if (location.hash !== h) location.hash = h; }, route.hash); await settle(page, 700); }
      const ok = await page.evaluate((sig) => {
        const sels = 'a[href], button, input, select, textarea, [tabindex], [role], [class*="button-container"]';
        const want = sig.split('@')[0];
        const el = Array.from(document.querySelectorAll(sels)).find((e) => {
          const id = e.tagName + '.' + String(e.className).replace(/-[\w-]{5}\b/g, '').replace(/\b(selected|active|focused|checked)\b/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) + '|' + (e.getAttribute('title') || e.getAttribute('href') || '').slice(0, 30) + '|' + (e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24);
          return id === want && e.getBoundingClientRect().width > 0;
        });
        if (!el) return false; el.focus({ preventScroll: true }); return __etv.active() === el;
      }, sig);
      if (!ok) { res.back.push({ sig, result: 'could-not-refocus' }); continue; }
      const before = await page.evaluate(() => ({ h: location.hash, n: document.querySelectorAll('[data-etv-overlay]').length, a: (__etv.active() || {}).tagName, ae: (__etv.active() || {}).className }));
      await back(page); await page.waitForTimeout(600);
      const after = await page.evaluate(() => ({ h: location.hash, n: document.querySelectorAll('[data-etv-overlay]').length, a: (__etv.active() || {}).tagName, ae: (__etv.active() || {}).className, left: location.href.indexOf('index.html') < 0 }));
      const changed = before.h !== after.h || before.n !== after.n || before.a !== after.a || before.ae !== after.ae;
      res.back.push({ sig: sig.split('@')[0].slice(0, 50), changed, hash: after.h.slice(0, 24), overlays: after.n });
      if (after.left) res.violations.push('Back left the app');
      // exit confirm on Board: close it again
      if (after.n > before.n) { await back(page); await page.waitForTimeout(400); }
    }
  }
  return res;
}

export const summarize = (r) => `${r.name}: ${r.reached} stops reached / ${r.expected} expected in ${r.presses} presses (${r.recovered || 0} more reached by directed D-pad); missing ${r.missing.length}; INV1 ${r.violations.length}; back ${r.back.filter((b) => b.changed).length}/${r.back.length}`;
