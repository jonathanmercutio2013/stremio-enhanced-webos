// Builds stremio-web 6.1.3 from a patched copy in .work/ (upstream/ is never touched). SPEC 1.8, 4.3.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ROOT, WORK, WEB, COREJS, log, fail, run, pnpm, rmrf, copyDir, walk } from './lib.mjs';
import { buildCore } from './build-core.mjs';
import { diffAgainstNpm } from './core-check.mjs';

const UP = path.join(ROOT, 'upstream', 'stremio-web');
const PATCHES = path.join(ROOT, 'patches', 'stremio-web');
const LF = (text) => text.split('\r\n').join('\n');
if (!fs.existsSync(path.join(UP, 'package.json'))) fail('upstream/stremio-web is missing');

// 1. fresh copy (node_modules kept as an install cache)
fs.mkdirSync(WORK, { recursive: true });
fs.mkdirSync(WEB, { recursive: true });
for (const e of fs.readdirSync(WEB)) if (e !== 'node_modules') rmrf(path.join(WEB, e));
copyDir(UP, WEB, (name) => name === 'node_modules' || name === 'build' || name === '.git');

// Normalize line endings of the text files we patch (git autocrlf on Windows checkouts)
for (const f of walk(WEB, [], (n) => n === 'node_modules')) {
  if (/\.(js|ts|tsx|html|json|less|yaml|yml)$/.test(f)) {
    const b = fs.readFileSync(f);
    if (b.includes(13)) fs.writeFileSync(f, LF(b.toString('utf8')));
  }
}

// 2. git-apply patches P1,P2,P4,P5,P7,P8,P9,P11,P12,P14,P16,P17,P18,P19,P20,P21,P22 in NUMERIC order (P12 sits on top of P5; a string sort puts p12 before p5)
const pNum = (f) => { const m = /^p(\d+)/.exec(f); if (!m) fail('patch file without a P number: ' + f); return parseInt(m[1], 10); };
const patches = fs.readdirSync(PATCHES).filter((f) => f.endsWith('.patch')).sort((x, y) => pNum(x) - pNum(y));
if (patches.length !== 16) fail('expected 16 patch files, found ' + patches.length);
for (const p of patches) {
  // normalize the patch's line endings into a temp copy (autocrlf checkouts)
  const tmp = path.join(WORK, p);
  fs.writeFileSync(tmp, LF(fs.readFileSync(path.join(PATCHES, p), 'utf8')));
  // -v lists every file it patched; a "Skipped patch" line means git applied nothing (e.g. a `diff --git` header): fail loudly
  const g = spawnSync('git', ['-c', 'core.autocrlf=false', 'apply', '-v', '--whitespace=nowarn', '--unsafe-paths', '--directory=.', tmp], { cwd: WEB, encoding: 'utf8' });
  if (g.status !== 0) fail('git apply ' + p + ' failed: ' + String(g.stderr || g.stdout).slice(0, 500));
  if (/Skipped patch/.test(String(g.stdout) + String(g.stderr)) || !/Applied patch/.test(String(g.stdout) + String(g.stderr))) fail(p + ': git skipped the patch (nothing applied)');
  log('applied ' + p);
}

// 3. dependencies: frozen install of the upstream lockfile, then P3 (browserslist + core-js)
// (core-js only has a banner postinstall; do not fail on ignored dependency build scripts)
fs.appendFileSync(path.join(WEB, 'pnpm-workspace.yaml'), '\nstrictDepBuilds: false\n');
pnpm(['install', '--frozen-lockfile'], WEB);
pnpm(['add', '--save-prod', '--save-exact', 'core-js@' + COREJS, '--ignore-workspace-root-check'], WEB);
const pkgPath = path.join(WEB, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.browserslist = ['chrome >= 79'];
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 4) + '\n');
log('P3 applied: browserslist chrome >= 79, core-js ' + COREJS);

// 3b. P10 (webOS 6 / Chromium 79): babel must also transpile .cjs/.mjs dependencies (react-aria ships untranspiled ?. and ??)
{
  const wc = path.join(WEB, 'webpack.config.js');
  const t = fs.readFileSync(wc, 'utf8');
  const rule = 'test: /\\.js$/,\n                exclude: BABEL_EXCLUDE';
  if (t.split(rule).length !== 2) fail('P10: babel rule not found exactly once in webpack.config.js');
  fs.writeFileSync(wc, t.replace(rule, () => 'test: /\\.[cm]?js$/,\n                exclude: BABEL_EXCLUDE'));
  log('P10 applied: babel rule covers .js/.cjs/.mjs');
}

// 3c. B-WASM: swap in the stremio-core-web rebuilt without reference-types (Chromium 79 cannot run the npm wasm)
{
  const coreSrc = await buildCore();
  const coreDst = fs.realpathSync(path.join(WEB, 'node_modules', '@stremio', 'stremio-core-web'));
  // A node_modules cache from a previous build already carries P13 in worker.js: undo exactly that change (and nothing
  // else) so the byte-identical check below still compares the pristine file. P13 is applied again in step 4.
  {
    const p13 = JSON.parse(fs.readFileSync(path.join(PATCHES, 'p13-core-worker-module.json'), 'utf8'));
    const wf = path.join(coreDst, 'worker.js');
    const cur = LF(fs.readFileSync(wf, 'utf8'));
    const pristine = LF(fs.readFileSync(path.join(coreSrc, 'worker.js'), 'utf8'));
    if (cur !== pristine && cur === pristine.replace(p13.search, () => p13.replace)) {
      fs.rmSync(wf);
      fs.writeFileSync(wf, fs.readFileSync(path.join(coreSrc, 'worker.js')));
      log('P13 undone in the cached worker.js before the core check');
    }
  }
  diffAgainstNpm(coreDst, coreSrc);
  for (const f of ['stremio_core_web.js', 'stremio_core_web_bg.wasm']) {
    fs.rmSync(path.join(coreDst, f), { force: true }); // unlink first: pnpm hardlinks its store
    fs.copyFileSync(path.join(coreSrc, f), path.join(coreDst, f));
  }
  log('rebuilt core copied over the npm core');
}

// 4. JSON patches (P6, P13, P15, P23, P24) in numeric order: string replace in node_modules, asserts expectMatches; unlinks first because
// pnpm hardlinks its store; detects "already applied" (node_modules cache from a previous build)
const jsonPatches = fs.readdirSync(PATCHES).filter((f) => f.endsWith('.json')).sort((x, y) => pNum(x) - pNum(y));
if (jsonPatches.length !== 5) fail('expected 5 JSON patch files, found ' + jsonPatches.length);
for (const f of jsonPatches) {
  const label = f.split('-')[0].toUpperCase();
  const jp = JSON.parse(fs.readFileSync(path.join(PATCHES, f), 'utf8'));
  const target = fs.realpathSync(path.join(WEB, jp.file));
  const src = LF(fs.readFileSync(target, 'utf8'));
  const matches = src.split(jp.search).length - 1;
  if (matches === 0 && src.split(jp.replace).length - 1 === 1) {
    log(label + ' already applied (node_modules cache from a previous build)');
  } else {
    if (matches !== jp.expectMatches) fail(label + ': expected ' + jp.expectMatches + ' match, found ' + matches);
    fs.rmSync(target);
    fs.writeFileSync(target, src.replace(jp.search, () => jp.replace));
    log(label + ' applied');
  }
}

// 5. two-pass webpack
const env = {
  ...process.env,
  NODE_ENV: 'production',
  TV_POSTCSS_PLUGIN: path.join(ROOT, 'tools', 'postcss-tv-fallbacks.js'),
};
delete env.COMMIT_HASH;
rmrf(path.join(WEB, 'build'));
rmrf(path.join(WEB, 'build-worker'));
pnpm(['exec', 'webpack', '--mode', 'production', '--env', 'pass=worker'], WEB, env);
if (!fs.existsSync(path.join(WEB, 'build-worker', 'worker.js'))) fail('worker pass produced no worker.js');
pnpm(['exec', 'webpack', '--mode', 'production', '--env', 'pass=main'], WEB, env);

// 6. assertions
const build = path.join(WEB, 'build');
const html = path.join(build, 'index.html');
if (!fs.existsSync(html)) fail('no build/index.html');
const h = fs.readFileSync(html, 'utf8');
for (const bad of ['cast_sender', 'appleid', 'manifest.json']) if (h.includes(bad)) fail('index.html still references ' + bad);
if (/<script[^>]+src="https?:/.test(h)) fail('index.html has a remote script');
if (!h.includes('Content-Security-Policy') || !h.includes('enhanced-tv/gate.js') || !h.includes('enhanced-tv/early-core.js') || !h.includes('enhanced-tv/enhanced-tv.js')) fail('index.html lacks CSP/gate/enhanced-tv');
const mainJs = path.join(build, 'stremio-web-6.1.3', 'scripts', 'main.js');
if (!fs.existsSync(mainJs)) fail('missing main.js');
const mj = fs.readFileSync(mainJs, 'utf8');
if (!mj.includes('createObjectURL')) fail('main.js does not start the core worker from a Blob');
if (!mj.includes('__etvCoreModule')) fail('main.js lacks the P12 early-core transport (__etvCoreModule)');
const sha = crypto.createHash('sha256').update(mj).digest('hex').slice(0, 12);
log('build-web OK (main.js ' + (mj.length / 1048576).toFixed(1) + ' MiB, sha ' + sha + ')');
