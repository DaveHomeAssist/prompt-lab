import { encodeShare, looksSensitive } from '../promptUtils.js';
import { scanSensitiveData } from '../piiScanner.js';

const HOSTED_APP_URL = 'https://promptlab.tools/app/';
const IS_WEB = import.meta.env?.VITE_WEB_MODE === 'true';

// The extension and desktop app run on addresses that open for nobody else,
// so links made there go to the hosted app, which imports the same payload.
export function buildShareUrl(entry, { isWeb = IS_WEB, location = globalThis.location } = {}) {
  if (!entry) return null;
  const code = encodeShare(entry);
  if (!code) return null;
  const base = isWeb ? `${location.origin}${location.pathname}` : HOSTED_APP_URL;
  return `${base}#share=${code}`;
}

// Checks every field that encodeShare puts in the link.
export function shareNeedsWarning(entry) {
  const { title, original, enhanced, variants, tags, notes } = entry || {};
  const payload = { title, original, enhanced, variants, tags, notes };
  return looksSensitive(JSON.stringify(payload)) || scanSensitiveData({ payload }).matches.length > 0;
}

export function confirmShare(entry) {
  return !shareNeedsWarning(entry)
    || window.confirm('This shared link may include sensitive content. Continue?');
}
