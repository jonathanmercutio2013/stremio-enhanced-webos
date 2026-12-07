'use strict';
// Legacy (Chromium 79) CSS transforms (SPEC B-WASM / SPIKE_WEBOS6.md). Runs as a POST-PROCESS over the final main.css
// (tools/assemble.mjs) and over the enhanced-tv CSS strings (tools/build-tv.mjs): it needs the whole stylesheet to resolve
// the display/direction of a gap rule that lives in another css-module file. Options: { stats: {}, unresolved: [] }.
//  1. :is(...)            -> expanded into plain selector lists (unconditional; same match set)
//  2. :focus-visible      -> extra clone with `html.etv-nofv ...:focus` (class set by the gate on engines without :focus-visible)
//  3. flex `gap`          -> sibling margins under `html.etv-nogap` (class set by the gate if flex gap is unsupported)
//  4. inset, dvw/dvh/svh/lvh, padding-block/inline, inline-size, scroll-padding-block-start -> physical equivalents
//  5. overflow: clip      -> preceded by overflow: hidden
//  6. scale: X            -> clone with transform: scale(X) under `html.etv-noscaleprop`
//  7. aspect-ratio        -> float/padding ::before hack under `html.etv-noar`
// On an engine that supports a feature the gate sets no class, so the fallback rules never match (Chromium 108 renders identically).
const PSEUDO = /:[\w-]+(\([^)]*\))?/g;
// Elements styled by third-party CSS that is injected at runtime (not in our stylesheet)
const ASSUME = { '.react-colorful': { display: 'flex', dir: 'column' } };

function splitTop(str, sep = ',') {
  const out = []; let depth = 0, cur = '', q = null;
  for (const ch of str) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === sep && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}
function matchParen(s, open) {
  let d = 0;
  for (let i = open; i < s.length; i++) { if (s[i] === '(') d++; else if (s[i] === ')' && --d === 0) return i; }
  throw new Error('unbalanced: ' + s);
}

// expand every :is(a,b) in a complex selector
function expandIs(sel) {
  const i = sel.indexOf(':is(');
  if (i < 0) return [sel];
  const open = i + 3, close = matchParen(sel, open);
  const alts = splitTop(sel.slice(open + 1, close));
  const before = sel.slice(0, i), after = sel.slice(close + 1);
  if (/:not\($/.test(before)) throw new Error(':is inside :not is not handled: ' + sel);
  const out = [];
  for (const a of alts) for (const rest of expandIs(after)) out.push(before + a + rest);
  return out.flatMap((s) => (s.includes(':is(') ? expandIs(s) : [s]));
}

function expandInset(v) {
  const p = splitTop(v, ' ');
  if (p.length === 0 || p.length > 4) return null;
  const [t, r = t, b = t, l = r] = p;
  return { top: t, right: r, bottom: b, left: l };
}

module.exports = (opts) => ((opts = Object.assign({ raw: true }, opts || {})), {
  postcssPlugin: 'etv-legacy',
  OnceExit(root, { Rule, Declaration }) {
    const stats = opts.stats || {};
    const bump = (k, n = 1) => { stats[k] = (stats[k] || 0) + n; };
    const H = (c) => 'html.' + c + ' ';
    const isOurs = (sel) => /^html(:global\(\.|\.)etv-/.test(sel);
    // ---- 1. :is() ----
    root.walkRules((rule) => {
      if (!rule.selector.includes(':is(')) return;
      const sels = splitTop(rule.selector).flatMap(expandIs);
      rule.selector = [...new Set(sels)].join(',');
      bump('is-rules');
    });

    // ---- 4/5. declaration rewrites ----
    root.walkDecls((d) => {
      let m;
      if (d.prop === 'inset' && (m = expandInset(d.value))) {
        for (const k of ['top', 'right', 'bottom', 'left']) d.before(new Declaration({ prop: k, value: m[k] }));
        d.remove(); bump('inset'); return;
      }
      if (/\d[dsl]v[hw]\b/.test(d.value)) { d.value = d.value.replace(/(\d)[dsl]v([hw])\b/g, '$1v$2'); bump('dvh-units'); }
      if (d.prop === 'padding-inline' || d.prop === 'padding-block') {
        const [a, b = a] = splitTop(d.value, ' ');
        const [s, e] = d.prop === 'padding-inline' ? ['padding-left', 'padding-right'] : ['padding-top', 'padding-bottom'];
        d.before(new Declaration({ prop: s, value: a })); d.before(new Declaration({ prop: e, value: b })); d.remove(); bump('logical'); return;
      }
      if (d.prop === 'scroll-padding-block-start') { d.prop = 'scroll-padding-top'; bump('logical'); return; }
      if (d.prop === 'inline-size') { d.prop = 'width'; bump('logical'); return; }
      if (/^overflow(-[xy])?$/.test(d.prop) && /\bclip\b/.test(d.value)) {
        d.before(new Declaration({ prop: d.prop, value: d.value.replace(/\bclip\b/g, 'hidden') })); bump('overflow-clip');
      }
    });

    // ---- 6. individual transform property `scale` ----
    root.walkDecls('scale', (d) => {
      if (!/^[\d.]+$/.test(d.value) || !d.parent || d.parent.type !== 'rule') return;
      const r = d.parent;
      const sels = splitTop(r.selector).map((s) => H('etv-noscaleprop') + s).join(',');
      const clone = new Rule({ selector: sels });
      clone.append(new Declaration({ prop: 'transform', value: 'scale(' + d.value + ')' }));
      r.after(clone); bump('scale-prop');
    });

    // ---- 7. aspect-ratio (Chromium 88): float/padding ::before hack under html.etv-noar ----
    root.walkDecls('aspect-ratio', (d) => {
      const r = d.parent;
      if (!r || r.type !== 'rule' || r.selector.includes('::') || isOurs(r.selector)) return;
      const m = /^([\d.]+)\s*(?:\/\s*([\d.]+))?$/.exec(d.value.trim());
      if (!m) return;
      const pct = (100 * (m[2] ? +m[2] : 1) / +m[1]).toFixed(4).replace(/\.?0+$/, '');
      const sels = splitTop(r.selector);
      const before = new Rule({ selector: sels.map((x) => H('etv-noar') + x + '::before').join(',') });
      before.append(new Declaration({ prop: 'content', value: '""' }), new Declaration({ prop: 'float', value: 'left' }),
        new Declaration({ prop: 'width', value: '1px' }), new Declaration({ prop: 'margin-left', value: '-1px' }),
        new Declaration({ prop: 'padding-top', value: pct + '%' }));
      const after = new Rule({ selector: sels.map((x) => H('etv-noar') + x + '::after').join(',') });
      after.append(new Declaration({ prop: 'content', value: '""' }), new Declaration({ prop: 'display', value: 'table' }), new Declaration({ prop: 'clear', value: 'both' }));
      r.after(before, after); bump('aspect-ratio');
    });

    // ---- 2. :focus-visible ----
    root.walkRules((rule) => {
      if (!rule.selector.includes(':focus-visible')) return;
      if (isOurs(rule.selector)) return;
      const sels = splitTop(rule.selector).filter((s) => s.includes(':focus-visible'))
        .map((s) => H('etv-nofv') + s.replace(/:focus-visible/g, ':focus'));
      if (!sels.length) return;
      const clone = rule.clone({ selector: sels.join(',') });
      rule.after(clone); bump('focus-visible');
    });

    // ---- 3. flex gap ----
    const globalState = new Map();           // selector -> {display, dir, wrap}
    const mediaState = new Map();            // at-rule context -> Map(selector -> state)
    const ctxOf = (n) => {
      let p = n.parent; const a = [];
      while (p && p.type !== 'root') { if (p.type === 'atrule') a.push(p.name + p.params); p = p.parent; }
      return a.join('|');
    };
    // css-modules hashes (.facts-BdLyr) differ per file; the same component often declares display in one file and gap in another,
    // so also keep a state keyed by the un-hashed name (any flex wins; grid only if no flex was seen)
    const rawKey = (sel) => sel.replace(/(\.[\w-]+)-[\w-]{5}(?![\w-])/g, '$1');
    const rawState = new Map();
    // last compound (.lines-gv7GT) -> merged state over every ancestor context (the hashed class names are per component)
    const byLast = new Map();
    const stateFor = (map, sel) => { if (!map.has(sel)) map.set(sel, {}); return map.get(sel); };
    const getState0 = (ctx, sel) => Object.assign({}, globalState.get(sel) || {}, (ctx && mediaState.get(ctx) && mediaState.get(ctx).get(sel)) || {});
    // compound selectors (.a.b, .x .a.b:not(...)): display is often declared on a shorter form of the same element (.a or .x .a)
    const getState = (ctx, sel) => {
      let st = getState0(ctx, sel);
      if (st.display) return st;
      const parts = sel.split(/\s+/);
      for (let i = 0; i < parts.length && !st.display; i++) {
        const tail = parts.slice(i).join(' ');
        const last = parts[parts.length - 1].replace(/:[\w-]+(\([^)]*\))?/g, '');
        const cand = [tail];
        for (const c of last.split('.').filter(Boolean)) cand.push(parts.slice(i, -1).concat('.' + c).join(' '));
        for (const k of cand) { const alt = getState0(ctx, k); if (alt.display) { st = Object.assign({}, alt, st); break; } }
      }
      if (!st.display && opts.raw) {
        const rs = rawState.get(rawKey(sel)); if (rs && rs.display) st = Object.assign({}, rs, st, { viaRaw: true });
        if (!st.display) {
          const parts = rawKey(sel).split(/\s+/);
          const last = parts[parts.length - 1].replace(PSEUDO, '');
          for (const c of [last].concat(last.split('.').filter(Boolean).map((x) => '.' + x))) { const r2 = rawState.get(c); if (r2 && r2.display) { st = Object.assign({}, r2, st, { viaRaw: true }); break; } }
        }
      }
      if (!st.display) {
        const last = sel.split(/\s+/).pop().replace(PSEUDO, '');
        const bl = byLast.get(last); if (bl && bl.display) st = Object.assign({}, bl, st);
        for (const k of Object.keys(ASSUME)) if (sel.includes(k)) st = Object.assign({}, ASSUME[k], st);
      }
      return st;
    };
    const unresolved = opts.unresolved || [];
    const gapRules = [];
    root.walkRules((rule) => {
      if (isOurs(rule.selector)) return;
      if (rule.parent && rule.parent.type === 'atrule' && /keyframes/i.test(rule.parent.name)) return;
      const ctx = ctxOf(rule);
      const sels = splitTop(rule.selector);
      const gapD = [];
      rule.each((d) => {
        if (d.type !== 'decl') return;
        for (const s of sels) {
          let st;
          if (!ctx) st = stateFor(globalState, s);
          else { if (!mediaState.has(ctx)) mediaState.set(ctx, new Map()); st = stateFor(mediaState.get(ctx), s); }
          if (d.prop === 'display' || d.prop === 'flex-direction' || d.prop === 'flex-wrap') {
            const last = s.split(/\s+/).pop().replace(PSEUDO, '');
            const bl = stateFor(byLast, last);
            if (d.prop === 'display' && (!bl.display || /flex/.test(d.value) || (!/flex/.test(bl.display) && /grid/.test(d.value)))) bl.display = d.value;
            if (d.prop === 'flex-direction') bl.dir = d.value;
            if (d.prop === 'flex-wrap') bl.wrap = d.value;
          }
          if (d.prop === 'display') {
            st.display = d.value;
            if (opts.raw) { const rs = stateFor(rawState, rawKey(s)); if (!rs.display || /flex/.test(d.value) || (!/flex/.test(rs.display) && /grid/.test(d.value))) rs.display = d.value; }
          }
          if (opts.raw && (d.prop === 'flex-direction' || d.prop === 'flex-wrap' || d.prop === 'flex-flow')) {
            const rs = stateFor(rawState, rawKey(s)); if (d.prop === 'flex-direction') rs.dir = d.value; else if (d.prop === 'flex-wrap') rs.wrap = d.value; else { for (const x of d.value.split(/\s+/)) { if (/row|column/.test(x)) rs.dir = x; if (/wrap/.test(x)) rs.wrap = x; } }
          }
          if (d.prop === 'flex-direction') st.dir = d.value;
          if (d.prop === 'flex-wrap') st.wrap = d.value;
          if (d.prop === 'margin-bottom') st.mb = d.value;
          if (d.prop === 'margin') { const mv = splitTop(d.value, ' '); st.mb = mv[2] !== undefined ? mv[2] : mv[0]; }
          if (d.prop === 'flex-flow') { for (const x of d.value.split(/\s+/)) { if (/row|column/.test(x)) st.dir = x; if (/wrap/.test(x)) st.wrap = x; } }
        }
        if (/^(gap|row-gap|column-gap)$/.test(d.prop)) gapD.push(d);
      });
      if (!gapD.length) return;
      let row = null, col = null;
      for (const d of gapD) {
        const v = splitTop(d.value, ' ');
        if (d.prop === 'gap') { row = v[0]; col = v[1] || v[0]; }
        else if (d.prop === 'row-gap') row = v[0]; else col = v[0];
      }
      gapRules.push({ rule, ctx, sels, row, col });
    });
    // second pass: display/direction may be declared after the gap rule in source order
    const out = { flex: 0, grid: 0, other: 0, unresolved: 0, rows: 0, cols: 0, wraps: 0 };
    const ok = (v) => v && !/^(inherit|initial|unset|normal)$/.test(v);
    for (const { rule, ctx, sels, row, col } of gapRules) {
      const rowSels = [], colSels = [], wrapSels = [];
      for (const s of sels) {
        if (s.includes('::')) continue;
        const st = getState(ctx, s);
        if (!st.display) { unresolved.push(s + ' {' + (row || '') + ' ' + (col || '') + '}'); out.unresolved++; continue; }
        if (/grid/.test(st.display)) { out.grid++; continue; }
        if (!/flex/.test(st.display)) { out.other++; continue; }
        out.flex++; if (st.viaRaw) out.viaRaw = (out.viaRaw || 0) + 1;
        const isCol = /column/.test(st.dir || '');
        const isWrap = /wrap/.test(st.wrap || '') && !/nowrap/.test(st.wrap);
        (isCol ? colSels : isWrap ? wrapSels : rowSels).push(s);
      }
      const mk = (selectors, decls) => {
        const r = new Rule({ selector: selectors.join(',') });
        for (const [p, v] of decls) r.append(new Declaration({ prop: p, value: v }));
        rule.after(r);
      };
      const T = H('etv-nogap');
      if (rowSels.length && ok(col)) { mk(rowSels.map((s) => T + s + '>*+*'), [['margin-left', col]]); out.rows++; }
      if (colSels.length && ok(row)) { mk(colSels.map((s) => T + s + '>*+*'), [['margin-top', row]]); out.cols++; }
      if (wrapSels.length) {
        // child margins give the gaps; the container's bottom margin is reduced by the row gap so the trailing margin does not grow it
        mk(wrapSels.map((s) => T + s + '>*'), [['margin-bottom', ok(row) ? row : '0']]);
        if (ok(col)) mk(wrapSels.map((s) => T + s + '>*:not(:last-child)'), [['margin-right', col]]);
        if (ok(row)) for (const s of wrapSels) {
          const own = getState(ctx, s).mb;
          const r2 = new Rule({ selector: T + s });
          r2.append(new Declaration({ prop: 'margin-bottom', value: own && own !== '0' ? 'calc(' + own + ' - ' + row + ')' : 'calc(-1 * ' + row + ')' }));
          rule.after(r2);
        }
        out.wraps++;
      }
    }
    bump('gap-rules-total', gapRules.length);
    for (const k of Object.keys(out)) bump('gap-' + k, out[k]);
  },
});
module.exports.postcss = true;
