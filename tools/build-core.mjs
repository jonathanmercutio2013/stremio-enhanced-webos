// Rebuilds @stremio/stremio-core-web 0.69.5 from source WITHOUT reference-types (externref), so the WASM runs on Chromium 79 (webOS 6).
// Output (cached by tag + recipe hash): .work-core/core/{stremio_core_web.js, stremio_core_web_bg.wasm, bridge.js, worker.js, BUILD_INFO.json}
// Needs Docker (rust:1.95 image) only when the cache is missing. See SPIKE_WEBOS6.md section 1 for the why.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT, log, fail, run } from './lib.mjs';
import { assertChromium79Wasm, sha256 } from './core-check.mjs';

export const CORE_TAG = 'stremio-core-web-v0.69.5';
export const CORE_COMMIT = 'feff147bc1be9585ecde5a902065704b8d7414d7';
// Pinned by digest (SEC-10): rust:1.95 is a mutable tag. To move to a new toolchain, update the digest AND tools/core/expected-wasm.sha256.
export const RUST_IMAGE = 'rust:1.95@sha256:f49565f188ee00bc2a18dd418183f2c5f23ef7d6e691890517ed341a598f67c3';
const EXPECTED_FILE = path.join(ROOT, 'tools', 'core', 'expected-wasm.sha256');
const expectedWasmSha = () => fs.readFileSync(EXPECTED_FILE, 'utf8').trim().split(/\s+/)[0];
// ETV_CORE_DIR / ETV_CORE_TARGET_VOLUME exist for verification runs (e.g. a cold, separate rebuild to prove determinism)
export const CORE_DIR = process.env.ETV_CORE_DIR ? path.resolve(process.env.ETV_CORE_DIR) : path.join(ROOT, '.work-core');
export const CORE_OUT = path.join(CORE_DIR, 'core');
const SCRIPT = path.join(ROOT, 'tools', 'core', 'build-core.sh');
const recipe = () => sha256(Buffer.from(CORE_COMMIT + RUST_IMAGE + fs.readFileSync(SCRIPT, 'utf8') + fs.readFileSync(fileURLToPath(import.meta.url), 'utf8')));

function docker(args) {
  const r = spawnSync('docker', args, { stdio: 'inherit', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
  if (r.status !== 0) fail('docker ' + args.slice(0, 3).join(' ') + ' failed (is Docker Desktop running?)');
}
const fwd = (p) => p.split('\\').join('/');

/** Removes a wasm custom section by name (the generic std objects leave reference-types/multivalue in `target_features`). */
export function stripSection(buf, name) {
  const leb = (o) => { let r = 0, s = 0, c = 0; for (;;) { const x = buf[o + c++]; r |= (x & 0x7f) << s; s += 7; if (!(x & 0x80)) break; } return [r, c]; };
  let o = 8; const parts = [buf.subarray(0, 8)]; let removed = 0;
  while (o < buf.length) {
    const start = o; const id = buf[o++]; const [len, n] = leb(o); o += n; const end = o + len;
    if (id === 0) { const [nl, nn] = leb(o); if (buf.subarray(o + nn, o + nn + nl).toString() === name) { removed++; o = end; continue; } }
    parts.push(buf.subarray(start, end)); o = end;
  }
  if (removed !== 1) fail('expected exactly one ' + name + ' section, removed ' + removed);
  return Buffer.concat(parts);
}

export async function buildCore({ force = false } = {}) {
  const info = path.join(CORE_OUT, 'BUILD_INFO.json');
  if (!force && fs.existsSync(info)) {
    const i = JSON.parse(fs.readFileSync(info, 'utf8'));
    if (i.recipe === recipe() && i.commit === CORE_COMMIT && ['stremio_core_web.js', 'stremio_core_web_bg.wasm', 'bridge.js', 'worker.js'].every((f) => fs.existsSync(path.join(CORE_OUT, f)))) {
      const wasm = fs.readFileSync(path.join(CORE_OUT, 'stremio_core_web_bg.wasm'));
      if (sha256(wasm) === i.wasmSha256 && i.wasmSha256 === expectedWasmSha()) { log('core cache hit (' + CORE_TAG + ', wasm sha ' + i.wasmSha256.slice(0, 12) + ')'); return CORE_OUT; }
    }
  }
  const src = path.join(CORE_DIR, 'src');
  const out = path.join(CORE_DIR, 'out');
  fs.mkdirSync(out, { recursive: true });
  if (!fs.existsSync(path.join(src, 'Cargo.toml'))) {
    run('git', ['-c', 'core.autocrlf=false', 'clone', '--depth', '1', '--branch', CORE_TAG, 'https://github.com/Stremio/stremio-core', src]);
  }
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: src, encoding: 'utf8' }).stdout.trim();
  if (head !== CORE_COMMIT) fail('stremio-core checkout is at ' + head + ', expected ' + CORE_COMMIT + ' (delete .work-core/src)');

  const base = ['run', '--rm', '-v', fwd(src) + ':/src', '-v', fwd(out) + ':/out', '-v', fwd(SCRIPT) + ':/build-core.sh:ro',
    '-v', 'core-cargo-registry:/usr/local/cargo/registry', '-v', (process.env.ETV_CORE_TARGET_VOLUME || 'core-target') + ':/cargo-target', '-v', 'core-tools:/cargo-tools', RUST_IMAGE, 'sh', '/build-core.sh'];
  docker([...base, 'build']);
  const raw = fs.readFileSync(path.join(out, 'raw.wasm'));
  fs.writeFileSync(path.join(out, 'raw-stripped.wasm'), stripSection(raw, 'target_features'));
  docker([...base, 'bindgen']);

  // babel the glue exactly like stremio-core-web/scripts/build.sh does (project .babelrc)
  const pkg = path.join(src, 'stremio-core-web');
  // --ignore-scripts (SEC-10): the babel toolchain needs no install scripts
  run('npm', ['ci', '--no-audit', '--no-fund', '--ignore-scripts'], { cwd: pkg });
  fs.mkdirSync(path.join(pkg, 'wasm_build'), { recursive: true });
  fs.copyFileSync(path.join(out, 'wasm_build', 'stremio_core_web.js'), path.join(pkg, 'wasm_build', 'stremio_core_web.js'));
  for (const [i, o] of [['wasm_build/stremio_core_web.js', 'stremio_core_web.js'], ['src/bridge.js', 'bridge.js'], ['src/worker.js', 'worker.js']]) {
    run('npx', ['babel', i, '--config-file', './.babelrc', '--out-file', path.join(out, o)], { cwd: pkg });
  }

  // size/speed pass with explicit feature flags (binaryen from devDependencies)
  const wasmOpt = path.join(ROOT, 'node_modules', 'binaryen', 'bin', 'wasm-opt');
  run(process.execPath, [wasmOpt, path.join(out, 'wasm_build', 'stremio_core_web_bg.wasm'), '-Os', '--enable-bulk-memory', '--enable-sign-ext',
    '--enable-nontrapping-float-to-int', '--enable-mutable-globals', '--disable-reference-types', '--disable-multivalue', '--strip-target-features',
    '-o', path.join(out, 'core_opt.wasm')]);

  const wasm = fs.readFileSync(path.join(out, 'core_opt.wasm'));
  const sum = await assertChromium79Wasm(wasm, 'rebuilt core');
  const got = sha256(wasm);
  if (got !== expectedWasmSha()) {
    fail('rebuilt core wasm sha256 ' + got + ' != pinned ' + expectedWasmSha() + ' (tools/core/expected-wasm.sha256). The toolchain, image, flags or source changed. Review the change, then update the pinned hash on purpose.');
  }
  fs.rmSync(CORE_OUT, { recursive: true, force: true });
  fs.mkdirSync(CORE_OUT, { recursive: true });
  fs.writeFileSync(path.join(CORE_OUT, 'stremio_core_web_bg.wasm'), wasm);
  for (const f of ['stremio_core_web.js', 'bridge.js', 'worker.js']) fs.copyFileSync(path.join(out, f), path.join(CORE_OUT, f));
  fs.writeFileSync(info, JSON.stringify({ tag: CORE_TAG, commit: CORE_COMMIT, image: RUST_IMAGE, recipe: recipe(), wasmSha256: sha256(wasm), ...sum }, null, 2));
  log('core rebuilt: ' + JSON.stringify(sum));
  return CORE_OUT;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildCore({ force: process.argv.includes('--force') });
}
