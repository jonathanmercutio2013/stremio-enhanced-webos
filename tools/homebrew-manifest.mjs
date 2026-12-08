// Writes homebrew/manifest.json, the package manifest the webOS Homebrew Channel reads
// (https://github.com/webosbrew/apps-repo). Run it after `npm run package`, with the release tag:
//   node tools/homebrew-manifest.mjs v1.3.0-beta.4
// The IPK uploaded to that GitHub release must be byte-identical to dist/ipk/<id>_<version>_all.ipk,
// because the manifest pins its sha256.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, APP_ID, log, fail } from './lib.mjs';

const REPO = 'https://github.com/jonathanmercutio2013/stremio-enhanced-webos';
const tag = process.argv[2];
if (!tag || !/^v\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(tag)) fail('usage: node tools/homebrew-manifest.mjs <release tag, e.g. v1.3.0-beta.4>');

const appinfo = JSON.parse(fs.readFileSync(path.join(ROOT, 'webos', 'appinfo.json'), 'utf8'));
if (appinfo.id !== APP_ID) fail('appinfo.json id ' + appinfo.id + ' differs from APP_ID ' + APP_ID);
const ipkName = `${APP_ID}_${appinfo.version}_all.ipk`;
const ipkPath = path.join(ROOT, 'dist', 'ipk', ipkName);
if (!fs.existsSync(ipkPath)) fail('missing ' + ipkPath + ' (run npm run build first)');
const sha256 = crypto.createHash('sha256').update(fs.readFileSync(ipkPath)).digest('hex');

const manifest = {
  id: APP_ID,
  version: appinfo.version,
  type: 'web',
  title: appinfo.title,
  appDescription: 'Stremio Enhanced (plugins, themes) ported to LG webOS TVs. Bring your own Stremio account and addons. Unofficial.',
  iconUri: `https://raw.githubusercontent.com/jonathanmercutio2013/stremio-enhanced-webos/main/webos/icons/largeIcon.png`,
  sourceUrl: REPO,
  rootRequired: false,
  ipkUrl: `${REPO}/releases/download/${tag}/${ipkName}`,
  ipkHash: { sha256 },
};
fs.mkdirSync(path.join(ROOT, 'homebrew'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'homebrew', 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
log('homebrew/manifest.json written: ' + ipkName + ' sha256 ' + sha256);
