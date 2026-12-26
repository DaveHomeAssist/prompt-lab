// Highlight Enhance can paste provider-authored text into an arbitrary prior
// application. Keep terminal controls and line separators out of that path.

export const UNSAFE_HIGHLIGHT_PASTE_MESSAGE =
  'Line breaks or control characters were shown as visible escapes and cannot be accepted.';

function isUnsafePasteCodePoint(codePoint) {
  return codePoint <= 0x1f
    || (codePoint >= 0x7f && codePoint <= 0x9f)
    || codePoint === 0x2028
    || codePoint === 0x2029;
}

function visibleEscape(codePoint) {
  if (codePoint === 0x09) return '\\t';
  if (codePoint === 0x0a) return '\\n';
  if (codePoint === 0x0d) return '\\r';
  return `\\u${codePoint.toString(16).padStart(4, '0')}`;
}

export function inspectHighlightPasteText(value) {
  const text = String(value ?? '');
  let safe = true;
  let preview = '';
  for (const character of text) {
    const codePoint = character.codePointAt(0);
    if (isUnsafePasteCodePoint(codePoint)) {
      safe = false;
      preview += visibleEscape(codePoint);
    } else {
      preview += character;
    }
  }
  return { safe, text, preview };
}

export function validateHighlightPasteText(value) {
  const inspected = inspectHighlightPasteText(value);
  if (!inspected.text) {
    return { ok: false, code: 'empty', message: 'There is no enhanced text to paste.' };
  }
  if (!inspected.safe) {
    return {
      ok: false,
      code: 'unsafe-control',
      message: 'Refusing to paste text containing line breaks or control characters.',
    };
  }
  return { ok: true, text: inspected.text };
}
