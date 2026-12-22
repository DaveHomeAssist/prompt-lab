// Usage telemetry consent rules shared by every client and the server.
//
// Dave's decision (2026-12-16): usage telemetry is on by default with a
// visible notice and a one-click opt-out, except where the law expects an
// explicit opt-in. A stored choice (granted or denied) always wins.
//
// Clients cannot see a country, so they use the device time zone: European
// zones, UTC/Etc zones and unknown zones keep the explicit opt-in prompt.
// The server sees the request country and drops any default-consent event
// from these countries, so a European visitor on a non-European time zone is
// still never counted without an explicit choice.

// EU, EEA (Iceland, Liechtenstein, Norway), United Kingdom and its Crown
// Dependencies, Gibraltar, Switzerland, Aland and the EU outermost regions.
export const EXPLICIT_CONSENT_COUNTRIES = Object.freeze(new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU',
  'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES',
  'SE', 'IS', 'LI', 'NO', 'GB', 'GG', 'JE', 'IM', 'GI', 'CH', 'AX', 'GF', 'GP',
  'MQ', 'RE', 'YT', 'MF',
]));

const EXPLICIT_CONSENT_TIME_ZONES = Object.freeze(new Set([
  'UTC', 'GMT', 'Universal', 'Zulu', 'UCT', 'Greenwich',
  'WET', 'CET', 'MET', 'EET', 'GB', 'GB-Eire', 'Eire', 'Iceland', 'Poland', 'Portugal',
  'Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Azores', 'Atlantic/Reykjavik',
  'Atlantic/Faroe', 'Atlantic/Faeroe', 'Arctic/Longyearbyen', 'Africa/Ceuta',
  'Asia/Nicosia', 'Asia/Famagusta', 'America/Cayenne', 'America/Guadeloupe',
  'America/Martinique', 'America/Marigot', 'America/St_Barthelemy',
  'Indian/Reunion', 'Indian/Mayotte',
]));

export const CONSENT_BASIS_DEFAULT = 'default';
export const CONSENT_BASIS_EXPLICIT = 'explicit';

export function detectTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
}

export function requiresExplicitConsentForTimeZone(timeZone) {
  const zone = String(timeZone || '').trim();
  if (!zone) return true;
  if (zone.startsWith('Europe/') || zone.startsWith('Etc/')) return true;
  return EXPLICIT_CONSENT_TIME_ZONES.has(zone);
}

export function requiresExplicitConsentForCountry(country) {
  const code = String(country || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return true;
  return EXPLICIT_CONSENT_COUNTRIES.has(code);
}

// stored: the saved choice ('granted', 'denied' or anything else for none).
// Returns the effective consent ('granted', 'denied', or null while the
// explicit prompt is pending) and how it was reached.
export function resolveTelemetryConsent(stored, { timeZone } = {}) {
  if (stored === 'granted' || stored === 'denied') {
    return { consent: stored, basis: CONSENT_BASIS_EXPLICIT };
  }
  if (requiresExplicitConsentForTimeZone(timeZone)) {
    return { consent: null, basis: null };
  }
  return { consent: 'granted', basis: CONSENT_BASIS_DEFAULT };
}

export function normalizeConsentBasis(value) {
  return value === CONSENT_BASIS_DEFAULT ? CONSENT_BASIS_DEFAULT : CONSENT_BASIS_EXPLICIT;
}
