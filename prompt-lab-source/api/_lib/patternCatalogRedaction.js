// Redacts bug reports from prompt-lab-source/shared/pii-patterns.json.
//
// The file is read with the filesystem, not imported. piiEngine.js loads the
// same catalog with `with { type: 'json' }`, and the Vercel edge compiler
// rejects that syntax (Expected ";" but found "with"). This route therefore
// stays a Node function and never imports piiEngine.js.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SPEC_URL = new URL('../../shared/pii-patterns.json', import.meta.url);
const patternSpec = JSON.parse(readFileSync(fileURLToPath(SPEC_URL), 'utf8'));
const constants = patternSpec.constants;

function emailPattern() {
  const local = constants.emailLocalChar;
  const domain = constants.emailDomainChar;
  const tld = '[A-Za-z]';
  return new RegExp(
    `(?<![A-Za-z0-9_])${local}{1,${constants.emailLocalMax}}@${domain}{1,${constants.emailDomainMax}}\\.${tld}{${constants.tldMin},${constants.tldMax}}(?![A-Za-z0-9_])`,
    'g',
  );
}

function patternsFor(detector) {
  if (detector.id === 'email') return [emailPattern()];
  if (!detector.regex) return [];
  return [new RegExp(detector.regex, detector.flags || 'g')];
}

function luhnPasses(value) {
  const digits = String(value).replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = Number(digits[i]);
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

function extracted(detector, match) {
  // Group 1 when the pattern captured it, else the whole match (the dashed SSN
  // form has no group). Same rule as piiEngine.js and the iOS redactor.
  if (detector.extract === 'group1') return match[1] || match[0];
  if (detector.extract === 'secret') {
    return match.slice(1).find((part) => part) || '';
  }
  return match[0];
}

function accepted(detector, value) {
  if (!value) return false;
  if (detector.validate === 'luhn') return luhnPasses(value);
  if (detector.validate === 'bearerLength') return value.length >= constants.bearerMinLength;
  if (detector.validate === 'secretValue') {
    if (value.length < constants.secretMinLength) return false;
    return !new RegExp(constants.secretReference).test(value);
  }
  return true;
}

function locate(detector, match, value) {
  if (!detector.extract) return 0;
  const at = match[0].lastIndexOf(value);
  return at >= 0 ? at : 0;
}

export function redactWithPatternCatalog(value, { keepEmail = false } = {}) {
  const source = typeof value === 'string' ? value : '';
  if (!source) return '';
  const findings = [];
  for (const detector of patternSpec.detectors) {
    if (keepEmail && detector.id === 'email') continue;
    for (const regex of patternsFor(detector)) {
      regex.lastIndex = 0;
      let match = regex.exec(source);
      while (match) {
        const secret = extracted(detector, match);
        if (accepted(detector, secret)) {
          const relative = locate(detector, match, secret);
          const start = match.index + relative;
          findings.push({
            start,
            end: start + secret.length,
            placeholder: detector.placeholder || 'REDACTED',
          });
        }
        if (match.index === regex.lastIndex) regex.lastIndex += 1;
        match = regex.exec(source);
      }
    }
  }
  const kept = [];
  for (const finding of findings.sort((a, b) => a.start - b.start || b.end - a.end)) {
    const last = kept[kept.length - 1];
    if (!last || finding.start >= last.end) kept.push(finding);
    else if (finding.end > last.end) kept[kept.length - 1] = { ...last, end: finding.end };
  }
  let redacted = source;
  const seen = new Map();
  for (const finding of kept.reverse()) {
    const token = source.slice(finding.start, finding.end);
    if (!seen.has(token)) seen.set(token, finding.placeholder);
    redacted = `${redacted.slice(0, finding.start)}${seen.get(token)}${redacted.slice(finding.end)}`;
  }
  return redacted;
}
