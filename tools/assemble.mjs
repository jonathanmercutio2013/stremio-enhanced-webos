// Assembles dist/app and dist/service (SPEC 4.3).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, WORK, WEB, DIST, PERF_BUILD, APP_ID, log, fail, rmrf, copyDir } from './lib.mjs';
import { generateNotices } from './notices.mjs';
import { sha256 } from './core-check.mjs';

const req = createRequire(import.meta.url);
const LF = (text) => text.split('\r\n').join('\n');

const webBuild = path.join(WEB, 'build');
const tvJs = path.join(WORK, PERF_BUILD ? 'enhanced-tv-perf' : 'enhanced-tv', 'enhanced-tv.js');
const earlyJs = path.join(WORK, PERF_BUILD ? 'enhanced-tv-perf' : 'enhanced-tv', 'early-core.js');
const coreWasm = path.join(ROOT, '.work-core', 'core', 'stremio_core_web_bg.wasm');
const gate = path.join(ROOT, 'src', 'boot', 'gate.js');
const gateCaps = path.join(ROOT, 'tools', 'legacy', 'gate-capabilities.js');
for (const f of [path.join(webBuild, 'index.html'), tvJs, earlyJs, coreWasm, gate, gateCaps]) {
  if (!fs.existsSync(f)) fail('missing input: ' + f + ' (run build:web and build:tv first)');
}

rmrf(DIST);
const app = path.join(DIST, 'app');
copyDir(webBuild, app);
rmrf(path.join(app, 'images', 'splash')); // iOS splash screens: unused on TV (their <link>s are removed by P9)
fs.mkdirSync(path.join(app, 'enhanced-tv'), { recursive: true });

// Gate: derived from the frontend-owned src/boot/gate.js (ES5). The externref probe is replaced by the legacy capability block
// (tools/legacy/gate-capabilities.js, backend-owned) and the unsupported message gets the webOS 6 floor. Markers are asserted once.
{
  let g = LF(fs.readFileSync(gate, 'utf8'));
  const cond = '  if (!supportsWasmExternref()) {';
  const msg = ') is too old. Requires webOS TV 24+ (Chromium 108+).';
  if (g.split(cond).length !== 2) fail('gate.js: externref condition marker not found exactly once (src/boot/gate.js changed?)');
  if (g.split(msg).length !== 2) fail('gate.js: unsupported-message marker not found exactly once (src/boot/gate.js changed?)');
  const block = LF(fs.readFileSync(gateCaps, 'utf8')).trimEnd();
  g = g.replace(cond, () => block).replace(msg, () => ') is too old. Requires webOS TV 6+ (Chromium 79+).');
  fs.writeFileSync(path.join(app, 'enhanced-tv', 'gate.js'), g);
}
fs.copyFileSync(tvJs, path.join(app, 'enhanced-tv', 'enhanced-tv.js'));
fs.copyFileSync(earlyJs, path.join(app, 'enhanced-tv', 'early-core.js'));
// B3-1c: the core WASM as an app file for the early compile worker (SPEC 10.2.2); must be the pinned build
{
  const pinned = fs.readFileSync(path.join(ROOT, 'tools', 'core', 'expected-wasm.sha256'), 'utf8').trim().split(/\s+/)[0];
  const wasmBuf = fs.readFileSync(coreWasm);
  if (sha256(wasmBuf) !== pinned) fail('core.wasm sha256 ' + sha256(wasmBuf) + ' differs from tools/core/expected-wasm.sha256 (' + pinned + ')');
  fs.writeFileSync(path.join(app, 'enhanced-tv', 'core.wasm'), wasmBuf);
  // beta.25: rescue copy, read only if the TV refuses the XHR of core.wasm (early-core.ts). main.js has no inline copy.
  fs.writeFileSync(path.join(app, 'enhanced-tv', 'core-wasm.js'), 'window.__etvCoreWasmB64="' + wasmBuf.toString('base64') + '";\n');
}

// Legacy CSS transforms over the FINAL main.css (css-modules hash the class names, so this cannot run inside webpack):
// flex gap, :focus-visible, scale, aspect-ratio, inset, dvh ... fallbacks gated by the html.etv-* classes set by gate.js.
{
  const postcss = req('postcss');
  const legacy = req('./postcss-legacy.cjs');
  const f = path.join(app, 'stremio-web-6.1.3', 'styles', 'main.css');
  if (!fs.existsSync(f)) fail('missing main.css');
  const before = fs.readFileSync(f, 'utf8');
  const stats = {};
  const unresolved = [];
  const out = postcss([legacy({ raw: true, stats, unresolved })]).process(before, { from: undefined }).css;
  if (unresolved.length) fail('legacy CSS: ' + unresolved.length + ' flex-gap rules with unresolved display, e.g. ' + unresolved.slice(0, 3).join(' | '));
  fs.writeFileSync(f, out);
  log('legacy css ' + before.length + ' -> ' + out.length + ' bytes ' + JSON.stringify(stats));
}

// appinfo + icons
const appinfo = JSON.parse(fs.readFileSync(path.join(ROOT, 'webos', 'appinfo.json'), 'utf8'));
if (appinfo.id !== APP_ID) fail('appinfo id mismatch');
fs.copyFileSync(path.join(ROOT, 'webos', 'appinfo.json'), path.join(app, 'appinfo.json'));
function pngSize(file) {
  const b = fs.readFileSync(file);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}
for (const [name, px] of [['icon.png', 80], ['largeIcon.png', 130]]) {
  const src = path.join(ROOT, 'webos', 'icons', name);
  if (!fs.existsSync(src)) fail('missing icon ' + name + ' (run: npm run icons)');
  const [w, h] = pngSize(src);
  if (w !== px || h !== px) fail(name + ' must be ' + px + 'x' + px + ', is ' + w + 'x' + h);
  fs.copyFileSync(src, path.join(app, name));
}

fs.writeFileSync(path.join(app, 'THIRD_PARTY_NOTICES.txt'), generateNotices());

// service
const svcSrc = path.join(ROOT, 'webos', 'service');
const svcDst = path.join(DIST, 'service');
copyDir(svcSrc, svcDst);
const svcJson = JSON.parse(fs.readFileSync(path.join(svcDst, 'services.json'), 'utf8'));
if (svcJson.id !== APP_ID + '.service') fail('service id mismatch');

log('assemble OK -> dist/app, dist/service');
