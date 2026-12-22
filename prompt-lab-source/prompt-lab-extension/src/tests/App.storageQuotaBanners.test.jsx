import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIBRARY_AUTOSAVE_DELAY_MS } from '../hooks/useLibraryAutosave.js';
import { noteStorageWrite, resetStorageHealth, STORAGE_FULL_MESSAGE } from '../lib/storageHealth.js';

const RAW = 'Draft the quarterly outage summary for the board.';
const SUCCESS_TEXT = 'Summarize the quarterly outage report for the board in five bullet points.';

const mocks = vi.hoisted(() => {
  const fn = () => vi.fn();
  const defaults = {
    useUiState: () => ({
      viewportWidth: 1280, viewportHeight: 900, colorMode: 'dark', setColorMode: fn(),
      density: 'comfortable', setDensity: fn(),
      primaryView: 'create', setPrimaryView: fn(), workspaceView: 'editor', setWorkspaceView: fn(),
      runsView: 'history', setRunsView: fn(), tab: 'editor', setTab: fn(),
      toast: null, setToast: fn(), notify: fn(),
      showSettings: false, setShowSettings: fn(), showCmdPalette: false, setShowCmdPalette: fn(),
      showShortcuts: false, setShowShortcuts: fn(), cmdQuery: '', setCmdQuery: fn(),
    }),
    useLibrary: () => ({
      library: [], collections: [], quickInject: [], recentPrompts: [],
      expandedVersionId: null, diffVersionIdx: null, libReady: true, saving: false, saveError: '',
      setCollections: fn(), deleteCollection: fn(), exportLib: fn(), importLib: fn(), clearLibrary: fn(),
      setShareId: fn(), closeVersionHistory: fn(), setDiffVersionIdx: fn(), restoreVersion: fn(), bumpUse: fn(),
      pinGoldenResponse: fn(), clearGoldenResponse: fn(), setGoldenThreshold: fn(),
    }),
    useABTest: () => ({ loadVariant: fn() }),
    useEditorState: () => ({
      raw: '', setRaw: fn(), enhanced: '', setEnhanced: fn(), variants: [], notes: '',
      enhMode: 'balanced', setEnhMode: fn(), showNotes: false, setShowNotes: fn(),
      editorLayout: 'editor', setEditorLayout: fn(), composerBlocks: [], setComposerBlocks: fn(),
      cursor: { start: 0, end: 0 }, updateCursor: fn(), lintIssues: [], lintOpen: false, setLintOpen: fn(),
      handleLintFix: fn(), hasSavablePrompt: true, clearEditorState: fn(),
    }),
    usePersistenceFlow: () => ({
      showSave: false, setShowSave: fn(), editingId: null, setEditingId: fn(), saveTargetId: null,
      hasPanelSaveSource: false, saveTitle: '', setSaveTitle: fn(), saveTags: [], setSaveTags: fn(),
      saveCollection: '', setSaveCollection: fn(), changeNote: '', setChangeNote: fn(), setShowDiff: fn(),
      showNewColl: false, setShowNewColl: fn(), newCollName: '', setNewCollName: fn(),
      varVals: {}, setVarVals: fn(), showVarForm: false, setShowVarForm: fn(),
      pendingTemplate: null, applyTemplate: fn(), skipTemplate: fn(),
      doSave: fn(), closeSavePanel: fn(), openSavePanel: fn(), loadEntry: fn(), sendEntryToABTest: fn(),
      addToComposer: fn(), currentTestCases: [], clearPersistenceState: fn(),
      sessionRestored: true, draftCheckpoint: { status: 'saved', retry: fn() },
    }),
    useExecutionFlow: () => ({
      loading: false, error: null, streamPreview: '', streaming: false, optimisticSaveVisible: false,
      batchProgress: { active: false, completed: 0, total: 0, currentLabel: '' },
      piiWarning: null, piiSendAnyway: fn(), piiRedactAndSend: fn(), piiCancel: fn(),
      evalRuns: [], showEvalHistory: false, setShowEvalHistory: fn(),
      testCasesByPrompt: {}, runningCases: false, runSingleCase: fn(), runAllCases: fn(),
      enhance: fn(), enhanceWithMode: fn(), openOptions: fn(), copy: fn(), cancelEnhance: fn(),
      refreshEvalRuns: fn(), clearExecutionState: fn(),
    }),
    useNavigation: () => ({
      activeSection: 'create', openCreateView: fn(), openSection: fn(), openRunsView: fn(),
    }),
  };
  const mocks = Object.fromEntries(Object.entries(defaults).map(([name, factory]) => [name, vi.fn(factory)]));
  return { ...mocks, defaults };
});

vi.mock('../hooks/useUiState.js', () => ({ default: mocks.useUiState }));
vi.mock('../hooks/usePromptLibrary.js', () => ({ default: mocks.useLibrary }));
vi.mock('../hooks/useABTest.js', () => ({ default: mocks.useABTest }));
vi.mock('../hooks/useEditorState.js', () => ({ default: mocks.useEditorState }));
vi.mock('../hooks/usePersistenceFlow.js', () => ({ default: mocks.usePersistenceFlow }));
vi.mock('../hooks/useExecutionFlow.js', () => ({ default: mocks.useExecutionFlow }));
vi.mock('../hooks/useNavigation.js', () => ({ default: mocks.useNavigation }));
vi.mock('../lib/platform.js', () => ({
  isExtension: false,
  getActiveProvider: () => new Promise(() => {}),
  watchActiveProvider: () => () => {},
}));
vi.mock('../lib/navigationRegistry.js', () => ({
  matchShortcut: vi.fn(() => null),
  buildCommandActions: vi.fn(() => []),
  filterCommands: vi.fn(() => []),
  resolveRouteState: vi.fn(() => null),
  stateToRoute: vi.fn(() => '/'),
}));
vi.mock('../theme/ThemeProvider.jsx', () => ({ ThemeProvider: ({ children }) => <>{children}</> }));
vi.mock('../icons.jsx', () => ({ default: () => null }));
vi.mock('../AppHeader.jsx', () => ({ default: () => <div data-testid="app-header" /> }));
vi.mock('../MainWorkspace.jsx', () => ({ default: ({ editorPane }) => <div data-testid="main-workspace">{editorPane}</div> }));
vi.mock('../CreateEditorPane.jsx', () => ({ default: () => <div data-testid="create-editor-pane" /> }));
vi.mock('../LibraryPanel.jsx', () => ({ default: () => null }));
vi.mock('../ComposerTab.jsx', () => ({ default: () => null }));
vi.mock('../ABTestTab.jsx', () => ({ default: () => null }));
vi.mock('../PadTab.jsx', () => ({ default: () => null }));
vi.mock('../RunTimelinePanel.jsx', () => ({ default: () => null }));
vi.mock('../SavePanel.jsx', () => ({ default: () => null }));
vi.mock('../VersionDiffModal.jsx', () => ({ default: () => null }));
vi.mock('../DesktopSettingsModal.jsx', () => ({ default: () => null }));
vi.mock('../Toast.jsx', () => ({ default: () => null }));
vi.mock('../modals/TemplateVariablesModal.jsx', () => ({ default: () => null }));
vi.mock('../modals/SettingsModal.jsx', () => ({ default: () => null }));
vi.mock('../modals/CommandPaletteModal.jsx', () => ({ default: () => null }));
vi.mock('../modals/ShortcutsModal.jsx', () => ({ default: () => null }));
vi.mock('../modals/PiiWarningModal.jsx', () => ({ default: () => null }));
vi.mock('../modals/BillingModal.jsx', () => ({ default: () => null }));

import App from '../App.jsx';

function arrange(overrides = {}) {
  for (const [name, patch] of Object.entries(overrides)) {
    mocks[name].mockImplementation(() => ({ ...mocks.defaults[name](), ...patch }));
  }
  return render(<MemoryRouter><App /></MemoryRouter>);
}

function quotaError() {
  return new DOMException('Storage full', 'QuotaExceededError');
}

describe('storage-full banners', () => {
  beforeEach(() => {
    resetStorageHealth();
    for (const [name, factory] of Object.entries(mocks.defaults)) mocks[name].mockImplementation(factory);
  });
  afterEach(() => {
    resetStorageHealth();
    vi.useRealTimers();
  });

  it('tells Draft recovery that browser storage is full and the open draft is still safe', () => {
    noteStorageWrite('pl2-session-pl2-session', quotaError());
    arrange({
      usePersistenceFlow: { draftCheckpoint: { status: 'failed', retry: vi.fn() } },
    });
    const recovery = screen.getAllByRole('alert').find((node) => node.textContent.includes('Draft recovery could not be saved'));
    expect(recovery).toHaveTextContent('Draft recovery could not be saved.');
    expect(recovery).toHaveTextContent(STORAGE_FULL_MESSAGE);
    expect(screen.getByRole('button', { name: 'Retry draft recovery' })).toBeInTheDocument();
  });

  it('keeps the generic Draft recovery copy when the checkpoint fails for another reason', () => {
    arrange({
      usePersistenceFlow: { draftCheckpoint: { status: 'failed', retry: vi.fn() } },
    });
    const recovery = screen.getAllByRole('alert').find((node) => node.textContent.includes('Draft recovery could not be saved'));
    expect(recovery).toHaveTextContent('Keep this tab open and retry before leaving.');
    expect(recovery).not.toHaveTextContent(STORAGE_FULL_MESSAGE);
  });

  it('tells Library autosave that browser storage is full and the draft is still available', async () => {
    vi.useFakeTimers();
    noteStorageWrite('pl2-library', quotaError());
    const doSave = vi.fn().mockResolvedValue(null);
    arrange({
      useEditorState: { raw: RAW, enhanced: SUCCESS_TEXT, resultMeta: { runId: 'run-success' } },
      usePersistenceFlow: { sessionRestored: true, doSave },
      useExecutionFlow: { completedEnhance: { raw: RAW, editingId: null, runId: 'run-success' } },
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(LIBRARY_AUTOSAVE_DELAY_MS * 2); });
    const banner = screen.getAllByRole('alert').find((node) => node.textContent.includes('Library autosave failed'));
    expect(banner).toHaveTextContent('Library autosave failed. Your draft is still available.');
    expect(banner).toHaveTextContent(STORAGE_FULL_MESSAGE);
    expect(screen.getByRole('button', { name: 'Retry Library autosave' })).toBeInTheDocument();
  });

  it('keeps the generic Library autosave copy when the write fails for another reason', async () => {
    vi.useFakeTimers();
    const doSave = vi.fn().mockResolvedValue(null);
    arrange({
      useEditorState: { raw: RAW, enhanced: SUCCESS_TEXT, resultMeta: { runId: 'run-success' } },
      usePersistenceFlow: { sessionRestored: true, doSave },
      useExecutionFlow: { completedEnhance: { raw: RAW, editingId: null, runId: 'run-success' } },
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(LIBRARY_AUTOSAVE_DELAY_MS * 2); });
    const banner = screen.getAllByRole('alert').find((node) => node.textContent.includes('Library autosave failed'));
    expect(banner).toHaveTextContent('Library autosave failed. Your draft is still available.');
    expect(banner).not.toHaveTextContent(STORAGE_FULL_MESSAGE);
  });
});
