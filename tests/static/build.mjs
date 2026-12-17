// Static checks on the built IPK: AC-B1..B5, AC-X1, AC-X2. Independent of tools/check-build.mjs (that script's
// output is also run and recorded, but nothing here trusts it).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { suite, assert, eq } from '../lib/t.mjs';
import { extractIpk } from '../lib/ipk.mjs';
import { ROOT, IPK, TESTS, APP_ID } from '../lib/paths.mjs';

const require = createRequire(import.meta.url);
const postcss = require('postcss');
const s = suite('static');
const ex = await extractIpk();
const app = ex.appDir;
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const pngSize = (f) => { const b = fs.readFileSync(f); assert(b.slice(1, 4).toString() === 'PNG', f + ' not a png'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const FALLBACK_RE = /^not\s*\(\s*color\s*:\s*color-mix\(/i;

await s.check('AC-B1', 'npm run build produced the IPK (existing artifact inspected; clean-clone rebuild not repeated by this suite)', () => {
  assert(fs.existsSync(IPK), 'IPK missing: ' + IPK);
  const st = fs.statSync(IPK);
  return `IPK ${st.size} bytes, mtime ${st.mtime.toISOString()}; ar members: ${ex.names.join(',')}`;
});

await s.check('AC-B2a', 'IPK contains appinfo.json with the SPEC 3.7 fields', () => {
  const got = JSON.parse(fs.readFileSync(path.join(app, 'appinfo.json'), 'utf8'));
  const want = { id: APP_ID, version: '1.3.28', vendor: 'Unofficial community build', type: 'web', main: 'index.html', title: 'Stremio Enhanced TV (unofficial)', icon: 'icon.png', largeIcon: 'largeIcon.png', iconColor: '#1d2027', resolution: '1920x1080', disableBackHistoryAPI: true, handlesRelaunch: true, transparent: false };
  eq(got, want);
  return 'appinfo.json equals SPEC 3.7';
});
await s.check('AC-B2b', 'icons 80x80 and 130x130', () => {
  eq(pngSize(path.join(app, 'icon.png')), [80, 80]);
  eq(pngSize(path.join(app, 'largeIcon.png')), [130, 130]);
  return 'icon.png 80x80, largeIcon.png 130x130';
});
await s.check('AC-B2c', 'index.html, gate.js, enhanced-tv.js, THIRD_PARTY_NOTICES.txt present', () => {
  for (const f of ['index.html', 'enhanced-tv/gate.js', 'enhanced-tv/enhanced-tv.js', 'THIRD_PARTY_NOTICES.txt']) assert(fs.existsSync(path.join(app, f)), 'missing ' + f);
  const n = fs.readFileSync(path.join(app, 'THIRD_PARTY_NOTICES.txt'), 'utf8');
  for (const k of ['GPL', 'MIT', 'REVENGE977']) assert(n.includes(k), 'notices lack ' + k);
  return 'present; notices mention GPL/MIT/REVENGE977 (' + n.length + ' chars)';
});
await s.check('AC-B2d', 'service files with the service id packaged', () => {
  for (const f of ['services.json', 'package.json', 'index.js', 'fetcher.js']) assert(fs.existsSync(path.join(ex.svcDir, f)), 'missing service file ' + f);
  assert(path.basename(ex.svcDir) === APP_ID + '.service');
  eq(JSON.parse(fs.readFileSync(path.join(ex.svcDir, 'services.json'), 'utf8')).id, APP_ID + '.service');
  eq(JSON.parse(fs.readFileSync(path.join(ex.svcDir, 'package.json'), 'utf8')).name, APP_ID + '.service');
  return 'service dir ' + path.basename(ex.svcDir) + ' ok';
});

const jsAll = walk(app).filter((f) => f.endsWith('.js'));
await s.check('AC-B3a', 'es-check es2022 passes on every .js in the app except gate.js (es5)', () => {
  const rel = (f) => path.relative(app, f).replace(/\\/g, '/');
  const es2022 = jsAll.filter((f) => !f.endsWith('gate.js')).map(rel);
  const bin = path.join(TESTS, 'node_modules', 'es-check', 'index.js');
  const r = spawnSync(process.execPath, [bin, 'es2022', ...es2022], { cwd: app, encoding: 'utf8', timeout: 600000 });
  assert(r.status === 0, 'es-check es2022 failed: ' + (r.stdout + r.stderr).slice(-800));
  const g = spawnSync(process.execPath, [bin, 'es5', 'enhanced-tv/gate.js'], { cwd: app, encoding: 'utf8' });
  assert(g.status === 0, 'es-check es5 gate failed: ' + (g.stdout + g.stderr).slice(-500));
  return `es2022 ok on ${es2022.length} files (${es2022.join(', ')}); gate.js es5 ok`;
});
await s.check('AC-B3d', 'legacy target (SPEC 1.5): no syntax newer than Chromium 79 in any app .js except gate.js (AST scan: optional chaining, ??, ??=, logical assignment, private methods/in, static blocks, top-level await, numeric separators, bigint literals ok)', async () => {
  const acorn = await import('acorn');
  const files = jsAll.filter((f) => !f.endsWith('gate.js'));
  const bad = {};
  const BADTYPES = new Set(['ChainExpression', 'StaticBlock', 'PrivateIdentifier', 'ImportExpression']);
  for (const f of files) {
    const ast = acorn.parse(fs.readFileSync(f, 'utf8'), { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: false });
    const stack = [ast];
    while (stack.length) {
      const n = stack.pop();
      if (!n || typeof n.type !== 'string') continue;
      let why = null;
      if (BADTYPES.has(n.type) && n.type !== 'ImportExpression') why = n.type;
      else if (n.type === 'LogicalExpression' && n.operator === '??') why = 'nullish ??';
      else if (n.type === 'AssignmentExpression' && ['??=', '||=', '&&='].includes(n.operator)) why = 'logical assignment ' + n.operator;
      else if (n.type === 'Literal' && typeof n.raw === 'string' && /^\d.*_/.test(n.raw)) why = 'numeric separator';
      if (why) bad[f] = (bad[f] || new Set()).add(why);
      for (const k in n) { const v = n[k]; if (k === 'type' || k === 'loc') continue; if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') stack.push(c); } else if (v && typeof v.type === 'string') stack.push(v); }
    }
  }
  const msg = Object.entries(bad).map(([f, w]) => path.relative(app, f) + ': ' + [...w].join(',')).join(' | ');
  assert(!msg, 'post-Chromium-79 syntax present: ' + msg);
  return 'AST scan clean on ' + files.length + ' files';
});
await s.check('AC-B3b', 'no fetch( of file:, worker not loaded by file URL', () => {
  for (const f of jsAll) {
    const t = fs.readFileSync(f, 'utf8');
    assert(!/fetch\(\s*["'`]file:/.test(t), 'fetch(file:) in ' + f);
    assert(!/new Worker\(\s*["'`][^"'`]*worker\.js/.test(t), 'file Worker URL in ' + f);
  }
  const main = fs.readFileSync(path.join(app, 'stremio-web-6.1.3/scripts/main.js'), 'utf8');
  assert(/createObjectURL\(new Blob\(\[/.test(main), 'no Blob worker creation found in main.js');
  return 'no fetch(file:), no file-URL Worker; Blob worker creation present';
});
await s.check('AC-B3c', 'ES5 gate.js has no ES6+ syntax tokens (arrow, let/const, template literal)', () => {
  const g = fs.readFileSync(path.join(app, 'enhanced-tv/gate.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert(!/=>|\blet\b|\bconst\b|`/.test(g), 'ES6 token in gate.js');
  return 'ok';
});

const css = fs.readFileSync(path.join(app, 'stremio-web-6.1.3/styles/main.css'), 'utf8');
await s.check('AC-B4', 'built CSS contains all ten hashed class names', () => {
  const C = ['button-container-zVLH6', 'toggle-container-lZfHP', 'player-container-wIELK', 'control-bar-buttons-menu-container-M6L0_', 'slider-hBDOf', 'selected-S7SeK', 'toast-item-container-nG0uk', 'install-button-container-yfcq5', 'label-OnWh2', 'modal-container-OuxEF'];
  const miss = C.filter((c) => !css.includes(c));
  assert(!miss.length, 'missing ' + miss);
  return 'all 10 present';
});

await s.check('AC-B5a', 'every built CSS rule with color-mix( has an @supports-not fallback without color-mix', () => {
  const root = postcss.parse(css);
  let total = 0;
  const uncovered = [];
  const inFallback = (n) => { for (let p = n.parent; p; p = p.parent) if (p.type === 'atrule' && p.name === 'supports' && FALLBACK_RE.test(p.params)) return true; return false; };
  const fallbackSel = new Set();
  root.walkAtRules('supports', (a) => { if (FALLBACK_RE.test(a.params)) a.walkRules((r) => fallbackSel.add(r.selector)); });
  root.walkDecls((d) => {
    if (!d.value.includes('color-mix(') || inFallback(d)) return;
    total++;
    let cont = d.parent;
    while (cont && cont.type !== 'rule' && !(cont.type === 'atrule' && /keyframes/.test(cont.name))) cont = cont.parent;
    if (cont && cont.type === 'rule' && !fallbackSel.has(cont.selector)) uncovered.push(cont.selector.slice(0, 80));
  });
  let leaks = 0;
  root.walkAtRules('supports', (a) => { if (FALLBACK_RE.test(a.params) && a.nodes.map((n) => n.toString()).join('').includes('color-mix(')) leaks++; });
  assert(total > 0, 'no color-mix found at all (suspicious)');
  assert(!uncovered.length, `${uncovered.length} color-mix rules lack a fallback: ${uncovered.slice(0, 5).join(' | ')}`);
  assert(leaks === 0, leaks + ' fallback blocks still contain color-mix(');
  return `${total} color-mix declarations; all covered; 0 fallback leaks`;
});
await s.check('AC-B5b', 'fallback values are resolved colors (no var()/@var/NaN in @supports-not blocks)', () => {
  const root = postcss.parse(css);
  const bad = [];
  root.walkAtRules('supports', (a) => { if (FALLBACK_RE.test(a.params)) a.walkDecls((d) => { if (/color-mix|@[a-z]|NaN|undefined/.test(d.value)) bad.push(d.prop + ':' + d.value); }); });
  assert(!bad.length, 'unresolved fallback values: ' + bad.slice(0, 5).join(' | '));
  return 'ok';
});
await s.check('AC-B5c', 'index.html: no remote <script src>, no cast_sender/appleid, head order, no manifest link', () => {
  const html = fs.readFileSync(path.join(app, 'index.html'), 'utf8');
  assert(!/<script[^>]+src=["']?https?:/i.test(html), 'remote script');
  assert(!/cast_sender|appleid/i.test(html), 'cast_sender/appleid present');
  const ord = ['<meta charset', 'Content-Security-Policy', 'enhanced-tv/gate.js', 'enhanced-tv/enhanced-tv.js', 'stremio-web-6.1.3/styles/main.css'].map((x) => html.indexOf(x));
  assert(ord.every((i) => i >= 0) && ord.every((v, i) => !i || v > ord[i - 1]), 'head order ' + ord);
  assert(!/rel=["']manifest["']/.test(html), 'manifest link present (P9)');
  return 'ok; order ' + ord.join('<');
});
await s.check('AC-X2a', 'CSP meta identical to SPEC 6.7', () => {
  const html = fs.readFileSync(path.join(app, 'index.html'), 'utf8');
  const spec = fs.readFileSync(path.join(ROOT, 'SPEC.md'), 'utf8');
  const m = spec.match(/(default-src 'self' file:;[\s\S]*?form-action 'none')/);
  assert(m, 'cannot parse CSP from SPEC');
  const want = m[1].replace(/\s*\r?\n\s*/g, ' ').trim();
  const got = html.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)[1];
  eq(got, want);
  return 'CSP == SPEC 6.7 (' + got.length + ' chars)';
});

await s.check('AC-X1a', 'secret scan over tracked repo files (excluding upstream/ vendored sources and lockfiles)', () => {
  const ls = spawnSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' });
  const names = ls.stdout.split('\n').map((x) => x.trim());
  const files = names.filter((f) => f && !f.startsWith('upstream/') && !/package-lock\.json$/.test(f) && !/\.(png|ico|ttf|woff2?|jpg)$/.test(f));
  const PATTERNS = [/AKIA[0-9A-Z]{16}/, /ghp_[A-Za-z0-9]{30,}/, /github_pat_[A-Za-z0-9_]{30,}/, /xox[baprs]-[A-Za-z0-9-]{10,}/, /-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/, /AIza[0-9A-Za-z_-]{35}/, /sk-[A-Za-z0-9]{32,}/, /(api[_-]?key|secret|passw(or)?d|token)\s*[:=]\s*["'][A-Za-z0-9_\-\/+=]{16,}["']/i, /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\./];
  const hits = [];
  for (const f of files) {
    let t; try { t = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { continue; }
    for (const p of PATTERNS) { const m = t.match(p); if (m) hits.push(f + ': ' + m[0].slice(0, 40)); }
  }
  const envFiles = names.filter((f) => /(^|\/)\.env/.test(f) || /\.(pem|key|p12|ipk)$/.test(f));
  assert(!hits.length, 'possible secrets: ' + hits.join(' | '));
  assert(!envFiles.length, 'sensitive files tracked: ' + envFiles);
  return `${files.length} files scanned, 0 hits; no .env/.pem/.ipk tracked`;
});
await s.check('AC-X1b', '.gitignore covers .env, *.ipk, dist/, .work/', () => {
  const g = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split(/\r?\n/).map((x) => x.trim());
  const miss = ['.env', '*.ipk', 'dist/', '.work/'].filter((x) => !g.includes(x));
  assert(!miss.length, 'not covered: ' + miss);
  return 'ok';
});
await s.check('AC-X1c', 'built own code (enhanced-tv.js, gate.js, service) has no secrets / sentry', () => {
  const own = [path.join(app, 'enhanced-tv/enhanced-tv.js'), path.join(app, 'enhanced-tv/gate.js'), ...fs.readdirSync(ex.svcDir).map((f) => path.join(ex.svcDir, f))];
  const hits = [];
  for (const f of own) {
    const t = fs.readFileSync(f, 'utf8');
    for (const p of [/AKIA[0-9A-Z]{16}/, /ghp_[A-Za-z0-9]{30,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /sentry\.io/i, /SENTRY_DSN/]) { const m = t.match(p); if (m) hits.push(path.basename(f) + ': ' + m[0]); }
  }
  assert(!hits.length, hits.join(' | '));
  return 'ok';
});
await s.check('SEC-5', 'no Sentry DSN literal in the stremio-web bundle', () => {
  const main = fs.readFileSync(path.join(app, 'stremio-web-6.1.3/scripts/main.js'), 'utf8');
  const real = main.match(/https:\/\/[0-9a-f]{20,}@[^"'\s]*sentry[^"'\s]*/g) || [];
  assert(!real.length, 'sentry DSN literal in main.js: ' + real[0]);
  return 'no sentry DSN literal';
});
await s.check('P15', 'Spanish: the Board route is named "Inicio", not "Panel" (P15 in the bundle)', () => {
  const main = fs.readFileSync(path.join(app, 'stremio-web-6.1.3/scripts/main.js'), 'utf8');
  assert(/Board:"Inicio"|"Board":"Inicio"/.test(main), 'es-ES Board label is not Inicio');
  assert(!/Board:"Panel"|"Board":"Panel"/.test(main), 'es-ES Board label Panel still in main.js');
  return 'Board: Inicio';
});
await s.check('AC-B-chk', 'run tools/check-build.mjs (backend self-check); output recorded', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/check-build.mjs')], { cwd: ROOT, encoding: 'utf8', timeout: 900000 });
  const out = (r.stdout + r.stderr).trim();
  assert(r.status === 0, 'check-build exit ' + r.status + ': ' + out.slice(-600));
  return 'exit 0: ' + out.split(/\r?\n/).slice(-8).join(' | ');
});
s.finish();
