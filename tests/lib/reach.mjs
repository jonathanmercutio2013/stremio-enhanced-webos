// Breadth-first reach tool (SPEC 9.4 AC-NAV-INV2): from the current focus, presses arrow keys, learns the focus graph
// (stop signature -> {key: stop}), and keeps walking toward the nearest stop with an untried arrow until every
// reachable stop was seen or the press budget (default 400) is spent. Also records INV1 violations (focus not on a visible element).
export const SIG_FN = `(function(){
  var a = (window.__etv && window.__etv.active) ? window.__etv.active() : document.activeElement;
  if (!a || a === document.body || a === document.documentElement) return null;
  var r = a.getBoundingClientRect();
  var cs = getComputedStyle(a);
  var vis = r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  var id = a.tagName + '.' + String(a.className).replace(/-[\\w-]{5}\\b/g, '').replace(/\\b(selected|active|focused|checked)\\b/g, '').replace(/\\s+/g, ' ').trim().slice(0, 40) + '|' + (a.getAttribute('title') || a.getAttribute('href') || '').slice(0, 30) + '|' + (a.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 24);
  var scrolled = 0;
  return { sig: id + '@' + Math.round(r.x / 8) + ',' + Math.round(r.y / 8), vis: vis, label: id, ring: /^rgba?\\(245, 180, 60/.test(cs.backgroundColor) /* beta.21: filled gold */ || (!!a.closest('[class*="search-bar-container"]') && /^rgba?\\(245, 180, 60/.test(getComputedStyle(a.closest('[class*="search-bar-container"]')).backgroundColor)) || (/nav-tab-button/.test(String(a.className)) && !!a.querySelector('[class*="icon-"]') && /^rgba?\\(245, 180, 60/.test(getComputedStyle(a.querySelector('[class*="icon-"]')).backgroundColor)) || (!!a.closest('[class*="meta-item-container"]') && !!a.closest('[class*="meta-item-container"]').querySelector('[class*="poster-container"]') && getComputedStyle(a.closest('[class*="meta-item-container"]').querySelector('[class*="poster-container"]')).boxShadow !== 'none') || cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 || cs.boxShadow !== 'none' || (/slider-container/.test(String(a.className)) && !!a.querySelector('[class*="thumb-"]') && getComputedStyle(a.querySelector('[class*="thumb-"]')).boxShadow !== 'none') /* beta.11: the bar marks its handle */ };
})()`;

export const readFocus = (page) => page.evaluate(SIG_FN);

/** Signatures (same format) of all visible elements matching `sel`, using the element's own geometry. */
export const expectedStops = (page, sel, excludeSel) => page.evaluate(({ sel, excludeSel }) => {
  const out = [];
  document.querySelectorAll(sel).forEach((a) => {
    if (excludeSel && a.matches(excludeSel)) return;
    if (a.querySelector(sel)) return; // leaf stops only
    const r = a.getBoundingClientRect(); const cs = getComputedStyle(a);
    if (r.width <= 1 || r.height <= 1 || cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) === 0) return;
    if (a.disabled || a.classList.contains('disabled') || (a.className && /(^|\s)disabled/.test(String(a.className))) || a.closest('[inert]') || a.getAttribute('aria-hidden') === 'true') return;
    if (a.tagName === 'INPUT' && a.type === 'file') return;
    if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return;
    const id = a.tagName + '.' + String(a.className).replace(/-[\w-]{5}\b/g, '').replace(/\b(selected|active|focused|checked)\b/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) + '|' + (a.getAttribute('title') || a.getAttribute('href') || '').slice(0, 30) + '|' + (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    out.push({ id, at: Math.round(r.x / 8) + ',' + Math.round(r.y / 8) });
  });
  return out;
}, { sel, excludeSel: excludeSel || null });

const KEYS = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];

/**
 * opts: { max=400, settle=80, onStep(async ({key, from, to})), within: (sig)=>bool (stay-inside check, called with the label),
 *         stopWhen(async)=>bool }
 * Returns { visited:Map(sig->label), presses, violations:[], escapes:[], edges }
 */
export async function explore(page, opts = {}) {
  const max = opts.max || 400, settle = opts.settle || 80;
  const edges = new Map(); const visited = new Map();
  const violations = []; const escapes = [];
  let presses = 0;
  let cur = await readFocus(page);
  if (!cur) return { visited, presses, violations: ['no initial focus'], escapes, edges };
  visited.set(cur.sig, cur.label); edges.set(cur.sig, {});
  const pathTo = (from, goalFn) => { // BFS in the known graph
    const prev = new Map([[from, null]]); const q = [from];
    while (q.length) {
      const c = q.shift();
      if (c !== from && goalFn(c)) { const p = []; let x = c; while (prev.get(x)) { p.unshift(prev.get(x).key); x = prev.get(x).from; } return p; }
      const e = edges.get(c) || {};
      for (const k of KEYS) { const t = e[k]; if (t && !prev.has(t)) { prev.set(t, { from: c, key: k }); q.push(t); } }
    }
    return null;
  };
  const HAZ = `(function(){ var a = document.activeElement; return !!a && (a.tagName === 'SELECT' || (a.tagName === 'INPUT' && /^(range|number|date|time|datetime-local|month|week)$/.test(a.type))); })()`;
  const press = async (k) => {
    // arrows would change the value of a native select / range / number input: leave it with Tab instead (real-account safety)
    if (opts.hazard && await page.evaluate(HAZ)) { await page.keyboard.press('Tab'); presses++; await page.waitForTimeout(settle); const f2 = await readFocus(page); if (opts.onStep) await opts.onStep({ key: 'Tab', from: cur, to: f2 }); return f2; }
    await page.keyboard.press(k); presses++;
    await page.waitForTimeout(settle);
    const f = await readFocus(page);
    if (opts.onStep) await opts.onStep({ key: k, from: cur, to: f });
    return f;
  };
  const OPP = { ArrowRight: 'ArrowLeft', ArrowLeft: 'ArrowRight', ArrowUp: 'ArrowDown', ArrowDown: 'ArrowUp' };
  const closed = new Set(); let listCount = 0, lastKey = null;
  while (presses < max) {
    if (closed.has(cur.sig) && lastKey) { // a long virtualized list is only sampled: step back out of it
      const f = await press(OPP[lastKey]); lastKey = null;
      if (!f) break; cur = f; if (!visited.has(f.sig)) { visited.set(f.sig, f.label); edges.set(f.sig, {}); } continue;
    }
    const e = edges.get(cur.sig);
    const untried = KEYS.find((k) => !(k in e));
    if (untried) {
      const f = await press(untried);
      if (!f) { e[untried] = null; violations.push(`${untried} from [${cur.label}] -> focus lost (body)`); const back = pathTo(cur.sig, () => false); void back; break; }
      if (!f.vis) violations.push(`${untried} from [${cur.label}] -> invisible [${f.label}]`);
      else if (!f.ring && !opts.noRing) violations.push(`${untried} from [${cur.label}] -> no focus ring on [${f.label}]`);
      if (opts.within && !opts.within(f)) { escapes.push(`${untried} from [${cur.label}] -> outside [${f.label}]`); }
      e[untried] = f.sig === cur.sig ? cur.sig : f.sig;
      if (!visited.has(f.sig)) { visited.set(f.sig, f.label); edges.set(f.sig, {}); if (opts.listRe && opts.listRe.test(f.label) && ++listCount > (opts.listMax || 40)) { closed.add(f.sig); edges.set(f.sig, { ArrowRight: null, ArrowLeft: null, ArrowUp: null, ArrowDown: null }); } }
      lastKey = untried;
      cur = f;
      continue;
    }
    const path = pathTo(cur.sig, (s) => KEYS.some((k) => !(k in edges.get(s))));
    if (!path) break;
    for (const k of path) {
      const f = await press(k);
      if (!f) { violations.push('lost focus while walking ' + k); return { visited, presses, violations, escapes, edges }; }
      cur = f;
      if (!edges.has(f.sig)) { edges.set(f.sig, {}); visited.set(f.sig, f.label); }
      if (presses >= max) break;
    }
  }
  return { visited, presses, violations, escapes, edges };
}

/** Compares visited signatures with expected stops (match by label only; position may shift after scrolling). */
export function unreached(expected, visited) {
  const labels = new Set(Array.from(visited.values()));
  const miss = [];
  const seen = new Set();
  for (const e of expected) { if (!labels.has(e.id) && !seen.has(e.id)) { seen.add(e.id); miss.push(e.id); } }
  return miss;
}
