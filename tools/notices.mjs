// Generates THIRD_PARTY_NOTICES.txt (SPEC 4.3, 7). Exports generateNotices(); also runnable directly.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, WEB, PNPM, fail } from './lib.mjs';

function readUp(rel) { return fs.readFileSync(path.join(ROOT, 'upstream', rel), 'utf8').replace(/\r\n/g, '\n'); }

const QR_MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:
- The above copyright notice and this permission notice shall be included in
  all copies or substantial portions of the Software.
- The Software is provided "as is", without warranty of any kind, express or
  implied, including but not limited to the warranties of merchantability,
  fitness for a particular purpose and noninfringement. In no event shall the
  authors or copyright holders be liable for any claim, damages or other
  liability, whether in an action of contract, tort or otherwise, arising from,
  out of or in connection with the Software or the use or other dealings in the
  Software.`;

export function generateNotices() {
  const out = [];
  out.push('Stremio Enhanced TV (unofficial) - THIRD PARTY NOTICES');
  out.push('=====================================================');
  out.push('');
  out.push('This is an unofficial community build. It is not affiliated with or endorsed by Smart Code OOD ("Stremio"),');
  out.push('nor by the author of Stremio Enhanced. It contains no addons, no content and no accounts or keys.');
  out.push('"Stremio" is a trademark of Smart Code OOD.');
  out.push('');
  out.push('1. Stremio Web 6.1.3 - GNU General Public License v2.0 only');
  out.push('-----------------------------------------------------------');
  out.push('This package contains a modified build of Stremio Web 6.1.3 (Copyright (C) 2017-2026 Smart code 203358507),');
  out.push('licensed under the GNU GPL version 2. The package is therefore a GPL-2.0 derivative. The complete corresponding');
  out.push('source (the unmodified upstream sources in upstream/stremio-web, the build patches in patches/stremio-web,');
  out.push('and the build tooling in tools/) is the repository this package was built from:');
  out.push('https://github.com/jonathanmercutio2013/stremio-enhanced-webos (the release tag matching this version).');
  out.push('Anyone redistributing this package must also offer that source. The full license text is in upstream/stremio-web/LICENSE.md');
  out.push('and at https://www.gnu.org/licenses/old-licenses/gpl-2.0.html');
  out.push('');
  out.push('2. Stremio Enhanced 1.3.0 - MIT License');
  out.push('---------------------------------------');
  out.push('The enhanced-tv layer is a re-implementation derived from Stremio Enhanced by REVENGE977.');
  out.push('');
  out.push(readUp('stremio-enhanced/LICENSE.md').trim());
  out.push('');
  out.push('3. @stremio/stremio-core-web, @stremio/stremio-video - MIT License');
  out.push('------------------------------------------------------------------');
  out.push('Copyright (C) Smart code 203358507. See the npm license list below.');
  out.push('');
  out.push('4. webOS');
  out.push('--------');
  out.push('LG webOSTV.js is NOT bundled; a compatible request() shim over the luna bridge is included.');
  out.push('');
  out.push('5. QR Code generator library (TypeScript) - MIT License');
  out.push('-------------------------------------------------------');
  out.push('Vendored as src/ui/vendor/qrcodegen.ts, unmodified. Source: https://github.com/nayuki/QR-Code-generator');
  out.push('Copyright (c) Project Nayuki. https://www.nayuki.io/page/qr-code-generator-library');
  out.push('');
  out.push(QR_MIT.trim());
  out.push('');
  out.push('6. Fonts shipped with Stremio Web');
  out.push('--------------------------------');
  out.push('TwemojiFlags.woff2: flag glyphs from Twemoji, graphics Copyright (c) Twitter, Inc. and other contributors,');
  out.push('licensed under CC-BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Source: https://github.com/twitter/twemoji');
  out.push('PlusJakartaSans.ttf: SIL Open Font License 1.1. Its copyright notice and license follow.');
  out.push('');
  out.push(fs.readFileSync(path.join(ROOT, 'tools', 'licenses', 'OFL-PlusJakartaSans.txt'), 'utf8').replace(/\r\n/g, '\n').trim());
  out.push('');
  out.push('7. npm packages shipped in the Stremio Web build (generated from `pnpm licenses list --prod`)');
  out.push('------------------------------------------------------------------------------------------');
  const r = spawnSync('npx', ['--yes', PNPM, 'licenses', 'list', '--prod', '--json'], {
    cwd: WEB, shell: process.platform === 'win32', encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) fail('pnpm licenses failed: ' + (r.stderr || '').slice(0, 300));
  const j = JSON.parse(r.stdout);
  const rows = [];
  for (const [lic, pkgs] of Object.entries(j)) {
    for (const p of pkgs) rows.push({ name: p.name, versions: (p.versions || []).join(', '), license: lic, homepage: p.homepage || '' });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  for (const p of rows) out.push(p.name + '@' + p.versions + '  [' + p.license + ']' + (p.homepage ? '  ' + p.homepage : ''));
  out.push('');
  out.push('(' + rows.length + ' packages)');
  out.push('');
  out.push('8. Rust crates compiled into the Stremio core (core.wasm)');
  out.push('-----------------------------------------------------');
  const rustFile = path.join(ROOT, 'tools', 'licenses', 'rust-crates.txt');
  if (!fs.existsSync(rustFile)) fail('missing tools/licenses/rust-crates.txt (node tools/licenses/gen-rust-notices.mjs)');
  out.push(fs.readFileSync(rustFile, 'utf8').replace(/\r\n/g, '\n').trim());
  out.push('');
  return out.join('\n');
}

if (import.meta.url === new URL(process.argv[1], 'file://').href || process.argv[1]?.endsWith('notices.mjs')) {
  const t = generateNotices();
  fs.writeFileSync(path.join(ROOT, '.work', 'THIRD_PARTY_NOTICES.txt'), t);
  console.log('notices: ' + t.length + ' bytes');
}
