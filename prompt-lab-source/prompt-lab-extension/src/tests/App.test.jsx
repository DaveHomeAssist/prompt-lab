import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const fn = () => vi.fn();

  return {
    useUiState: vi.fn(() => ({
      viewportWidth: 1280,
      viewportHeight: 800,
      colorMode: 'dark',
      setColorMode: fn(),
      density: 'comfortable',
      setDensity: fn(),
      primaryView: 'create',
      setPrimaryView: fn(),
      workspaceView: 'editor',
      setWorkspaceView: fn(),
      runsView: 'history',
      setRunsView: fn(),
      tab: 'editor',
      setTab: fn(),
      toast: null,
      setToast: fn(),
      notify: fn(),
      showSettings: false,
      setShowSettings: fn(),
      showCmdPalette: false,
      setShowCmdPalette: fn(),
      showShortcuts: false,
      setShowShortcuts: fn(),
      cmdQuery: '',
      setCmdQuery: fn(),
    })),
    useLibrary: vi.fn(() => ({
      library: [],
      collections: [],
      quickInject: [],
      recentPrompts: [],
      trackRecentAccess: fn(),
      expandedVersionId: null,
      diffVersionIdx: null,
      setCollections: fn(),
      deleteCollection: fn(),
      exportLib: fn(),
      importLib: fn(),
      clearLibrary: fn(),
      setShareId: fn(),
      closeVersionHistory: fn(),
      setDiffVersionIdx: fn(),
      restoreVersion: fn(),
      bumpUse: fn(),
      pinGoldenResponse: fn(),
      clearGoldenResponse: fn(),
      setGoldenThreshold: fn(),
    })),
    useABTest: vi.fn(() => ({
      loadVariant: fn(),
    })),
    useEditorState: vi.fn(() => ({
      raw: '',
      setRaw: fn(),
      enhanced: '',
      setEnhanced: fn(),
      variants: [],
      setVariants: fn(),
      notes: '',
      setNotes: fn(),
      enhMode: 'balanced',
      setEnhMode: fn(),
      showNotes: false,
      setShowNotes: fn(),
      editorLayout: 'editor',
      setEditorLayout: fn(),
      composerBlocks: [],
      setComposerBlocks: fn(),
      cursor: { start: 0, end: 0 },
      updateCursor: fn(),
      lintIssues: [],
      lintOpen: false,
      setLintOpen: fn(),
      handleLintFix: fn(),
      hasSavablePrompt: false,
      clearEditorState: fn(),
    })),
    usePersistenceFlow: vi.fn(() => ({
      showSave: false,
      setShowSave: fn(),
      editingId: null,
      setEditingId: fn(),
      saveTargetId: null,
      hasPanelSaveSource: false,
      saveTitle: '',
      setSaveTitle: fn(),
      saveTags: [],
      setSaveTags: fn(),
      saveCollection: '',
      setSaveCollection: fn(),
      changeNote: '',
      setChangeNote: fn(),
      setShowDiff: fn(),
      testCasesByPrompt: {},
      caseFormPromptId: null,
      editingCaseId: null,
      caseTitle: '',
      setCaseTitle: fn(),
      caseInput: '',
      setCaseInput: fn(),
      caseTraits: '',
      setCaseTraits: fn(),
      caseExclusions: '',
      setCaseExclusions: fn(),
      caseNotes: '',
      setCaseNotes: fn(),
      openCaseForm: fn(),
      resetCaseForm: fn(),
      saveCaseForPrompt: fn(),
      removeCase: fn(),
      loadCaseIntoEditor: fn(),
      showNewColl: false,
      setShowNewColl: fn(),
      newCollName: '',
      setNewCollName: fn(),
      varVals: {},
      setVarVals: fn(),
      showVarForm: false,
      setShowVarForm: fn(),
      pendingTemplate: null,
      applyTemplate: fn(),
      skipTemplate: fn(),
      doSave: fn(),
      closeSavePanel: fn(),
      openSavePanel: fn(),
      loadEntry: fn(),
      sendEntryToABTest: fn(),
      addToComposer: fn(),
      currentTestCases: [],
      clearPersistenceState: fn(),
    })),
    useExecutionFlow: vi.fn(() => ({
      loading: false,
      error: null,
      streamPreview: '',
      streaming: false,
      optimisticSaveVisible: false,
      batchProgress: { active: false, completed: 0, total: 0, currentLabel: '' },
      piiWarning: null,
      piiSendAnyway: fn(),
      piiRedactAndSend: fn(),
      piiCancel: fn(),
      evalRuns: [],
      showEvalHistory: false,
      setShowEvalHistory: fn(),
      runningCases: false,
      runSingleCase: fn(),
      runAllCases: fn(),
      enhance: fn(),
      enhanceWithMode: fn(),
      openOptions: fn(),
      copy: fn(),
      cancelEnhance: fn(),
      refreshEvalRuns: fn(),
      clearExecutionState: fn(),
    })),
    useNavigation: vi.fn(() => ({
      activeSection: 'create',
      openCreateView: fn(),
      openSection: fn(),
      openRunsView: fn(),
    })),
  };
});

vi.mock('../hooks/useUiState.js', () => ({
  default: mocks.useUiState,
}));

vi.mock('../hooks/usePromptLibrary.js', () => ({
  default: mocks.useLibrary,
}));

vi.mock('../hooks/useABTest.js', () => ({
  default: mocks.useABTest,
}));

vi.mock('../hooks/useEditorState.js', () => ({
  default: mocks.useEditorState,
}));

vi.mock('../hooks/usePersistenceFlow.js', () => ({
  default: mocks.usePersistenceFlow,
}));

vi.mock('../hooks/useExecutionFlow.js', () => ({
  default: mocks.useExecutionFlow,
}));

vi.mock('../hooks/useNavigation.js', () => ({
  default: mocks.useNavigation,
}));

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

vi.mock('../theme/ThemeProvider.jsx', () => ({
  ThemeProvider: ({ children }) => <>{children}</>,
}));

vi.mock('../icons.jsx', () => ({
  default: () => null,
}));

vi.mock('../AppHeader.jsx', () => ({
  default: ({ billingUiEnabled, desktopPlanLink }) => <div data-testid="app-header" data-billing-ui={String(billingUiEnabled)} data-desktop-plan-link={String(Boolean(desktopPlanLink))} />,
}));

vi.mock('../MainWorkspace.jsx', () => ({
  default: ({ editorPane, libraryPane, showEditorPane, showLibraryPane }) => (
    <div data-testid="main-workspace">
      {showEditorPane ? editorPane : null}
      {showLibraryPane ? libraryPane : null}
    </div>
  ),
}));

vi.mock('../EditorActions.jsx', () => ({
  default: ({ onEnhance }) => (
    <div data-testid="editor-actions">
      <button onClick={() => onEnhance(undefined, { modeId: 'shorten' })}>Shorten source</button>
      <button onClick={() => onEnhance(undefined, { modeId: 'json' })}>Format source as JSON</button>
      <button onClick={() => onEnhance(undefined, { options: { alternatives: true } })}>Request alternatives</button>
    </div>
  ),
}));

vi.mock('../MarkdownPreview.jsx', () => ({
  default: () => <div data-testid="markdown-preview" />,
}));

vi.mock('../LibraryPanel.jsx', () => ({
  default: () => <div data-testid="library-panel" />,
}));

vi.mock('../ComposerTab.jsx', () => ({
  default: () => <div data-testid="composer-tab" />,
}));

vi.mock('../ABTestTab.jsx', () => ({
  default: () => <div data-testid="abtest-tab" />,
}));

vi.mock('../PadTab.jsx', () => ({
  default: () => <div data-testid="pad-tab" />,
}));

vi.mock('../RunTimelinePanel.jsx', () => ({
  default: () => <div data-testid="run-timeline" />,
}));

vi.mock('../SavePanel.jsx', () => ({
  default: ({ doSave }) => (
    <div data-testid="save-panel">
      <button type="button" onClick={doSave}>Submit library details</button>
    </div>
  ),
}));

vi.mock('../VersionDiffModal.jsx', () => ({
  default: () => null,
}));

vi.mock('../DesktopSettingsModal.jsx', () => ({
  default: () => null,
}));

vi.mock('../Toast.jsx', () => ({
  default: () => null,
}));

vi.mock('../modals/TemplateVariablesModal.jsx', () => ({
  default: () => null,
}));

vi.mock('../modals/SettingsModal.jsx', () => ({
  default: () => null,
}));

vi.mock('../modals/CommandPaletteModal.jsx', () => ({
  default: () => null,
}));

vi.mock('../modals/ShortcutsModal.jsx', () => ({
  default: () => null,
}));

vi.mock('../modals/PiiWarningModal.jsx', () => ({
  default: () => null,
}));

vi.mock('../modals/BillingModal.jsx', () => ({
  default: ({ requestedPeriod, requestedSource }) => (
    <div role="dialog" aria-label="Billing handoff">
      {requestedPeriod
        ? `Requested period: ${requestedPeriod}; source: ${requestedSource || 'none'}`
        : 'Billing'}
    </div>
  ),
}));

import App from '../App.jsx';

const originalFetch = global.fetch;

function useDefaultMock(name) {
  const mock = mocks[name];
  return mock.getMockImplementation()();
}

// The usage consent default follows the device time zone
// (shared/telemetryConsent.js). Vitest workers ignore a runtime TZ change, so
// tests stub the zone Intl reports. Every test starts in UTC, an opt-in zone,
// so the first-run prompt tests pass on any machine, not only on UTC CI
// runners.
const realResolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;
let timeZoneSpy = null;
function useTimeZone(timeZone) {
  timeZoneSpy ??= vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions');
  timeZoneSpy.mockImplementation(function resolvedOptions() {
    return { ...realResolvedOptions.call(this), timeZone };
  });
}

describe('App', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useTimeZone('UTC');
    global.fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.unstubAllEnvs();
    timeZoneSpy?.mockRestore();
    timeZoneSpy = null;
    localStorage.clear();
  });

  it('renders the editor shell without reading navigation state before initialization', () => {
    render(<MemoryRouter><App /></MemoryRouter>);

    expect(screen.getByRole('heading', { name: 'Prompt Lab' })).toBeInTheDocument();
    expect(mocks.useNavigation).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('app-header')).toBeInTheDocument();
  });

  it('forwards explicit transforms and alternative options to execution without changing the selected strategy', () => {
    const execution = useDefaultMock('useExecutionFlow');
    const editor = useDefaultMock('useEditorState');
    const enhance = vi.fn();
    mocks.useExecutionFlow.mockImplementationOnce(() => ({ ...execution, enhance }));
    mocks.useEditorState.mockImplementationOnce(() => ({ ...editor, raw: 'Explain the design' }));
    render(<MemoryRouter><App /></MemoryRouter>);

    fireEvent.click(screen.getByRole('button', { name: 'Shorten source' }));
    expect(enhance).toHaveBeenLastCalledWith(undefined, { modeId: 'shorten', evaluatedSource: 'Explain the design' });
    fireEvent.click(screen.getByRole('button', { name: 'Format source as JSON' }));
    expect(enhance).toHaveBeenLastCalledWith(undefined, { modeId: 'json', evaluatedSource: 'Explain the design' });
    fireEvent.click(screen.getByRole('button', { name: 'Request alternatives' }));
    expect(enhance).toHaveBeenLastCalledWith(undefined, { options: { alternatives: true }, evaluatedSource: 'Explain the design' });
    expect(editor.setEnhMode).not.toHaveBeenCalled();
  });

  it('renders and dismisses the post-save receipt without crashing', () => {
    const dismissSaveReceipt = vi.fn();
    const persistence = useDefaultMock('usePersistenceFlow');
    mocks.usePersistenceFlow.mockImplementationOnce(() => ({
      ...persistence,
      lastSaveReceipt: { title: 'Launch prompt', versionNumber: 2 },
      dismissSaveReceipt,
    }));

    render(<MemoryRouter><App /></MemoryRouter>);

    expect(screen.getByText('Saved “Launch prompt” · version 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss save receipt' }));
    expect(dismissSaveReceipt).toHaveBeenCalledTimes(1);
  });

  it('shows first-run telemetry consent and waits for consent before sending events', async () => {
    render(<MemoryRouter><App /></MemoryRouter>);

    expect(screen.getByRole('button', { name: 'Allow analytics' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'No thanks' })).toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Allow analytics' }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Allow analytics' })).not.toBeInTheDocument();
    });
  });

  describe('default-on usage notice outside opt-in regions', () => {
    afterEach(() => {
      localStorage.removeItem('pl2-telemetry-notice-seen');
      localStorage.removeItem('pl_telemetry_consent');
    });

    it('shows a notice instead of the opt-in prompt, and OK hides it for good', async () => {
      useTimeZone('America/Chicago');
      render(<MemoryRouter><App /></MemoryRouter>);

      expect(screen.queryByRole('button', { name: 'Allow analytics' })).not.toBeInTheDocument();
      expect(screen.getByText(/Prompt Lab counts anonymous usage to improve the app/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Turn off usage analytics' })).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('telemetry-notice-ok'));

      await waitFor(() => {
        expect(screen.queryByTestId('telemetry-notice-ok')).not.toBeInTheDocument();
      });
      expect(localStorage.getItem('pl2-telemetry-notice-seen')).toBe('1');
      expect(localStorage.getItem('pl_telemetry_consent')).toBe(null);
    });

    it('Turn off records a denial and hides the notice', async () => {
      useTimeZone('America/Chicago');
      render(<MemoryRouter><App /></MemoryRouter>);

      fireEvent.click(screen.getByRole('button', { name: 'Turn off usage analytics' }));

      await waitFor(() => {
        expect(screen.queryByTestId('telemetry-notice-ok')).not.toBeInTheDocument();
      });
      expect(localStorage.getItem('pl_telemetry_consent')).toBe('denied');
      expect(screen.queryByRole('button', { name: 'Allow analytics' })).not.toBeInTheDocument();
    });
  });

  it('lets first-run telemetry consent be deferred for the session without recording a choice', async () => {
    window.sessionStorage.removeItem('pl2-telemetry-prompt-deferred');
    render(<MemoryRouter><App /></MemoryRouter>);

    fireEvent.click(screen.getByRole('button', { name: 'Ask me later' }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Allow analytics' })).not.toBeInTheDocument();
    });
    expect(window.sessionStorage.getItem('pl2-telemetry-prompt-deferred')).toBe('1');
    expect(global.fetch).not.toHaveBeenCalled();
    window.sessionStorage.removeItem('pl2-telemetry-prompt-deferred');
  });

  it('opens a valid web pricing handoff once without starting checkout', async () => {
    vi.stubEnv('VITE_WEB_MODE', 'true');
    const onLandingIntentConsumed = vi.fn();
    const intent = {
      upgrade: 'pro',
      period: 'annual',
      source: 'landing-pricing',
    };
    const { rerender } = render(
      <MemoryRouter>
        <App landingIntent={intent} onLandingIntentConsumed={onLandingIntentConsumed} />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('dialog', { name: 'Billing handoff' })).toHaveTextContent(
      'Requested period: annual; source: landing-pricing',
    );
    expect(onLandingIntentConsumed).toHaveBeenCalledTimes(1);
    expect(global.fetch).not.toHaveBeenCalled();

    rerender(
      <MemoryRouter>
        <App landingIntent={intent} onLandingIntentConsumed={onLandingIntentConsumed} />
      </MemoryRouter>,
    );
    expect(onLandingIntentConsumed).toHaveBeenCalledTimes(1);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('keeps billing UI on by default (web and desktop builds)', () => {
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('app-header')).toHaveAttribute('data-billing-ui', 'true');
  });

  it('hides Upgrade and the pricing handoff in builds with billing UI off', () => {
    vi.stubEnv('VITE_PROMPTLAB_BILLING_UI', 'off');
    vi.stubEnv('VITE_WEB_MODE', 'true');
    const onLandingIntentConsumed = vi.fn();
    render(
      <MemoryRouter>
        <App
          landingIntent={{ upgrade: 'pro', period: 'annual', source: 'landing-pricing' }}
          onLandingIntentConsumed={onLandingIntentConsumed}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('app-header')).toHaveAttribute('data-billing-ui', 'false');
    expect(screen.queryByRole('dialog', { name: 'Billing handoff' })).not.toBeInTheDocument();
    expect(onLandingIntentConsumed).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('uses the desktop plan link instead of billing screens in the desktop app', () => {
    vi.stubEnv('VITE_WEB_MODE', 'false');
    vi.stubEnv('VITE_PROMPTLAB_SURFACE', 'desktop');
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );
    const header = screen.getByTestId('app-header');
    expect(header).toHaveAttribute('data-billing-ui', 'true');
    expect(header).toHaveAttribute('data-desktop-plan-link', 'true');
    expect(screen.queryByRole('dialog', { name: /Prompt Lab Pro|Pro feature/ })).not.toBeInTheDocument();
  });

  it('does not use the desktop plan link on the web app', () => {
    vi.stubEnv('VITE_WEB_MODE', 'true');
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('app-header')).toHaveAttribute('data-desktop-plan-link', 'false');
  });

  it('does not apply landing handoff props outside web mode', () => {
    vi.stubEnv('VITE_WEB_MODE', 'false');
    const onLandingIntentConsumed = vi.fn();
    const onLandingAttributionConsumed = vi.fn();
    render(
      <MemoryRouter>
        <App
          landingIntent={{ upgrade: 'pro', period: 'monthly', source: 'landing-pricing' }}
          landingAttribution={{
            version: 1,
            events: [{
              event: 'landing.cta_clicked',
              placement: 'pricing_pro',
              intent: 'upgrade',
              destination: 'app',
              period: 'monthly',
              timestamp: Date.now(),
            }],
          }}
          onLandingIntentConsumed={onLandingIntentConsumed}
          onLandingAttributionConsumed={onLandingAttributionConsumed}
        />
      </MemoryRouter>,
    );

    expect(screen.queryByRole('dialog', { name: 'Billing handoff' })).not.toBeInTheDocument();
    expect(onLandingIntentConsumed).not.toHaveBeenCalled();
    expect(onLandingAttributionConsumed).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('emits sanitized landing attribution only after analytics consent', async () => {
    vi.stubEnv('VITE_WEB_MODE', 'true');
    const onLandingAttributionConsumed = vi.fn();
    const timestamp = Date.now();
    render(
      <MemoryRouter>
        <App
          landingIntent={{ upgrade: 'pro', period: 'monthly', source: 'landing-pricing' }}
          landingAttribution={{
            version: 1,
            events: [{
              event: 'landing.cta_clicked',
              placement: 'pricing_pro',
              intent: 'upgrade',
              destination: 'app',
              period: 'monthly',
              timestamp,
              prompt: 'never send this prompt',
              search: 'never send this search',
              email: 'private@example.com',
              apiKey: 'sk-private',
            }],
          }}
          onLandingAttributionConsumed={onLandingAttributionConsumed}
        />
      </MemoryRouter>,
    );

    expect(global.fetch).not.toHaveBeenCalled();
    expect(onLandingAttributionConsumed).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Allow analytics' }));

    await waitFor(() => {
      const bodies = global.fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
      expect(bodies.some(({ event }) => event === 'landing.referral_opened')).toBe(true);
      expect(bodies.some(({ event }) => event === 'landing.cta_clicked')).toBe(true);
    });
    expect(onLandingAttributionConsumed).toHaveBeenCalledTimes(1);

    const payloads = global.fetch.mock.calls.map(([, init]) => JSON.stringify(JSON.parse(init.body)));
    expect(payloads.join('\n')).not.toMatch(/never send|private@example\.com|sk-private/);
  });

  it('shows the draft context before the first enhance run', () => {
    mocks.useEditorState.mockReturnValueOnce({
      ...useDefaultMock('useEditorState'),
      raw: 'Draft a support reply for a delayed shipment.',
    });

    render(<MemoryRouter><App /></MemoryRouter>);

    expect(screen.getByText('New unsaved prompt')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Draft a support reply for a delayed shipment.')).toBeInTheDocument();
    expect(screen.getByTestId('editor-actions')).toBeInTheDocument();
    expect(screen.queryByText('Results')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Prompt title')).not.toBeInTheDocument();
  });

  it('shows the inline save bar next to generated results in Create mode', () => {
    mocks.useEditorState.mockReturnValueOnce({
      ...useDefaultMock('useEditorState'),
      raw: 'Turn this into a tighter prompt.',
      enhanced: 'Rewritten prompt with stronger constraints.',
      hasSavablePrompt: true,
    });
    mocks.usePersistenceFlow.mockReturnValueOnce({
      ...useDefaultMock('usePersistenceFlow'),
      saveTitle: 'Support rewrite',
    });

    render(<MemoryRouter><App /></MemoryRouter>);

    expect(screen.getByText('Results')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save as new prompt' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Library Details' }).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Prompt title')).toBeInTheDocument();
  });

  it('reports deleted-target inline recovery as a new prompt save', async () => {
    localStorage.setItem('pl_telemetry_consent', 'granted');
    localStorage.setItem('pl2-telemetry', JSON.stringify({
      telemetryEnabled: true,
      contactEmail: '',
      deviceId: 'test-device',
      pendingEvents: [],
      lastSyncedAt: '',
      lastError: '',
    }));
    const doSave = vi.fn(() => ({
      id: 'replacement-entry',
      title: 'Recovered prompt',
      savedAsNew: true,
    }));
    mocks.useEditorState.mockReturnValueOnce({
      ...useDefaultMock('useEditorState'),
      raw: 'Recovered raw',
      enhanced: 'Recovered enhanced',
      hasSavablePrompt: true,
    });
    mocks.usePersistenceFlow.mockReturnValueOnce({
      ...useDefaultMock('usePersistenceFlow'),
      saveTargetId: 'deleted-entry',
      saveTitle: 'Recovered prompt',
      doSave,
    });

    render(<MemoryRouter><App /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Save as new prompt' }));

    await waitFor(() => {
      const payloads = global.fetch.mock.calls
        .map(([, init]) => init?.body && JSON.parse(init.body))
        .filter(Boolean);
      expect(payloads).toContainEqual(expect.objectContaining({
        event: 'library.prompt_saved',
        context: expect.objectContaining({
          via: 'inline',
          isVersion: false,
        }),
      }));
    });
  });

  it('reports deleted-target save-panel recovery as a new prompt save', async () => {
    localStorage.setItem('pl_telemetry_consent', 'granted');
    localStorage.setItem('pl2-telemetry', JSON.stringify({
      telemetryEnabled: true,
      contactEmail: '',
      deviceId: 'test-device',
      pendingEvents: [],
      lastSyncedAt: '',
      lastError: '',
    }));
    const doSave = vi.fn(() => ({
      id: 'replacement-entry',
      title: 'Recovered prompt',
      savedAsNew: true,
    }));
    mocks.useEditorState.mockReturnValueOnce({
      ...useDefaultMock('useEditorState'),
      raw: 'Recovered raw',
      enhanced: 'Recovered enhanced',
      hasSavablePrompt: true,
    });
    mocks.usePersistenceFlow.mockReturnValueOnce({
      ...useDefaultMock('usePersistenceFlow'),
      showSave: true,
      saveTargetId: 'deleted-entry',
      saveTitle: 'Recovered prompt',
      doSave,
    });

    render(<MemoryRouter><App /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Submit library details' }));

    await waitFor(() => {
      const payloads = global.fetch.mock.calls
        .map(([, init]) => init?.body && JSON.parse(init.body))
        .filter(Boolean);
      expect(payloads).toContainEqual(expect.objectContaining({
        event: 'library.prompt_saved',
        context: expect.objectContaining({
          via: 'save-panel',
          isVersion: false,
        }),
      }));
    });
  });
});
