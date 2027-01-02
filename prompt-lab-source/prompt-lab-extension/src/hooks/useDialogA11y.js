import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function focusableElements(container) {
  if (!container) return [];
  return [...container.querySelectorAll(FOCUSABLE_SELECTOR)]
    .filter((element) => !element.hidden && element.getAttribute('aria-hidden') !== 'true');
}

/**
 * Shared modal-dialog behavior: initial focus, Tab containment, Escape close,
 * and restoration to the control that opened the dialog.
 */
export default function useDialogA11y({ open = true, onClose, initialFocusRef, returnFocusRef, keepAppNavigation = false } = {}) {
  const dialogRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const dialog = dialogRef.current;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Isolate the dialog at every ancestor level so pointer, keyboard, and
    // assistive-technology users cannot interact with background controls.
    const isolated = [];
    const appShell = dialog?.closest?.('.pl-app-shell');
    let branch = dialog;
    while (branch?.parentElement && branch !== appShell) {
      const parent = branch.parentElement;
      [...parent.children].forEach((sibling) => {
        // A dialog's own scrim (aria-hidden, untabbable) stays clickable so a
        // tap outside the drawer can close it.
        if (sibling === branch || sibling.hasAttribute?.('data-dialog-scrim')) return;
        // A page-like dialog (the phone Library inspector) leaves the visible
        // bottom navigation usable instead of showing dead buttons under it.
        if (keepAppNavigation && sibling.hasAttribute?.('data-app-navigation')) return;
        isolated.push({
          element: sibling,
          inert: sibling.inert,
          ariaHidden: sibling.getAttribute('aria-hidden'),
        });
        sibling.inert = true;
        sibling.setAttribute('aria-hidden', 'true');
      });
      branch = parent;
    }
    const initial = initialFocusRef?.current || focusableElements(dialog)[0] || dialog;
    requestAnimationFrame(() => initial?.focus?.());

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusableElements(dialog);
      if (items.length === 0) {
        event.preventDefault();
        dialog?.focus?.();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.body.style.overflow = previousBodyOverflow;
      isolated.forEach(({ element, inert, ariaHidden }) => {
        element.inert = inert;
        if (ariaHidden == null) element.removeAttribute('aria-hidden');
        else element.setAttribute('aria-hidden', ariaHidden);
      });
      requestAnimationFrame(() => {
        // Focus restoration is deferred one frame. If the user (or a keyboard
        // action) already moved focus to another connected control in that
        // frame, do not steal it back: a later Enter would activate the
        // dialog's opener instead, e.g. reopening the phone Library filters.
        const active = document.activeElement;
        if (active && active !== document.body && active !== document.documentElement
          && active.isConnected && !dialog?.contains(active)) return;
        const returnTarget = returnFocusRef?.current?.isConnected
          ? returnFocusRef.current
          : previouslyFocused;
        if (returnTarget?.isConnected) returnTarget.focus();
      });
    };
  }, [initialFocusRef, keepAppNavigation, open, returnFocusRef]);

  return dialogRef;
}

// Runs `open` after a closing dialog has given focus back, so the next dialog
// remembers the same control and returns focus there.
export function openAfterDialogCloses(open) {
  requestAnimationFrame(() => requestAnimationFrame(() => open()));
}

export function handleTabArrowKeys(event, activeId, setActiveId) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const tabs = [...event.currentTarget.querySelectorAll('[role="tab"]')]
    .filter((tab) => !tab.disabled);
  if (tabs.length === 0) return;
  event.preventDefault();
  const currentIndex = Math.max(0, tabs.findIndex((tab) => tab.dataset.tabId === activeId));
  const nextIndex = event.key === 'Home'
    ? 0
    : event.key === 'End'
      ? tabs.length - 1
      : (currentIndex + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  const next = tabs[nextIndex];
  setActiveId(next.dataset.tabId);
  next.focus();
}
