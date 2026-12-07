// Backend self-checks of the assembled app (SPEC 5: AC-B3, B4, B5, X2 parts). Run after `npm run assemble`.
//   node tools/check-build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, WEB, DIST, fail, log, run } from './lib.mjs';
import { assertChromium79Wasm, inlinedWasm } from './core-check.mjs';

const app = path.join(DIST, 'app');
const req = createRequire(path.join(ROOT, 'package.json'));
const postcss = req('postcss');

// AC-B4: hashed class names the community plugins rely on
const css = fs.readFileSync(path.join(app, 'stremio-web-6.1.3', 'styles', 'main.css'), 'utf8');
const CLASSES = ['button-container-zVLH6', 'toggle-container-lZfHP', 'player-container-wIELK',
  'control-bar-buttons-menu-container-M6L0_', 'slider-hBDOf', 'selected-S7SeK', 'toast-item-container-nG0uk',
  'install-button-container-yfcq5', 'label-OnWh2', 'modal-container-OuxEF'];
for (const c of CLASSES) if (!css.includes(c)) fail('AC-B4: class ' + c + ' missing from main.css');
log('AC-B4 ok (' + CLASSES.length + ' class names)');

// AC-B5: every rule with color-mix( has a matching @supports not fallback without color-mix
const root = postcss.parse(css);
const SUPPORTS = /^not\s*\(color:\s*color-mix\(in srgb,\s*red 50%,\s*transparent\)\)$/;
let plain = 0;
let covered = 0;
const key = (n) => (n.type === 'rule' ? 'r:' + n.selector : n.type === 'atrule' ? 'a:' + n.name + ' ' + n.params : '');
function inFallback(n) { for (let p = n.parent; p; p = p.parent) if (p.type === 'atrule' && p.name === 'supports' && SUPPORTS.test(p.params)) return true; return false; }
root.walkDecls((d) => {
  if (!d.value.includes('color-mix(') || inFallback(d)) return;
  plain++;
  // container: nearest rule (or keyframes at-rule)
  let container = d.parent;
  for (let p = d.parent; p && p.type !== 'root'; p = p.parent) if (p.type === 'atrule' && /keyframes$/.test(p.name)) container = p;
  // legacy capability-class fallback rules (html.etv-*) may sit between a rule and its color-mix @supports fallback
  let next = container.next();
  while (next && next.type === 'rule' && next.selector.startsWith('html.etv-')) next = next.next();
  const ok = next && next.type === 'atrule' && next.name === 'supports' && SUPPORTS.test(next.params)
    && next.nodes.some((c) => key(c) === key(container)) && !next.nodes.map((c) => c.toString()).join('').includes('color-mix(');
  if (!ok) fail('AC-B5: color-mix rule without fallback: ' + key(container).slice(0, 120));
  covered++;
});
log('AC-B5 ok (' + plain + ' color-mix declarations, all covered)');
if (/text-wrap:\s*nowrap/.test(css) && !/white-space:\s*nowrap/.test(css)) fail('text-wrap fallback missing');

const html = fs.readFileSync(path.join(app, 'index.html'), 'utf8');
if (/<script[^>]+src="https?:/.test(html)) fail('AC-B5: remote script in index.html');
for (const bad of ['cast_sender', 'appleid']) if (html.includes(bad)) fail('AC-B5: ' + bad + ' present');
const expectedCsp = "default-src 'self' file:; script-src 'self' file: blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; worker-src 'self' file: blob:; style-src 'self' file: 'unsafe-inline' blob: https://fonts.googleapis.com; img-src * data: blob:; media-src * data: blob:; connect-src * data: blob:; font-src 'self' file: data: https://fonts.gstatic.com https://cdn.jsdelivr.net; frame-src https://www.youtube.com https://www.youtube-nocookie.com; object-src 'none'; base-uri 'none'; form-action 'none'";
if (!html.includes('content="' + expectedCsp + '"')) fail('AC-X2: CSP meta differs from SPEC 6.7');
const order = ['<meta charset', 'Content-Security-Policy', 'enhanced-tv/gate.js', 'enhanced-tv/enhanced-tv.js', 'stremio-web-6.1.3/styles/main.css'].map((s) => html.indexOf(s));
if (order.some((i) => i < 0) || order.some((v, i) => i && v < order[i - 1])) fail('head order wrong');
log('index.html ok (CSP identical to SPEC 6.7, head order, no remote scripts)');

// AC-B3: es-check (es-check is a devDependency)
const escheck = path.join(ROOT, 'node_modules', 'es-check', 'index.js');
if (fs.existsSync(escheck)) {
  // relative forward-slash globs: es-check treats arguments as globs (spaces/backslashes break absolute paths)
  // Chromium 79 parses class fields (72+) but not ?. ?? (80+): es2022 for enhanced-tv, with the AST check below rejecting the ES2020+ syntax 79 lacks
  run(process.execPath, [escheck, 'es2019', 'stremio-web-6.1.3/scripts/*.js'], { cwd: app });
  run(process.execPath, [escheck, 'es2022', 'enhanced-tv/enhanced-tv.js'], { cwd: app });
  run(process.execPath, [escheck, 'es5', 'enhanced-tv/gate.js'], { cwd: app });
} else log('es-check not installed, skipping (npm i)');

// worker never loaded by file URL; no fetch of file:
const main = fs.readFileSync(path.join(app, 'stremio-web-6.1.3', 'scripts', 'main.js'), 'utf8');
if (main.includes('scripts/worker.js')) fail('AC-B3: worker is referenced by file URL');
if (/fetch\(["'`]file:/.test(main)) fail('AC-B3: fetch of file:');

// B-WASM / min target webOS 6 (Chromium 79): the wasm inlined in main.js must validate under the Chromium 79 feature set
// (no reference-types / multi-value), contain no externref, and the gate must carry the webOS 6 floor.
const wasms = inlinedWasm(main);
if (wasms.length !== 1) fail('B-WASM: expected exactly 1 inlined wasm module in main.js, found ' + wasms.length);
const sum = await assertChromium79Wasm(wasms[0], 'main.js wasm');
log('B-WASM ok (inlined core wasm ' + (sum.bytes / 1048576).toFixed(2) + ' MiB, no externref/reference-types/multi-value, validates under the Chromium 79 feature set)');
if (main.includes('externref')) fail('B-WASM: "externref" appears in main.js (glue still uses the externref table)');
const gateJs = fs.readFileSync(path.join(app, 'enhanced-tv', 'gate.js'), 'utf8');
if (gateJs.includes('if (!supportsWasmExternref())') || gateJs.includes('Chromium 108+')) fail('gate.js still has the Chromium 108 externref gate');
if (!gateJs.includes('Requires webOS TV 6+ (Chromium 79+)') || !/majorNow < 79/.test(gateJs)) fail('gate.js lacks the webOS 6 / Chromium 79 floor');
// modern syntax that Chromium 79 cannot parse (es-check es2019 does not know every case, so check the AST for ES2020+ nodes)
{
  const acorn = req('acorn');
  const bad = new Set();
  const visit = (n) => {
    if (!n || typeof n.type !== 'string') return;
    if (n.type === 'ChainExpression') bad.add('optional chaining');
    if (n.type === 'LogicalExpression' && n.operator === '??') bad.add('nullish coalescing');
    if (n.type === 'AssignmentExpression' && ['??=', '||=', '&&='].includes(n.operator)) bad.add('logical assignment');
    if (n.type === 'StaticBlock') bad.add('class static block');
    if (n.type === 'ImportExpression' || n.type === 'MetaProperty' && n.meta.name === 'import') bad.add('dynamic import/import.meta');
    for (const k of Object.keys(n)) { const v = n[k]; if (Array.isArray(v)) v.forEach(visit); else if (v && typeof v.type === 'string') visit(v); }
  };
  const files = [path.join(app, 'enhanced-tv', 'enhanced-tv.js'), ...fs.readdirSync(path.join(app, 'stremio-web-6.1.3', 'scripts')).filter((f) => f.endsWith('.js')).map((f) => path.join(app, 'stremio-web-6.1.3', 'scripts', f))];
  for (const f of files) {
    bad.clear();
    visit(acorn.parse(fs.readFileSync(f, 'utf8'), { ecmaVersion: 2022, sourceType: 'script', allowHashBang: true }));
    if (bad.size) fail('Chromium 79: ' + path.basename(f) + ' contains ' + [...bad].join(', '));
  }
  log('Chromium 79 syntax ok (no ?. ?? ??= static blocks in ' + files.length + ' scripts)');
}
// runtime APIs newer than Chromium 79 that enhanced-tv (not polyfilled by core-js) must not call
const tvSrc = fs.readFileSync(path.join(app, 'enhanced-tv', 'enhanced-tv.js'), 'utf8');
// Match calls only: the legacy polyfills in src/ui/transpile.ts feature-detect and assign these
// (`typeof AbortSignal.timeout`, `AbortSignal.timeout=`), which is not a use of the missing API.
const NEWAPI = /(Object\.hasOwn\(|structuredClone\(|\.replaceAll\(|\.findLast\(|AbortSignal\.timeout\(|\.toSorted\(|\.at\(-?\d)/g;
const hits = [...new Set(tvSrc.match(NEWAPI) || [])];
if (hits.length) fail('Chromium 79: enhanced-tv.js uses APIs newer than 79: ' + hits.join(', '));
// R-SB6: static sandbox guarantees. enhanced-tv.js never launches the browser; the built P7 block never calls window.open.
if (tvSrc.includes('com.webos.app.browser') || tvSrc.includes('applicationManager')) fail('R-SB6: enhanced-tv.js contains com.webos.app.browser or applicationManager');
{
  const i = main.indexOf('External link blocked (Enhanced layer missing)');
  if (i < 0) fail('R-SB6: P7 block not found in main.js');
  const blk = main.slice(Math.max(0, i - 700), i + 200);
  if (blk.includes('window.open')) fail('R-SB6: the built P7 block still calls window.open');
  if (/window\.location\.href=[A-Za-z_$][\w$]*\.player/.test(main)) fail('R-SB6: Downloads item still assigns window.location.href = deepLinks.player (P11 missing)');
  log('R-SB6 ok (no browser launch code in enhanced-tv.js, P7 fallback has no window.open)');
}
// legacy CSS: fallbacks exist and nothing post-79 is left unguarded
if (css.includes(':is(')) fail('legacy CSS: :is( left in main.css');
if (/(^|[;{\s])inset:/.test(css)) fail('legacy CSS: inset: left in main.css');
root.walkDecls((d) => {
  if (!/\ddvh\b/.test(d.value)) return;
  for (let q = d.parent; q; q = q.parent) if (q.type === 'atrule' && q.name === 'supports' && q.params.includes('dvh')) return;
  fail('legacy CSS: unguarded dvh unit in ' + d.parent.selector + ' { ' + d.prop + ' }');
});
for (const c of ['html.etv-nogap', 'html.etv-nofv', 'html.etv-noar', 'html.etv-noscaleprop']) if (!css.includes(c)) fail('legacy CSS: no ' + c + ' fallback rules in main.css');
log('legacy CSS ok (no :is/inset/dvh left; nogap/nofv/noar/noscaleprop fallbacks present)');
log('check-build OK');
