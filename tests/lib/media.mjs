// Test media: a locally generated VP8 WebM (no external download) produced with Playwright's bundled ffmpeg,
// plus a tiny HTTP server with Range support (SPEC AC-P1) that also serves a WebVTT/SRT subtitle fixture.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { spawn } from 'node:child_process';
import jpeg from 'jpeg-js';
import { ARTIFACTS } from './paths.mjs';

export function findFfmpeg() {
  const base = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  if (!fs.existsSync(base)) return null;
  for (const d of fs.readdirSync(base).filter((x) => x.startsWith('ffmpeg')).sort().reverse()) {
    const f = path.join(base, d, 'ffmpeg-win64.exe');
    if (fs.existsSync(f)) return f;
  }
  return null;
}

export async function ensureWebm({ seconds = 24, w = 480, h = 270, fps = 25 } = {}) {
  const dir = path.join(ARTIFACTS, 'media');
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, `test-${w}x${h}-${seconds}s.webm`);
  if (fs.existsSync(out) && fs.statSync(out).size > 10000) return out;
  const ff = findFfmpeg();
  if (!ff) throw new Error('Playwright ffmpeg not found');
  const args = ['-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(fps), '-i', '-', '-c:v', 'libvpx', '-b:v', '600k', '-g', '25', '-pix_fmt', 'yuv420p', '-f', 'webm', '-y', out];
  const p = spawn(ff, args, { stdio: ['pipe', 'inherit', 'inherit'] });
  const frame = Buffer.alloc(w * h * 4, 255);
  const total = seconds * fps;
  for (let n = 0; n < total; n++) {
    const t = n / total;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      frame[i] = (x * 255 / w + n * 3) & 255; frame[i + 1] = (y * 255 / h + n) & 255; frame[i + 2] = 128 + 100 * Math.sin(t * 40 + x / 40);
    }
    // moving white square so frames differ visibly
    const bx = Math.floor((n * 7) % (w - 40)), by = Math.floor(h / 2 - 20 + 60 * Math.sin(n / 10));
    for (let y = by; y < by + 40; y++) for (let x = bx; x < bx + 40; x++) { const i = (y * w + x) * 4; frame[i] = frame[i + 1] = frame[i + 2] = 255; }
    const jf = jpeg.encode({ data: frame, width: w, height: h }, 85).data;
    if (!p.stdin.write(jf)) await new Promise((r) => p.stdin.once('drain', r));
  }
  p.stdin.end();
  await new Promise((res, rej) => { p.on('exit', (c) => (c === 0 ? res() : rej(new Error('ffmpeg exit ' + c)))); });
  return out;
}

/** HTTP server with Range support. Returns { url(name), close(), hits }. */
export async function serveMedia(files) {
  const hits = [];
  const srv = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.split('?')[0].slice(1));
    const f = files[name];
    hits.push({ name, range: req.headers.range || null, method: req.method });
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'range', 'access-control-expose-headers': 'content-range,accept-ranges,content-length' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    if (!f) { res.writeHead(404, cors); return res.end('nf'); }
    if (f.text !== undefined) { res.writeHead(200, { ...cors, 'content-type': f.type }); return res.end(f.text); }
    const st = fs.statSync(f.path);
    const type = f.type || 'video/webm';
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      const start = m[1] ? parseInt(m[1], 10) : 0;
      const end = m[2] ? Math.min(parseInt(m[2], 10), st.size - 1) : st.size - 1;
      res.writeHead(206, { ...cors, 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${st.size}`, 'content-length': end - start + 1 });
      fs.createReadStream(f.path, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { ...cors, 'content-type': type, 'accept-ranges': 'bytes', 'content-length': st.size });
      fs.createReadStream(f.path).pipe(res);
    }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  return { url: (n) => `http://127.0.0.1:${port}/${n}`, close: () => srv.close(), hits };
}
