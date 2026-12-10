// Source info card (beta.11). When a source in a title's source list is focused (remote) or under the pointer, a card next to
// the list explains what its tags mean: quality, video and audio formats, size, bitrate, age, debrid/library, score, languages.
// The text comes from the addon's own name/description (e.g. AIOStreams); it is read as text only and every value shown is
// built with textContent, never as HTML.
import { h } from './dom';
import { hintSpanish } from './profiles';

const ROW = 'a[class*="stream-"][href*="#/player"]';
const CARD_ID = 'etv-stream-info';

type Line = { tag: string; text: string; warn?: boolean };

const ES = {
  title: 'Qué significa esta fuente',
  q4k: '4K (2160p): la máxima nitidez; pide una conexión rápida.',
  qfhd: 'Full HD (1080p): imagen nítida, el estándar en un TV.',
  qhd: 'HD (720p): menos nitidez, archivo más liviano.',
  qsd: 'SD (480p o menos): baja resolución.',
  avc: 'Video AVC (H.264): el formato más compatible.',
  hevc: 'Video HEVC (H.265): mejor calidad por tamaño; este TV lo reproduce.',
  av1: 'Video AV1: formato nuevo y eficiente.',
  hdr10p: 'HDR10+: HDR con brillo ajustado escena a escena.',
  hdr10: 'HDR10: más brillo y colores más ricos (si el TV tiene HDR).',
  dv: 'Dolby Vision: HDR dinámico; si el TV no lo soporta se ve como HDR o SDR.',
  hlg: 'HLG: HDR usado en transmisiones de TV.',
  atmos: 'Dolby Atmos: sonido envolvente con altura.',
  ddp: 'Dolby Digital Plus (DD+ / E-AC-3): sonido envolvente, compatible.',
  dd: 'Dolby Digital (AC-3): sonido envolvente clásico, compatible.',
  aac: 'AAC: audio comprimido, el más compatible.',
  dts: 'DTS: los TV LG de 2020, 2021, 2022 y 2025 no lo decodifican; podría quedar sin sonido.',
  truehd: 'Dolby TrueHD: audio sin pérdida; el TV puede no reproducirlo.',
  flac: 'FLAC: audio sin pérdida.',
  opus: 'Opus: audio comprimido eficiente.',
  ch20: 'Estéreo (2 canales).',
  ch51: 'Envolvente 5.1 (6 canales).',
  ch71: 'Envolvente 7.1 (8 canales).',
  size: (v: string) => `Tamaño del archivo: ${v}.`,
  rate: (v: string, need: string) => `Tasa de bits promedio: ${v} Mbps. Tu internet debería dar unos ${need} Mbps estables.`,
  age: (d: string) => `Publicado hace ${d} días.`,
  seeders: (n: string) => `${n} personas comparten este archivo (más = arranca más rápido).`,
  cached: 'En caché del servicio debrid: lista para reproducir al instante.',
  uncached: 'No está en caché: el servicio debrid primero tiene que descargarla.',
  library: (svc: string) => `Ya está en tu biblioteca de ${svc}: arranca al instante.`,
  service: (svc: string) => `Se reproduce a través de ${svc}.`,
  finder: (svc: string, f: string) => `Se reproduce a través de ${svc}; la encontró ${f}.`,
  score: (s: string) => `Puntuación: ${s} de 5, según tus preferencias en el addon.`,
  audio: (l: string) => `Idiomas del audio: ${l}.`,
  subs: (l: string) => `Subtítulos: ${l}.`,
  remux: 'REMUX: copia exacta del disco, sin recomprimir; archivo grande.',
  bluray: 'BluRay: sacada de un disco Blu-ray.',
  webdl: 'WEB-DL: descargada tal cual de un servicio de streaming.',
  webrip: 'WEBRip: grabada de un servicio de streaming.',
  hdtv: 'HDTV: grabada de una transmisión de TV.',
  cam: 'CAM / TS: grabada en un cine; mala calidad.',
};
const EN: typeof ES = {
  title: 'What this source means',
  q4k: '4K (2160p): the sharpest picture; needs a fast connection.',
  qfhd: 'Full HD (1080p): a sharp picture, the TV standard.',
  qhd: 'HD (720p): less sharp, a lighter file.',
  qsd: 'SD (480p or lower): low resolution.',
  avc: 'AVC video (H.264): the most compatible format.',
  hevc: 'HEVC video (H.265): better quality for its size; this TV plays it.',
  av1: 'AV1 video: a newer, efficient format.',
  hdr10p: 'HDR10+: HDR with brightness tuned scene by scene.',
  hdr10: 'HDR10: more brightness and richer colour (on an HDR TV).',
  dv: 'Dolby Vision: dynamic HDR; without support it plays as HDR or SDR.',
  hlg: 'HLG: the HDR used in TV broadcasts.',
  atmos: 'Dolby Atmos: surround sound with height.',
  ddp: 'Dolby Digital Plus (DD+ / E-AC-3): surround sound, compatible.',
  dd: 'Dolby Digital (AC-3): classic surround sound, compatible.',
  aac: 'AAC: compressed audio, the most compatible.',
  dts: 'DTS: 2020, 2021, 2022 and 2025 LG TVs cannot decode it; there may be no sound.',
  truehd: 'Dolby TrueHD: lossless audio; the TV may not play it.',
  flac: 'FLAC: lossless audio.',
  opus: 'Opus: efficient compressed audio.',
  ch20: 'Stereo (2 channels).',
  ch51: '5.1 surround (6 channels).',
  ch71: '7.1 surround (8 channels).',
  size: (v) => `File size: ${v}.`,
  rate: (v, need) => `Average bitrate: ${v} Mbps. Your internet should give about ${need} Mbps steadily.`,
  age: (d) => `Published ${d} days ago.`,
  seeders: (n) => `${n} people share this file (more = starts faster).`,
  cached: 'Cached by the debrid service: ready to play at once.',
  uncached: 'Not cached: the debrid service has to download it first.',
  library: (svc) => `Already in your ${svc} library: starts at once.`,
  service: (svc) => `Plays through ${svc}.`,
  finder: (svc, f) => `Plays through ${svc}; found by ${f}.`,
  score: (s) => `Score: ${s} out of 5, by your preferences in the addon.`,
  audio: (l) => `Audio languages: ${l}.`,
  subs: (l) => `Subtitles: ${l}.`,
  remux: 'REMUX: an exact copy of the disc, not recompressed; a big file.',
  bluray: 'BluRay: taken from a Blu-ray disc.',
  webdl: 'WEB-DL: downloaded as is from a streaming service.',
  webrip: 'WEBRip: recorded from a streaming service.',
  hdtv: 'HDTV: recorded from a TV broadcast.',
  cam: 'CAM / TS: recorded in a cinema; poor quality.',
};

const SERVICES: Record<string, string> = { RD: 'Real-Debrid', AD: 'AllDebrid', PM: 'Premiumize', TB: 'TorBox', DL: 'Debrid-Link', ED: 'EasyDebrid', OC: 'Offcloud', PKP: 'PikPak' };

const FLAGS: Record<string, [string, string]> = {
  ES: ['español', 'Spanish'], MX: ['español latino', 'Latin American Spanish'], AR: ['español latino', 'Latin American Spanish'],
  GB: ['inglés', 'English'], US: ['inglés', 'English'], FR: ['francés', 'French'], DE: ['alemán', 'German'], IT: ['italiano', 'Italian'],
  PT: ['portugués', 'Portuguese'], BR: ['portugués de Brasil', 'Brazilian Portuguese'], JP: ['japonés', 'Japanese'], KR: ['coreano', 'Korean'],
  CN: ['chino', 'Chinese'], RU: ['ruso', 'Russian'], UA: ['ucraniano', 'Ukrainian'], PL: ['polaco', 'Polish'], CZ: ['checo', 'Czech'],
  HU: ['húngaro', 'Hungarian'], NL: ['neerlandés', 'Dutch'], SE: ['sueco', 'Swedish'], NO: ['noruego', 'Norwegian'], DK: ['danés', 'Danish'],
  FI: ['finés', 'Finnish'], TR: ['turco', 'Turkish'], GR: ['griego', 'Greek'], IN: ['hindi', 'Hindi'], SA: ['árabe', 'Arabic'], IL: ['hebreo', 'Hebrew'],
  TH: ['tailandés', 'Thai'], RO: ['rumano', 'Romanian'],
};

/** Regional-indicator flag emoji in a string -> language names (unknown flags are kept as their country code). */
function flagLangs(s: string, es: boolean): string[] {
  const out: string[] = [];
  const cps = Array.from(s).map((c) => c.codePointAt(0) || 0);
  for (let i = 0; i + 1 < cps.length; i++) {
    const a = cps[i], b = cps[i + 1];
    if (a >= 0x1f1e6 && a <= 0x1f1ff && b >= 0x1f1e6 && b <= 0x1f1ff) {
      const cc = String.fromCharCode(65 + a - 0x1f1e6, 65 + b - 0x1f1e6);
      const name = FLAGS[cc] ? FLAGS[cc][es ? 0 : 1] : cc;
      if (out.indexOf(name) < 0) out.push(name);
      i++;
    }
  }
  return out;
}

/** Explains the tags of one source's text. Exported for tests. */
export function explainSource(text: string, es: boolean): Line[] {
  const T = es ? ES : EN;
  const L: Line[] = [];
  const add = (tag: string, t: string, warn?: boolean): void => { if (!L.some((x) => x.text === t)) L.push({ tag, text: t, warn }); };
  const has = (re: RegExp): boolean => re.test(text);

  if (has(/\b(4K|2160p|UHD)\b/i)) add('4K', T.q4k);
  else if (has(/\b(FHD|1080p)\b/i)) add('FHD', T.qfhd);
  else if (has(/\b(HD|720p)\b/)) add('HD', T.qhd);
  else if (has(/\b(SD|480p|576p|360p)\b/)) add('SD', T.qsd);

  if (has(/\bREMUX\b/i)) add('REMUX', T.remux);
  else if (has(/\b(BluRay|BDRip|BRRip|Blu-ray)\b/i)) add('BluRay', T.bluray);
  else if (has(/\bWEB-?DL\b/i)) add('WEB-DL', T.webdl);
  else if (has(/\bWEB-?Rip\b/i)) add('WEBRip', T.webrip);
  else if (has(/\bHDTV\b/i)) add('HDTV', T.hdtv);
  else if (has(/\b(CAM|HDCAM|TELESYNC)\b/)) add('CAM', T.cam, true);

  if (has(/\b(HEVC|H\.?265|x265)\b/i)) add('HEVC', T.hevc);
  else if (has(/\b(AVC|H\.?264|x264)\b/i)) add('AVC', T.avc);
  if (has(/\bAV1\b/)) add('AV1', T.av1);

  if (has(/HDR10\+|HDR10Plus/i)) add('HDR10+', T.hdr10p);
  else if (has(/\bHDR(10)?\b/)) add('HDR10', T.hdr10);
  if (has(/\b(DV|DoVi|Dolby ?Vision)\b/i)) add('DV', T.dv);
  if (has(/\bHLG\b/)) add('HLG', T.hlg);

  if (has(/\bAtmos\b/i)) add('Atmos', T.atmos);
  if (has(/(\bDD\+|\bDDP\b|\bE-?AC-?3\b)/i)) add('DD+', T.ddp);
  else if (has(/\b(DD|AC-?3|Dolby Digital)\b/i)) add('DD', T.dd);
  if (has(/\bTrue-?HD\b/i)) add('TrueHD', T.truehd, true);
  if (has(/\bDTS\b/i)) add('DTS', T.dts, true);
  if (has(/\bAAC\b/i)) add('AAC', T.aac);
  if (has(/\bFLAC\b/i)) add('FLAC', T.flac);
  if (has(/\bOpus\b/i)) add('Opus', T.opus);
  if (has(/(^|[^\d.])7\.1(?![\d.])/)) add('7.1', T.ch71);
  else if (has(/(^|[^\d.])5\.1(?![\d.])/)) add('5.1', T.ch51);
  else if (has(/(^|[^\d.])2\.0(?![\d.])/)) add('2.0', T.ch20);

  const size = /(\d+(?:[.,]\d+)?)\s*(GB|MB|GiB|MiB|TB)\b/i.exec(text);
  if (size) { const v = size[1] + ' ' + size[2].toUpperCase(); add(v, T.size(v)); }
  const rate = /(\d+(?:[.,]\d+)?)\s*(?:Mbps|Mb\/s|ᴹᵇᵖˢ)/i.exec(text);
  if (rate) {
    const v = parseFloat(rate[1].replace(',', '.'));
    add(rate[1] + ' Mbps', T.rate(rate[1], String(Math.max(5, Math.ceil(v * 1.5)))));
  }
  const age = /(?:^|\s)(\d{1,5})d(?=\s|$)/.exec(text);
  if (age) add(age[1] + 'd', T.age(age[1]));
  const seed = /👤\s*(\d+)/.exec(text);
  if (seed) add('👤 ' + seed[1], T.seeders(seed[1]));

  if (text.indexOf('⚡') >= 0) add('⚡', T.cached);
  else if (text.indexOf('⏳') >= 0) add('⏳', T.uncached);
  const svc = /\[(RD|AD|PM|TB|DL|ED|OC|PKP)\+?\]\s*([^\n\]]*)/.exec(text);
  if (svc) {
    const name = SERVICES[svc[1]] || svc[1];
    const finder = svc[2].trim().split(/\s+/)[0] || '';
    if (/^library$/i.test(finder)) add('[' + svc[1] + '] Library', T.library(name));
    else if (finder) add('[' + svc[1] + '] ' + finder, T.finder(name, finder));
    else add('[' + svc[1] + ']', T.service(name));
  }

  const dia = Array.from(text).filter((c) => '◆◇⬖⬗◈'.indexOf(c) >= 0);
  if (dia.length >= 3) {
    const full = dia.filter((c) => c === '◆' || c === '◈').length + dia.filter((c) => c === '⬖' || c === '⬗').length * 0.5;
    add('★', T.score(String(full).replace('.', es ? ',' : '.')));
  }

  // Languages: the audio line (🔊 / 🗣 / 🌐) and the subtitles group (💬 ...).
  const subsM = /💬([^\]\n]*)/.exec(text);
  const subs = subsM ? flagLangs(subsM[1], es) : [];
  const audioLine = (text.split('\n').find((l) => /🔊|🗣|🌐/.test(l)) || '').replace(/💬[^\]\n]*\]?/g, '');
  const audio = flagLangs(audioLine, es);
  if (audio.length) add('🔊', T.audio(audio.join(', ')));
  if (subs.length) add('💬', T.subs(subs.join(', ')));
  return L;
}

let card: HTMLElement | null = null;
let current: HTMLElement | null = null;

export function hideStreamInfo(): void { hide(); }

function hide(): void {
  current = null;
  if (card) card.style.display = 'none';
}

function place(row: HTMLElement): void {
  if (!card) return;
  const panel = row.closest<HTMLElement>('[class*="panel-"]') || row.parentElement || row;
  const pr = panel.getBoundingClientRect();
  const rr = row.getBoundingClientRect();
  const left = Math.max(16, pr.left - card.offsetWidth - 24);
  const top = Math.min(Math.max(80, rr.top), window.innerHeight - card.offsetHeight - 24);
  card.style.left = left + 'px';
  card.style.top = Math.max(16, top) + 'px';
}

function show(row: HTMLElement): void {
  if (row === current && card && card.style.display !== 'none') return;
  const es = hintSpanish();
  const lines = explainSource((row.innerText || row.textContent || '').trim(), es);
  if (!lines.length) { hide(); return; }
  current = row;
  if (!card) {
    card = h('div', { id: CARD_ID });
    document.body.appendChild(card);
  }
  while (card.firstChild) card.removeChild(card.firstChild);
  card.appendChild(h('div', { class: 'etv-si-title', text: (es ? ES : EN).title }));
  for (const l of lines) {
    card.appendChild(h('div', { class: 'etv-si-row' + (l.warn ? ' etv-si-warn' : '') },
      h('span', { class: 'etv-si-tag', text: l.tag }), h('span', { class: 'etv-si-text', text: l.text })));
  }
  card.style.display = 'block';
  place(row);
}

const rowOf = (t: EventTarget | null): HTMLElement | null => (t instanceof Element ? t.closest<HTMLElement>(ROW) : null);

export function installStreamInfo(): void {
  window.addEventListener('focusin', (e) => { const r = rowOf(e.target); if (r) show(r); else hide(); }, true);
  window.addEventListener('mouseover', (e) => {
    if (!document.documentElement.classList.contains('etv-pointer')) return;
    const r = rowOf(e.target);
    if (r) show(r);
  }, true);
  window.addEventListener('hashchange', hide);
  // The list scrolls under the focused row: keep the card next to it.
  window.addEventListener('scroll', () => { if (current && document.contains(current)) place(current); else if (current) hide(); }, true);
}
