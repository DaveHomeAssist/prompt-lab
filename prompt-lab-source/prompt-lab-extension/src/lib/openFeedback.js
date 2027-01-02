// Opens the one feedback dialog (modals/BugReportModal.jsx) from any menu,
// the command palette, the keyboard shortcut or the desktop Help menu.
export const BUG_REPORT_EVENT = 'promptlab:report-bug';

// Returns false when no dialog is mounted, for example after a render crash,
// so a caller can fall back to the diagnostic report.
export function openBugReport() {
  if (typeof window === 'undefined') return false;
  return !window.dispatchEvent(new Event(BUG_REPORT_EVENT, { cancelable: true }));
}
