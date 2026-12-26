// Redacts bug reports with the same engine and patterns the app uses.
//
// The spec is read with the filesystem, not imported. piiEngine.js loads it
// with `with { type: 'json' }`, and the Vercel edge compiler rejects that
// syntax (Expected ";" but found "with"). This route therefore stays a Node
// function and never imports piiEngine.js.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createPiiEngine } from '../../shared/piiEngineCore.js';

const SPEC_URL = new URL('../../shared/pii-patterns.json', import.meta.url);
const { redactText } = createPiiEngine(JSON.parse(readFileSync(fileURLToPath(SPEC_URL), 'utf8')));

export function redactWithPatternCatalog(value, { keepEmail = false } = {}) {
  return redactText(value, keepEmail ? { patterns: { email: false } } : undefined);
}
