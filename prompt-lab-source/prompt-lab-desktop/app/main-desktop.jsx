import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { readHighlightSettings } from '../../prompt-lab-extension/src/lib/highlight/shortcutSettings.js';
import { openProblemReport } from '../../prompt-lab-extension/src/lib/diagnostics.js';
import { openBugReport } from '../../prompt-lab-extension/src/lib/openFeedback.js';
import { connectNativeProviderKeys } from '../../prompt-lab-extension/src/lib/providerKeyStore.js';
import { nativeProviderKeys } from './nativeProviderKeys.js';
import { startDesktopAccountSync } from './desktopAccountSync.js';
import '../../prompt-lab-extension/src/DesktopWorkspace.css';

globalThis.PromptLabHighlightNative = {
  configure: ({ enabled, accelerator }) => invoke('highlight_configure', { enabled, accelerator }),
};
const highlightSettings = readHighlightSettings();
invoke('highlight_configure', {
  enabled: highlightSettings.enabled,
  accelerator: highlightSettings.accelerator,
}).catch(() => {});
listen('promptlab:highlight-notice', (event) => {
  window.dispatchEvent(new CustomEvent('promptlab:highlight-notice', { detail: event.payload }));
}).catch(() => {});

// This entry point runs only in the desktop distribution. Browser builds never
// resolve Tauri dependencies or gain native filesystem commands.
globalThis.PromptLabDiagnosticsNative = {
  record: event => invoke('diagnostics_record', { event }),
  heartbeat: ({ visible, heapBytes }) => invoke('diagnostics_heartbeat', { visible, heapBytes }),
  read: () => invoke('diagnostics_read'),
  prepare: report => invoke('diagnostics_prepare', { report }),
  openIssue: reportId => invoke('diagnostics_open_issue', { reportId }),
  export: report => invoke('diagnostics_export', { report }),
};
// Help > Report a problem opens the same dialog as the app's own menus. The
// diagnostic report is the fallback while the app itself is not running.
listen('promptlab:report-problem', () => { if (!openBugReport()) openProblemReport(); }).catch(() => {});
listen('promptlab:native-export', event => window.dispatchEvent(new CustomEvent('promptlab:native-export', { detail: event.payload }))).catch(() => {});
// The app opens without waiting: anything that needs a key waits for the keychain.
connectNativeProviderKeys(nativeProviderKeys);
// Import after installing the bridge so diagnostics capture application startup.
startDesktopAccountSync();
import('../../prompt-lab-extension/src/main.jsx').catch(() => {
  // Startup failures can happen before React and the shared recorder exist.
  globalThis.PromptLabDiagnosticsNative.record({ code: 'uncaught_error', metadata: { errorType: 'Error' } }).catch(() => {});
  document.body.textContent = 'Prompt Lab could not start. Use Help → Export diagnostics and open folder, then restart the app.';
});
