// T2 (SPEC 9.4): guest-only fixture addon + local server. Never install this in a real-account session.
// Catalogs (movie + series), a series meta with 2 seasons x 3 episodes, four kinds of streams, two addon subtitles.
import http from 'node:http';
import { ensureWebm, serveMedia } from './media.mjs';

export const FX_MOVIE = 'fx1';
export const FX_SERIES = 'fxs1';

// beta.22 fixture sources: [name, title]; the expected "TV recommended" order (LG 2021, UHD) is in tests/e2e/beta22-tvpick.mjs
export const AUDIO_STREAMS = [
  ['A Stereo', '1080p WEB-DL AAC 2.0'],
  ['B DTS only', '2160p BluRay DTS-HD MA 7.1'],
  ['C DD 5.1', '1080p WEB-DL DD 5.1'],
  ['D TrueHD Atmos', '2160p BluRay TrueHD Atmos 7.1'],
  ['E DDP Atmos 4K', '2160p WEB-DL DDP5.1 Atmos'],
  ['F DDP 5.1', '1080p WEB-DL DD+ 5.1'],
  ['G No audio info', '1080p WEB-DL'],
  ['H DDP Atmos 1080', '1080p WEB-DL E-AC3 Atmos'],
  ['I AAC 5.1', '720p WEB AAC 5.1'],
];

let subsTurn = 0;
function manySubtitles(turn, media) {
  const url = (k) => media.url('sub1.vtt') + '?k=' + k + '-' + turn;
  const numbered = [];
  for (let i = 0; i < 160; i++) numbered.push({ lang: 'eng', label: 'English release ' + i });
  for (let i = 0; i < 20; i++) numbered.push({ lang: 'spa', label: 'Castellano release ' + i });
  const shift = (turn * 7) % numbered.length;
  const rotated = numbered.slice(shift).concat(numbered.slice(0, shift)).map((t, i) => ({ id: 'num-' + i, url: url('n' + i), ...t }));
  const latin = [1, 2, 3].map((i) => ({ id: 'v3+|90' + i + '|Fixture Sub ' + i, url: url('la' + i), lang: 'Spanish (LA)' }));
  if (turn % 2) latin.reverse();
  const others = ['fra', 'ara', 'deu', 'por', 'ita', 'est', 'lav', 'jpn'].flatMap((lang) => [1, 2, 3, 4, 5].map((i) => ({ id: lang + i, url: url(lang + i), lang })));
  return others.concat(rotated, latin);
}

export async function startFixture() {
  const webm = await ensureWebm();
  const VTT = 'WEBVTT\n\n00:00:01.000 --> 00:00:06.000\nHello subtitle one\n\n00:00:07.000 --> 00:00:12.000\nSecond cue here\n';
  const media = await serveMedia({ 'test.webm': { path: webm }, 'sub1.vtt': { text: VTT, type: 'text/vtt' }, 'sub2.vtt': { text: VTT.replace('Hello', 'Hola'), type: 'text/vtt' } });
  let base = '';
  const hits = [];
  const poster = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#446"/></svg>');
  const manifest = () => ({
    id: 'org.etv.fixture', version: '1.0.0', name: 'ETV Fixture', description: 'Test fixture addon (guest only)',
    resources: ['catalog', 'meta', 'stream', 'subtitles'], types: ['movie', 'series'], idPrefixes: ['fx'],
    catalogs: [{ type: 'movie', id: 'fixmovies', name: 'Fixture Movies' }, { type: 'series', id: 'fixseries', name: 'Fixture Series' }],
    behaviorHints: { configurable: true, configurationRequired: false },
  });
  const streams = () => ([
    { name: 'Fixture', title: 'Playable WebM', url: media.url('test.webm') },
    { name: 'Fixture Web', title: 'Opens a web page', externalUrl: 'https://example.com/page' },
    { name: 'Fixture Link', title: 'Stremio detail link', externalUrl: 'stremio:///detail/movie/tt1254207' },
    { name: 'Fixture NoRoute', title: 'Stremio link with no route', externalUrl: 'stremio:///nowhere' },
  ]);
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]);
    hits.push(u);
    const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
    if (req.method === 'OPTIONS') { res.writeHead(204, h); return res.end(); }
    const send = (o) => { res.writeHead(200, h); res.end(JSON.stringify(o)); };
    if (u === '/manifest.json') return send(manifest());
    let m;
    if ((m = /^\/catalog\/(movie|series)\/(\w+)/.exec(u))) {
      return send({ metas: m[1] === 'movie'
        ? [{ id: FX_MOVIE, type: 'movie', name: 'Fixture Movie One', poster }, { id: 'fx2', type: 'movie', name: 'Fixture Movie Two', poster }]
        : [{ id: FX_SERIES, type: 'series', name: 'Fixture Series One', poster }] });
    }
    if ((m = /^\/meta\/(movie|series)\/([^/]+)\.json/.exec(u))) {
      const id = m[2];
      if (m[1] === 'series') {
        const videos = [];
        for (let s = 1; s <= 2; s++) for (let e = 1; e <= 3; e++) videos.push({ id: `${id}:${s}:${e}`, title: `Episode ${s}x${e}`, season: s, episode: e, released: `2020-0${s}-0${e}T00:00:00.000Z` });
        return send({ meta: { id, type: 'series', name: 'Fixture Series One', poster, description: 'Series fixture', videos } });
      }
      return send({ meta: { id, type: 'movie', name: id === FX_MOVIE ? 'Fixture Movie One' : 'Fixture Movie Two', poster, description: 'Movie fixture', releaseInfo: '2020' } });
    }
    // beta.22: a movie (fxa1) whose sources name different audio, for the "TV recommended" choice
    // beta.25: a movie (fxmany) with 150 sources, for the source list drawn in chunks (P16)
    if (/^\/stream\/movie\/fxmany/.test(u)) return send({ streams: Array.from({ length: 150 }, (_, i) => ({ name: 'Fixture Many', title: 'Source ' + (i + 1), url: media.url('test.webm') })) });
    // beta.29: a movie (fxtor) with a torrent, a direct source, a link that needs the server's headers and a notWebReady
    // link, for Resume and "TV recommended" without a streaming server (P19)
    if (/^\/stream\/movie\/fxtor/.test(u)) return send({ streams: [{ name: 'Fixture Torrent 4K', title: '2160p WEB-DL DDP5.1 Atmos', infoHash: '89abcdef0123456789abcdef0123456789abcdef', fileIdx: 0 }, { name: 'Fixture Direct', title: '1080p WEB-DL DD 5.1', url: media.url('test.webm') }, { name: 'Fixture Proxy', title: '2160p WEB-DL DDP5.1 Atmos HDR', url: media.url('test.webm'), behaviorHints: { proxyHeaders: { request: { 'User-Agent': 'fixture' } } } }, { name: 'Fixture NWR', title: '1080p WEB-DL AAC 2.0', url: media.url('test.webm'), behaviorHints: { notWebReady: true } }] });
    // beta.30: a movie (fxsub) as debrid and subtitle addons serve it (P20): a new link on every request, subtitles numbered
    // by position in an order that changes, Latin American Spanish marked as "Spanish (LA)", 160 in English, 40 in other languages
    if (/^\/stream\/movie\/fxsub/.test(u)) return send({ streams: [{ name: 'Fixture Debrid', title: '1080p', url: media.url('test.webm') + '?link=' + (++subsTurn), behaviorHints: { filename: 'Fixture.Sub.2020.1080p.mkv' } }] });
    if (/^\/subtitles\/movie\/fxsub/.test(u)) return send({ subtitles: manySubtitles(++subsTurn, media) });
    if (/^\/stream\/movie\/fxa1/.test(u)) return send({ streams: AUDIO_STREAMS.map(([name, title]) => ({ name, title, url: media.url('test.webm') })).concat([{ name: 'Fixture Web', title: 'DD+ Atmos 7.1 web page', externalUrl: 'https://example.com/page' }]) });
    if (/^\/stream\//.test(u)) return send({ streams: /fx2/.test(u) ? [{ name: 'Fixture Torrent', title: 'Needs the streaming server', infoHash: '0123456789abcdef0123456789abcdef01234567', fileIdx: 0 }, { name: 'Fixture Broken', title: 'Unplayable url', url: 'http://127.0.0.1:9/broken.webm' }] : streams() });
    if (/^\/subtitles\//.test(u)) return send({ subtitles: [{ id: 'fxsub1', url: media.url('sub1.vtt'), lang: 'eng' }, { id: 'fxsub2', url: media.url('sub2.vtt'), lang: 'spa' }] });
    res.writeHead(404, h); res.end('{}');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  return { base, transportUrl: base + '/manifest.json', manifest: manifest(), media, hits, close: () => { srv.close(); media.close(); } };
}

/** Installs the fixture addon into a GUEST session through stremio-core. */
export async function installFixture(page, fx) {
  await page.evaluate(async ({ transportUrl, manifest }) => {
    await window.core.dispatch({ action: 'Ctx', args: { action: 'InstallAddon', args: { transportUrl, manifest, flags: { official: false, protected: false } } } });
  }, { transportUrl: fx.transportUrl, manifest: fx.manifest });
  await page.waitForFunction((t) => window.core.getState('ctx').then((c) => (c.profile.addons || []).some((a) => a.transportUrl === t)), fx.transportUrl, { timeout: 15000 }).catch(() => {});
}
