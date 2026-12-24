import { useEffect, useMemo, useRef, useState } from 'react';
import {
  scorePrompt,
  ngramSimilarity,
  suggestTitleFromText,
  extractVars,
  isGhostVar,
} from './promptUtils';
import { scanSensitiveData } from './piiScanner.js';
import { captureContext, openSettings } from './lib/platform.js';
import { HIGHLIGHT_DRAFT_KEY } from './lib/highlight/sendToWrite.js';
import { buildCaptureInsertion } from './lib/captureContext.js';
import { T, DEFAULT_GOLDEN_THRESHOLD } from './constants';
import useLibrary from './hooks/usePromptLibrary.js';
import useProjectProfiles from './hooks/useProjectProfiles.js';
import { suggestProjectProfile } from './lib/projectProfiles.js';
import useUiState from './hooks/useUiState.js';
import useNavigation from './hooks/useNavigation.js';
import useEditorState from './hooks/useEditorState.js';
import useExecutionFlow from './hooks/useExecutionFlow.js';
import usePersistenceFlow from './hooks/usePersistenceFlow.js';
import useLibraryAutosave from './hooks/useLibraryAutosave.js';
import useFollowUpSuggestions from './hooks/useFollowUpSuggestions.js';
import usePromptChat from './hooks/usePromptChat.js';
import PromptChatPanel from './PromptChatPanel.jsx';
import { resolveFollowUpSource } from './lib/followUpProvenance.js';
import useABTest from './hooks/useABTest.js';
import useAccountSync from './hooks/useAccountSync.js';
import { AccountSyncBar, AccountSyncPanel } from './AccountSync.jsx';
import useBillingState from './hooks/useBillingState.js';
import useTelemetryState from './hooks/useTelemetryState.js';
import Toast from './Toast';
import PendingWritesNotice from './PendingWritesNotice.jsx';
import PadTab from './PadTab';
import ComposerTab from './ComposerTab';
import ABTestTab from './ABTestTab';
import LibraryPanel from './LibraryPanel';
import LibraryWorkspace from './LibraryWorkspace.jsx';
import DualPaneWorkspace from './DualPaneWorkspace.jsx';
import DesktopSettingsModal from './DesktopSettingsModal';
import VersionDiffModal from './VersionDiffModal';
import RunTimelinePanel from './RunTimelinePanel';
import { isExtension, sessionSet } from './lib/platform.js';
import {
  matchShortcut,
  buildCommandActions,
} from './lib/navigationRegistry.js';
import { buildPaletteCatalog, searchPaletteItems } from './lib/commandPaletteSearch.js';
import { parsePromptVariables } from './lib/promptVariables.js';
import usePromptVariableGate from './hooks/usePromptVariableGate.js';
import PromptVariableDialog from './modals/PromptVariableDialog.jsx';
import MainWorkspace from './MainWorkspace';
import { SIDE_PANE_WIDTH, WRITE_SIDE_VIEWS } from './lib/sidePane.js';
import ScratchSidePanel from './ScratchSidePanel.jsx';
import PromptsSidePanel from './PromptsSidePanel.jsx';
import WriteSidePanel from './WriteSidePanel.jsx';
import usePersistedState from './usePersistedState.js';
import { insertAtCursor } from './lib/insertAtCursor.js';
import CreateEditorPane from './CreateEditorPane';
import EvaluateViewTabs from './EvaluateViewTabs.jsx';
import { ThemeProvider } from './theme/ThemeProvider.jsx';
import AppHeader from './AppHeader';
import CreateContextBar from './CreateContextBar.jsx';
import MobileNavigation from './MobileNavigation.jsx';
import useRouteSync from './hooks/useRouteSync.js';
import useDialogA11y from './hooks/useDialogA11y.js';
import Ic from './icons.jsx';
import SavePanel from './SavePanel';
import TemplateVariablesModal from './modals/TemplateVariablesModal';
import SettingsModal from './modals/SettingsModal';
import { WorkspacePreferencesPortal } from './preferences/WorkspacePreferences.jsx';
import useAppearance from './hooks/useAppearance.js';
import useLongRunNotice from './hooks/useLongRunNotice.js';
import './appearance.css';
import CommandPaletteModal from './modals/CommandPaletteModal';
import ShortcutsModal from './modals/ShortcutsModal';
import { BugReportHost } from './modals/BugReportModal.jsx';
import PiiWarningModal from './modals/PiiWarningModal';
import WorkspaceImportModal from './modals/WorkspaceImportModal.jsx';
import BillingModal from './modals/BillingModal.jsx';
import { isBillingUiEnabled, isDesktopAppSurface } from './lib/billing.js';
import {
  buildLandingTelemetryEvents,
  normalizeLandingIntent,
} from './lib/landingAttribution.js';
import { getPrimarySaveLabel } from './lib/promptLifecycle.js';
import { readGenerationOptions, restoreEditorMode } from './lib/generationOptions.js';
import { STORAGE_FULL_MESSAGE, storageQuotaFull } from './lib/storageHealth.js';

const EVALUATE_QUICK_START_PROMPT = `Write a concise product update about Prompt Lab's Evaluate workspace.

Audience: experienced prompt engineers

Output format:
- one short summary paragraph
- three practical bullets

Constraints:
- keep it under 140 words
- sound precise, not hypey`;

// Failed, canceled and blocked runs store their error message as `output`, so
// only successful runs (and legacy rows with no status) may stand in for a result.
function isSuccessfulRun(run) {
  return typeof run?.output === 'string' && run.output.trim() !== '' && (!run.status || run.status === 'success');
}

// The run history for a new, unsaved draft lists recent runs from every prompt,
// so a draft may only stand in its own latest run (resultMeta.runId). A saved
// prompt may only use runs tagged with its id, which also drops a stale list
// left over from the previous prompt.
function isCurrentPromptRun(run, editingId, ownRunId) {
  if (editingId) return run?.promptId === editingId;
  return Boolean(ownRunId) && run?.id === ownRunId;
}

const DRAFT_RECOVERY_STORAGE_KEY = 'pl2-draft-reset-recovery-v1';

function loadDraftRecovery() {
  try {
    if (typeof window === 'undefined') return null;
    const parsed = JSON.parse(window.sessionStorage.getItem(DRAFT_RECOVERY_STORAGE_KEY) || 'null');
    return parsed && typeof parsed === 'object' && parsed.editor ? parsed : null;
  } catch (_error) {
    return null;
  }
}

function persistDraftRecovery(snapshot) {
  try {
    if (snapshot) {
      window.sessionStorage.setItem(DRAFT_RECOVERY_STORAGE_KEY, JSON.stringify(snapshot));
    } else {
      window.sessionStorage.removeItem(DRAFT_RECOVERY_STORAGE_KEY);
    }
    return true;
  } catch (_error) {
    // Other recovery actions can retain their active-page snapshot.
    return false;
  }
}

const TELEMETRY_PROMPT_DEFER_KEY = 'pl2-telemetry-prompt-deferred';
// Set once the user dismisses the default-on usage notice with OK.
const TELEMETRY_NOTICE_SEEN_KEY = 'pl2-telemetry-notice-seen';

// ── Main App ──────────────────────────────────────────────────────────────────
export default function App({
  clerkUser,
  clerkGetToken,
  clerkUserButton,
  clerkAccountActions = null,
  landingIntent,
  landingAttribution,
  onLandingIntentConsumed,
  onLandingAttributionConsumed,
} = {}) {
  const ui = useUiState();
  const [showDesktopSettings, setShowDesktopSettings] = useState(false);
  const [showBillingModal, setShowBillingModal] = useState(false);
  const [billingReturnToSettings, setBillingReturnToSettings] = useState(false);
  const [billingFeaturePrompt, setBillingFeaturePrompt] = useState(null);
  const [requestedBillingPeriod, setRequestedBillingPeriod] = useState(null);
  const [requestedBillingSource, setRequestedBillingSource] = useState(null);
  const [mdPreview, setMdPreview] = useState(false);
  const [enhMdPreview, setEnhMdPreview] = useState(false);
  const [resultTab, setResultTab] = useState('improved');
  const [showResetDraftConfirmation, setShowResetDraftConfirmation] = useState(false);
  // Set when a new or reset draft should take keyboard focus. The opener (a
  // header button or the command palette) may no longer exist, so the editor
  // pane focuses the prompt input itself and then clears this flag.
  const [editorFocusPending, setEditorFocusPending] = useState(false);
  const [pendingResetIntent, setPendingResetIntent] = useState('reset');
  const [splitMobilePane, setSplitMobilePane] = useState('library');
  const [scratchOpenNoteId, setScratchOpenNoteId] = useState('');
  // Open the next Scratch visit straight into Focus (set by Open in Scratch).
  const [scratchOpenFocus, setScratchOpenFocus] = useState(false);
  const [writeScratchOpen, setWriteScratchOpen] = usePersistedState('pl2-write-scratch-open', false, {
    validate: (value) => value === true,
  });
  const [writeScratchWidth, setWriteScratchWidth] = usePersistedState('pl2-write-scratch-width', SIDE_PANE_WIDTH.default, {
    validate: (value) => (Number.isFinite(value) ? Math.max(SIDE_PANE_WIDTH.min, Math.min(SIDE_PANE_WIDTH.max, value)) : SIDE_PANE_WIDTH.default),
  });
  // The panel's view: Scratch, or the All, Recent or Favorites prompt list.
  const [writeSideView, setWriteSideView] = usePersistedState('pl2-write-side-view', 'scratch', {
    validate: (value) => (WRITE_SIDE_VIEWS.includes(value) ? value : 'scratch'),
  });
  const [writePromptsQuery, setWritePromptsQuery] = useState('');
  const writeSideTab = ['scratch', 'chat'].includes(writeSideView) ? writeSideView : 'prompts';
  // The prompt list last shown, so Prompts reopens where it was left.
  const [writePromptsView, setWritePromptsView] = useState(() => (['all', 'recent', 'favorites'].includes(writeSideView) ? writeSideView : 'all'));
  const scratchToggleRef = useRef(null);
  const promptsToggleRef = useRef(null);
  const chatToggleRef = useRef(null);
  const [draftRecovery, setDraftRecovery] = useState(loadDraftRecovery);
  const [resultContextRevision, setResultContextRevision] = useState(0);
  const appShellRef = useRef(null);
  const settingsButtonRef = useRef(null);
  const resetCancelRef = useRef(null);
  const resetDialogRef = useDialogA11y({
    open: showResetDraftConfirmation,
    onClose: () => setShowResetDraftConfirmation(false),
    initialFocusRef: resetCancelRef,
  });
  const isWeb = !isExtension && import.meta.env?.VITE_WEB_MODE === 'true';
  // Extension builds hide Upgrade/Pro UI (no sign-in, so checkout cannot complete).
  const billingUiEnabled = isBillingUiEnabled();
  // Desktop shows the plan and a link to promptlab.tools instead of billing
  // screens that cannot complete a purchase there (product call 7).
  const desktopPlanLink = billingUiEnabled && isDesktopAppSurface();
  // Phase A1 of docs/VIEWPORT_SHELL_OVERHAUL_PLAN.md.
  //
  // 'contained' locks the shell to the viewport and scrolls inside it.
  // 'page' is the legacy document flow.
  //
  // Hosted web was promoted first and desktop followed (Q-025): its document is
  // locked, so 'page' left everything below the first screen out of reach. The
  // extension stays on 'page' until it is separately promoted, because a bad
  // extension build waits on a Chrome Web Store re-review to undo.
  const layoutMode = isExtension ? 'page' : 'contained';
  const contained = layoutMode === 'contained';
  // True for the extension only.
  // pageScroll is a LAYOUT decision only. Never pass it where a component needs
  // to know which surface it is on — see showLegacyRecover below.
  const pageScroll = !contained && isExtension;
  // Surface identity for LibraryPanel's legacy-library Recover control. This was
  // previously smuggled through pageScroll (isWeb={pageScroll}), which silently
  // hid Recover on hosted web the moment web stopped page-scrolling. Keep it an
  // explicit surface decision: its value is exactly the old pageScroll, so every
  // surface shows Recover exactly as before. recoverLegacyWebLibrary self-guards
  // on origin, so it is inert wherever migration is unsupported.
  const showLegacyRecover = isWeb || isExtension;
  const {
    viewportWidth,
    viewportHeight,
    colorMode,
    setColorMode,
    density,
    setDensity,
    createLayout,
    setCreateLayout,
    primaryView,
    setPrimaryView,
    workspaceView,
    setWorkspaceView,
    runsView,
    setRunsView,
    tab,
    setTab,
    toast,
    setToast,
    notify,
    showSettings,
    setShowSettings,
    showCmdPalette,
    setShowCmdPalette,
    showShortcuts,
    setShowShortcuts,
    cmdQuery,
    setCmdQuery,
  } = ui;
  const splitCreate = createLayout === 'split';
  const m = T[colorMode];
  const telemetry = useTelemetryState({ notify });
  const billing = useBillingState({ notify, telemetry, clerkUser, clerkGetToken });
  // Account sync (docs/ACCOUNT_SYNC_DESIGN.md). Off unless VITE_PL_ACCOUNT_SYNC=on.
  const accountSync = useAccountSync({ clerkUser, clerkGetToken });
  const [showAccountSync, setShowAccountSync] = useState(false);
  const telemetryConsentPending = telemetry.consentGiven == null;
  // "Ask me later" hides the consent bar for this browser session without
  // recording a choice; nothing is sent while consent is still pending.
  const [telemetryPromptDeferred, setTelemetryPromptDeferred] = useState(() => {
    try { return typeof window !== 'undefined' && window.sessionStorage?.getItem(TELEMETRY_PROMPT_DEFER_KEY) === '1'; } catch { return false; }
  });
  const deferTelemetryPrompt = () => {
    setTelemetryPromptDeferred(true);
    try { window.sessionStorage?.setItem(TELEMETRY_PROMPT_DEFER_KEY, '1'); } catch { /* session-only either way */ }
  };
  // Default-on devices (shared/telemetryConsent.js) see a notice with a
  // one-click opt-out until they acknowledge it or turn analytics off.
  const [telemetryNoticeSeen, setTelemetryNoticeSeen] = useState(() => {
    try { return typeof window !== 'undefined' && window.localStorage?.getItem(TELEMETRY_NOTICE_SEEN_KEY) === '1'; } catch { return false; }
  });
  const acknowledgeTelemetryNotice = () => {
    setTelemetryNoticeSeen(true);
    try { window.localStorage?.setItem(TELEMETRY_NOTICE_SEEN_KEY, '1'); } catch { /* hidden for this session either way */ }
  };
  const telemetryNoticeVisible = telemetry.consentBasis === 'default' && !telemetryNoticeSeen;
  const trackTelemetry = (event, context = {}) => {
    if (telemetry.consentGiven !== 'granted') return false;
    void telemetry.track(event, context);
    return true;
  };

  // ── Library hook ──
  const projectProfiles = useProjectProfiles();
  const lib = useLibrary(notify);
  const abTest = useABTest({ notify, profileSendRef: projectProfiles.sendRef });

  // ── Editor controllers (state + execution + persistence) ──
  const editorState = useEditorState();
  const persistenceFlow = usePersistenceFlow({
    ui: {
      ...ui,
      setABVariant: (side, promptText) => abTest.loadVariant(side, promptText),
      onDisplaceDraft: (snapshot) => {
        if (!persistDraftRecovery(snapshot)) return false;
        setDraftRecovery(snapshot);
        return true;
      },
    },
    lib,
    editor: editorState,
    profileSendRef: projectProfiles.sendRef,
  });
  const executionFlow = useExecutionFlow({ ui, lib, editor: editorState, persistence: persistenceFlow, profileSendRef: projectProfiles.sendRef });
  const [followUpSourceRunId, setFollowUpSourceRunId] = useState('');
  const [savedFollowUps, setSavedFollowUps] = useState({});
  const savedFollowUpsRef = useRef(new Map());
  const followUpRuns = executionFlow.evalRuns.filter(isSuccessfulRun);
  const selectedFollowUpRun = followUpRuns.find(run => run.id === followUpSourceRunId) || null;
  const followUpSource = resolveFollowUpSource({
    raw: editorState.raw, enhanced: editorState.enhanced, resultMeta: editorState.resultMeta,
    entry: lib.library.find(entry => entry.id === persistenceFlow.editingId), run: selectedFollowUpRun,
  });
  useEffect(() => { setFollowUpSourceRunId(''); }, [persistenceFlow.editingId]);
  const followUpSuggestions = useFollowUpSuggestions({
    raw: editorState.raw, enhanced: editorState.enhanced, source: followUpSource,
  });
  const chat = usePromptChat({
    prompt: editorState.raw, ownerId: persistenceFlow.editingId, revision: resultContextRevision,
    visible: writeScratchOpen && writeSideTab === 'chat' && tab === 'editor' && primaryView === 'create' && workspaceView === 'editor',
    profileSendRef: projectProfiles.sendRef,
  });
  const ed = {
    ...editorState,
    ...persistenceFlow,
    ...executionFlow,
    doSave: (overrides = {}) => persistenceFlow.doSave(executionFlow.refreshEvalRuns, overrides),
    clearEditor: () => {
      chat.clear();
      executionFlow.clearExecutionState();
      persistenceFlow.clearPersistenceState();
      editorState.clearEditorState();
    },
  };
  const {
    raw, setRaw, enhanced, setEnhanced, variants, setVariants, notes, setNotes, resultMeta, setResultMeta, loading, error,
    streamPreview, streaming, optimisticSaveVisible, batchProgress,
    enhMode, setEnhMode, showNotes, setShowNotes,
    cursor, updateCursor,
    lintIssues, lintOpen, setLintOpen, handleLintFix,
    piiWarning, piiSendAnyway, piiRedactAndSend, piiCancel,
    showSave, setShowSave, editingId, setEditingId, saveTargetId, hasPanelSaveSource, saveTitle, setSaveTitle,
    editingVersionId, setEditingVersionId,
    saveTags, setSaveTags, saveCollection, setSaveCollection,
    changeNote, setChangeNote,
    sourceNoteId, setSourceNoteId, followUpOrigin, setFollowUpOrigin,
    lastSaveReceipt, dismissSaveReceipt,
    setShowDiff,
    evalRuns, showEvalHistory, setShowEvalHistory, updateEvalRun,
    testCasesByPrompt, caseFormPromptId, editingCaseId,
    caseTitle, setCaseTitle, caseInput, setCaseInput,
    caseTraits, setCaseTraits, caseExclusions, setCaseExclusions,
    caseNotes, setCaseNotes, runningCases,
    openCaseForm, resetCaseForm, saveCaseForPrompt, removeCase,
    loadCaseIntoEditor, runSingleCase, runAllCases, cancelBatch,
    showNewColl, setShowNewColl, newCollName, setNewCollName,
    varVals, setVarVals, showVarForm, setShowVarForm, pendingTemplate, applyTemplate, skipTemplate,
    editorLayout, setEditorLayout,
    composerBlocks, setComposerBlocks,
    buildEnhancePayloadFor, enhance, enhanceWithMode, doSave, clearEditor, closeSavePanel, openSavePanel, openOptions, copy: clipboardCopy, cancelEnhance,
    loadEntry, deleteEntry, restoreEntryVersion, sendEntryToABTest, addToComposer,
    hasSavablePrompt, currentTestCases,
  } = ed;
  useAppearance();
  useLongRunNotice([
    { id: 'enhance', active: Boolean(loading), label: 'Enhance' },
    { id: 'batch', active: Boolean(runningCases), label: 'Batch run', toastMode: 'when-away' },
    { id: 'compare', active: (abTest.variants || []).some((variant) => variant.loading), label: 'Compare' },
    { id: 'chat', active: Boolean(chat.loading), label: 'Chat' },
  ], { notify });
  const variableGate = usePromptVariableGate({ promptId: editingId });
  const preparePromptText = variableGate.prepare;
  const copy = async (text, message, options) => {
    const prepared = await preparePromptText(text, options?.promptKey);
    if (!prepared || prepared.cancelled) return undefined;
    return clipboardCopy(prepared.text, message);
  };

  const openBilling = (featureId = null) => {
    if (!billingUiEnabled || desktopPlanLink) return;
    trackTelemetry('billing.modal_opened', {
      featureId: featureId || 'general',
      plan: billing.plan,
      section: activeSection,
    });
    setRequestedBillingPeriod(null);
    setRequestedBillingSource(null);
    setBillingFeaturePrompt(featureId);
    setShowBillingModal(true);
  };
  const closeBilling = () => {
    setShowBillingModal(false);
    if (billingReturnToSettings) setShowSettings(true);
    setBillingReturnToSettings(false);
    setBillingFeaturePrompt(null);
    setRequestedBillingPeriod(null);
    setRequestedBillingSource(null);
  };

  const canUseCollections = billing.hasFeature('collections');
  const canExportLibrary = billing.hasFeature('export');
  const canImportLibrary = billing.hasFeature('import');
  const canUsePacks = billing.hasFeature('packs');
  const canRunBatchCases = billing.hasFeature('batchRuns');
  const canUseAbTesting = billing.hasFeature('abTesting');
  const saveFlowOverrides = canUseCollections ? {} : { collectionOverride: '', preserveExistingCollection: true };

  // Keep latest handler fns in a ref so the keydown effect never goes stale
  const kbFns = useRef({ enhance, doSave, openSavePanel, primarySave: doSave });
  useEffect(() => { kbFns.current = { enhance, doSave, openSavePanel, primarySave: saveCurrentPrompt }; });

  const nav = useNavigation({
    primaryView, setPrimaryView,
    workspaceView, setWorkspaceView,
    runsView, setRunsView,
    tab, setTab,
  });
  const { activeSection, openCreateView, openSection, openRunsView } = nav;
  const highlightActions = useRef({});
  highlightActions.current = { openCreateView, clearEditor, setRaw, notify, setEditorFocusPending };
  useEffect(() => {
    const storage = globalThis.chrome?.storage;
    if (!storage?.session?.get || !storage?.onChanged?.addListener) return undefined;
    let cancelled = false;
    const apply = (draft) => {
      if (cancelled || !draft || typeof draft.text !== 'string' || !draft.text.trim()) return;
      const actions = highlightActions.current;
      actions.openCreateView('editor');
      actions.clearEditor();
      actions.setRaw(draft.text);
      actions.setEditorFocusPending?.(true);
      actions.notify(typeof draft.notice === 'string' && draft.notice.trim() ? draft.notice : 'Selection loaded in Write');
      try { storage.session.remove?.(HIGHLIGHT_DRAFT_KEY); } catch { /* The draft was already applied. */ }
    };
    storage.session.get(HIGHLIGHT_DRAFT_KEY, (stored) => {
      if (!cancelled) apply(stored?.[HIGHLIGHT_DRAFT_KEY]);
    });
    const listener = (changes, area) => {
      if (area === 'session' && changes[HIGHLIGHT_DRAFT_KEY]?.newValue) apply(changes[HIGHLIGHT_DRAFT_KEY].newValue);
    };
    storage.onChanged.addListener(listener);
    return () => {
      cancelled = true;
      storage.onChanged.removeListener(listener);
    };
  }, []);
  useEffect(() => {
    const onNotice = (event) => {
      const message = typeof event.detail === 'string' ? event.detail : 'Highlight enhance failed.';
      highlightActions.current.notify(message);
    };
    window.addEventListener('promptlab:highlight-notice', onNotice);
    return () => window.removeEventListener('promptlab:highlight-notice', onNotice);
  }, []);
  useEffect(() => {
    if (typeof appShellRef.current?.scrollTo === 'function') {
      appShellRef.current.scrollTo({ top: 0, left: 0 });
    }
  }, [primaryView, workspaceView, runsView]);
  const landingPricingIntent = normalizeLandingIntent(landingIntent);
  const landingRequestedPeriod = landingPricingIntent?.period || null;
  const landingRequestedSource = landingPricingIntent?.source || null;
  const landingIntentHandledRef = useRef(false);
  const landingAttributionHandledRef = useRef(false);

  useEffect(() => {
    if (!isWeb || !billingUiEnabled || !landingRequestedPeriod || landingIntentHandledRef.current) return;
    landingIntentHandledRef.current = true;
    setBillingFeaturePrompt(null);
    setRequestedBillingPeriod(landingRequestedPeriod);
    setRequestedBillingSource(landingRequestedSource);
    setShowBillingModal(true);
    onLandingIntentConsumed?.();
  }, [billingUiEnabled, isWeb, landingRequestedPeriod, landingRequestedSource, onLandingIntentConsumed]);

  useEffect(() => {
    if (!isWeb || landingAttributionHandledRef.current || telemetry.consentGiven == null) return;
    if (telemetry.consentGiven === 'granted' && telemetry.telemetryEnabled !== true) return;
    landingAttributionHandledRef.current = true;

    if (telemetry.consentGiven === 'granted') {
      const events = buildLandingTelemetryEvents({ landingIntent, landingAttribution });
      events.forEach(({ event, context }) => {
        void telemetry.track(event, context, { includeContactEmail: false });
      });
    }

    onLandingAttributionConsumed?.();
  }, [
    isWeb,
    landingAttribution,
    landingIntent,
    onLandingAttributionConsumed,
    telemetry,
  ]);
  const openRunsViewWithBilling = (nextView) => {
    if (nextView === 'compare' && !canUseAbTesting) {
      openBilling('abTesting');
      return;
    }
    openRunsView(nextView);
  };

  // ── Sync hash routes ↔ nav state ──
  const { replaceRoute } = useRouteSync({
    primaryView, setPrimaryView,
    workspaceView, setWorkspaceView,
    runsView, setRunsView,
    splitPane: splitMobilePane,
    setSplitPane: setSplitMobilePane,
    compact: viewportWidth < 720,
    preserveSharedHash: persistenceFlow.sharedHashPending,
    preserveSharedHashRef: persistenceFlow.sharedHashPendingRef,
    // L-2: a dead deep link recovers to Write with a visible explanation
    // instead of silently resolving back to the previous workspace.
    onUnknownRoute: (pathname) => {
      notify(`Page not found (${pathname}). Showing the Write workspace.`);
    },
    onRouteModal: (modal) => {
      if (modal === 'account' && clerkUser && clerkAccountActions?.manageAccount) {
        clerkAccountActions.manageAccount();
        return;
      }
      setShowSettings(true);
    },
    onRouteResultTab: setResultTab,
  });

  useEffect(() => {
    if (primaryView === 'runs' && runsView === 'compare' && !canUseAbTesting) {
      replaceRoute('/evaluate');
      setRunsView('history');
      openBilling('abTesting');
    }
  }, [canUseAbTesting, primaryView, replaceRoute, runsView, setRunsView]);

  const buildDraftSnapshot = (reason = 'reset') => ({
    reason,
    editor: {
      raw,
      enhanced,
      variants: variants.map((variant) => ({ ...variant })),
      notes,
      resultMeta,
      enhMode,
      cursor,
    },
    persistence: {
      editingId,
      editingVersionId,
      saveTitle,
      saveTags: [...saveTags],
      saveCollection,
      changeNote,
      sourceNoteId,
      followUpOrigin,
    },
    resultTab,
    workspaceView,
  });

  const preserveDraftForUndo = (reason) => {
    const snapshot = buildDraftSnapshot(reason);
    persistDraftRecovery(snapshot);
    setDraftRecovery(snapshot);
    return snapshot;
  };

  const requestDraftReset = (intent = 'reset') => {
    const hasDraftContent = Boolean(
      raw.trim()
      || enhanced.trim()
      || variants.length
      || notes.trim()
      || editingId,
    );
    if (!hasDraftContent) {
      dismissSaveReceipt();
      clearEditor();
      openCreateView('editor');
      setMdPreview(false);
      setEditorFocusPending(true);
      return;
    }
    setPendingResetIntent(intent === 'new' ? 'new' : 'reset');
    setShowResetDraftConfirmation(true);
  };

  const confirmDraftReset = () => {
    preserveDraftForUndo(pendingResetIntent);
    dismissSaveReceipt();
    clearEditor();
    openCreateView('editor');
    setMdPreview(false);
    setEnhMdPreview(false);
    setResultTab('improved');
    setShowResetDraftConfirmation(false);
    setEditorFocusPending(true);
    notify(`${pendingResetIntent === 'new' ? 'New prompt started' : 'Draft reset'}. Undo is available.`);
  };

  const dismissDraftRecovery = () => {
    persistDraftRecovery(null);
    setDraftRecovery(null);
  };

  const undoDraftReset = () => {
    if (!draftRecovery) return;
    persistenceFlow.clearPersistenceState();
    dismissSaveReceipt();
    setResultContextRevision(revision => revision + 1);
    const { editor, persistence, resultTab: recoveredResultTab } = draftRecovery;
    setRaw(editor.raw || '');
    setEnhanced(editor.enhanced || '');
    setVariants(Array.isArray(editor.variants) ? editor.variants : []);
    setNotes(editor.notes || '');
    setResultMeta(editor.resultMeta || null);
    setEnhMode(restoreEditorMode(editor.enhMode, readGenerationOptions()));
    if (editor.cursor && typeof updateCursor === 'function') updateCursor(editor.cursor.start || 0, editor.cursor.end || 0);
    setEditingId(persistence?.editingId || null);
    setEditingVersionId?.(persistence?.editingVersionId || (persistence?.editingId ? 'unverified' : null));
    setSaveTitle(persistence?.saveTitle || '');
    setSaveTags(Array.isArray(persistence?.saveTags) ? persistence.saveTags : []);
    setSaveCollection(persistence?.saveCollection || '');
    setChangeNote(persistence?.changeNote || '');
    setSourceNoteId(persistence?.sourceNoteId || '');
    setFollowUpOrigin(persistence?.followUpOrigin || null);
    setResultTab(recoveredResultTab || 'improved');
    if (draftRecovery.workspaceView) openCreateView(draftRecovery.workspaceView);
    dismissDraftRecovery();
    notify('Draft restored.');
  };

  // ── Derived (view-only) ──
  const score = useMemo(() => scorePrompt(raw), [raw]);
  const wc = useMemo(
    () => (typeof raw === 'string' && raw.trim() ? raw.trim().split(/\s+/).length : 0),
    [raw],
  );
  // Navigation shape follows width across extension, hosted web, and desktop.
  // This keeps the wide two-level hierarchy available in resized shells while
  // preserving the flattened bottom navigation below the compact breakpoint.
  const compact = viewportWidth < 720;
  const effectiveEditorLayout = compact && editorLayout === 'split' ? 'editor' : editorLayout;
  const inp = `w-full ${m.input} border rounded-lg p-3 text-sm resize-none focus:outline-none focus:border-orange-500 transition-colors placeholder-gray-400 ${m.text}`;
  const copyBtn = colorMode === 'dark'
    ? 'border border-orange-400/30 bg-orange-500/15 text-orange-200 hover:border-orange-300 hover:bg-orange-500/25'
    : 'border border-orange-300 bg-orange-50 text-orange-700 hover:border-orange-400 hover:bg-orange-100';
  const primaryModKey = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
    ? 'Cmd'
    : 'Ctrl';
  const currentEntry = editingId ? lib.library.find((entry) => entry.id === editingId) || null : null;
  const profileSuggestion = suggestProjectProfile(projectProfiles.profiles, {
    tags: currentEntry?.tags || [],
    collection: currentEntry?.collection || saveCollection || '',
  });
  const primarySaveLabel = getPrimarySaveLabel(editingId);
  const versionHistoryEntry = lib.expandedVersionId
    ? lib.library.find((entry) => entry.id === lib.expandedVersionId) || null
    : null;
  const goldenResponse = currentEntry?.goldenResponse || null;
  const latestSuccessfulRun = evalRuns.find(run => isCurrentPromptRun(run, editingId, resultMeta?.runId) && isSuccessfulRun(run)) || null;
  const comparisonText = typeof enhanced === 'string' && enhanced.trim()
    ? enhanced
    : (latestSuccessfulRun?.output || '');
  const saveSourceText = comparisonText || raw;
  const suggestedSaveTitle = (saveTitle || '').trim() || currentEntry?.title || suggestTitleFromText(saveSourceText);
  const completedEnhance = executionFlow.completedEnhance;
  const matchingCompletion = completedEnhance && completedEnhance.runId === resultMeta?.runId;
  const completedRunId = matchingCompletion && !completedEnhance.stale
    && completedEnhance.raw === raw && completedEnhance.editingId === editingId
    && completedEnhance.runId !== currentEntry?.resultMeta?.runId && enhanced.trim()
    ? completedEnhance.runId : null;
  const libraryAutosave = useLibraryAutosave({
    ready: lib.libReady && persistenceFlow.sessionRestored,
    paused: loading || lib.saving || showSave || showVarForm || persistenceFlow.sharedHashPending || Boolean(resultMeta?.partial)
      || Boolean(matchingCompletion && completedEnhance.stale)
      || Boolean(editingId && !currentEntry) || !(raw.trim() || enhanced.trim()),
    context: `${resultContextRevision}:${persistenceFlow.loadedDraftRevision}`,
    promptId: editingId,
    versionId: editingVersionId,
    signature: JSON.stringify([raw, enhanced.trim() ? enhanced : raw, suggestedSaveTitle, resultMeta?.selectedCandidateId]),
    completedRunId,
    save: () => {
      // Split Write commits source edits as the copy-ready body, just like
      // its explicit Save command. A newly completed run keeps its result.
      const splitDraftEdit = workspaceView === 'split' && editingId
        && currentEntry?.original !== raw && !completedRunId;
      const snapshot = { enhanced: splitDraftEdit ? raw : enhanced, variants, notes, title: suggestedSaveTitle, resultMeta, tags: saveTags };
      if (accountSync.enabled && accountSync.signedIn && scanSensitiveData({ prompt: raw, payload: snapshot }).matches.length) {
        return { requiresReview: true };
      }
      return persistenceFlow.doSave(executionFlow.refreshEvalRuns, {
        autosave: true, titleOverride: suggestedSaveTitle, targetId: editingId,
        ...(splitDraftEdit ? { enhancedOverride: raw } : {}),
        ...saveFlowOverrides,
      });
    },
  });
  const comparisonSourceLabel = typeof enhanced === 'string' && enhanced.trim() ? 'Current enhanced output' : 'Latest eval run';
  const goldenSimilarity = goldenResponse?.text && comparisonText
    ? ngramSimilarity(goldenResponse.text, comparisonText)
    : 0;
  const goldenThreshold = currentEntry?.goldenThreshold ?? DEFAULT_GOLDEN_THRESHOLD;
  const goldenVerdict = goldenResponse?.text && comparisonText
    ? (goldenSimilarity >= goldenThreshold ? 'pass' : 'fail')
    : null;
  // activeSection is now provided by useNavigation
  const libraryOnlyMode = tab === 'editor' && workspaceView === 'library';
  const studioCreateMode = tab === 'editor' && activeSection === 'create';
  const showEditorPane = tab !== 'editor' || (!libraryOnlyMode && effectiveEditorLayout !== 'library');
  const showLibraryPane = tab !== 'editor' || libraryOnlyMode || (!studioCreateMode && effectiveEditorLayout !== 'editor');
  // Scratch beside Write: a resizable column on wide screens, a floating
  // panel below 1100 px so the editor keeps its full width.
  const writeScratchAvailable = tab === 'editor' && studioCreateMode && workspaceView === 'editor' && showEditorPane;
  const writeScratchMode = viewportWidth >= 1100 ? 'column' : 'overlay';
  const closeWriteScratch = () => {
    setWriteScratchOpen(false);
    const toggle = writeSideTab === 'chat' ? chatToggleRef : writeSideTab === 'prompts' ? promptsToggleRef : scratchToggleRef;
    setTimeout(() => toggle.current?.focus(), 0);
  };
  const showWriteSideTab = (nextTab) => {
    if (nextTab === 'prompts') setWriteSideView(writePromptsView);
    else setWriteSideView(nextTab === 'chat' ? 'chat' : 'scratch');
  };
  // A context-bar toggle opens the panel on its tab, switches an open panel
  // to it, or closes the panel when that tab is already showing.
  const toggleWriteSideTab = (nextTab) => {
    if (writeScratchOpen && writeSideTab === nextTab) { closeWriteScratch(); return; }
    showWriteSideTab(nextTab);
    setWriteScratchOpen(true);
  };
  const chooseWritePromptsView = (view) => {
    setWritePromptsView(view);
    setWriteSideView(view);
  };
  const openPromptFromSide = (entry) => {
    lib.trackRecentAccess?.(entry.id);
    handleLoadEntry(entry, 'create');
  };
  const insertIntoPrompt = (value) => {
    const next = insertAtCursor(raw, cursor, value, { separateAtEnd: true });
    setRaw(next.value);
    updateCursor(next.caret);
  };
  useEffect(() => { if (primaryView !== 'notebook') setScratchOpenFocus(false); }, [primaryView]);
  const openScratchNoteInFocus = (noteId) => {
    setScratchOpenNoteId(noteId);
    setScratchOpenFocus(true);
    setPrimaryView('notebook');
  };
  const createLayoutOptions = [];
  const resultTabs = [
    { id: 'improved', label: 'Improved' },
    { id: 'diff', label: 'Diff' },
    ...(variants.length > 0 ? [{ id: 'variants', label: `Variants (${variants.length})` }] : []),
    ...(showNotes && notes ? [{ id: 'notes', label: 'Notes' }] : []),
  ];
  const activeResultTab = resultTabs.some((tabItem) => tabItem.id === resultTab) ? resultTab : 'improved';
  const canSavePanel = (hasSavablePrompt || hasPanelSaveSource) && !lib.saving;
  const showCreateContext = activeSection === 'create' && Boolean((raw || '').trim() || (enhanced || '').trim() || currentEntry);
  const showInlineSaveBar = activeSection === 'create' && canSavePanel && Boolean((enhanced || '').trim() || currentEntry);
  const pendingTemplateInputs = Array.isArray(pendingTemplate?.inputs) ? pendingTemplate.inputs : [];
  const pendingTemplateInputMap = Object.fromEntries(
    pendingTemplateInputs
      .filter((input) => input && typeof input === 'object' && typeof input.key === 'string')
      .map((input) => [input.key, input])
  );
  const recoveryActionLabel = ['shared-import', 'composer-handoff'].includes(draftRecovery?.reason) ? 'Restore previous draft' : draftRecovery?.reason === 'discard-result'
    ? 'Restore discarded result'
    : draftRecovery?.reason === 'navigation'
      ? 'Restore previous draft'
      : draftRecovery?.reason === 'follow-up'
        ? 'Restore pre-follow-up draft'
        : 'Undo reset';
  const recoveryDescription = draftRecovery?.reason === 'discard-result'
    ? 'Your discarded enhancement result is recoverable in this session.'
    : draftRecovery?.reason === 'navigation'
      ? 'The draft from before navigation is recoverable in this session.'
      : 'The previous draft is recoverable in this session.';

  const appOpenTrackedRef = useRef(false);
  const lastSectionRef = useRef('');

  useEffect(() => {
    if (appOpenTrackedRef.current) return;
    if (telemetry.consentGiven !== 'granted') return;
    appOpenTrackedRef.current = true;
    trackTelemetry('app.opened', {
      section: activeSection,
      surface: telemetry.surface,
      libraryCount: lib.library.length,
      plan: billing.plan,
    });
  }, [activeSection, billing.plan, lib.library.length, telemetry]);

  useEffect(() => {
    if (telemetry.consentGiven !== 'granted') return;
    if (!activeSection || lastSectionRef.current === activeSection) return;
    lastSectionRef.current = activeSection;
    trackTelemetry('navigation.section_changed', {
      section: activeSection,
      runsView,
      workspaceView,
      plan: billing.plan,
    });
  }, [activeSection, billing.plan, runsView, telemetry, workspaceView]);

  useEffect(() => {
    if (tab !== 'editor') return;
    if (workspaceView === 'composer') return;

    // Keep layout aligned to the active workspace section, but do not sync the
    // other direction. Bi-directional syncing here causes editor/library
    // ping-pong updates and visible flicker when opening the Library view.
    if (editorLayout !== workspaceView) {
      setEditorLayout(workspaceView);
    }
  }, [editorLayout, setEditorLayout, tab, workspaceView]);

  useEffect(() => {
    if (!enhanced.trim()) {
      setResultTab('improved');
      return;
    }
    setResultTab('improved');
    setEnhMdPreview(false);
  }, [enhanced, setEnhMdPreview]);

  const commitNewCollection = () => {
    const name = newCollName.trim();
    if (!name) {
      setNewCollName('');
      setShowNewColl(false);
      return;
    }
    if (!lib.collections.includes(name)) {
      lib.setCollections((prev) => [...prev, name]);
    }
    setSaveCollection(name);
    setNewCollName('');
    setShowNewColl(false);
  };

  // ── Keyboard shortcuts (driven by navigationRegistry) ──
  useEffect(() => {
    const h = e => {
      // A focused control that already handled the key (the Scratch editor's
      // Cmd/Ctrl+K link, a dialog's own Escape) wins over the global map.
      if (e.defaultPrevented) return;
      const shortcut = matchShortcut(e);
      if (!shortcut) return;
      e.preventDefault();
      switch (shortcut.id) {
        case 'enhance': if (!loading && raw.trim()) kbFns.current.enhance(); break;
        case 'save':
          if (canSavePanel && showSave) kbFns.current.doSave();
          else if (canSavePanel) kbFns.current.primarySave();
          break;
        case 'navWrite': openCreateView('editor'); break;
        case 'navLibrary': openCreateView('library'); break;
        case 'navCompose': openCreateView('composer'); break;
        case 'navSplit': openCreateView('split'); break;
        case 'navEvaluate': openSection('evaluate'); break;
        case 'navScratch': setPrimaryView('notebook'); break;
        case 'toggleScratchPanel':
          if (writeScratchAvailable) setWriteScratchOpen(open => !open);
          else { openCreateView('editor'); setWriteScratchOpen(true); }
          break;
        case 'cmdPalette': setShowCmdPalette(p => !p); setCmdQuery(''); break;
        case 'shortcuts': setShowShortcuts(p => !p); break;
        case 'projectProfiles': projectProfiles.togglePicker(); break;
        case 'escape':
          projectProfiles.closePicker();
          setShowCmdPalette(false);
          setShowShortcuts(false);
          setShowSettings(false);
          closeSavePanel();
          lib.setShareId(null);
          lib.closeVersionHistory();
          break;
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [canSavePanel, loading, raw, showSave, openCreateView, openSection, setPrimaryView, writeScratchAvailable, setWriteScratchOpen]);

  useEffect(() => {
    if (isExtension) return;
    const handler = () => setShowDesktopSettings(true);
    window.addEventListener('pl:open-settings', handler);
    return () => window.removeEventListener('pl:open-settings', handler);
  }, []);

  // ── Command palette (driven by navigationRegistry) ──
  const closePalette = () => setShowCmdPalette(false);
  const handleEnhanceRequest = (overridePayload, meta) => {
    const isEvent = overridePayload && typeof overridePayload === 'object' && 'nativeEvent' in overridePayload;
    const payloadOverride = !isEvent && overridePayload && typeof overridePayload === 'object' ? overridePayload : null;
    const source = payloadOverride
      ? String(payloadOverride.messages?.find((message) => message?.role === 'user')?.content || raw)
      : raw;
    const variables = parsePromptVariables(source);
    const needsFill = variables.some((variable) => !isGhostVar(variable.name) || variable.defaultValue != null);
    const hasGhost = variables.some((variable) => isGhostVar(variable.name));
    const send = (preparedText) => {
      trackTelemetry('editor.enhance_requested', {
        mode: meta?.modeId || enhMode,
        inputLength: preparedText === raw ? raw.length : preparedText.length,
        wordCount: preparedText === raw ? wc : preparedText.trim().split(/\s+/).filter(Boolean).length,
        editing: Boolean(editingId),
        plan: billing.plan,
      });
      const nextMeta = { ...(meta || {}), evaluatedSource: preparedText };
      if (payloadOverride) {
        const messages = (payloadOverride.messages || []).map((message) => (
          message?.role === 'user' ? { ...message, content: preparedText } : message
        ));
        enhance({ ...payloadOverride, messages }, nextMeta);
        return;
      }
      if (preparedText !== raw) {
        enhance(buildEnhancePayloadFor(preparedText, nextMeta.modeId || enhMode, nextMeta.options), nextMeta);
        return;
      }
      enhance(overridePayload, nextMeta);
    };
    if (!needsFill && !hasGhost) {
      send(source);
      return;
    }
    preparePromptText(source).then((prepared) => {
      if (!prepared || prepared.cancelled) return;
      send(prepared.text);
    });
  };
  const handleExportLibrary = () => {
    if (canExportLibrary) {
      trackTelemetry('library.export_requested', {
        promptCount: lib.library.length,
        plan: billing.plan,
      });
      lib.exportLib();
      return;
    }
    trackTelemetry('billing.feature_blocked', {
      featureId: 'export',
      plan: billing.plan,
    });
    openBilling('export');
  };
  const handleLoadEntry = async (entry, source = 'library') => {
    trackTelemetry('library.prompt_loaded', {
      source,
      hasCollection: Boolean(entry?.collection),
      plan: billing.plan,
    });
    if ((raw.trim() || enhanced.trim()) && entry?.id !== editingId) {
      preserveDraftForUndo('navigation');
    }
    await loadEntry(entry);
  };
  // "Use" swaps the editor draft for the case input. From the Library the editor
  // can still hold another prompt (editingId), so start a clean draft and keep
  // the previous one recoverable, as handleUseFollowUp does.
  const handleUseTestCase = (testCase) => {
    if (raw.trim() || enhanced.trim() || editingId) preserveDraftForUndo('navigation');
    clearEditor();
    loadCaseIntoEditor(testCase);
  };
  const handleAddToComposer = (entry) => {
    trackTelemetry('composer.block_added', {
      source: 'library',
      plan: billing.plan,
    });
    addToComposer(entry);
  };
  const handleUseFollowUp = (suggestion) => {
    trackTelemetry('followups.loaded_into_editor', { plan: billing.plan });
    preserveDraftForUndo('follow-up');
    clearEditor();
    setFollowUpOrigin(suggestion.origin);
    setRaw(suggestion.prompt);
    setSaveTitle(suggestion.title);
    openCreateView('editor');
    setEditorFocusPending(true);
    notify('Follow-up opened as a new draft. The source prompt is unchanged.');
  };
  const handleSaveFollowUp = async (suggestion) => {
    if (!suggestion?.id || !suggestion.prompt?.trim()) return null;
    if (savedFollowUpsRef.current.has(suggestion.id)) return savedFollowUpsRef.current.get(suggestion.id);
    const saved = await lib.doSave({
      raw: suggestion.prompt, enhanced: '', variants: [], notes: '', tags: [],
      title: suggestion.title, collection: '', editingId: null, sourceEntry: null,
      metadata: { followUpOrigin: suggestion.origin },
    });
    if (saved?.id) {
      savedFollowUpsRef.current.set(suggestion.id, saved);
      setSavedFollowUps(prev => ({ ...prev, [suggestion.id]: saved.id }));
    }
    return saved;
  };
  const handleLoadExtractedTemplate = (text, title) => {
    const next = String(text || '');
    if (!next.trim()) return;
    if (raw.trim() || enhanced.trim() || variants.length || notes.trim() || editingId) {
      preserveDraftForUndo('template');
    }
    dismissSaveReceipt();
    clearEditor();
    setRaw(next);
    setSaveTitle(title || suggestTitleFromText(next));
    openCreateView('editor');
    setEditorFocusPending(true);
    notify('Template loaded as a new draft. Undo restores the previous prompt.');
  };
  const handleSaveExtractedTemplate = async ({ title, text, kind }) => {
    const body = String(text || '');
    if (!body.trim()) return null;
    const saved = await lib.doSave({
      raw: body,
      enhanced: '',
      variants: [],
      notes: '',
      tags: kind === 'system' ? ['System'] : [],
      title: title || suggestTitleFromText(body),
      collection: '',
      editingId: null,
      sourceEntry: null,
      kind: 'template',
      metadata: { purpose: kind === 'system' ? 'Authored system prompt' : 'Reusable template' },
    });
    if (saved?.id) notify('Saved the template to your library. The open prompt was not changed.');
    return saved;
  };
  const handleCaptureContext = async () => {
    try {
      const response = await captureContext();
      if (!response?.ok || !response.capture) {
        notify(response?.reason || 'Nothing captured from the page.');
        return;
      }
      const value = response.capture.selection || response.capture.title || '';
      const { matches } = scanSensitiveData({ prompt: value });
      if (matches.length > 0) {
        notify('Capture blocked: sensitive data detected in the page selection.');
        return;
      }
      const insertion = buildCaptureInsertion(response.capture, raw, extractVars(raw));
      if (!insertion) {
        notify('Nothing captured from the page.');
        return;
      }
      if (insertion.type === 'var') {
        setVarVals((prev) => ({ ...prev, [insertion.name]: insertion.value }));
        setShowVarForm(true);
        notify(`Filled {{${insertion.name}}} from the page.`);
      } else {
        setRaw(raw + insertion.block);
        notify('Page context appended to the prompt.');
      }
    } catch (caught) {
      notify(caught?.message || 'Capture failed.');
    }
  };
  const saveComposerChain = (blocks) => {
    const steps = (Array.isArray(blocks) ? blocks : [])
      .filter((block) => (block?.content || '').trim())
      .map((block) => ({ label: block.label || 'Step', template: block.content }));
    if (steps.length === 0) {
      notify('Add composer blocks with content before saving a chain.');
      return null;
    }
    const title = `Chain: ${steps[0].label}${steps.length > 1 ? ` +${steps.length - 1}` : ''}`;
    return lib.doSave({
      title,
      raw: steps.map((step) => `# ${step.label}\n${step.template}`).join('\n\n---\n\n'),
      enhanced: '',
      tags: ['chain'],
      metadata: { chain: { version: 1, steps } },
    });
  };
  const handleChainFollowUp = (suggestion) => {
    trackTelemetry('composer.block_added', {
      source: 'follow-up',
      plan: billing.plan,
    });
    addToComposer({ title: suggestion.title, enhanced: suggestion.prompt, metadata: { followUpOrigin: suggestion.origin } });
  };
  const quickSave = async (candidate = null) => {
    const trackedCollection = (saveFlowOverrides.collectionOverride ?? saveCollection ?? '').trim();
    const candidateOverrides = candidate?.content
      ? {
          enhancedOverride: candidate.content,
          resultMetaOverride: {
            ...(resultMeta || {}),
            selectedCandidateId: candidate.id,
          },
        }
      : {};
    const saved = await persistenceFlow.doSave(executionFlow.refreshEvalRuns, {
      titleOverride: suggestedSaveTitle,
      ...candidateOverrides,
      ...saveFlowOverrides,
    });
    if (saved?.id) {
      trackTelemetry('library.prompt_saved', {
        plan: billing.plan,
        via: 'inline',
        isVersion: Boolean(saveTargetId || editingId) && saved.savedAsNew !== true,
        hasCollection: Boolean(trackedCollection),
      });
    }
    return saved;
  };
  const quickSaveAsNew = async (candidate = null) => {
    const trackedCollection = (saveFlowOverrides.collectionOverride ?? saveCollection ?? '').trim();
    const candidateOverrides = candidate?.content
      ? {
          enhancedOverride: candidate.content,
          resultMetaOverride: {
            ...(resultMeta || {}),
            selectedCandidateId: candidate.id,
          },
        }
      : {};
    const saved = await persistenceFlow.doSave(executionFlow.refreshEvalRuns, {
      titleOverride: suggestedSaveTitle,
      targetId: null,
      copyAsNew: true,
      ...candidateOverrides,
      ...saveFlowOverrides,
    });
    if (saved?.id) {
      trackTelemetry('library.prompt_saved', {
        plan: billing.plan,
        via: 'result-save-as-new',
        isVersion: false,
        hasCollection: Boolean(trackedCollection),
      });
    }
    return saved;
  };
  const dismissEnhancedResult = () => {
    preserveDraftForUndo('discard-result');
    setEnhanced('');
    setVariants([]);
    setNotes('');
    setResultMeta(null);
    notify('Result discarded. Restore is available from the recovery banner.');
  };
  const handleCandidateSelection = (candidate, meta) => {
    const runId = meta?.runId || resultMeta?.runId;
    if (!runId || !candidate?.id || !candidate.content.trim()) return;
    void updateEvalRun?.(runId, {
      selectedCandidateId: candidate.id,
      output: candidate.content,
      candidates: meta?.candidates || resultMeta?.candidates,
    });
  };
  const autosaveDualDraft = async ({ raw: draftRaw, title }) => {
    try {
      const acknowledged = await sessionSet({
        'pl2-dual-draft': { raw: draftRaw, title, updatedAt: new Date().toISOString() },
      });
      return acknowledged !== false;
    } catch {
      return false;
    }
  };
  const saveDualDraft = ({ raw: draftRaw, title }, asVersion = false) => persistenceFlow.doSave(
    executionFlow.refreshEvalRuns,
    {
      titleOverride: title || suggestedSaveTitle,
      rawOverride: draftRaw,
      enhancedOverride: draftRaw,
      targetId: asVersion ? editingId : null,
      copyAsNew: !asVersion,
      ...saveFlowOverrides,
    },
  );
  const saveCurrentPrompt = () => primaryView === 'create' && workspaceView === 'split'
    ? saveDualDraft({ raw, title: saveTitle }, Boolean(editingId))
    : quickSave();
  const sendScratchToEditor = (payload) => {
    if (raw.trim() || enhanced.trim() || editingId) preserveDraftForUndo('scratch-handoff');
    clearEditor();
    setRaw(payload.content || '');
    setSaveTitle(payload.title || suggestTitleFromText(payload.content || ''));
    setSaveTags(Array.isArray(payload.tags) ? payload.tags : []);
    setSourceNoteId(payload.sourceNoteId || '');
    openCreateView('editor');
    notify(payload.selectionOnly ? 'Scratch selection opened in Write.' : 'Scratch note opened in Write.');
  };
  const handleUseChatReply = message => {
    if (chat.loading || message.ownerKey !== chat.ownerKey || message.draft !== raw || !chat.messages.some(item => item.id === message.id)) return;
    if (raw.trim() || enhanced.trim() || variants.length || notes.trim() || editingId) preserveDraftForUndo('chat-handoff');
    dismissSaveReceipt();
    clearEditor();
    setRaw(message.content);
    setSaveTitle(suggestTitleFromText(message.content));
    openCreateView('editor');
    notify('Chat reply opened as a new prompt. Previous draft is available through Undo.');
  };
  const [composerRecovery, setComposerRecovery] = useState(null);
  const clearComposer = () => {
    setComposerRecovery(composerBlocks.map(block => ({ ...block })));
    setComposerBlocks([]);
  };
  const undoComposerClear = () => {
    if (!composerRecovery) return;
    setComposerBlocks(current => [...composerRecovery, ...current]);
    setComposerRecovery(null);
  };
  const sendComposerToEditor = (content, mode = 'new') => {
    if (!content.trim()) return;
    if (raw.trim() || enhanced.trim() || variants.length || notes.trim() || editingId) preserveDraftForUndo('composer-handoff');
    dismissSaveReceipt();
    if (mode === 'insert') insertIntoPrompt(content);
    else if (mode === 'append') {
      const next = insertAtCursor(raw, { start: raw.length, end: raw.length }, content, { separateAtEnd: true });
      setRaw(next.value); updateCursor(next.caret);
    } else {
      clearEditor(); setRaw(content); setSaveTitle(suggestTitleFromText(content));
    }
    openCreateView('editor');
    notify('Composer content opened in Write.');
  };
  const sendScratchToComposer = (payload) => {
    handleAddToComposer({
      id: payload.sourceNoteId,
      title: payload.title,
      enhanced: payload.content,
      original: payload.content,
    });
    openCreateView('composer');
  };
  const sendScratchToABTest = (payload) => {
    if (!canUseAbTesting) {
      openBilling('abTesting');
      return;
    }
    abTest.loadVariant('a', payload.content, {
      entryId: payload.linkedPromptId || payload.sourceNoteId,
      title: payload.title,
    });
    openRunsViewWithBilling('compare');
    notify('Scratch content loaded into Compare Variant A.');
  };
  const promoteScratchToLibrary = (title, content, options = {}) => lib.doSave({
    raw: content,
    enhanced: content,
    variants: [],
    notes: '',
    resultMeta: null,
    tags: Array.isArray(options.tags) ? options.tags : [],
    title,
    collection: canUseCollections ? (options.collection || '') : '',
    editingId: null,
    changeNote: 'Promoted from Scratch',
    sourceEntry: null,
    sourceNoteId: options.sourceNoteId || '',
    kind: options.kind === 'template' ? 'template' : 'prompt',
    metadata: {
      type: options.kind === 'template' ? 'template' : 'working-prompt',
      sourceSurface: 'scratch',
      sourceNoteName: options.sourceNoteName || '',
    },
    copyAsNew: true,
  });
  const handleRunCases = () => {
    if (!canRunBatchCases) {
      trackTelemetry('billing.feature_blocked', {
        featureId: 'batchRuns',
        plan: billing.plan,
      });
      openBilling('batchRuns');
      return;
    }
    trackTelemetry('evaluate.batch_runs_requested', {
      testCaseCount: currentTestCases.length,
      plan: billing.plan,
    });
    runAllCases();
  };
  const handleSendToABTest = (entry, side) => {
    if (!canUseAbTesting) {
      trackTelemetry('billing.feature_blocked', {
        featureId: 'abTesting',
        plan: billing.plan,
      });
      openBilling('abTesting');
      return;
    }
    trackTelemetry('evaluate.abtest_prompt_sent', {
      side,
      plan: billing.plan,
    });
    sendEntryToABTest(entry, side);
  };
  const handleReEnhance = (modeId) => {
    setEnhMode(modeId);
    setResultTab('improved');
    setEnhMdPreview(false);
    enhanceWithMode(modeId);
  };
  const handleEvaluateQuickStart = () => {
    trackTelemetry('evaluate.quick_start_requested', { plan: billing.plan });
    if (currentEntry || raw.trim()) {
      openSection('create');
      notify(currentEntry
        ? 'Opened Create. Enhance this prompt to generate its first run.'
        : 'Opened Create. Enhance your current draft to generate its first run.');
      return;
    }
    clearEditor();
    setRaw(EVALUATE_QUICK_START_PROMPT);
    openSection('create');
    notify('Loaded a starter prompt into Create. Enhance it to generate your first saved run.');
  };
  const handleWorkbenchOpenEvaluate = () => {
    trackTelemetry('workbench.activation_evaluate_opened', {
      plan: billing.plan,
      libraryCount: lib.library.length,
      evalRunCount: evalRuns.length,
    });
    openRunsViewWithBilling('history');
    notify(evalRuns.length > 0
      ? 'Opened Evaluate. Review recent runs and compare the winners.'
      : 'Opened Evaluate. Your first run will appear here after you refine and save a prompt.');
  };
  const handleEvaluateOpenCompare = () => {
    if (!canUseAbTesting) {
      trackTelemetry('billing.feature_blocked', {
        featureId: 'abTesting',
        plan: billing.plan,
      });
      openBilling('abTesting');
      return;
    }
    trackTelemetry('evaluate.compare_opened', { plan: billing.plan });
    openRunsViewWithBilling('compare');
    notify('Opened Compare. Paste two variants or send prompts from the library to start a Compare run.');
  };
  const CMD_ACTIONS = buildCommandActions({
    enhance: () => { if (!loading && raw.trim()) handleEnhanceRequest(); closePalette(); },
    save: () => { if (canSavePanel) saveCurrentPrompt(); closePalette(); },
    saveLabel: primarySaveLabel,
    newPrompt: () => { requestDraftReset('new'); closePalette(); },
    clear: () => { requestDraftReset(); closePalette(); },
    goEditor: () => { openSection('create'); closePalette(); },
    goLibrary: () => { openSection('library'); closePalette(); },
    goBuild: () => { openCreateView('composer'); closePalette(); },
    goSplit: () => { openCreateView('split'); closePalette(); },
    goRuns: () => { openSection('evaluate'); closePalette(); },
    goCompare: () => { openRunsViewWithBilling('compare'); closePalette(); },
    goNotebook: () => { setPrimaryView('notebook'); closePalette(); },
    toggleTheme: () => { setColorMode(p => p === 'dark' ? 'light' : 'dark'); closePalette(); },
    exportLib: () => { handleExportLibrary(); closePalette(); },
    openSettings: () => { setShowSettings(true); closePalette(); },
    openOptions: () => { openOptions(); closePalette(); },
    showShortcuts: () => { setShowShortcuts(true); closePalette(); },
    reportBug: () => { closePalette(); window.dispatchEvent(new Event('promptlab:report-bug')); },
    openProfiles: () => { projectProfiles.togglePicker(); closePalette(); },
    manageAccount: clerkUser && clerkAccountActions?.manageAccount ? () => { closePalette(); clerkAccountActions.manageAccount(); } : undefined,
    signOut: clerkUser && clerkAccountActions?.signOut ? () => { closePalette(); clerkAccountActions.signOut(); } : undefined,
  });
  const openPalettePrompt = (entry) => {
    handleLoadEntry(entry, 'palette');
    closePalette();
  };
  const paletteItems = buildPaletteCatalog({
    actions: CMD_ACTIONS,
    prompts: (lib.library || []).map((entry) => ({ ...entry, action: () => openPalettePrompt(entry) })),
    settings: [
      { label: 'Setting: Show enhancement notes', keywords: 'settings notes appearance', action: () => { setShowSettings(true); closePalette(); } },
      { label: 'Setting: Density', keywords: 'settings compact comfortable spacious density', action: () => { setShowSettings(true); closePalette(); } },
      { label: 'Setting: Fonts, text size, and run notices', keywords: 'settings font text size scratch notification chime dictation', action: () => { setShowSettings(true); closePalette(); } },
      { label: 'Setting: Provider and model', keywords: 'settings api model provider options', action: () => { openOptions(); closePalette(); } },
      { label: 'Setting: Keyboard shortcuts', keywords: 'settings shortcuts help', action: () => { setShowShortcuts(true); closePalette(); } },
      { label: 'Setting: Light and dark theme', keywords: 'settings theme appearance color mode', action: () => { setColorMode(p => p === 'dark' ? 'light' : 'dark'); closePalette(); } },
    ],
  });
  const filteredCmds = searchPaletteItems(paletteItems, cmdQuery);

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <ThemeProvider mode={colorMode}>
      <div
        ref={appShellRef}
        data-theme={colorMode}
        className={`pl-app-shell relative ${compact ? 'is-compact' : ''} ${isExtension ? 'h-screen overflow-y-auto' : contained ? 'pl-shell-contained' : 'min-h-screen'} ${m.bg} ${m.text} flex flex-col pl-density-${density}`}
        style={{ fontFamily: 'var(--pl-app-font, system-ui, sans-serif)' }}
      >
      <h1 className="sr-only">Prompt Lab</h1>
      <a className="pl-skip-link" href="#prompt-lab-main">Skip to workspace</a>

      <AppHeader
        onNewPrompt={() => requestDraftReset('new')}
        newPromptDisabled={loading || runningCases}
        m={m} compact={compact} libraryCount={lib.library.length}
        colorMode={colorMode} setColorMode={setColorMode}
        activeSection={activeSection} openSection={openSection}
        openCreateView={openCreateView} openRunsView={openRunsViewWithBilling}
        primaryView={primaryView} setPrimaryView={setPrimaryView}
        workspaceView={workspaceView} runsView={runsView}
        effectiveEditorLayout={effectiveEditorLayout} setEditorLayout={setEditorLayout}
        createLayoutOptions={createLayoutOptions}
        setShowCmdPalette={setShowCmdPalette} setCmdQuery={setCmdQuery}
        setShowShortcuts={setShowShortcuts} setShowSettings={setShowSettings}
        billingPlan={billing.plan}
        billingLabel={billing.planLabel}
        billingDisabled={billing.billingDisabled}
        openBilling={openBilling}
        billingUiEnabled={billingUiEnabled}
        desktopPlanLink={desktopPlanLink}
        clerkUserButton={clerkUser ? clerkUserButton : null}
        accountActions={clerkUser ? clerkAccountActions : null}
        settingsButtonRef={settingsButtonRef}
        renderMobileNavigation={false}
        lockedRunsViews={{ compare: !canUseAbTesting }}
        projectProfiles={projectProfiles}
        profileSuggestion={profileSuggestion}
      />

      <PendingWritesNotice m={m} />
      {persistenceFlow.draftCheckpoint?.status === 'failed' && (
        <aside role="alert" className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 ${m.surface} ${m.border}`}>
          <span>Draft recovery could not be saved. {storageQuotaFull() ? STORAGE_FULL_MESSAGE : 'Keep this tab open and retry before leaving.'}</span>
          <button type="button" onClick={() => persistenceFlow.draftCheckpoint.retry()}>Retry draft recovery</button>
        </aside>
      )}
      {(batchProgress.active || batchProgress.status === 'cancelled' || batchProgress.status === 'failed') && (
        <aside role="status" className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 ${m.surface} ${m.border}`}>
          <span>{batchProgress.active ? 'Running test cases' : batchProgress.status === 'cancelled' ? 'Batch stopped' : 'Batch interrupted'}: {batchProgress.completed}/{batchProgress.total} completed. {batchProgress.failed || 0} failed. {batchProgress.active ? '' : 'Completed results remain in run history.'}</span>
          {batchProgress.active && <button type="button" onClick={cancelBatch}>Stop batch</button>}
        </aside>
      )}
      <AccountSyncBar sync={accountSync} m={m} onOpen={(focus) => setShowAccountSync(focus || true)} onSignIn={accountSync.signIn} />
      <AccountSyncPanel
        sync={accountSync}
        m={m}
        open={Boolean(showAccountSync)}
        focus={showAccountSync === 'conflicts' ? 'conflicts' : undefined}
        onSignIn={accountSync.signIn}
        onClose={() => setShowAccountSync(false)}
        onSignOut={clerkUser && clerkAccountActions?.signOut
          ? () => { setShowAccountSync(false); clerkAccountActions.signOut(); }
          : accountSync.signOut ? () => { setShowAccountSync(false); accountSync.signOut(); } : undefined}
      />

      {telemetryConsentPending && !telemetryPromptDeferred && (
        <div className={`pl-consent-bar ${m.surface} ${m.border} border-b px-4 py-3`} data-telemetry-consent role="region" aria-label="Usage analytics">
          <div className="pl-consent-inner mx-auto flex max-w-6xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className={`pl-consent-copy text-sm ${m.text}`}>
              <span className="pl-consent-long">Usage analytics are off until you allow them. Allowing them sends event names and a random id, not prompt text.</span>
              <span className="pl-consent-short">Allow usage analytics?</span>
            </p>
            <div className="pl-consent-actions flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="telemetry-allow"
                aria-label="Allow analytics"
                onClick={telemetry.grantConsent}
                className="ui-control rounded-lg bg-orange-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-500"
              >
                <span className="pl-consent-long">Allow analytics</span><span className="pl-consent-short">Allow</span>
              </button>
              <button
                type="button"
                data-testid="telemetry-deny"
                onClick={telemetry.denyConsent}
                className={`ui-control rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${m.border} ${m.textSub} hover:bg-white/[0.06]`}
              >
                No thanks
              </button>
              <button
                type="button"
                data-testid="telemetry-later"
                onClick={deferTelemetryPrompt}
                aria-label="Ask me later"
                title="Ask me later"
                className={`ui-control rounded-lg px-2 py-2 text-sm ${m.textSub} hover:bg-white/[0.06]`}
              >
                <Ic n="X" size={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      {telemetryNoticeVisible && (
        <div className={`pl-consent-bar ${m.surface} ${m.border} border-b px-4 py-3`} data-telemetry-notice role="region" aria-label="Usage analytics">
          <div className="pl-consent-inner mx-auto flex max-w-6xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className={`pl-consent-copy text-sm ${m.text}`}>
              <span className="pl-consent-long">Prompt Lab counts anonymous usage to improve the app: event names and a random id, never prompt text. Turn it off anytime in Settings.</span>
              <span className="pl-consent-short">Anonymous usage stats are on.</span>
            </p>
            <div className="pl-consent-actions flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="telemetry-notice-ok"
                onClick={acknowledgeTelemetryNotice}
                className="ui-control rounded-lg bg-orange-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-500"
              >
                OK
              </button>
              <button
                type="button"
                data-testid="telemetry-deny"
                aria-label="Turn off usage analytics"
                onClick={telemetry.denyConsent}
                className={`ui-control rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${m.border} ${m.textSub} hover:bg-white/[0.06]`}
              >
                Turn off
              </button>
            </div>
          </div>
        </div>
      )}

      {primaryView === 'create' && (workspaceView === 'editor' || workspaceView === 'split') && (
        <div className="px-3 py-1 shrink-0">
          <CreateContextBar m={m} compact={viewportHeight < 500 || viewportWidth < 1100} currentEntry={currentEntry} raw={raw} enhanced={workspaceView === 'split' ? raw : enhanced}
            saving={lib.saving} saveError={lib.saveError}
            resultMeta={resultMeta} variants={variants} notes={notes}
            suggestedSaveTitle={suggestedSaveTitle} saveTitle={saveTitle}
            saveCollection={saveCollection} saveTags={saveTags} canSavePanel={canSavePanel}
            openSavePanel={openSavePanel} openSection={openSection}
            accentTextClass={m.textAlt} accentHoverTextClass="hover:underline" accentBadgeClass={m.btn}
            scratchPanel={writeScratchAvailable ? { open: writeScratchOpen && writeSideTab === 'scratch', onToggle: () => toggleWriteSideTab('scratch'), buttonRef: scratchToggleRef } : null}
            promptsPanel={writeScratchAvailable ? { open: writeScratchOpen && writeSideTab === 'prompts', onToggle: () => toggleWriteSideTab('prompts'), buttonRef: promptsToggleRef } : null}
            chatPanel={writeScratchAvailable ? { open: writeScratchOpen && writeSideTab === 'chat', onToggle: () => toggleWriteSideTab('chat'), buttonRef: chatToggleRef } : null} />
        </div>
      )}

      {libraryAutosave.status === 'requires-review' && <div role="status" className={`px-4 py-2 text-sm ${m.text}`}>
        Sensitive data detected. Review this draft before saving it to Library.
      </div>}
      {libraryAutosave.status === 'failed' && !lib.saveError && <div role="alert" className={`px-4 py-2 text-sm ${m.text}`}>
        Library autosave failed. Your draft is still available.{storageQuotaFull() ? ` ${STORAGE_FULL_MESSAGE}` : ''}
        {' '}<button type="button" onClick={libraryAutosave.retry}>Retry Library autosave</button>
      </div>}
      {lib.saveError && <div role="alert" data-testid="library-save-error" className={`px-4 py-2 text-sm ${m.text}`}>
        {lib.saveError}{storageQuotaFull() ? ` ${STORAGE_FULL_MESSAGE}` : ''}
        {libraryAutosave.status === 'failed' && <> <button type="button" onClick={libraryAutosave.retry}>Retry Library autosave</button></>}
      </div>}
      {lib.saving && <div role="status" className={`px-4 py-2 text-sm ${m.text}`}>Saving to durable storage…</div>}
      <main id="prompt-lab-main" tabIndex={-1} className={`pl-tab-panel flex-1 flex flex-col ${contained ? 'min-h-0 overflow-y-auto' : pageScroll ? '' : 'overflow-hidden'}`}>
      {/* ══ EDITOR TAB ══ */}
      {tab === 'editor' && (
        <MainWorkspace
          m={m}
          compact={compact}
          pageScroll={pageScroll}
          libraryIsWorkspace={libraryOnlyMode}
          showEditorPane={showEditorPane}
          showLibraryPane={showLibraryPane}
          sidePane={writeScratchAvailable && writeScratchOpen ? (
            <WriteSidePanel
              m={m}
              tab={writeSideTab}
              onTabChange={showWriteSideTab}
              onClose={closeWriteScratch}
              overlay={writeScratchMode === 'overlay'}
              aboveMobileNav={compact}
              width={writeScratchWidth}
            >
              {writeSideTab === 'chat' ? (
                <PromptChatPanel chat={chat} prompt={raw} m={m} colorMode={colorMode}
                  onUseReply={handleUseChatReply} onOpenSettings={openSettings} />
              ) : writeSideTab === 'scratch' ? (
                <ScratchSidePanel
                  m={m}
                  colorMode={colorMode}
                  notify={notify}
                  width={writeScratchWidth}
                  onInsert={insertIntoPrompt}
                  onOpenInScratch={openScratchNoteInFocus}
                />
              ) : (
                <PromptsSidePanel
                  m={m}
                  library={lib.library}
                  sortBy={lib.sortBy}
                  view={writeSideView}
                  onViewChange={chooseWritePromptsView}
                  query={writePromptsQuery}
                  onQueryChange={setWritePromptsQuery}
                  onOpen={openPromptFromSide}
                  onInsert={(text, entry) => {
                    insertIntoPrompt(text);
                    notify(`Inserted ${entry?.title || 'the prompt'} into the prompt.`);
                  }}
                  onToggleFavorite={(entry) => lib.setFavorite?.(entry.id)}
                />
              )}
            </WriteSidePanel>
          ) : null}
          sidePaneMode={writeScratchMode}
          sidePaneWidth={writeScratchWidth}
          onSidePaneResize={setWriteScratchWidth}
          editorPane={(
            workspaceView === 'split' ? <DualPaneWorkspace
              library={lib.library}
              raw={raw}
              setRaw={setRaw}
              notify={notify}
              copy={copy}
              preparePromptText={preparePromptText}
              writeClipboard={clipboardCopy}
              draftTitle={saveTitle}
              onDraftTitleChange={setSaveTitle}
              onAutosave={autosaveDualDraft}
              onEnhance={({ title }) => {
                setSaveTitle(title || suggestedSaveTitle);
                handleEnhanceRequest();
              }}
              onSave={(payload) => saveDualDraft(payload, false)}
              onSaveVersion={editingId ? (payload) => saveDualDraft(payload, true) : undefined}
              m={m}
              enhancedText={enhanced}
              onLoadTemplate={handleLoadExtractedTemplate}
              onSaveTemplate={handleSaveExtractedTemplate}
              enhancing={loading}
              mobilePane={splitMobilePane}
              onMobilePaneChange={setSplitMobilePane}
              openEntry={(entry) => handleLoadEntry(entry, 'create')}
            /> : <CreateEditorPane
              m={m}
              compact={compact}
              pageScroll={pageScroll}
              onCaptureContext={isExtension ? handleCaptureContext : undefined}
              colorMode={colorMode}
              quickInject={lib.quickInject}
              recentPrompts={lib.recentPrompts}
              loadEntry={(entry) => handleLoadEntry(entry, 'create')}
              copy={copy}
              preparePromptText={preparePromptText}
              writeClipboard={clipboardCopy}
              bumpUse={lib.bumpUse}
              showCreateContext={showCreateContext}
              currentEntry={currentEntry}
              suggestedSaveTitle={suggestedSaveTitle}
              canSavePanel={canSavePanel}
              openSavePanel={openSavePanel}
              openSection={openSection}
              raw={raw} setRaw={setRaw}
              updateCursor={updateCursor}
              mdPreview={mdPreview} setMdPreview={setMdPreview}
              focusPending={editorFocusPending} onFocusHandled={() => setEditorFocusPending(false)}
              wc={wc} score={score} inp={inp}
              lintIssues={lintIssues} lintOpen={lintOpen} setLintOpen={setLintOpen} handleLintFix={handleLintFix}
              enhMode={enhMode} setEnhMode={setEnhMode}
              enhance={handleEnhanceRequest} runAllCases={handleRunCases} clearEditor={requestDraftReset} cancelEnhance={cancelEnhance}
              loading={loading} runningCases={runningCases} batchProgress={batchProgress}
              currentTestCases={currentTestCases} hasSavablePrompt={hasSavablePrompt} primaryModKey={primaryModKey}
              streaming={streaming} optimisticSaveVisible={optimisticSaveVisible} showSave={showSave}
              error={error} openOptions={openOptions}
              enhanced={enhanced} setEnhanced={setEnhanced}
              resultMeta={resultMeta} setResultMeta={setResultMeta}
              enhMdPreview={enhMdPreview} setEnhMdPreview={setEnhMdPreview}
              resultTab={resultTab} setResultTab={setResultTab}
              resultTabs={resultTabs} activeResultTab={activeResultTab} copyBtn={copyBtn}
              showInlineSaveBar={showInlineSaveBar}
              saveTitle={saveTitle} setSaveTitle={setSaveTitle} quickSave={quickSave}
              quickSaveAsNew={quickSaveAsNew} dismissResult={dismissEnhancedResult}
              lastSaveReceipt={lastSaveReceipt}
              resultContextRevision={resultContextRevision}
              onCandidateSelection={handleCandidateSelection}
              editingId={editingId}
              goldenResponse={goldenResponse} goldenSimilarity={goldenSimilarity}
              goldenThreshold={goldenThreshold} goldenVerdict={goldenVerdict}
              comparisonText={comparisonText} comparisonSourceLabel={comparisonSourceLabel}
              lib={lib}
              variants={variants} showNotes={showNotes} notes={notes}
              evalRuns={evalRuns} libraryCount={lib.library.length} evalRunCount={evalRuns.length}
              onLoadQuickStartPrompt={handleEvaluateQuickStart}
              onOpenEvaluate={handleWorkbenchOpenEvaluate}
              showEvalHistory={showEvalHistory} setShowEvalHistory={setShowEvalHistory}
              streamPreview={streamPreview}
              runCasesLocked={!canRunBatchCases}
              followUps={followUpSuggestions.followUps}
              followUpsLoading={followUpSuggestions.followUpsLoading}
              followUpsError={followUpSuggestions.followUpsError}
              fetchFollowUps={followUpSuggestions.fetchFollowUps}
              onUseFollowUp={handleUseFollowUp}
              onChainFollowUp={handleChainFollowUp}
              onSaveFollowUp={handleSaveFollowUp}
              onLoadTemplate={handleLoadExtractedTemplate}
              onSaveTemplate={handleSaveExtractedTemplate}
              splitLayout={splitCreate}
              contextControls={isWeb}
              saveCollection={saveCollection}
              saveTags={saveTags}
              savedFollowUps={savedFollowUps}
              followUpSource={followUpSource}
              followUpRuns={followUpRuns}
              followUpSourceRunId={selectedFollowUpRun?.id || ''}
              setFollowUpSourceRunId={setFollowUpSourceRunId}
              cancelFollowUps={followUpSuggestions.clearFollowUps}
              draftFollowUpOrigin={followUpOrigin}
              onOpenFollowUpParent={handleLoadEntry}
            />
          )}
          libraryPane={(
            libraryOnlyMode ? <LibraryWorkspace
              m={m}
              lib={lib}
              loadEntry={handleLoadEntry}
              copy={copy}
              addToComposer={handleAddToComposer}
              sendToABTest={(entry) => handleSendToABTest(entry, 'a')}
              compareLocked={!canUseAbTesting}
              openSavePanel={openSavePanel}
              onOpenScratchSource={(noteId) => {
                setScratchOpenNoteId(noteId);
                setScratchOpenFocus(false);
                setPrimaryView('notebook');
              }}
              canUseCollections={canUseCollections}
              canExportLibrary={canExportLibrary}
              canImportLibrary={canImportLibrary}
              canUsePacks={canUsePacks}
              openBilling={openBilling}
              compact={compact}
              testCasesByPrompt={testCasesByPrompt}
              projectProfiles={projectProfiles.profiles}
              onUseProfile={projectProfiles.select}
              unsavedPromptId={libraryAutosave.dirty ? editingId : null}
              testCaseControls={{
                evalRuns, runningCases,
                caseFormPromptId, editingCaseId,
                caseTitle, setCaseTitle, caseInput, setCaseInput,
                caseTraits, setCaseTraits, caseExclusions, setCaseExclusions,
                caseNotes, setCaseNotes,
                openCaseForm, resetCaseForm, saveCaseForPrompt,
                loadCaseIntoEditor: handleUseTestCase, runSingleCase, removeCase,
              }}
            /> : <LibraryPanel
              m={m} lib={lib} compact={compact} pageScroll={pageScroll} showLegacyRecover={showLegacyRecover}
              showEditorPane={showEditorPane}
              effectiveEditorLayout={effectiveEditorLayout} setEditorLayout={setEditorLayout}
              editingId={editingId} setSaveTitle={setSaveTitle}
              testCasesByPrompt={testCasesByPrompt} evalRuns={evalRuns}
              editingCaseId={editingCaseId} caseFormPromptId={caseFormPromptId}
              caseTitle={caseTitle} setCaseTitle={setCaseTitle}
              caseInput={caseInput} setCaseInput={setCaseInput}
              caseTraits={caseTraits} setCaseTraits={setCaseTraits}
              caseExclusions={caseExclusions} setCaseExclusions={setCaseExclusions}
              caseNotes={caseNotes} setCaseNotes={setCaseNotes}
              openCaseForm={openCaseForm} resetCaseForm={resetCaseForm}
              saveCaseForPrompt={saveCaseForPrompt}
              loadCaseIntoEditor={loadCaseIntoEditor}
              runSingleCase={runSingleCase} removeCase={removeCase}
              loadEntry={handleLoadEntry} deleteEntry={deleteEntry} addToComposer={handleAddToComposer}
              openSavePanel={openSavePanel} sendToABTest={handleSendToABTest} copy={copy}
              compareLocked={!canUseAbTesting}
              canUseCollections={canUseCollections}
              canExportLibrary={canExportLibrary}
              openBilling={openBilling}
            />
          )}
        />
      )}

      {/* ══ COMPOSER TAB ══ */}
      {tab === 'composer' && (
        // Phase A3. In a contained shell the panel needs a bounded flex parent,
        // or ComposerTab's flex-1 grows to its content and <main> scrolls as one
        // block. This mirrors the Evaluate wrapper, which already scrolls
        // panel-locally. The extension keeps the bare wrapper unchanged.
        <div className={contained ? 'pl-tab-panel flex h-full min-h-0 flex-col overflow-hidden' : 'pl-tab-panel'}>
        <ComposerTab m={m} library={lib.library} composerBlocks={composerBlocks} setComposerBlocks={setComposerBlocks}
          addToComposer={addToComposer} notify={notify} copy={copy} onSendToEditor={sendComposerToEditor} onClear={clearComposer} onUndoClear={undoComposerClear} canUndoClear={Boolean(composerRecovery)} saveChain={saveComposerChain} compact={compact} pageScroll={pageScroll} profileSendRef={projectProfiles.sendRef} />
        </div>
      )}

      {/* ══ EVALUATE SURFACE ══ */}
      {primaryView === 'runs' && (
        <div className={`pl-tab-panel flex h-full min-h-0 flex-col ${pageScroll ? '' : 'overflow-hidden'}`}>
          <div className={`shrink-0 border-b px-4 ${m.border}`}>
            <EvaluateViewTabs
              runsView={runsView}
              openRunsView={openRunsViewWithBilling}
              lockedRunsViews={{ compare: !canUseAbTesting }}
            />
            <p className={`pb-2 text-xs ${m.textMuted}`}>
              {runsView === 'compare'
                ? 'Compare prompt variants, capture winners, and keep recent Compare runs in one place.'
                : (currentEntry
                    ? 'Review enhance, test-case, and Compare runs for the selected prompt.'
                    : 'Review enhance, test-case, and Compare runs across your saved workbench.')}
            </p>
          </div>
          <div
            role="tabpanel"
            id={`evaluate-panel-${runsView}`}
            aria-labelledby={`evaluate-tab-${runsView}`}
            // The timeline and Compare keep their natural height, so this panel
            // is their scroll container. Clipping it hid everything below the fold.
            className={`min-h-0 flex-1 ${pageScroll ? '' : 'overflow-y-auto overscroll-contain'}`}
          >
            {runsView === 'compare' && canUseAbTesting
              ? <ABTestTab m={m} copy={copy} compact={compact} pageScroll={pageScroll} pinGoldenResponse={lib.pinGoldenResponse} {...abTest} />
              : runsView === 'compare'
                ? (
                  <div className="flex h-full items-center justify-center p-6">
                    <div className={`${m.surface} ${m.border} max-w-md rounded-2xl border p-5 text-center`}>
                      <p className={`text-sm font-semibold ${m.text}`}>Compare is part of Prompt Lab Pro.</p>
                      <p className={`mt-2 text-xs leading-relaxed ${m.textMuted}`}>
                        Unlock head-to-head prompt runs, saved winners, and compare history with a Prompt Lab Pro plan.
                      </p>
                      <button
                        type="button"
                        onClick={() => openBilling('abTesting')}
                        className="ui-control mt-4 rounded-lg bg-orange-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-500"
                      >
                        Upgrade to Pro
                      </button>
                    </div>
                  </div>
                )
              : (
                <RunTimelinePanel
                  m={m}
                  prompt={currentEntry}
                  copy={copy}
                  compact={compact}
                  pageScroll={pageScroll}
                  onQuickStart={handleEvaluateQuickStart}
                  onOpenCompare={handleEvaluateOpenCompare}
                  compareLocked={!canUseAbTesting}
                />
              )}
          </div>
        </div>
      )}

      {/* ══ SCRATCH TAB ══ */}
      {tab === 'pad' && (
        <div className={`pl-tab-panel flex min-h-0 flex-1 flex-col ${contained ? 'overflow-hidden' : ''}`}>
          <PadTab
            m={m}
            colorMode={colorMode}
            notify={notify}
            pageScroll={pageScroll}
            contained={contained}
            library={lib.library}
            collections={lib.collections}
            openNoteId={scratchOpenNoteId}
            focusOpenedNote={scratchOpenFocus}
            onOpenLibraryEntry={(entry) => entry && handleLoadEntry(entry, 'scratch')}
            onPromoteToLibrary={promoteScratchToLibrary}
            onSendToEditor={sendScratchToEditor}
            onSendToComposer={sendScratchToComposer}
            onSendToABTest={sendScratchToABTest}
            compareLocked={!canUseAbTesting}
          />
        </div>
      )}
      </main>

      {compact && (
        <MobileNavigation
          primaryView={primaryView}
          workspaceView={workspaceView}
          openCreateView={openCreateView}
          openSection={openSection}
          setPrimaryView={setPrimaryView}
        />
      )}

      {showSave && (
        <SavePanel
          m={m} primaryModKey={primaryModKey} saveTargetId={saveTargetId}
          saveTitle={saveTitle} setSaveTitle={setSaveTitle}
          titleSourceText={saveSourceText}
          saveCollection={saveCollection} setSaveCollection={setSaveCollection}
          saveTags={saveTags} setSaveTags={setSaveTags}
          changeNote={changeNote} setChangeNote={setChangeNote}
          collections={lib.collections}
          libraryTags={lib.allLibTags} tagSourceText={saveSourceText}
          showNewColl={showNewColl} setShowNewColl={setShowNewColl}
          newCollName={newCollName} setNewCollName={setNewCollName}
          commitNewCollection={commitNewCollection}
          doSave={async () => {
            const trackedCollection = (saveFlowOverrides.collectionOverride ?? saveCollection ?? '').trim();
            const saved = await doSave(saveFlowOverrides);
            if (saved?.id) {
              trackTelemetry('library.prompt_saved', {
                plan: billing.plan,
                via: 'save-panel',
                isVersion: Boolean(saveTargetId) && saved.savedAsNew !== true,
                hasCollection: Boolean(trackedCollection),
              });
            }
            return saved;
          }}
          doSaveAsNew={() => quickSaveAsNew()}
          closeSavePanel={closeSavePanel} canSavePanel={canSavePanel}
          canUseCollections={canUseCollections}
          onRequestCollectionsUpgrade={() => openBilling('collections')}
        />
      )}

      {lastSaveReceipt && (
        <section className={`pl-save-receipt mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${m.surface} ${m.border}`} aria-labelledby="save-receipt-title">
          <div>
            <p id="save-receipt-title" className={`text-sm font-semibold ${m.text}`} role="status" aria-live="polite">
              Saved “{lastSaveReceipt.title}” · version {lastSaveReceipt.versionNumber}
            </p>
            <p className={`mt-0.5 text-xs ${m.textMuted}`}>The editor remains linked to this library entry.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => openCreateView('library')} className="pl-secondary-button">View in Library</button>
            <button type="button" onClick={dismissSaveReceipt} className="pl-icon-button" aria-label="Dismiss save receipt"><Ic n="X" size={14} /></button>
          </div>
        </section>
      )}

      {draftRecovery && (
        <div className={`mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${m.surface} ${m.border}`} role="status">
          <span className={m.textSub}>{recoveryDescription}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={undoDraftReset}
              className="ui-control rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-orange-500"
            >
              {recoveryActionLabel}
            </button>
            <button
              type="button"
              onClick={dismissDraftRecovery}
              className={`ui-control rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-white/[0.06] ${m.textSub}`}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* ══ MODALS ══ */}
      {showResetDraftConfirmation && (
        <div
          className={`fixed inset-0 z-[80] flex items-center justify-center p-4 ${m.modalBg}`}
          onClick={() => setShowResetDraftConfirmation(false)}
        >
          <div
            ref={resetDialogRef}
            className={`pl-modal-panel w-full max-w-md rounded-2xl border p-5 shadow-2xl ${m.modal} ${m.border} ${m.text}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-draft-title"
            aria-describedby="reset-draft-description"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="reset-draft-title" className="text-lg font-semibold">{pendingResetIntent === 'new' ? 'Start a new prompt?' : 'Reset this draft?'}</h2>
            <p id="reset-draft-description" className={`mt-2 text-sm leading-relaxed ${m.textMuted}`}>
              Your prompt, generated results, notes, and unsaved save details will move to session recovery before the editor is cleared.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                ref={resetCancelRef}
                type="button"
                onClick={() => setShowResetDraftConfirmation(false)}
                className={`ui-control rounded-lg px-3 py-2 text-sm font-semibold transition-colors hover:bg-white/[0.06] ${m.textSub}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDraftReset}
                className="ui-control rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-500"
              >
                {pendingResetIntent === 'new' ? 'Start new prompt' : 'Reset draft'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showVarForm && pendingTemplate && (
        <TemplateVariablesModal
          m={m} varVals={varVals} setVarVals={setVarVals}
          pendingTemplate={pendingTemplate} pendingTemplateInputMap={pendingTemplateInputMap}
          applyTemplate={applyTemplate} skipTemplate={skipTemplate}
          onClose={() => setShowVarForm(false)}
        />
      )}

      <PromptVariableDialog
        m={m}
        request={variableGate.request}
        onChange={variableGate.setValues}
        onSubmit={variableGate.submit}
        onSkip={variableGate.skip}
        onCancel={variableGate.cancel}
      />

      {showSettings && !lib.importPreview && (
        <SettingsModal
          m={m} showNotes={showNotes} setShowNotes={setShowNotes}
          density={density} setDensity={setDensity}
          createLayout={createLayout}
          setCreateLayout={setCreateLayout}
          collections={lib.collections} deleteCollection={lib.deleteCollection}
          exportLib={handleExportLibrary} importLib={lib.importLib} clearLibrary={lib.clearLibrary}
          pendingImport={lib.pendingImport} retryImport={lib.retryImport}
          openOptions={openOptions} onClose={() => setShowSettings(false)}
          billing={billingUiEnabled ? billing : null}
          desktopPlanLink={desktopPlanLink}
          openBilling={(featureId) => {
            setBillingReturnToSettings(true);
            setShowSettings(false);
            openBilling(featureId);
          }}
          canUseCollections={canUseCollections}
          canExportLibrary={canExportLibrary}
          telemetry={telemetry}
          account={clerkUser ? clerkAccountActions : null}
          returnFocusRef={settingsButtonRef}
        />
      )}
      {showSettings && !lib.importPreview && <WorkspacePreferencesPortal />}

      {showCmdPalette && (
        <CommandPaletteModal
          m={m} cmdQuery={cmdQuery} setCmdQuery={setCmdQuery}
          filteredCmds={filteredCmds} onClose={() => setShowCmdPalette(false)}
        />
      )}

      {showShortcuts && (
        <ShortcutsModal m={m} primaryModKey={primaryModKey} saveLabel={primarySaveLabel} onClose={() => setShowShortcuts(false)} />
      )}

      <BugReportHost
        m={m}
        notify={notify}
        prompt={raw}
        enhanced={enhanced}
        libraryItem={currentEntry ? {
          title: currentEntry.title || '',
          original: currentEntry.original || '',
          enhanced: currentEntry.enhanced || '',
        } : null}
      />

      {billingUiEnabled && !desktopPlanLink && showBillingModal && (
        <BillingModal
          m={m}
          billing={billing}
          requestedFeature={billingFeaturePrompt}
          requestedPeriod={requestedBillingPeriod}
          requestedSource={requestedBillingSource}
          onClose={closeBilling}
        />
      )}

      <VersionDiffModal
        entry={versionHistoryEntry}
        selectedIndex={lib.diffVersionIdx}
        onSelectIndex={lib.setDiffVersionIdx}
        onClose={lib.closeVersionHistory}
        onRestore={(version) => restoreEntryVersion(versionHistoryEntry?.id, version)}
        m={m}
      />

      {lib.importPreview && <WorkspaceImportModal m={m} preview={lib.importPreview} applying={lib.importApplying}
        onChoice={lib.chooseImportResolution} onApply={lib.confirmImport} onRetry={lib.retryImport} onClose={lib.cancelImportPreview} />}
      <PiiWarningModal m={m}
        piiWarning={piiWarning || abTest.piiWarning || followUpSuggestions.piiWarning || chat.piiWarning}
        piiRedactAndSend={piiWarning ? piiRedactAndSend : abTest.piiWarning ? abTest.piiRedactAndSend : followUpSuggestions.piiWarning ? followUpSuggestions.piiRedactAndSend : chat.piiRedactAndSend}
        piiSendAnyway={piiWarning ? piiSendAnyway : abTest.piiWarning ? abTest.piiSendAnyway : followUpSuggestions.piiWarning ? followUpSuggestions.piiSendAnyway : chat.piiSendAnyway}
        piiCancel={piiWarning ? piiCancel : abTest.piiWarning ? abTest.piiCancel : followUpSuggestions.piiWarning ? followUpSuggestions.piiCancel : chat.piiCancel} />

      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
      {!isExtension && (
        <DesktopSettingsModal
          show={showDesktopSettings}
          onClose={() => setShowDesktopSettings(false)}
          m={m}
          colorMode={colorMode}
          notify={notify}
        />
      )}
      </div>
    </ThemeProvider>
  );
}
