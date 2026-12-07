// Generates tools/licenses/rust-crates.txt: the licenses of the Rust crates compiled into core.wasm (stremio-core-web 0.69.5).
// Network is needed only to run THIS script (committed output keeps builds offline):  node tools/licenses/gen-rust-notices.mjs
//  1. fetches Cargo.lock at the pinned stremio-core commit from raw.githubusercontent.com;
//  2. walks the dependency lists from stremio-core-web (over-inclusive: dev/other-target deps are kept, nothing is dropped);
//  3. for each registry crate downloads the .crate file from static.crates.io (about 1 request per second) and extracts
//     its LICENSE* / COPYING* / NOTICE* / UNLICENSE* files and the SPDX license from Cargo.toml.
// Crates whose license files are missing are listed in the output with their SPDX id and handled by a standard text (see FALLBACK).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COMMIT = 'feff147bc1be9585ecde5a902065704b8d7414d7';
const UA = 'license-notice-generator/1.0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
async function get(url, binary) {
  const wait = 1000 - (Date.now() - last);
  if (wait > 0) await sleep(wait);
  last = Date.now();
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return binary ? Buffer.from(await r.arrayBuffer()) : await r.text();
    } catch (e) { if (i === 2) throw new Error(url + ': ' + e.message); await sleep(2000); }
  }
}

// ---- Cargo.lock -----------------------------------------------------------------------------------------------
function parseLock(text) {
  const pkgs = [];
  for (const block of text.split(/\n\[\[package\]\]\n/).slice(1)) {
    const p = { deps: [] };
    const g = (k) => { const m = new RegExp('^' + k + ' = "([^"]*)"', 'm').exec(block); return m ? m[1] : null; };
    p.name = g('name'); p.version = g('version'); p.source = g('source');
    const d = /^dependencies = \[\n([\s\S]*?)\n\]/m.exec(block);
    if (d) p.deps = [...d[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    pkgs.push(p);
  }
  return pkgs;
}
function reachable(pkgs, rootName) {
  const by = new Map();
  for (const p of pkgs) { if (!by.has(p.name)) by.set(p.name, []); by.get(p.name).push(p); }
  const key = (p) => p.name + ' ' + p.version;
  const seen = new Map();
  const stack = by.get(rootName) || [];
  if (!stack.length) throw new Error('root package ' + rootName + ' not in Cargo.lock');
  stack.slice().forEach((p) => seen.set(key(p), p));
  while (stack.length) {
    const p = stack.pop();
    for (const d of p.deps) {
      const [n, v] = d.split(' ');
      const cands = by.get(n) || [];
      const hit = v ? cands.filter((c) => c.version === v) : cands; // no version in the list = the only candidate (keep all if ambiguous)
      for (const c of hit) if (!seen.has(key(c))) { seen.set(key(c), c); stack.push(c); }
    }
  }
  return [...seen.values()];
}

// ---- tar.gz ---------------------------------------------------------------------------------------------------
function untar(buf) {
  const t = zlib.gunzipSync(buf);
  const files = [];
  for (let off = 0; off + 512 <= t.length;) {
    const h = t.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const name = h.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefix = h.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const size = parseInt(h.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim() || '0', 8);
    const type = String.fromCharCode(h[156] || 48);
    if (type === '0' || type === '\0') files.push({ name: (prefix ? prefix + '/' : '') + name, data: t.subarray(off + 512, off + 512 + size) });
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}
const LIC_FILE = /^(LICENSE|LICENCE|COPYING|NOTICE|UNLICENSE)([-_.].*)?$/i;
const isLicenseName = (base) => LIC_FILE.test(base) && !/\.(rs|toml|lock|sh|py|json|yml|yaml)$/i.test(base);
function tomlField(toml, field) {
  const pkg = /\[package\]([\s\S]*?)(\n\[|$)/.exec(toml);
  const body = pkg ? pkg[1] : toml;
  const m = new RegExp('^' + field + '\\s*=\\s*"([^"]*)"', 'm').exec(body);
  return m ? m[1] : null;
}
const MIT_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
const norm = (s) => s.replace(/\r\n/g, '\n').trim();

async function main() {
  const lock = await get('https://raw.githubusercontent.com/Stremio/stremio-core/' + COMMIT + '/Cargo.lock');
  if (!lock) throw new Error('Cargo.lock not found at the pinned commit');
  const all = parseLock(lock);
  const set = reachable(all, 'stremio-core-web');
  const registry = set.filter((p) => p.source && p.source.startsWith('registry+'));
  const git = set.filter((p) => p.source && p.source.startsWith('git+'));
  const local = set.filter((p) => !p.source);
  console.log('lock packages ' + all.length + ', reachable ' + set.length + ' (registry ' + registry.length + ', git ' + git.length + ', workspace ' + local.length + ')');
  const out = [];
  const missing = [];
  const texts = new Map(); // normalized text -> id
  const crates = [];
  registry.sort((a, b) => (a.name + a.version).localeCompare(b.name + b.version));
  for (const [i, p] of registry.entries()) {
    const buf = await get('https://static.crates.io/crates/' + p.name + '/' + p.name + '-' + p.version + '.crate', true);
    if (!buf) { missing.push(p.name + '@' + p.version + ' (crate download 404)'); crates.push({ p, license: 'UNKNOWN', files: [] }); continue; }
    const files = untar(buf);
    const toml = files.find((f) => /^[^/]+\/Cargo\.toml$/.test(f.name));
    const license = toml ? tomlField(toml.data.toString('utf8'), 'license') : null;
    const authors = toml ? (/^authors\s*=\s*\[([^\]]*)\]/m.exec(toml.data.toString('utf8')) || [])[1] : null;
    const repository = toml ? tomlField(toml.data.toString('utf8'), 'repository') : null;
    const licenseFile = toml ? tomlField(toml.data.toString('utf8'), 'license-file') : null;
    const lf = files.filter((f) => { const parts = f.name.split('/'); const base = parts[parts.length - 1]; return parts.length <= 3 && isLicenseName(base); });
    crates.push({ p, authors: authors ? authors.replace(/\s+/g, ' ').trim() : null, repository, license: license || (licenseFile ? 'see ' + licenseFile : 'UNKNOWN'), files: lf.map((f) => ({ name: f.name.split('/').slice(1).join('/'), text: norm(f.data.toString('utf8')) })) });
    if ((i + 1) % 20 === 0) console.log('  ' + (i + 1) + '/' + registry.length);
  }
  const ghFiles = async (repo, ref) => {
    const files = [];
    for (const n of ['LICENSE', 'LICENSE.md', 'LICENSE-MIT', 'LICENSE-APACHE', 'COPYING', 'UNLICENSE']) {
      const t = await get('https://raw.githubusercontent.com/' + repo + '/' + ref + '/' + n);
      if (t) files.push({ name: n, text: norm(t) });
    }
    return files;
  };
  const wsFiles = await ghFiles('Stremio/stremio-core', COMMIT);
  for (const p of git) {
    const m = /^git\+https:\/\/github\.com\/([^/]+\/[^/?#]+)[^#]*#([0-9a-f]+)$/.exec(p.source);
    const files = m ? await ghFiles(m[1], m[2]) : [];
    crates.push({ p, license: files.length ? 'see license text (git dependency, pinned commit)' : 'UNKNOWN', files, gitSource: p.source });
  }
  for (const p of local) crates.push({ p, license: 'workspace crate of Stremio/stremio-core (MIT)', files: wsFiles, workspace: true });

  out.push('Rust crates compiled into the Stremio core (core.wasm) - generated by tools/licenses/gen-rust-notices.mjs');
  out.push('Source: Cargo.lock of Stremio/stremio-core at commit ' + COMMIT + ' (stremio-core-web 0.69.5), every crate reachable from stremio-core-web');
  out.push('(over-inclusive on purpose: dev and other-target dependencies are listed too). License files come from each crate on crates.io.');
  out.push('');
  const fallback = [];
  for (const c of crates) {
    out.push('---- ' + c.p.name + ' ' + c.p.version + ' [' + c.license + ']' + (c.gitSource ? '  ' + c.gitSource : ''));
    if (!c.files.length) {
      fallback.push(c.p.name + '@' + c.p.version + ' [' + c.license + ']');
      out.push('(the crate package ships no license file. License per its Cargo.toml: ' + c.license + (c.authors ? '. Authors: ' + c.authors : '') + (c.repository ? '. Repository: ' + c.repository : '') + '. The standard MIT text follows, with the authors above as copyright holders; the Apache-2.0 alternative, where offered, is at https://www.apache.org/licenses/LICENSE-2.0)');
      if (/MIT/.test(c.license)) { out.push('Copyright (c) ' + (c.authors || 'the authors of ' + c.p.name).replace(/"/g, '')); out.push(MIT_TEXT); }
      out.push('');
      continue;
    }
    for (const f of c.files) {
      const id = texts.get(f.text);
      if (id) out.push(f.name + ': identical to the text under "' + id + '"');
      else { texts.set(f.text, c.p.name + ' ' + c.p.version + ' / ' + f.name); out.push(f.name + ':'); out.push(f.text); }
    }
    out.push('');
  }
  out.push('(' + crates.length + ' crates)');
  out.push('');
  fs.writeFileSync(path.join(HERE, 'rust-crates.txt'), out.join('\n'));
  console.log('crates: ' + crates.length + ' (' + registry.length + ' registry, ' + git.length + ' git, ' + local.length + ' workspace)');
  console.log('without any license file (' + fallback.length + '): ' + fallback.join(', '));
  console.log('download failures: ' + missing.join(', '));
}
main().catch((e) => { console.error(e); process.exit(1); });
