import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const TESTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT = path.resolve(TESTS, '..');
// ETV_IPK: run a suite against another IPK (bisecting); default is the release build
export const IPK = process.env.ETV_IPK || path.join(ROOT, 'dist', 'ipk', 'io.unofficial.stremioenhancedtv_1.3.29_all.ipk');
// 79 = webOS 6, 87 = webOS 22, 93 = close to webOS 23 (94), 108 = webOS 24, 120 = webOS 25, 132 = webOS 26 (LG's web engine table).
export const ENGINE = ['79', '87', '93', '120', '132'].includes(process.env.ENGINE) ? process.env.ENGINE : '108';
// Extra engines live in ETV_ENGINES/<version>/ (Chrome for Testing, or a Chromium snapshot); 79 and 108 come from npm.
export const ENGINES_DIR = process.env.ETV_ENGINES || path.join(process.env.LOCALAPPDATA || '', 'etv-engines');
// Engine 79 = Chromium 79 (puppeteer 2.0.0) through lib/pptr-compat.mjs; its results, shots and logs go to artifacts79/.
export const ARTIFACTS = path.join(TESTS, ENGINE === '108' ? 'artifacts' : 'artifacts' + ENGINE);
export const EXTRACT = path.join(ARTIFACTS, 'ipk-extracted');
export const APP_ID = 'io.unofficial.stremioenhancedtv';
