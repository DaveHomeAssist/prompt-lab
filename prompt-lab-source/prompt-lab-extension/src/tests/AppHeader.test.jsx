import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AppHeader from '../AppHeader.jsx';

vi.mock('../icons.jsx', () => ({
  default: () => null,
}));

vi.mock('../constants.js', () => ({
  APP_VERSION: '1.7.0-test',
}));

function renderHeader(overrides = {}) {
  const noop = vi.fn();

  return render(
    <AppHeader
      m={{
        header: 'bg-slate-900',
        textMuted: 'text-slate-400',
        btn: 'bg-slate-800',
        textAlt: 'text-slate-100',
        textSub: 'text-slate-300',
      }}
      compact={false}
      libraryCount={3}
      colorMode="dark"
      setColorMode={noop}
      activeSection="create"
      openSection={noop}
      openCreateView={noop}
      openRunsView={noop}
      primaryView="create"
      setPrimaryView={noop}
      workspaceView="editor"
      runsView="history"
      effectiveEditorLayout="editor"
      setEditorLayout={noop}
      createLayoutOptions={[]}
      setShowCmdPalette={noop}
      setCmdQuery={noop}
      setShowShortcuts={noop}
      setShowSettings={noop}
      {...overrides}
    />
  );
}

describe('AppHeader', () => {
  it('names every icon-only header control and gives each a visible tooltip', () => {
    renderHeader();
    for (const [name, title] of [
      ['Command palette ⌘K', 'Command palette (⌘K)'],
      ['Settings', 'Settings'],
      ['More actions', 'More actions'],
    ]) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('title', title);
    }
  });

  it('keeps the workspace tabs on the logo row and moves theme, palette, shortcuts, and report into More', () => {
    renderHeader();
    const header = screen.getByRole('banner');
    expect(header).toContainElement(screen.getByText('Prompt Lab'));
    expect(header).toContainElement(screen.getByRole('tab', { name: 'Write' }));
    expect(header).toContainElement(screen.getByRole('button', { name: 'Upgrade' }));
    expect(header).toContainElement(screen.getByRole('button', { name: 'New Prompt', exact: true }));
    expect(header).toContainElement(screen.getByRole('button', { name: 'Command palette ⌘K' }));
    expect(screen.queryByRole('button', { name: 'Switch to light mode' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Report a problem' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const panel = screen.getByRole('group', { name: 'More actions' });
    expect(within(panel).getByRole('button', { name: 'Light mode' })).toBeInTheDocument();
    expect(within(panel).getByLabelText('Color palette')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Help / User Guide' }).getAttribute('href')).toMatch(/guide\.html$/);
    const report = within(panel).getByRole('button', { name: 'Report a problem' });
    const opened = vi.fn(); const diagnostics = vi.fn();
    window.addEventListener('promptlab:report-bug', opened); window.addEventListener('promptlab:report-problem', diagnostics);
    fireEvent.click(report);
    expect(opened).toHaveBeenCalledOnce();
    expect(diagnostics).not.toHaveBeenCalled();
    window.removeEventListener('promptlab:report-bug', opened); window.removeEventListener('promptlab:report-problem', diagnostics);
  });

  it('shows one unified set of workspace destinations', () => {
    renderHeader();

    expect(screen.getAllByRole('tablist')).toHaveLength(1);
    expect(screen.getByRole('tab', { name: 'Write' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Evaluate' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Scratch' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Experiments' })).not.toBeInTheDocument();
  });

  it('shows every Create sub-mode from the redesign', () => {
    renderHeader();

    expect(screen.getByRole('tab', { name: 'Write' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Library' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Compose' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Dual Pane' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Build' })).not.toBeInTheDocument();
  });

  it('keeps Evaluate sub-tabs out of the header so only one tab is highlighted', () => {
    renderHeader({ activeSection: 'evaluate', primaryView: 'runs', runsView: 'compare' });

    expect(screen.getAllByRole('tablist')).toHaveLength(1);
    expect(screen.queryByRole('tablist', { name: 'Evaluate views' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Compare' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'History' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Evaluate' })).toHaveAttribute('aria-selected', 'true');
  });

  it('shows a workbench-oriented utility label instead of the old create workbench copy', () => {
    renderHeader();

    expect(screen.getByText('Prompt engineering workbench')).toBeInTheDocument();
    expect(screen.queryByText('Create workbench')).not.toBeInTheDocument();
  });

  it('uses the shared ember accent for active shell controls', () => {
    renderHeader();

    expect(screen.getByRole('tab', { name: 'Write' })).toHaveClass(
      'border',
      'border-orange-300/55',
      'bg-orange-400/15',
      'text-orange-100'
    );
    expect(screen.getByRole('tab', { name: 'Write' })).toHaveClass(
      'border',
      'border-orange-300/55',
      'bg-orange-400/15',
      'text-orange-100'
    );
    expect(screen.getByRole('button', { name: 'Upgrade' })).toHaveClass(
      'bg-orange-500/90',
      'hover:bg-orange-400'
    );
  });
});


it.each([false, true])('keeps New Prompt in the shared header (compact %s)', compact => {
  const onNewPrompt = vi.fn();
  const view = renderHeader({ compact, onNewPrompt });
  const button = screen.getByRole('button', { name: 'New Prompt', exact: true });
  expect(button.closest('header')).not.toBeNull();
  fireEvent.click(button);
  expect(onNewPrompt).toHaveBeenCalledTimes(1);
  view.unmount();
  renderHeader({ compact, onNewPrompt, newPromptDisabled: true });
  expect(screen.getByRole('button', { name: 'New Prompt', exact: true })).toBeDisabled();
});

it('marks the active workspace with aria-current inside a labelled navigation landmark (V-13)', () => {
  renderHeader({ workspaceView: 'library' });
  const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
  const active = screen.getByRole('tab', { name: 'Library' });
  expect(nav).toContainElement(active);
  expect(active).toHaveAttribute('aria-current', 'page');
  expect(active).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('tab', { name: 'Write' })).not.toHaveAttribute('aria-current');
});

it('shows the build in the header, and in More where the header has no room', () => {
  renderHeader();
  // The Release workflow runs this suite with its tag set, and a release has no "-dev".
  const label = __PL_RELEASE_BUILD__ ? /^v1\.7\.0-test · / : /^v1\.7\.0-test-dev · /;
  expect(screen.getByTestId('header-build')).toHaveTextContent(label);
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  expect(screen.getByTestId('more-build')).toHaveTextContent(screen.getByTestId('header-build').textContent);
});
