import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import useUiState from '../hooks/useUiState.js';
import { CREATE_LAYOUT_DEFAULT, CREATE_LAYOUT_STORAGE_KEY, resolveCreateLayout } from '../lib/createLayout.js';
import SettingsModal from '../modals/SettingsModal.jsx';

vi.mock('../icons.jsx', () => ({ default: () => null }));

const m = {
  modalBg: 'bg-black/50',
  modal: 'bg-slate-900',
  text: 'text-white',
  textBody: 'text-slate-100',
  textSub: 'text-slate-300',
  textMuted: 'text-slate-500',
  btn: 'bg-slate-800',
  textAlt: 'text-slate-200',
  surface: 'bg-slate-950',
  border: 'border-slate-800',
};

function SettingsHarness() {
  const { createLayout, setCreateLayout } = useUiState();
  return (
    <SettingsModal
      m={m}
      showNotes={false}
      setShowNotes={vi.fn()}
      density="comfortable"
      setDensity={vi.fn()}
      createLayout={createLayout}
      setCreateLayout={setCreateLayout}
      collections={[]}
      deleteCollection={vi.fn()}
      exportLib={vi.fn()}
      importLib={vi.fn()}
      clearLibrary={vi.fn()}
      openOptions={vi.fn()}
      onClose={vi.fn()}
    />
  );
}

function layoutToggle() {
  return screen.getByRole('checkbox', { name: /Two-pane Create workspace/ });
}

describe('Settings split-pane default', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('treats a missing or invalid value as Split Pane and keeps an explicit stacked choice', () => {
    expect(CREATE_LAYOUT_DEFAULT).toBe('split');
    expect(resolveCreateLayout(undefined)).toBe('split');
    expect(resolveCreateLayout(null)).toBe('split');
    expect(resolveCreateLayout('')).toBe('split');
    expect(resolveCreateLayout('editor')).toBe('split');
    expect(resolveCreateLayout('split')).toBe('split');
    expect(resolveCreateLayout('stacked')).toBe('stacked');
  });

  it('opens the Settings toggle on for a fresh user and does not store the factory default', () => {
    render(<SettingsHarness />);
    expect(layoutToggle()).toBeChecked();
    expect(localStorage.getItem(CREATE_LAYOUT_STORAGE_KEY)).toBeNull();
  });

  it('opens the Settings toggle on when the factory default was never modified', () => {
    expect(localStorage.getItem(CREATE_LAYOUT_STORAGE_KEY)).toBeNull();
    render(<SettingsHarness />);
    expect(layoutToggle()).toBeChecked();
    expect(localStorage.getItem(CREATE_LAYOUT_STORAGE_KEY)).toBeNull();
  });

  it('keeps an explicit opt-out checked off and stored as stacked', () => {
    localStorage.setItem(CREATE_LAYOUT_STORAGE_KEY, JSON.stringify('stacked'));
    render(<SettingsHarness />);
    expect(layoutToggle()).not.toBeChecked();
    expect(JSON.parse(localStorage.getItem(CREATE_LAYOUT_STORAGE_KEY))).toBe('stacked');
  });

  it('persists an explicit opt-out from the default and restores it on the next open', () => {
    const { unmount } = render(<SettingsHarness />);
    expect(layoutToggle()).toBeChecked();
    fireEvent.click(layoutToggle());
    expect(layoutToggle()).not.toBeChecked();
    expect(JSON.parse(localStorage.getItem(CREATE_LAYOUT_STORAGE_KEY))).toBe('stacked');

    unmount();
    render(<SettingsHarness />);
    expect(layoutToggle()).not.toBeChecked();
  });

  it('keeps an explicit Split Pane choice stored as split', () => {
    localStorage.setItem(CREATE_LAYOUT_STORAGE_KEY, JSON.stringify('split'));
    render(<SettingsHarness />);
    expect(layoutToggle()).toBeChecked();
    fireEvent.click(layoutToggle());
    fireEvent.click(layoutToggle());
    expect(layoutToggle()).toBeChecked();
    expect(JSON.parse(localStorage.getItem(CREATE_LAYOUT_STORAGE_KEY))).toBe('split');
  });
});
