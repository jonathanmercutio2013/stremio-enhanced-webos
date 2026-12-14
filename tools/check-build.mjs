// Backend self-checks of the assembled app (SPEC 5: AC-B3, B4, B5, X2 parts). Run after `npm run assemble`.
//   node tools/check-build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, WEB, DIST, PERF_BUILD, fail, log, run } from './lib.mjs';
import { assertChromium79Wasm, inlinedWasm, sha256 } from './core-check.mjs';

const app = path.join(DIST, 'app');
const req = createRequire(path.join(ROOT, 'package.json'));
const postcss = req('postcss');

// AC-B4: hashed class names the community plugins rely on
const css = fs.readFileSync(path.join(app, 'stremio-web-6.1.3', 'styles', 'main.css'), 'utf8');
const CLASSES = ['button-container-zVLH6', 'toggle-container-lZfHP', 'player-container-wIELK',
  'control-bar-buttons-menu-container-M6L0_', 'slider-hBDOf', 'selected-S7SeK', 'toast-item-container-nG0uk',
  'install-button-container-yfcq5', 'label-OnWh2', 'modal-container-OuxEF',
  // B3-3 (SPEC 10.4): profile picker. Profile.less selected-/locked- are tied to .profile-, their hashes differ from selected-S7SeK.
  'user-profiles-container-llpXq', '.profile-CVQEQ.selected-AkQbf', '.profile-CVQEQ.locked-bfLPw', 'code-modal-j_wR5', 'pin-code-cHc1y',
  // beta.6: TV-style picker styling in TV_CSS
  '.profile-CVQEQ .avatar-wrapper-RF9tz', '.profile-CVQEQ .avatar-o1eb2', '.content-aNTYg .header-RQ7al', '.content-aNTYg .label-xRSMw',
  '.user-profiles-container-llpXq .content-xzzw_',
  // beta.7: picker title/actions, PIN dialog, side menu, posters and search bar in TV_CSS
  '.content-xzzw_ .title-container-xsU5x', '.content-xzzw_ .actions-ljJQ5', '.content-xzzw_ .profiles-wrapper-yBQ2K',
  '.code-modal-j_wR5 .avatar-QL9Dk', '.code-modal-j_wR5 .title-U9YEP', '.code-modal-j_wR5 .name-TrMxT', '.pin-code-cHc1y .field-UwpOs.active-L7A57',
  '.pin-code-cHc1y .input-HMpas', '.nav-tab-button-container-dYhs0 .icon-TzPrK', '.nav-tab-button-container-dYhs0 .label-BCz2f',
  '.meta-item-container-Tj0Ib .meta-item-link-veMqr', '.meta-item-container-Tj0Ib .poster-container-qkw48', '.search-bar-container-asfq1', '.toggle-container-lZfHP.checked .toggle-toOWM', '.horizontal-nav-bar-container-Y_zvK', '.dismiss-icon-layer-BWztF', '.dismiss-icon-db3fv', '.dismiss-icon-backdrop-MkuLQ', '.menu-label-container-ChuX8', '.icon-gh1t9', '.poster-image-layer-KimPZ', '.menu-container-EUaqA', '.option-container-iHl6R', '.label-SN0nf', '.button-container-xT9_L', '.buttons-container-Oc5z1', '.menu-button-container-DtW4v', '.fullscreen-button-HEfwP', '.control-bar-container-xsWA7', '.control-bar-buttons-menu-container-M6L0_', '.control-bar-button-FQUsj', '.options-menu-container-qlzLt', '.slider-container-nJz5F', '.thumb-PiTF5', '.track-after-pUXC0', '.icon-qy6I6', '.back-button-container-lDB1N', '.streams-SXFDX', '.panel-Jlsyf', '.stream-gtKed', '.name-U5NNK', '.description-sgfNX', '.description-hxlWz', '.more-bY6bx', '.facts-BdLyr', '.facts-ScZPy', '.fact-d6mEo', '.imdb-RkdxN', '.rating-WUaV1', '.links-r016z', '.label-OYVH9', '.pill-dDgpt', '.hero-xD2Bo', '.hero-ZcW1c', '.actions-vSzfT', '.rate-button-CqORj', '.button-obORB', '.round-zEvda', '.meta-preview-cxfDT', '.description-ttBdo', '.facts-eEF3U', '.links-CeqYr', '.label-YcLVg', '.pill-NOEIy', '.body-ZB8iB', '.body-uc6EM', '.vertical-nav-bar-container-UPAkA', '.install-button-yBclC'];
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
const order = ['<meta charset', 'Content-Security-Policy', 'enhanced-tv/gate.js', 'enhanced-tv/early-core.js', 'enhanced-tv/enhanced-tv.js', 'stremio-web-6.1.3/styles/main.css'].map((s) => html.indexOf(s));
if (order.some((i) => i < 0) || order.some((v, i) => i && v < order[i - 1])) fail('head order wrong');
if (html.split('enhanced-tv/early-core.js').length !== 2) fail('B3-1: index.html must have exactly one early-core.js tag');
log('index.html ok (CSP identical to SPEC 6.7, head order incl. early-core.js, no remote scripts)');

// AC-B3: es-check (es-check is a devDependency)
const escheck = path.join(ROOT, 'node_modules', 'es-check', 'index.js');
if (fs.existsSync(escheck)) {
  // relative forward-slash globs: es-check treats arguments as globs (spaces/backslashes break absolute paths)
  // Chromium 79 parses class fields (72+) but not ?. ?? (80+): es2022 for enhanced-tv, with the AST check below rejecting the ES2020+ syntax 79 lacks
  run(process.execPath, [escheck, 'es2019', 'stremio-web-6.1.3/scripts/*.js'], { cwd: app });
  run(process.execPath, [escheck, 'es2022', 'enhanced-tv/enhanced-tv.js'], { cwd: app });
  run(process.execPath, [escheck, 'es5', 'enhanced-tv/gate.js'], { cwd: app });
  run(process.execPath, [escheck, 'es5', 'enhanced-tv/early-core.js'], { cwd: app });
} else log('es-check not installed, skipping (npm i)');

// worker never loaded by file URL; no fetch of file:
const main = fs.readFileSync(path.join(app, 'stremio-web-6.1.3', 'scripts', 'main.js'), 'utf8');
if (main.includes('scripts/worker.js')) fail('AC-B3: worker is referenced by file URL');
if (/fetch\(["'`]file:/.test(main)) fail('AC-B3: fetch of file:');

// B-WASM / min target webOS 6 (Chromium 79): enhanced-tv/core.wasm must validate under the Chromium 79 feature set
// (no reference-types / multi-value), contain no externref, and the gate must carry the webOS 6 floor. Since beta.25 (P16)
// main.js carries NO inline copy of the WASM: the core worker gets the early Module or the file's bytes.
const wasms = inlinedWasm(main);
if (wasms.length !== 0) fail('B-WASM: main.js must not inline the core wasm (P16), found ' + wasms.length + ' copies');
if (/AGFzbQEAAAA[A-Za-z0-9+/=]{100000,}/.test(main)) fail('B-WASM: a large base64 wasm is still inside main.js');
const sum = await assertChromium79Wasm(fs.readFileSync(path.join(app, 'enhanced-tv', 'core.wasm')), 'core.wasm');
log('B-WASM ok (core.wasm ' + (sum.bytes / 1048576).toFixed(2) + ' MiB, not inlined in main.js, no externref/reference-types/multi-value, validates under the Chromium 79 feature set)');
if (main.includes('externref')) fail('B-WASM: "externref" appears in main.js (glue still uses the externref table)');
// B3-1 (SPEC 10.2.2): early core compile. core.wasm is the pinned build (the only copy since P16).
{
  const wasmFile = path.join(app, 'enhanced-tv', 'core.wasm');
  if (!fs.existsSync(wasmFile)) fail('B3-1: enhanced-tv/core.wasm missing');
  const wb = fs.readFileSync(wasmFile);
  const pinned = fs.readFileSync(path.join(ROOT, 'tools', 'core', 'expected-wasm.sha256'), 'utf8').trim().split(/\s+/)[0];
  if (sha256(wb) !== pinned) fail('B3-1: core.wasm sha256 differs from tools/core/expected-wasm.sha256');
  await assertChromium79Wasm(wb, 'core.wasm');
  // beta.25 rescue copy (early-core.ts, only when the XHR of core.wasm is refused): byte-identical once decoded
  const rescueFile = path.join(app, 'enhanced-tv', 'core-wasm.js');
  if (!fs.existsSync(rescueFile)) fail('B3-1: enhanced-tv/core-wasm.js (rescue copy) missing');
  const rm = /^window\.__etvCoreWasmB64="([A-Za-z0-9+/=]+)";\n?$/.exec(fs.readFileSync(rescueFile, 'utf8'));
  if (!rm || sha256(Buffer.from(rm[1], 'base64')) !== sha256(wb)) fail('B3-1: core-wasm.js does not decode to core.wasm');
  if (fs.readFileSync(path.join(app, 'index.html'), 'utf8').includes('core-wasm.js')) fail('B3-1: core-wasm.js must not be loaded by index.html');
  const earlyFile = path.join(app, 'enhanced-tv', 'early-core.js');
  if (!fs.existsSync(earlyFile)) fail('B3-1: enhanced-tv/early-core.js missing');
  const ec = fs.readFileSync(earlyFile, 'utf8');
  if (Buffer.byteLength(ec) >= 8192) fail('B3-1: early-core.js is ' + Buffer.byteLength(ec) + ' bytes, must be under 8 KiB');
  if (!ec.includes('enhanced-tv/core.wasm') || !ec.includes(String(wb.length))) fail('B3-1: early-core.js lacks the core.wasm path or its byte size');
  for (const bad of ['http:', 'https:', 'fetch(', 'importScripts', 'eval(', 'new Function']) if (ec.includes(bad)) fail('B3-1: early-core.js contains ' + bad);
  if (!main.includes('__etvCoreModule') || !main.includes('__etvCoreAbort') || !/45e3|45000/.test(main)) fail('B3-1: P12 (early-core transport) missing from main.js');
  // the worker source embedded in main.js is minified: the P13 replacement is {module_or_path:<param>.wasmModule}, exactly once
  if ((main.match(/module_or_path:\s*[\w$]+\.wasmModule/g) || []).length !== 1) fail('B3-1: the P13 replacement (module_or_path with wasmModule) must be in main.js exactly once');
  if (!/[\w$]+\.wasmModule\s*instanceof\s*WebAssembly\.Module/.test(main) && !/instanceof\s*WebAssembly\.Module\?\{module_or_path/.test(main)) fail('B3-1: P13 does not guard on WebAssembly.Module');
  // SPEC 10.2.2 item 5 (static part): the read-only facade never exposes minimize / startupInfo
  const tvSrcEarly = fs.readFileSync(path.join(app, 'enhanced-tv', 'enhanced-tv.js'), 'utf8');
  const facade = fs.readFileSync(path.join(ROOT, 'src', 'core', 'facade.ts'), 'utf8');
  if (/minimize|startupInfo/.test(facade)) fail('B3-1: src/core/facade.ts mentions minimize or startupInfo (SEC-3)');
  // SEC-B3-3: the release carries no perf-only code (flags, transpile cache)
  // (the perf build in dist-perf carries them on purpose: the check applies to the release only)
  if (!PERF_BUILD) for (const bad of ['etv.perf.flags', 'etv.tc.']) if (tvSrcEarly.includes(bad) || ec.includes(bad)) fail('B3: release contains perf-only code (' + bad + ')');
  // SEC-B3-7: the notices list the Rust crates compiled into core.wasm
  {
    const n = fs.readFileSync(path.join(app, 'THIRD_PARTY_NOTICES.txt'), 'utf8');
    const i = n.indexOf('Rust crates compiled into the Stremio core (core.wasm)');
    if (i < 0) fail('SEC-B3-7: THIRD_PARTY_NOTICES lacks the Rust crates section');
    const sec = n.slice(i);
    if ((sec.match(/^---- /gm) || []).length < 100 || sec.length < 50000) fail('SEC-B3-7: the Rust crates section is empty or too small');
  }
  // B3-BUG-5: handlesRelaunch:true means the app must activate itself on webOSRelaunch
  { const i = tvSrcEarly.indexOf('webOSRelaunch'); const seg = i < 0 ? '' : tvSrcEarly.slice(i, i + 700);
    if (!seg.includes('.activate()')) fail('B3-BUG-5: enhanced-tv.js does not call activate() in the webOSRelaunch handler'); }
  log('B3-1 ok (core.wasm pinned, core-wasm.js rescue copy identical, early-core.js ' + Buffer.byteLength(ec) + ' bytes es5, P12/P13 present, facade clean)');
}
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
