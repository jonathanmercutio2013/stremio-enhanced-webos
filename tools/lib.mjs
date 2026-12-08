// Shared helpers for the build tools.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const WORK = path.join(ROOT, '.work');
export const WEB = path.join(WORK, 'stremio-web');
// ETV_PERF=1 builds into dist-perf/ (never touches dist/)
export const PERF_BUILD = process.env.ETV_PERF === '1';
export const DIST = path.join(ROOT, PERF_BUILD ? 'dist-perf' : 'dist');
export const APP_ID = 'io.github.jonathanmercutio2013.stremioenhancedtv';
export const PNPM = 'pnpm@11.8.0';
export const COREJS = '3.49.0';

export function log(msg) { console.log('[build] ' + msg); }

export function fail(msg) {
  console.error('[build] FAILED: ' + msg);
  process.exit(1);
}

export function run(cmd, args, opts = {}) {
  log('$ ' + cmd + ' ' + args.join(' '));
  const shell = process.platform === 'win32';
  const q = (a) => (shell && /[\s&|<>^()]/.test(a) ? '"' + a + '"' : a);
  const r = spawnSync(q(cmd), args.map(q), { stdio: 'inherit', shell, ...opts });
  if (r.status !== 0) fail(cmd + ' exited with ' + r.status + (r.error ? ' ' + r.error.message : ''));
}

export function pnpm(args, cwd, env) {
  run('npx', ['--yes', PNPM, ...args], { cwd, ...(env ? { env } : {}) });
}

export function rmrf(p) { fs.rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }

export function copyDir(src, dst, skip = () => false) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (skip(e.name, src)) continue;
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d, skip);
    else fs.copyFileSync(s, d);
  }
}

export function walk(dir, out = [], skip = () => false) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out, skip);
    else out.push(p);
  }
  return out;
}
