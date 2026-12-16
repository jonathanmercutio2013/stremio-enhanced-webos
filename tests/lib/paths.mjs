import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const TESTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT = path.resolve(TESTS, '..');
// ETV_IPK: run a suite against another IPK (bisecting); default is the release build
export const IPK = process.env.ETV_IPK || path.join(ROOT, 'dist', 'ipk', 'io.unofficial.stremioenhancedtv_1.3.27_all.ipk');
export const ENGINE = process.env.ENGINE === '79' ? '79' : '108';
// Engine 79 = Chromium 79 (puppeteer 2.0.0) through lib/pptr-compat.mjs; its results, shots and logs go to artifacts79/.
export const ARTIFACTS = path.join(TESTS, ENGINE === '79' ? 'artifacts79' : 'artifacts');
export const EXTRACT = path.join(ARTIFACTS, 'ipk-extracted');
export const APP_ID = 'io.unofficial.stremioenhancedtv';
