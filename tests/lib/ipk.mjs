// Extract an .ipk (ar archive: debian-binary, control.tar.gz, data.tar.gz) without external tools.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import * as tar from 'tar';
import { IPK, EXTRACT, APP_ID } from './paths.mjs';

export function readAr(file) {
  const buf = fs.readFileSync(file);
  if (buf.slice(0, 8).toString('latin1') !== '!<arch>\n') throw new Error('not an ar archive');
  const out = {};
  let off = 8;
  while (off + 60 <= buf.length) {
    const name = buf.slice(off, off + 16).toString('latin1').trim().replace(/\/$/, '');
    const size = parseInt(buf.slice(off + 48, off + 58).toString('latin1').trim(), 10);
    off += 60;
    out[name] = buf.slice(off, off + size);
    off += size + (size % 2);
  }
  return out;
}

export async function extractIpk(file = IPK, dest = EXTRACT) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const ar = readAr(file);
  const names = Object.keys(ar);
  const dataName = names.find((n) => n.startsWith('data.tar'));
  if (!dataName) throw new Error('no data.tar in ipk: ' + names.join(','));
  const dataDir = path.join(dest, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const df = path.join(dest, dataName); fs.writeFileSync(df, ar[dataName]); await tar.x({ file: df, cwd: dataDir });
  const ctlName = names.find((n) => n.startsWith('control.tar'));
  const ctlDir = path.join(dest, 'control');
  fs.mkdirSync(ctlDir, { recursive: true });
  if (ctlName) { const cf = path.join(dest, ctlName); fs.writeFileSync(cf, ar[ctlName]); await tar.x({ file: cf, cwd: ctlDir }); }
  return { names, dataDir, ctlDir, appDir: path.join(dataDir, 'usr', 'palm', 'applications', APP_ID), svcDir: path.join(dataDir, 'usr', 'palm', 'services', APP_ID + '.service') };
}
