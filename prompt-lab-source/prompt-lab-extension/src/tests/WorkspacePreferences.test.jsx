import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsModal from '../modals/SettingsModal.jsx';
import WorkspacePreferences, { WorkspacePreferencesPortal } from '../preferences/WorkspacePreferences.jsx';
import { APPEARANCE_KEY } from '../lib/appearance.js';
import { RUN_NOTICE_KEY } from '../lib/runNotices.js';

vi.mock('../icons.jsx', () => ({ default: () => null }));

const theme = {
  modalBg: 'bg-black/50', modal: 'bg-slate-900', text: 'text-white', textBody: 'text-slate-100',
  textSub: 'text-slate-300', textMuted: 'text-slate-500', btn: 'bg-slate-800', textAlt: 'text-slate-200',
  surface: 'bg-slate-950', border: 'border-slate-800', input: 'bg-slate-900',
};

describe('Workspace preferences', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('style');
    delete window.Notification;
  });

  it('applies font and text size immediately and remembers them', () => {
    render(<WorkspacePreferences />);
    fireEvent.change(screen.getByLabelText('App font'), { target: { value: 'serif' } });
    fireEvent.change(screen.getByLabelText('Scratch font'), { target: { value: 'mono' } });
    fireEvent.change(screen.getByLabelText('Text size'), { target: { value: 'large' } });
    expect(document.documentElement.dataset).toMatchObject({
      appFont: 'serif', scratchFont: 'mono', textSize: 'large',
    });
    expect(document.documentElement.style.getPropertyValue('--pl-app-font')).toContain('Georgia');
    expect(document.documentElement.style.getPropertyValue('--pl-text-size')).toBe('18px');
    expect(JSON.parse(localStorage.getItem(APPEARANCE_KEY))).toMatchObject({
      appFont: 'serif', scratchFont: 'mono', textSize: 'large',
    });
  });

  it('saves the run threshold and requests notification permission only when the alert is turned on', async () => {
    const requestPermission = vi.fn(async () => 'granted');
    function NotificationImpl() {}
    NotificationImpl.permission = 'default';
    NotificationImpl.requestPermission = requestPermission;
    window.Notification = NotificationImpl;

    render(<WorkspacePreferences />);
    expect(screen.getByLabelText('Browser notification when a long run finishes')).not.toBeChecked();
    fireEvent.change(screen.getByLabelText('Long run notice threshold'), { target: { value: '10000' } });
    expect(JSON.parse(localStorage.getItem(RUN_NOTICE_KEY)).thresholdMs).toBe(10000);

    fireEvent.click(screen.getByLabelText('Browser notification when a long run finishes'));
    expect(await screen.findByText('Browser alerts are on.')).toBeInTheDocument();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Browser notification when a long run finishes')).toBeChecked();

    fireEvent.click(screen.getByLabelText('Browser notification when a long run finishes'));
    expect(screen.getByLabelText('Browser notification when a long run finishes')).not.toBeChecked();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(RUN_NOTICE_KEY)).browserNotifications).toBe(false);
  });

  it('keeps the browser alert off when permission is denied', async () => {
    function NotificationImpl() {}
    NotificationImpl.permission = 'default';
    NotificationImpl.requestPermission = vi.fn(async () => 'denied');
    window.Notification = NotificationImpl;
    render(<WorkspacePreferences />);
    fireEvent.click(screen.getByLabelText('Browser notification when a long run finishes'));
    expect(await screen.findByText(/permission was denied/)).toBeInTheDocument();
    expect(screen.getByLabelText('Browser notification when a long run finishes')).not.toBeChecked();
  });

  it('mounts inside the settings dialog', async () => {
    render(
      <>
        <SettingsModal
          m={theme}
          showNotes={false}
          setShowNotes={vi.fn()}
          density="comfortable"
          setDensity={vi.fn()}
          collections={[]}
          deleteCollection={vi.fn()}
          exportLib={vi.fn()}
          importLib={vi.fn()}
          clearLibrary={vi.fn()}
          openOptions={vi.fn()}
          onClose={vi.fn()}
        />
        <WorkspacePreferencesPortal />
      </>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Settings' });
    expect(await screen.findByLabelText('App font')).toBeInTheDocument();
    expect(dialog).toContainElement(screen.getByTestId('workspace-preferences'));
    expect(dialog).toContainElement(screen.getByRole('button', { name: /Provider Settings/ }));
  });
});
