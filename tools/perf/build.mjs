// Builds the PERF variant of the app into dist-perf/ (never touches dist/): enhanced-tv.js with src/perf.ts instrumentation
// and the etv.perf.flags experiment switches, same app id and version as the release IPK. Requires the web build in .work
// (run `npm run build:web` once). Output: dist-perf/ipk/io.github.jonathanmercutio2013.stremioenhancedtv_1.3.0_all.ipk
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const env = { ...process.env, ETV_PERF: '1' };
for (const step of ['build-tv.mjs', 'assemble.mjs', 'check-build.mjs', 'package.mjs']) {
  const r = spawnSync(process.execPath, [path.join(root, 'tools', step)], { cwd: root, env, stdio: 'inherit' });
  if (r.status !== 0) { console.error('perf build failed at ' + step); process.exit(r.status || 1); }
}
console.log('perf build OK -> dist-perf/ipk (dist/ untouched)');
