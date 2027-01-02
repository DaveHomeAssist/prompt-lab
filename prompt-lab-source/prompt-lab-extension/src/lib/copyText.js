// Resolves only when the text is on the clipboard. Throws when both the
// clipboard API and the older copy command refuse, so callers never claim a
// copy that did not happen.
export async function copyTextToClipboard(value) {
  const previousFocus = document.activeElement;
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const element = document.createElement('textarea');
    element.value = value;
    element.style.cssText = 'position:fixed;top:-9999px;opacity:0';
    document.body.appendChild(element);
    try {
      element.focus(); element.select();
      if (document.execCommand('copy') !== true) throw new Error('Clipboard rejected the copy.');
    } finally {
      element.remove();
      if (previousFocus?.isConnected) previousFocus.focus();
    }
  }
}
