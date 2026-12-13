// beta.21: focus = solid gold fill, never a gold line. Runs in the page: focuses every visible D-pad target under `rootSel`
// and returns the ones that (a) are dimmed, (b) draw a gold line (outline, border, inset or hard-edged shadow, on the
// element, its children, its ::before/::after or a focus-within ancestor), (c) are not filled solid gold (posters: gold
// glow; reading boxes: gold tint), or (d) keep light text on the gold fill.
export const fillAudit = (page, rootSel = 'body', extra = '') => page.evaluate(([rootSel, extra]) => {
  const rgba = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s || ''); if (!m) return null; const p = m[1].split(',').map(parseFloat); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const isGold = (c, minA) => c && Math.abs(c.r - 245) < 6 && Math.abs(c.g - 180) < 6 && Math.abs(c.b - 60) < 6 && c.a >= minA;
  const solid = (s) => isGold(rgba(s), 0.85);
  const shadows = (s) => (!s || s === 'none') ? [] : s.split(/,(?![^(]*\))/).map((x) => { const col = rgba(x); const nums = x.replace(/rgba?\([^)]*\)/, '').replace('inset', '').trim().split(/\s+/).map(parseFloat); return { col, inset: /inset/.test(x), blur: nums[2] || 0, spread: nums[3] || 0 }; });
  const lineOn = (cs, filled) => {
    if (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 && isGold(rgba(cs.outlineColor), 0.3)) return 'outline';
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) if (parseFloat(cs['border' + side + 'Width']) >= 1 && cs['border' + side + 'Style'] !== 'none' && isGold(rgba(cs['border' + side + 'Color']), 0.3) && !filled) return 'border';
    for (const sh of shadows(cs.boxShadow)) if (isGold(sh.col, 0.3) && (sh.inset || (sh.blur === 0 && sh.spread > 0 && !filled))) return 'ring';
    return '';
  };
  const lum = (c) => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && getComputedStyle(e).visibility !== 'hidden'; };
  if (!document.getElementById('audit-nt')) { const st = document.createElement('style'); st.id = 'audit-nt'; st.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }'; document.head.appendChild(st); }
  const INFO = '.imdb-RkdxN, .pill-dDgpt, .pill-NOEIy, input[type="file"]';
  const root = document.querySelector(rootSel) || document.body;
  const els = Array.from(root.querySelectorAll('a[href], button, [tabindex="0"], input, select' + extra)).filter((e) => vis(e) && !e.closest('[data-etv-hide]') && !e.disabled && !e.matches(INFO));
  const bad = [];
  for (const e of els.slice(0, 140)) {
    e.focus({ preventScroll: true });
    if (document.activeElement !== e) { window.__auditSkip = (window.__auditSkip || 0) + 1; continue; }
    window.__auditN = (window.__auditN || 0) + 1;
    let op = 1; for (let p = e; p && p !== document.body; p = p.parentElement) op *= parseFloat(getComputedStyle(p).opacity);
    const nodes = [e].concat(Array.from(e.querySelectorAll('*')).slice(0, 60));
    const card = e.closest('[class*="meta-item-container-"]');
    const reading = e.matches('[data-etv-scroll], .etv-image-holder, .etv-source');
    let line = '';
    for (const n of nodes) { const cs = getComputedStyle(n); const f = solid(cs.backgroundColor); line = line || lineOn(cs, f) || lineOn(getComputedStyle(n, '::before'), f) || lineOn(getComputedStyle(n, '::after'), f); if (line) { line += '@' + String(n.className).split(' ')[0].slice(0, 30); break; } }
    for (let p = e.parentElement, i = 0; p && i < 4 && !line; p = p.parentElement, i++) { const l = lineOn(getComputedStyle(p), solid(getComputedStyle(p).backgroundColor)); if (l) line = l + '@ancestor.' + String(p.className).split(' ')[0].slice(0, 30); }
    let filled = nodes.some((n) => solid(getComputedStyle(n).backgroundColor) || solid(getComputedStyle(n, '::before').backgroundColor));
    for (let p = e.parentElement, i = 0; p && i < 3 && !filled; p = p.parentElement, i++) if (solid(getComputedStyle(p).backgroundColor) && p.matches(':focus-within')) filled = true;
    if (card) { const pc = card.querySelector('[class*="poster-container-"]'); if (pc && shadows(getComputedStyle(pc).boxShadow).some((x) => isGold(x.col, 0.5) && x.blur > 0)) filled = true; }
    if (reading && isGold(rgba(getComputedStyle(e).backgroundColor), 0.1)) filled = true;
    let light = '';
    if (filled && !reading) {
      for (const n of nodes) {
        if (!Array.from(n.childNodes).some((c) => c.nodeType === 3 && c.textContent.trim())) continue;
        if (!vis(n)) continue;
        let bg = { r: 10, g: 10, b: 20, a: 1 }; for (let p = n; p && p !== document.documentElement; p = p.parentElement) { const c = rgba(getComputedStyle(p).backgroundColor); if (c && c.a > 0.5) { bg = c; break; } }
        const c = rgba(getComputedStyle(n).color);
        if (bg && isGold(bg, 0.5) && c && lum(c) > 0.45) { light = n.textContent.trim().slice(0, 20); break; }
        if (bg && !isGold(bg, 0.5) && lum(bg) < 0.3 && c && c.a > 0.3 && lum(c) < 0.3) { light = 'dark-on-dark:' + n.textContent.trim().slice(0, 20); break; }
      }
    }
    if (op < 0.95 || line || !filled || light) bad.push({ el: (e.tagName + '.' + String(e.className).split(' ')[0]).slice(0, 60), label: (e.getAttribute('aria-label') || e.getAttribute('title') || e.textContent || '').trim().slice(0, 24), op: Math.round(op * 100) / 100, line, filled, light });
  }
  document.activeElement && document.activeElement.blur && document.activeElement.blur();
  const seen = {}; return bad.filter((b) => { const k = b.el + b.op + b.line + b.filled + b.light; if (seen[k]) return false; seen[k] = 1; return true; });
}, [rootSel, extra]);
