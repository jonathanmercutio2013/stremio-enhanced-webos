// One command: `npm test`. Runs every suite in its own process, then aggregates results into artifacts/results.json.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { TESTS, ARTIFACTS } from './lib/paths.mjs';

const only = process.argv.slice(2);
const SUITES = ['static/build.mjs', 'static/registry-syntax.mjs', 'unit/service.mjs', 'unit/security.mjs', 'e2e/boot.mjs', 'e2e/nav.mjs', 'e2e/mods.mjs', 'e2e/security.mjs', 'e2e/modal-pointer.mjs', 'e2e/player.mjs', 'e2e/gate-old.mjs', 'e2e/netcapture.mjs'];
fs.rmSync(path.join(ARTIFACTS, 'results'), { recursive: true, force: true });
fs.rmSync(path.join(ARTIFACTS, 'net'), { recursive: true, force: true });
let code = 0;
for (const s of SUITES) {
  if (only.length && !only.some((o) => s.includes(o))) continue;
  console.log(`\n######## ${s}`);
  const r = spawnSync(process.execPath, [path.join(TESTS, s)], { stdio: 'inherit', cwd: TESTS, timeout: 20 * 60 * 1000 });
  if (r.status !== 0) { console.log(`!! ${s} exited with ${r.status}`); }
}
const dir = path.join(ARTIFACTS, 'results');
const all = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) : [];
fs.writeFileSync(path.join(ARTIFACTS, 'results.json'), JSON.stringify(all, null, 2));
const c = (s) => all.filter((r) => r.status === s).length;
console.log(`\n==== TOTAL: PASS ${c('PASS')}  FAIL ${c('FAIL')}  BLOCKED ${c('BLOCKED')}  (INFO ${c('INFO')})`);
for (const r of all.filter((x) => x.status === 'FAIL' || x.status === 'BLOCKED')) console.log(`  ${r.status} ${r.id} ${r.title}`);
process.exit(c('FAIL') ? 1 : 0);
