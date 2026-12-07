// Logging (F21): console with [Enhanced][scope] prefixes. Callers must never pass secrets or URLs carrying tokens.
import type { Logger } from './types';

export function createLogger(scope: string): Logger {
  const tag = '[Enhanced][' + scope + ']';
  return {
    info: (m: string) => console.info(tag, m),
    warn: (m: string) => console.warn(tag, m),
    error: (m: string) => console.error(tag, m),
  };
}
