/**
 * The API's one settings reader: the first non-blank value among `names`,
 * trimmed, or ''. Pass one name or a list of alternatives.
 */
export function readStringEnv(names, env = process.env) {
  for (const name of Array.isArray(names) ? names : [names]) {
    const value = env[name];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}
