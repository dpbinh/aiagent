export const CHILD_ENV_DENYLIST: ReadonlySet<string> = new Set([
  'SESSION_SECRET',
  'APP_PASSWORD_HASH',
]);

/**
 * Returns a copy of `base` (defaulting to `process.env`) with server-only
 * secrets removed, merged with optional `extra` overrides (also filtered
 * against the denylist).
 */
export function childEnv(
  extra?: NodeJS.ProcessEnv,
  base: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (value !== undefined && !CHILD_ENV_DENYLIST.has(key)) {
      out[key] = value;
    }
  }
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      if (CHILD_ENV_DENYLIST.has(key)) continue;
      if (value === undefined) {
        delete out[key];
      } else {
        out[key] = value;
      }
    }
  }
  return out;
}
