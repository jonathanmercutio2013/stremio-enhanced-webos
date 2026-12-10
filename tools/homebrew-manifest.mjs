// Writes the webOS Homebrew Channel files in homebrew/ (run after `npm run package`, with the release tag):
//   node tools/homebrew-manifest.mjs v1.3.13-beta.17
// - manifest.json: the package manifest (the format the official repository, github.com/webosbrew/apps-repo, links to).
// - apps.json: a one-app repository index in the same format as https://repo.webosbrew.org/api/apps.json, so users can add
//   https://raw.githubusercontent.com/jonathanmercutio2013/stremio-enhanced-webos/main/homebrew/apps.json as an extra
//   repository in Homebrew Channel's settings. Its full description is homebrew/full_description.html (hand-written).
// The IPK uploaded to that GitHub release must be byte-identical to dist/ipk/<id>_<version>_all.ipk: both files pin its sha256.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, APP_ID, log, fail } from './lib.mjs';

const REPO = 'https://github.com/jonathanmercutio2013/stremio-enhanced-webos';
const tag = process.argv[2];
if (!tag || !/^v\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(tag)) fail('usage: node tools/homebrew-manifest.mjs <release tag, e.g. v1.3.13-beta.17>');

const appinfo = JSON.parse(fs.readFileSync(path.join(ROOT, 'webos', 'appinfo.json'), 'utf8'));
if (appinfo.id !== APP_ID) fail('appinfo.json id ' + appinfo.id + ' differs from APP_ID ' + APP_ID);
if (!tag.startsWith('v' + appinfo.version)) fail('tag ' + tag + ' does not match appinfo version ' + appinfo.version);
const ipkName = `${APP_ID}_${appinfo.version}_all.ipk`;
const ipkPath = path.join(ROOT, 'dist', 'ipk', ipkName);
if (!fs.existsSync(ipkPath)) fail('missing ' + ipkPath + ' (run npm run build first)');
const ipk = fs.readFileSync(ipkPath);
const sha256 = crypto.createHash('sha256').update(ipk).digest('hex');

const manifest = {
  id: APP_ID,
  version: appinfo.version,
  type: 'web',
  title: appinfo.title,
  appDescription: 'Stremio Enhanced (plugins, themes) ported to LG webOS TVs. Bring your own Stremio account and addons. Unofficial.',
  iconUri: 'https://raw.githubusercontent.com/jonathanmercutio2013/stremio-enhanced-webos/main/webos/icons/largeIcon.png',
  sourceUrl: REPO,
  rootRequired: false,
  ipkUrl: `${REPO}/releases/download/${tag}/${ipkName}`,
  ipkHash: { sha256 },
};

const index = {
  paging: { page: 1, count: 1, maxPage: 1, itemsTotal: 1, prevUrl: null, nextUrl: null },
  packages: [{
    id: APP_ID,
    title: 'Stremio Enhanced TV',
    iconUri: manifest.iconUri,
    manifestUrl: 'manifest.json',
    manifest: { ...manifest, ipkSize: ipk.length },
    pool: 'main',
    category: 'streaming',
    requirements: { webosRelease: '>=6.0' },
    shortDescription: 'Stremio Enhanced (plugins, themes) for LG TVs; bring your own account',
    fullDescriptionUrl: 'full_description.html',
  }],
};

const dir = path.join(ROOT, 'homebrew');
fs.mkdirSync(dir, { recursive: true });
if (!fs.existsSync(path.join(dir, 'full_description.html'))) fail('missing homebrew/full_description.html');
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
fs.writeFileSync(path.join(dir, 'apps.json'), JSON.stringify(index, null, 2) + '\n');
log('homebrew/manifest.json and homebrew/apps.json written: ' + ipkName + ' sha256 ' + sha256 + ' (' + ipk.length + ' bytes)');
