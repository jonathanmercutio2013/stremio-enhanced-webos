'use strict';
// P2: PostCSS fallbacks for engines older than Chromium 111/114 (SPEC 1.5).
//  * color-mix(in srgb, A p%, B): every rule that has a declaration with color-mix() is duplicated
//    inside `@supports not (color: color-mix(in srgb, red 50%, transparent))` with the value resolved to
//    rgba() from the default Stremio theme (blueberry). A plain fallback declaration cannot work because
//    declarations holding var() are only validated at computed-value time.
//  * text-wrap: nowrap gets a preceding white-space: nowrap.
// Runs inside postcss-loader of the stremio-web build (CommonJS, loaded from the work copy).

const fs = require('fs');

const SUPPORTS = '(color: color-mix(in srgb, red 50%, transparent))';

function loadThemeVariables(themesCjsPath) {
    const text = fs.readFileSync(themesCjsPath, 'utf8');
    const idIdx = text.indexOf('id: "blueberry"');
    if (idIdx < 0) throw new Error('postcss-tv-fallbacks: blueberry theme not found in @stremio/themes');
    const varIdx = text.indexOf('variables: {', idIdx);
    if (varIdx < 0) throw new Error('postcss-tv-fallbacks: blueberry variables not found');
    let i = text.indexOf('{', varIdx);
    const start = i;
    let depth = 0;
    for (; i < text.length; i++) {
        if (text[i] === '{') depth++;
        else if (text[i] === '}' && --depth === 0) break;
    }
    const vars = JSON.parse(text.slice(start, i + 1).replace(/,\s*}/g, '}'));
    for (const k of ['foreground-color-primary', 'background-color-primary', 'accent-background-color',
        'action-background-color', 'danger-color']) {
        if (!vars[k]) throw new Error('postcss-tv-fallbacks: theme variable missing: ' + k);
    }
    return vars;
}

// ---- color parsing -------------------------------------------------------------------------------
const HEX = /^#([0-9a-f]{3,8})$/i;

function parseColor(str, vars, depth) {
    str = str.trim();
    depth = depth || 0;
    if (depth > 8) return null;
    if (str.toLowerCase() === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
    let m = HEX.exec(str);
    if (m) {
        let h = m[1];
        if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
        if (h.length !== 6 && h.length !== 8) return null;
        return {
            r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16),
            a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
        };
    }
    m = /^rgba?\(([^)]*)\)$/i.exec(str);
    if (m) {
        const parts = m[1].replace(/\//g, ' ').split(/[\s,]+/).filter(Boolean);
        if (parts.length < 3) return null;
        const num = (s) => (s.endsWith('%') ? parseFloat(s) * 2.55 : parseFloat(s));
        const out = { r: num(parts[0]), g: num(parts[1]), b: num(parts[2]), a: 1 };
        if (parts[3] !== undefined) out.a = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
        if ([out.r, out.g, out.b, out.a].some(Number.isNaN)) return null;
        return out;
    }
    m = /^var\(\s*--([\w-]+)\s*(?:,(.*))?\)$/.exec(str);
    if (m) {
        if (vars[m[1]] !== undefined) return parseColor(String(vars[m[1]]), vars, depth + 1);
        if (m[2]) return parseColor(m[2], vars, depth + 1);
        return null;
    }
    return null;
}

function splitTop(str, sep) {
    const out = [];
    let depth = 0;
    let cur = '';
    for (const ch of str) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === sep && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out;
}

// "<color> [p%]" -> {color, p|null}
function parseStop(str, vars) {
    str = str.trim();
    const m = /^(.*?)(?:\s+([\d.]+)%)?$/.exec(str);
    const color = parseColor(m[1], vars);
    if (!color) return null;
    return { color, p: m[2] !== undefined ? parseFloat(m[2]) : null };
}

function mixSrgb(args, vars) {
    const parts = splitTop(args, ',').map((s) => s.trim());
    if (parts.length !== 3 || !/^in\s+srgb$/i.test(parts[0])) return null;
    const s1 = parseStop(parts[1], vars);
    const s2 = parseStop(parts[2], vars);
    if (!s1 || !s2) return null;
    let p1 = s1.p;
    let p2 = s2.p;
    if (p1 === null && p2 === null) { p1 = 50; p2 = 50; }
    else if (p1 === null) p1 = 100 - p2;
    else if (p2 === null) p2 = 100 - p1;
    const sum = p1 + p2;
    if (sum <= 0) return null;
    const w1 = p1 / sum;
    const w2 = p2 / sum;
    const mult = sum < 100 ? sum / 100 : 1;
    const a = (s1.color.a * w1 + s2.color.a * w2);
    const ch = (k) => (a === 0 ? 0 : (s1.color[k] * s1.color.a * w1 + s2.color[k] * s2.color.a * w2) / a);
    const alpha = a * mult;
    const r = (x) => Math.round(Math.min(255, Math.max(0, x)));
    return 'rgba(' + r(ch('r')) + ', ' + r(ch('g')) + ', ' + r(ch('b')) + ', ' + Math.round(alpha * 1000) / 1000 + ')';
}

// Replaces every color-mix(...) in a value. Returns null if any call cannot be resolved.
function resolveValue(value, vars) {
    let out = '';
    let i = 0;
    while (i < value.length) {
        const idx = value.indexOf('color-mix(', i);
        if (idx < 0) { out += value.slice(i); break; }
        out += value.slice(i, idx);
        let depth = 0;
        let j = idx + 'color-mix'.length;
        for (; j < value.length; j++) {
            if (value[j] === '(') depth++;
            else if (value[j] === ')' && --depth === 0) break;
        }
        if (depth !== 0) return null;
        const resolved = mixSrgb(value.slice(idx + 'color-mix('.length, j), vars);
        if (resolved === null) return null;
        out += resolved;
        i = j + 1;
    }
    return out;
}

module.exports = (opts) => {
    const vars = loadThemeVariables(opts.themesCjsPath);
        return {
        postcssPlugin: 'postcss-tv-fallbacks',
        Once(root, { AtRule }) {
            // text-wrap: nowrap -> white-space: nowrap before it
            root.walkDecls('text-wrap', (decl) => {
                if (decl.value.trim() === 'nowrap' && !(decl.prev() && decl.prev().prop === 'white-space')) {
                    decl.cloneBefore({ prop: 'white-space', value: 'nowrap' });
                }
            });

            const done = new Set();
            const targets = [];
            root.walkDecls((decl) => {
                if (!decl.value.includes('color-mix(')) return;
                // inside @supports not (...color-mix...) -> already a fallback
                for (let p = decl.parent; p; p = p.parent) {
                    if (p.type === 'atrule' && p.name === 'supports' && p.params.startsWith('not ')) return;
                }
                let container = decl.parent;
                for (let p = decl.parent; p && p.type !== 'root'; p = p.parent) {
                    if (p.type === 'atrule' && /keyframes$/.test(p.name)) container = p;
                }
                if (!done.has(container)) { done.add(container); targets.push(container); }
            });

            for (const node of targets) {
                const clone = node.clone();
                clone.walkDecls((d) => {
                    if (!d.value.includes('color-mix(')) return;
                    const resolved = resolveValue(d.value, vars);
                    if (resolved === null) {
                        throw new Error('postcss-tv-fallbacks: cannot resolve color-mix in ' + (node.selector || node.name) + ': ' + d.value);
                    }
                    d.value = resolved;
                });
                clone.raws.before = '\n';
                const wrap = new AtRule({ name: 'supports', params: 'not ' + SUPPORTS });
                wrap.append(clone);
                node.after(wrap);
            }
        }
    };
};
module.exports.postcss = true;
module.exports.SUPPORTS = SUPPORTS;
