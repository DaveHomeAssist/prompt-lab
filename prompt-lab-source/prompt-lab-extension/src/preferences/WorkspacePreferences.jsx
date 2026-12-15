import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  APP_FONTS,
  SCRATCH_FONTS,
  TEXT_SIZES,
  readAppearance,
  writeAppearance,
  APPEARANCE_EVENT,
} from '../lib/appearance.js';
import {
  LONG_RUN_THRESHOLDS,
  readRunNoticePrefs,
  requestNotificationPermission,
  writeRunNoticePrefs,
  RUN_NOTICE_EVENT,
} from '../lib/runNotices.js';

const THRESHOLD_LABELS = {
  5000: '5 seconds',
  10000: '10 seconds',
  30000: '30 seconds',
};

function useStoredPrefs(read, eventName) {
  const [value, setValue] = useState(read);
  useEffect(() => {
    const refresh = () => setValue(read());
    window.addEventListener(eventName, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(eventName, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [eventName, read]);
  return [value, setValue];
}

export default function WorkspacePreferences() {
  const [appearance, setAppearance] = useStoredPrefs(readAppearance, APPEARANCE_EVENT);
  const [notices, setNotices] = useStoredPrefs(readRunNoticePrefs, RUN_NOTICE_EVENT);
  const [permissionNote, setPermissionNote] = useState('');
  const notificationsSupported = typeof globalThis.Notification === 'function';

  const updateAppearance = (patch) => {
    setAppearance(writeAppearance({ ...appearance, ...patch }));
  };

  const updateNotices = (patch) => {
    setNotices(writeRunNoticePrefs({ ...notices, ...patch }));
  };

  const onBrowserToggle = async (checked) => {
    if (!checked) {
      updateNotices({ browserNotifications: false });
      setPermissionNote('');
      return;
    }
    const permission = await requestNotificationPermission();
    if (permission === 'granted') {
      updateNotices({ browserNotifications: true });
      setPermissionNote('Browser alerts are on.');
      return;
    }
    updateNotices({ browserNotifications: false });
    setPermissionNote(permission === 'unsupported'
      ? "Browser alerts aren't available here. In-app notices still work."
      : 'Browser alerts stay off because permission was denied.');
  };

  return (
    <div data-testid="workspace-preferences" className="pl-workspace-preferences">
      <fieldset>
        <legend>Text</legend>
        <label>
          App font
          <select
            aria-label="App font"
            value={appearance.appFont}
            onChange={(event) => updateAppearance({ appFont: event.target.value })}
          >
            {Object.values(APP_FONTS).map((font) => <option key={font.id} value={font.id}>{font.label}</option>)}
          </select>
        </label>
        <label>
          Scratch font
          <select
            aria-label="Scratch font"
            value={appearance.scratchFont}
            onChange={(event) => updateAppearance({ scratchFont: event.target.value })}
          >
            {Object.values(SCRATCH_FONTS).map((font) => <option key={font.id} value={font.id}>{font.label}</option>)}
          </select>
        </label>
        <label>
          Text size
          <select
            aria-label="Text size"
            value={appearance.textSize}
            onChange={(event) => updateAppearance({ textSize: event.target.value })}
          >
            {Object.values(TEXT_SIZES).map((size) => <option key={size.id} value={size.id}>{size.label}</option>)}
          </select>
        </label>
      </fieldset>
      <fieldset>
        <legend>When a run finishes</legend>
        <label>
          Notice after
          <select
            aria-label="Long run notice threshold"
            value={String(notices.thresholdMs)}
            onChange={(event) => updateNotices({ thresholdMs: Number(event.target.value) })}
          >
            {LONG_RUN_THRESHOLDS.map((ms) => <option key={ms} value={ms}>{THRESHOLD_LABELS[ms]}</option>)}
          </select>
        </label>
        <label className="pl-workspace-preferences-check">
          <input
            type="checkbox"
            aria-label="Browser notification when a long run finishes"
            checked={notices.browserNotifications === true}
            disabled={!notificationsSupported}
            onChange={(event) => { onBrowserToggle(event.target.checked); }}
          />
          <span>Browser alert when a long run finishes in the background</span>
        </label>
        <p>
          An in-app notice and a short chime play when Enhance, Compare, or a batch run takes longer than this.
          The browser alert is optional and stays off until you allow it.
        </p>
        {permissionNote && <p role="status">{permissionNote}</p>}
        {!notificationsSupported && (
          <p role="status">Browser alerts aren't available here. In-app notices still work.</p>
        )}
      </fieldset>
    </div>
  );
}

export function WorkspacePreferencesPortal() {
  const [host, setHost] = useState(null);

  useEffect(() => {
    const heading = document.getElementById('modal-settings');
    const dialog = heading?.closest?.('[role="dialog"]');
    if (!dialog) return undefined;
    const mount = document.createElement('section');
    mount.setAttribute('aria-label', 'Text and alerts');
    const providerButton = [...dialog.querySelectorAll('button')].find((button) => (
      button.textContent.includes('Provider Settings')
    ));
    if (providerButton) providerButton.parentNode.insertBefore(mount, providerButton);
    else (dialog.querySelector('.pl-settings-body') || dialog).appendChild(mount);
    setHost(mount);
    return () => {
      mount.remove();
      setHost(null);
    };
  }, []);

  if (!host) return null;
  return createPortal(<WorkspacePreferences />, host);
}
