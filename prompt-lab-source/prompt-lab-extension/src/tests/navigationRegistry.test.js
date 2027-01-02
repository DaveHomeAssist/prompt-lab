import { describe, expect, it } from 'vitest';
import {
  PRIMARY_VIEWS,
  SUBVIEWS,
  SHORTCUTS,
  deriveActiveSection,
  deriveTab,
  resolveSectionState,
  resolveTabState,
  resolveRouteState,
  stateToRoute,
  matchShortcut,
  buildCommandActions,
  filterCommands,
  viewLabel,
} from '../lib/navigationRegistry.js';

// ── Helpers ────────────────────────────────────────────────────────

function fakeKeyEvent(key, { meta = false, ctrl = false, alt = false, target = 'DIV' } = {}) {
  return {
    key,
    metaKey: meta,
    ctrlKey: ctrl,
    altKey: alt,
    target: { tagName: target },
    preventDefault: () => {},
  };
}

// ── Tests ──────────────────────────────────────────────────────────

describe('navigationRegistry', () => {
  it('names the current view the way the menus do', () => {
    expect(viewLabel('create', 'editor', 'history')).toBe('Write');
    expect(viewLabel('create', 'library', 'history')).toBe('Library');
    expect(viewLabel('runs', 'editor', 'history')).toBe('Evaluate: History');
    expect(viewLabel('notebook', 'editor', 'history')).toBe('Scratch');
  });

  it('PRIMARY_VIEWS and SUBVIEWS are consistent', () => {
    const primaryIds = PRIMARY_VIEWS.map((v) => v.id);
    expect(primaryIds).toContain('create');
    expect(primaryIds).toContain('runs');
    expect(primaryIds).toContain('notebook');

    // Every primary view has a subviews entry
    for (const id of primaryIds) {
      expect(SUBVIEWS[id]).toBeDefined();
      expect(Array.isArray(SUBVIEWS[id])).toBe(true);
    }

    // Subview ids are unique within their parent
    for (const [, subviews] of Object.entries(SUBVIEWS)) {
      const ids = subviews.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('deriveTab matches the original useUiState tab computation', () => {
    expect(deriveTab('notebook', 'editor', 'history')).toBe('pad');
    expect(deriveTab('runs', 'editor', 'compare')).toBe('abtest');
    expect(deriveTab('runs', 'editor', 'history')).toBe('history');
    expect(deriveTab('create', 'composer', 'history')).toBe('composer');
    expect(deriveTab('create', 'editor', 'history')).toBe('editor');
  });

  it('resolveTabState round-trips through deriveTab', () => {
    const tabs = ['editor', 'composer', 'abtest', 'history', 'pad'];
    for (const tab of tabs) {
      const state = resolveTabState(tab);
      const derived = deriveTab(
        state.primaryView,
        state.workspaceView || 'editor',
        state.runsView || 'history',
      );
      expect(derived).toBe(tab);
    }
  });

  it('derives the correct header section from view state', () => {
    expect(deriveActiveSection('create', 'editor')).toBe('create');
    expect(deriveActiveSection('create', 'library')).toBe('library');
    expect(deriveActiveSection('runs', 'editor')).toBe('evaluate');
    expect(deriveActiveSection('notebook', 'editor')).toBe('create');
  });

  it('resolves section ids and route paths through the shared contract', () => {
    expect(resolveSectionState('create')).toEqual({ primaryView: 'create', workspaceView: 'editor' });
    expect(resolveSectionState('library')).toEqual({ primaryView: 'create', workspaceView: 'library' });
    expect(resolveSectionState('evaluate')).toEqual({ primaryView: 'runs' });
    expect(resolveSectionState('experiments')).toEqual({ primaryView: 'runs' });

    expect(resolveRouteState('/library')).toEqual({ primaryView: 'create', workspaceView: 'library' });
    // Dual Pane was retired: every saved link to it opens Write.
    for (const retired of ['/split', '/split/library', '/split/write']) {
      expect(resolveRouteState(retired)).toEqual({ primaryView: 'create', workspaceView: 'editor', canonical: '/' });
    }
    expect(resolveRouteState('/compare')).toEqual({ primaryView: 'runs', runsView: 'compare' });
    expect(resolveRouteState('/scratch')).toEqual({ primaryView: 'notebook' });
    expect(resolveRouteState('/pad')).toEqual({ primaryView: 'notebook' });
    // V-04: /diff is an alias for Write's Diff tab, not a dead link.
    expect(resolveRouteState('/diff')).toEqual({
      primaryView: 'create', workspaceView: 'editor', resultTab: 'diff', canonical: '/',
    });
    expect(resolveRouteState('/unknown')).toBe(null);

    expect(stateToRoute('create', 'editor', 'history')).toBe('/');
    expect(stateToRoute('create', 'library', 'history')).toBe('/library');
    expect(stateToRoute('runs', 'editor', 'compare')).toBe('/compare');
    expect(stateToRoute('notebook', 'editor', 'history')).toBe('/scratch');
  });

  // ── Cmd/Ctrl+K ────────────────────────────────────────────────────

  it('Cmd/Ctrl+K matches cmdPalette shortcut', () => {
    const mac = matchShortcut(fakeKeyEvent('k', { meta: true }));
    expect(mac).not.toBe(null);
    expect(mac.id).toBe('cmdPalette');

    const win = matchShortcut(fakeKeyEvent('k', { ctrl: true }));
    expect(win).not.toBe(null);
    expect(win.id).toBe('cmdPalette');

    // Plain 'k' should NOT match
    expect(matchShortcut(fakeKeyEvent('k'))).toBe(null);
  });

  // ── ? shortcut ────────────────────────────────────────────────────

  it('? matches shortcuts toggle, but not in inputs', () => {
    const match = matchShortcut(fakeKeyEvent('?'));
    expect(match).not.toBe(null);
    expect(match.id).toBe('shortcuts');

    // Should NOT fire inside textarea
    expect(matchShortcut(fakeKeyEvent('?', { target: 'TEXTAREA' }))).toBe(null);
    expect(matchShortcut(fakeKeyEvent('?', { target: 'INPUT' }))).toBe(null);
  });

  // ── Esc ───────────────────────────────────────────────────────────

  it('Escape matches escape shortcut', () => {
    const match = matchShortcut(fakeKeyEvent('Escape'));
    expect(match).not.toBe(null);
    expect(match.id).toBe('escape');
  });

  it('Alt plus a number opens each workspace, and Alt+4 stays free after Dual Pane', () => {
    expect(['1', '2', '3', '4', '5', '6'].map((key) => (
      matchShortcut(fakeKeyEvent(key, { alt: true }))?.id
    ))).toEqual([
      'navWrite',
      'navLibrary',
      'navCompose',
      undefined,
      'navEvaluate',
      'navScratch',
    ]);
    expect(matchShortcut(fakeKeyEvent('6'))).toBe(null);
  });

  // ── View transitions via command palette ──────────────────────────

  it('buildCommandActions produces filterable navigation entries', () => {
    let navigated = null;
    const actions = buildCommandActions({
      enhance: () => {},
      save: () => {},
      clear: () => {},
      newPrompt: () => { navigated = 'new-prompt'; },
      goEditor: () => { navigated = 'editor'; },
      goLibrary: () => { navigated = 'library'; },
      goBuild: () => { navigated = 'build'; },
      goRuns: () => { navigated = 'runs'; },
      goCompare: () => { navigated = 'compare'; },
      goNotebook: () => { navigated = 'notebook'; },
      toggleTheme: () => {},
      exportLib: () => {},
      openSettings: () => {},
      showShortcuts: () => {},
    });

    expect(actions.length).toBe(15);
    expect(actions.some((entry) => /dual pane/i.test(entry.label))).toBe(false);
    expect(actions.some((entry) => entry.label === 'Report a problem')).toBe(true);

    // Filter by query
    const filtered = filterCommands(actions, 'scratch');
    expect(filtered).toHaveLength(1);
    expect(filtered[0].label).toBe('Go to Scratch');

    // Execute a navigation action
    filtered[0].action();
    expect(navigated).toBe('notebook');

    const newPrompt = filterCommands(actions, 'new prompt');
    expect(newPrompt.map((entry) => entry.label)).toEqual(['Save as new prompt', 'New Prompt']);
    newPrompt.find((entry) => entry.label === 'New Prompt').action();
    expect(navigated).toBe('new-prompt');
  });

  it('names every workspace the same way as its tab, and still finds the old names', () => {
    const go = () => {};
    const actions = buildCommandActions({ goEditor: go, goLibrary: go, goBuild: go, goRuns: go, goCompare: go, goNotebook: go, enhance: go, clear: go });
    expect(actions.map(({ label }) => label).filter((label) => label.startsWith('Go to'))).toEqual([
      'Go to Write', 'Go to Library', 'Go to Evaluate', 'Go to Compare', 'Go to Compose', 'Go to Scratch',
    ]);
    const first = (query) => filterCommands(actions, query)[0]?.label;
    expect([first('create'), first('composer'), first('enhance'), first('clear editor'), first('bug'), first('feature request'), first('feedback')])
      .toEqual(['Go to Write', 'Go to Compose', 'Refine Prompt', 'Reset Draft', 'Report a problem', 'Report a problem', 'Report a problem']);
    expect(actions.filter(({ label }) => /problem|feedback|feature/i.test(label))).toHaveLength(1);
  });

  it('buildCommandActions omits entries with missing handlers', () => {
    const actions = buildCommandActions({
      enhance: () => {},
      // everything else undefined
    });
    expect(actions.map((entry) => entry.label)).toEqual(['Refine Prompt', 'Report a problem']);
  });

  it('SHORTCUTS have unique ids', () => {
    const ids = SHORTCUTS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('Scratch beside Write shortcut', () => {
  it('toggles the Write Scratch panel with Cmd or Ctrl plus backslash, even while typing', () => {
    expect(matchShortcut(fakeKeyEvent('\\', { meta: true }))?.id).toBe('toggleScratchPanel');
    expect(matchShortcut(fakeKeyEvent('\\', { ctrl: true, target: 'TEXTAREA' }))?.id).toBe('toggleScratchPanel');
    expect(matchShortcut(fakeKeyEvent('\\'))).toBe(null);
  });
});
