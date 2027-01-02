import { useEffect, useId } from 'react';
import { redactText } from './piiEngine.js';

// The error messages on screen right now, so a bug entry can attach the most
// recent one. A component that shows an error registers it here while it is
// visible. Held in memory only.
const shown = new Map();

export function noteShownError(id, message, privateTexts = []) {
  shown.delete(id);
  if (message) shown.set(id, { message: String(message), privateTexts });
}

export const clearShownErrors = () => shown.clear();
export const latestShownError = () => [...shown.values()].pop() || null;

/** `source` is the prompt or message the error is about, used only to keep it out of the report. */
export function useShownError(message, source = '') {
  const id = useId();
  useEffect(() => {
    noteShownError(id, message, source ? [source] : []);
    return () => noteShownError(id, '');
    // A later edit of the source must not make an old error look newer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, message]);
}

const MAX_LENGTH = 500;
const OVERLAP = 24;
const flatten = (value) => String(value || '').replace(/\s+/g, ' ').trim();

// A provider can quote part of the request back in its error.
function repeats(message, text) {
  const source = flatten(text);
  if (source.length < OVERLAP) return source.length >= 8 && message.includes(source);
  for (let index = 0; index + OVERLAP <= message.length; index += 1) {
    if (source.includes(message.slice(index, index + OVERLAP))) return true;
  }
  return false;
}

/** The error text that may be attached: redacted, one line, never prompt text. */
export function attachableError(error, privateTexts = []) {
  const original = flatten(error?.message);
  if (!original) return '';
  if ([...privateTexts, ...(error.privateTexts || [])].some((text) => repeats(original, text))) {
    return 'An error was shown. It repeated prompt text, so it was left out.';
  }
  // Redact first: cutting a key in half would hide it from the patterns.
  const clean = flatten(redactText(error.message));
  return clean.length > MAX_LENGTH ? `${clean.slice(0, MAX_LENGTH)}…` : clean;
}
