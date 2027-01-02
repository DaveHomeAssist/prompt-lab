import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import BugReportModal from '../modals/BugReportModal.jsx';

// The dialog used to clear its fields a moment after it appeared, which wiped
// anything entered before that. act() hides the gap, so this renders without it.
let root;
let host;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => { root.unmount(); host.remove(); vi.unstubAllGlobals(); });

const summary = () => [...document.querySelectorAll('[role="dialog"] label')]
  .find((label) => /^summary/i.test(label.textContent))?.control
  || document.querySelector('[role="dialog"] input[type="text"], [role="dialog"] input:not([type])');
const settle = () => new Promise((resolve) => { setTimeout(resolve, 50); });

it('keeps text entered in the moment the dialog appears', async () => {
  const typed = new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      const field = summary();
      if (!field) return;
      observer.disconnect();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'Typed at once');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      resolve();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  const dialog = (show) => <BugReportModal show={show} onClose={() => {}} m={{}} />;
  root.render(dialog(false));
  await settle();
  root.render(dialog(true));
  await typed;
  await settle();
  expect(summary().value).toBe('Typed at once');

  root.render(dialog(false));
  await settle();
  root.render(dialog(true));
  await settle();
  expect(summary().value).toBe('');
});
