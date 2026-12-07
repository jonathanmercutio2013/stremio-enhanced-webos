// Metadata parser and version compare: faithful port of upstream
// src/utils/ExtractMetaData.ts (parseMetadataFromContent) and Helpers.isNewerVersion, and interfaces/MetaData.ts.
import type { MetaData } from './types';

const REQUIRED_METADATA_KEYS = ['name', 'description', 'author', 'version'] as const;
const ALL_METADATA_KEYS = [
  'name', 'description', 'author', 'version', 'updateUrl', 'source', 'license', 'homepage', 'requirements',
] as const;
type MetadataKey = (typeof ALL_METADATA_KEYS)[number];

/** Parses a /** @key value *\/ comment block. Returns null when a required key is missing. */
export function parseMetadata(content: string): MetaData | null {
  if (typeof content !== 'string') return null;
  const blockMatch = content.match(/\/\*\*([\s\S]*?)\*\//);
  if (!blockMatch) return null;

  const result: Partial<MetaData> = {};
  const tagRegex = /@(\w+)\s+([^\n\r]+)/g;

  for (const [, rawKey, rawValue] of blockMatch[1].matchAll(tagRegex)) {
    if (!(ALL_METADATA_KEYS as readonly string[]).includes(rawKey)) continue;

    const key = rawKey as MetadataKey;
    if (result[key] !== undefined) continue;

    const cleanValue = rawValue.trim();

    if (key === 'requirements') {
      try {
        const parsed = JSON.parse(cleanValue);
        result[key] = Array.isArray(parsed) ? parsed : [];
      } catch {
        result[key] = cleanValue
          .replace(/[[\]]/g, '')
          .split(',')
          .map((s) => s.trim().replace(/['"]/g, ''))
          .filter(Boolean);
      }
    } else {
      (result as Record<string, unknown>)[key] = cleanValue;
    }
  }

  for (const key of REQUIRED_METADATA_KEYS) {
    if (!result[key]) return null;
  }

  return result as MetaData;
}

/** true if a > b (upstream Helpers.isNewerVersion). */
export function isNewerVersion(version1: string, version2: string): boolean {
  const normalize = (v: string): number[] =>
    String(v).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);

  const v1Parts = normalize(version1);
  const v2Parts = normalize(version2);
  const maxLength = Math.max(v1Parts.length, v2Parts.length);

  for (let i = 0; i < maxLength; i++) {
    const v1 = v1Parts[i] ?? 0;
    const v2 = v2Parts[i] ?? 0;
    if (v1 > v2) return true;
    if (v1 < v2) return false;
  }
  return false;
}
