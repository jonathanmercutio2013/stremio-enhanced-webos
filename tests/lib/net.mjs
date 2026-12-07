// Persist non-local network requests per suite for the AC-R3 aggregate check (e2e/netcapture.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { ARTIFACTS } from './paths.mjs';

export function saveNet(name, col, extra = {}) {
  const dir = path.join(ARTIFACTS, 'net');
  fs.mkdirSync(dir, { recursive: true });
  const reqs = col.requests.filter((r) => /^https?:/.test(r.url)).map((r) => ({ url: r.url, method: r.method, headers: r.headers, post: r.post && r.post.slice(0, 4000) }));
  const prev = path.join(dir, name + '.json');
  const old = fs.existsSync(prev) ? JSON.parse(fs.readFileSync(prev, 'utf8')) : [];
  fs.writeFileSync(prev, JSON.stringify(old.concat(reqs)));
  fs.writeFileSync(path.join(dir, name + '.console.json'), JSON.stringify(col.console.slice(-400)));
}
