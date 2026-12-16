// Turns a native desktop sign-in failure into the message shown in the sync bar.
const GENERIC_SIGN_IN_ERROR = 'Could not sign in to sync. Try again from Prompt Lab.';

// Native commands reject with plain-language reasons that never contain
// credentials. Show those; anything unexpected keeps the generic message.
export function desktopSignInError(error) {
  const reason = typeof error === 'string' ? error : typeof error?.message === 'string' ? error.message : '';
  const clean = reason.trim();
  if (!clean || clean.length > 220 || /[\r\n]/.test(clean)) return GENERIC_SIGN_IN_ERROR;
  if (/^(sign-in error|sync sign-in error)$/.test(clean)) return GENERIC_SIGN_IN_ERROR;
  const sentence = clean.charAt(0).toUpperCase() + clean.slice(1);
  return `${sentence.replace(/[.!]?$/, '.')} ${GENERIC_SIGN_IN_ERROR}`;
}
