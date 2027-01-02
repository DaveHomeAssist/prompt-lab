import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Ic from './icons';
import { wordDiff } from './promptUtils';
import MarkdownPreview from './MarkdownPreview';
import EditorActions from './EditorActions';
import CopyAsMenu from './CopyAsMenu.jsx';
import RunCostEstimate from './RunCostEstimate.jsx';
import { dismissLintHint, getLintQuickFixMeta, readDismissedLintHints, visibleLintIssues } from './promptLint';
import FollowUpOrigin from './FollowUpOrigin.jsx';
import { describeFollowUpSource } from './lib/followUpProvenance.js';
import PostEnhanceResults from './PostEnhanceResults.jsx';
import HostedQuotaBadge from './HostedQuotaBadge.jsx';
import { getPrimarySaveLabel } from './lib/promptLifecycle.js';
import PromptShortcuts from './PromptShortcuts.jsx';
import WriteFirstScreen, { WriteBox } from './WriteBox.jsx';
import usePersistedState from './usePersistedState.js';
import DictationControl from './DictationControl.jsx';
import { isDesktopAppSurface } from './lib/billing.js';
import { useShownError } from './lib/shownErrors.js';
import './CreateGraphite.css';

// Short desktop windows (1366x768, 1024x768) clip Refine inside a nested
// scroller. At this height the Write column scrolls once and pins the actions.
export const WRITE_SHORT_QUERY = '(max-height: 800px)';
const ONBOARDING_DISMISS_KEY = 'pl2-write-onboarding-dismissed';

function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(query).matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, [query]);
  return matches;
}

function incompleteResponseHeading(error) {
  if (error?.code === 'output_truncated') return 'Response was cut off at the output limit';
  if (error?.code === 'stream_interrupted') return 'The response stopped before it finished';
  if (error?.category === 'network') return 'Network error — the request did not finish';
  if (error?.code === 'parse_error') return 'Parse error — the response could not be read';
  if (error?.category === 'provider') return 'Provider error — the request failed';
  return 'Incomplete response — request failed';
}

/**
 * CreateEditorPane – compressed Create workflow.
 *
 * Collapses the old vertical stack (Quick Inject → Context → Input → Scoring →
 * Lint → Label → Actions → Status → Test Cases → Error → Results → History →
 * Golden) into a denser layout:
 *
 *   ┌─ Context breadcrumb (1-line when collapsed) ──────────────────┐
 *   │  Input textarea                                               │
 *   │  Scoring strip + Lint badge (single row)                      │
 *   │  EditorActions + status/test indicators (merged row)          │
 *   │  ──── scrollable ────                                         │
 *   │  Error (if any)                                               │
 *   │  Results / Diff / Variants / Notes                            │
 *   │  Inline save bar                                              │
 *   │  Run history (collapsible)                                    │
 *   │  Golden benchmark (collapsible)                               │
 *   └──────────────────────────────────────────────────────────────┘
 */
export default function CreateEditorPane({
  m,
  compact,
  pageScroll = false,
  colorMode,
  onCaptureContext,
  // Quick inject
  quickInject,
  recentPrompts,
  loadEntry,
  copy,
  preparePromptText,
  writeClipboard,
  bumpUse,
  // Context
  showCreateContext,
  currentEntry,
  suggestedSaveTitle,
  canSavePanel,
  openSavePanel,
  openSection,
  // Input
  raw,
  setRaw,
  updateCursor,
  mdPreview,
  setMdPreview,
  wc,
  score,
  inp,
  // Lint
  lintIssues,
  lintOpen,
  setLintOpen,
  handleLintFix,
  // Editor actions
  enhMode,
  setEnhMode,
  enhance,
  onLoadTemplate,
  onSaveTemplate,
  runAllCases,
  clearEditor,
  cancelEnhance,
  loading,
  runningCases,
  batchProgress,
  currentTestCases,
  hasSavablePrompt,
  primaryModKey,
  // Status
  streaming,
  optimisticSaveVisible,
  showSave,
  // Error
  error,
  openOptions,
  // Results
  enhanced,
  setEnhanced,
  resultMeta,
  resultContextRevision = 0,
  setResultMeta,
  enhMdPreview,
  setEnhMdPreview,
  resultTab,
  setResultTab,
  resultTabs,
  activeResultTab,
  copyBtn,
  // Inline save
  showInlineSaveBar,
  saveTitle,
  setSaveTitle,
  quickSave,
  quickSaveAsNew,
  lastSaveReceipt,
  dismissResult,
  onCandidateSelection,
  // Golden
  editingId,
  goldenResponse,
  goldenSimilarity,
  goldenThreshold,
  goldenVerdict,
  comparisonText,
  comparisonSourceLabel,
  lib,
  // Diff + misc
  variants,
  showNotes,
  notes,
  // Run history
  evalRuns,
  libraryCount = 0,
  evalRunCount = 0,
  onLoadQuickStartPrompt,
  onOpenEvaluate,
  showEvalHistory,
  setShowEvalHistory,
  // Stream
  streamPreview,
  runCasesLocked = false,
  // Follow-up suggestions
  followUps = [],
  followUpsLoading = false,
  followUpsError = '',
  fetchFollowUps,
  onUseFollowUp,
  onChainFollowUp,
  onSaveFollowUp,
  savedFollowUps = {},
  followUpSource = null,
  followUpRuns = [],
  followUpSourceRunId = '',
  setFollowUpSourceRunId,
  cancelFollowUps,
  draftFollowUpOrigin = null,
  onOpenFollowUpParent,
  // Two-pane Create workspace, slice 1 of docs/ENHANCE_WORKSPACE_REDESIGN_BRIEF.md.
  // Source and result sit side by side when the pane is wide enough (a CSS
  // container query); narrower panes show one at a time behind a switch.
  splitLayout = false,
  // Slice 2A of the same brief (hosted web, both layouts): a persistent editing
  // context bar (C7) and collapsible prompt shortcuts (C6).
  contextControls = false,
  // Pending Library details, so the context bar can count them as unsaved.
  saveCollection,
  saveTags,
  // Focus the prompt input once, after New Prompt or Reset draft.
  focusPending = false,
  onFocusHandled,
  // Hosted web before the first result (Q-043): one box and one button.
  firstScreen = false,
  writeToolsOpen = false,
  onUseStarter,
}) {
  // ── Scoring strip (inline) ──
  const rawInputRef = useRef(null);
  const resultFocusArmed = useRef(false);
  const [activePane, setActivePane] = useState('source');
  useEffect(() => {
    if (!focusPending) return undefined;
    // A refine leaves the narrow split on Result. The new draft lives in
    // Source, which is display:none until that pane is showing, so focus
    // cannot land until the switch happens.
    if (splitLayout && !loading && activePane !== 'source') {
      setActivePane('source');
      return undefined;
    }
    // Runs after the reset dialog's own focus restoration, which is queued
    // first in the same commit, so the prompt input ends up focused.
    const frame = requestAnimationFrame(() => {
      rawInputRef.current?.focus();
      onFocusHandled?.();
    });
    return () => cancelAnimationFrame(frame);
    // onFocusHandled is the parent's setState closer; including it re-focuses
    // on every parent render while the request is still pending.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePane, focusPending, loading, splitLayout]);
  const lintScope = editingId || 'draft';
  const [dismissedHints, setDismissedHints] = useState(() => readDismissedLintHints(lintScope));
  useEffect(() => { setDismissedHints(readDismissedLintHints(lintScope)); }, [lintScope]);
  const visibleLint = visibleLintIssues(lintIssues, dismissedHints);
  const dismissHint = (id) => setDismissedHints(dismissLintHint(lintScope, id));
  const [saveBarTarget, setSaveBarTarget] = useState(null);
  // A refine run lands in the result pane, so follow it there on narrow widths.
  useEffect(() => {
    if (splitLayout && loading) setActivePane('result');
  }, [splitLayout, loading]);
  const scoreChecks = score
    ? [['Role', score.role], ['Task', score.task], ['Format', score.format], ['Constraints', score.constraints], ['Context', score.context]]
    : [];
  const scoreCnt = score?.points ?? scoreChecks.filter(c => c[1]).length;
  const qualityHint = 'Heuristic quality score: five equal-weight checks for role, task, format, constraints, and context.';
  const qualityChecks = (
    <div className="flex flex-wrap gap-1.5">
      {scoreChecks.map(([label, passed]) => (
        <span key={label} className={`flex items-center gap-0.5 text-[10px] ${passed ? m.scoreGood : splitLayout ? 'pl-create-muted' : m.scoreBad}`}>
          <Ic n={passed ? 'Check' : 'X'} size={8} />{label}
        </span>
      ))}
    </div>
  );
  const scrollWithWorkspace = pageScroll || compact;
  const desktopSplit = splitLayout && isDesktopAppSurface();
  // Hosted Split Pane keeps the first screen's prompt box beside a result (Q-043).
  const boxed = splitLayout && contextControls && !desktopSplit;
  const [boxSettingsOpen, setBoxSettingsOpen] = useState(false);
  const shortWrite = useMediaQuery(WRITE_SHORT_QUERY);
  // Wide, short windows keep one scrolling column with Refine pinned. Compact
  // and extension page-scroll already flow as one column.
  const pinActions = !splitLayout && shortWrite && !scrollWithWorkspace;
  const shellClass = scrollWithWorkspace
    ? 'pl-tab-panel min-h-0 flex flex-col'
    : 'pl-tab-panel h-full min-h-0 flex flex-col overflow-hidden';
  const contentClass = scrollWithWorkspace
    ? 'p-4 flex flex-col gap-2'
    : 'p-4 flex flex-col gap-2 h-full min-h-0 overflow-hidden';
  const resultsClass = scrollWithWorkspace
    ? 'space-y-3'
    : 'min-h-48 flex-1 overflow-y-auto pr-1 space-y-3';
  const accentTextClass = colorMode === 'dark' ? 'text-orange-400' : 'text-orange-800';
  const accentHoverTextClass = 'hover:text-orange-300';
  const accentSolidClass = 'bg-orange-500/90 text-white hover:bg-orange-400';
  const accentTabClass = 'bg-orange-500/90 text-white';
  const accentFieldClass = 'border-orange-400/35';
  const accentBadgeClass = colorMode === 'dark'
    ? 'bg-amber-500/15 text-amber-100'
    : 'bg-amber-100 text-amber-900';
  const hasDraftInput = Boolean(raw.trim());
  const hasActivationDraft = hasDraftInput || Boolean(currentEntry);
  // An existing candidate can be temporarily empty while the user edits it.
  const hasResultEditor = Boolean(enhanced || resultMeta?.candidates?.length);
  useLayoutEffect(() => {
    if (loading) {
      resultFocusArmed.current = true;
      return undefined;
    }
    if (!resultFocusArmed.current || !hasResultEditor) return undefined;
    // The narrow split hides Result until this pane is selected. A synchronous
    // provider can finish in the same turn as the request, before that switch
    // paints, and focusing a display:none heading is a no-op.
    if (splitLayout && activePane !== 'result') {
      setActivePane('result');
      return undefined;
    }
    const target = document.getElementById(desktopSplit ? 'create-result-review' : 'result-verdict-title');
    if (!target) return undefined;
    resultFocusArmed.current = false;
    target.focus();
    return undefined;
  }, [activePane, desktopSplit, hasResultEditor, loading, splitLayout]);
  const showWorkbenchEmptyState = !loading && !hasResultEditor && !error;
  const [onboardingDismissed, setOnboardingDismissed] = usePersistedState(ONBOARDING_DISMISS_KEY, false, {
    validate: (value) => value === true,
  });
  // Onboarding stays up for an empty Library until the reader dismisses it.
  const showOnboardingCards = showWorkbenchEmptyState && libraryCount === 0 && !onboardingDismissed;
  const activationMilestones = [
    {
      label: 'Draft ready',
      description: hasActivationDraft
        ? 'A prompt is already in play in the workbench.'
        : 'Load a starter or paste a draft to begin.',
      complete: hasActivationDraft,
    },
    {
      label: 'Saved prompt',
      description: libraryCount > 0
        ? 'Library has at least one reusable prompt.'
        : 'Save a strong prompt so it becomes reusable.',
      complete: libraryCount > 0,
    },
    {
      label: 'Run available',
      description: evalRunCount > 0
        ? 'Evaluate already has proof to inspect.'
        : 'Open Evaluate for guidance on creating your first run.',
      complete: evalRunCount > 0,
    },
  ];
  const completedActivationMilestones = activationMilestones.filter((step) => step.complete).length;
  const activationPrimaryAction = !hasActivationDraft
    ? {
        label: 'Load Starter Draft',
        onClick: onLoadQuickStartPrompt,
        helper: 'Load a starter prompt and move straight into the refine loop.',
      }
    : libraryCount === 0
      ? {
          label: 'Save First Prompt',
          onClick: () => openSavePanel(),
          helper: 'Turn this draft into a reusable library entry before you evaluate it.',
        }
      : evalRunCount === 0
        ? {
            label: 'Open Evaluate',
            onClick: onOpenEvaluate,
            helper: 'Open Evaluate to learn how to generate your first run.',
          }
        : null;
  const syncRawCursor = (target) => {
    if (!target || typeof updateCursor !== 'function') return;
    updateCursor(target.selectionStart ?? 0, target.selectionEnd ?? target.selectionStart ?? 0);
  };
  const applyDictation = (value, range) => {
    setRaw(value);
    if (typeof updateCursor === 'function') updateCursor(range.start, range.end);
    requestAnimationFrame(() => {
      const input = rawInputRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(range.start, range.end);
    });
  };
  const handleRawChange = (event) => {
    setRaw(event.target.value);
    syncRawCursor(event.target);
  };
  const handleLintQuickFix = (ruleId) => {
    setMdPreview(false);
    const result = handleLintFix(ruleId);
    if (!result) return;
    requestAnimationFrame(() => {
      const input = rawInputRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(result.selectionStart, result.selectionEnd);
    });
  };

  const inputTools = (
    <div className="flex flex-wrap justify-between items-center gap-y-1 mb-1">
      <div className="flex items-center gap-2">
        <span id="prompt-input-label" className={`text-xs ${m.textSub} uppercase tracking-widest font-semibold`}>Input</span>
        <div className="flex rounded-md overflow-visible border" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
          <button type="button" onClick={() => setMdPreview(false)} aria-pressed={!mdPreview}
            className={`pl-md-toggle text-[10px] px-2 py-0.5 transition-colors ${!mdPreview ? accentSolidClass : `${m.btn} ${m.textAlt}`}`}>Write</button>
          <button type="button" onClick={() => setMdPreview(true)} aria-pressed={mdPreview}
            className={`pl-md-toggle text-[10px] px-2 py-0.5 transition-colors ${mdPreview ? accentSolidClass : `${m.btn} ${m.textAlt}`}`}>Preview</button>
        </div>
      </div>
      <span className="flex flex-wrap items-center justify-end gap-2">
        <DictationControl
          label="Dictate prompt"
          getText={() => raw}
          getSelection={() => {
            const input = rawInputRef.current;
            const start = input?.selectionStart ?? raw.length;
            const end = input?.selectionEnd ?? start;
            return { start, end };
          }}
          applyText={applyDictation}
        />
        <span className={`text-xs ${m.textMuted}`}>{wc}w · {raw.length}c{score ? ` · ~${score.tokens} tok` : ''}</span>
      </span>
    </div>
  );
  const promptField = mdPreview ? (
    <div className={`${inp} pl-create-prompt-preview overflow-y-auto`} style={{ minHeight: 'var(--pl-prompt-preview-min-height, 12rem)', maxHeight: '24rem' }}>
      {raw.trim() ? <MarkdownPreview text={raw} /> : <span className={`text-sm ${m.textSub}`}>Nothing to preview</span>}
    </div>
  ) : (
    <textarea
      data-testid="prompt-input"
      aria-labelledby={firstScreen ? 'first-screen-title' : 'prompt-input-label'}
      ref={rawInputRef}
      rows={8}
      className={splitLayout ? `${inp} pl-create-split-textarea` : inp}
      placeholder={firstScreen ? 'Write it roughly. Refine turns it into a clear prompt.' : 'Paste or write your prompt here…'}
      value={raw}
      onChange={handleRawChange}
      onSelect={(event) => syncRawCursor(event.currentTarget)}
      onClick={(event) => syncRawCursor(event.currentTarget)}
      onKeyUp={(event) => syncRawCursor(event.currentTarget)}
    />
  );
  const sourceQuality = (
    <>
      {/* ── Scoring strip + Lint badge (merged single row) ── */}
      {(score || visibleLint.length > 0) && (
        <div className="pl-source-quality flex items-center gap-3 flex-wrap">
          {score && (desktopSplit ? (
            <details className="pl-source-quality-details">
              <summary className={`cursor-pointer text-xs font-semibold ${m.textSub}`}>Quality {scoreCnt}/5</summary>
              <div className={`pl-source-quality-checks ${m.surface} ${m.border} rounded-lg border p-2`} title={qualityHint}>
                {qualityChecks}
              </div>
            </details>
          ) : (
            <div className="flex items-center gap-2">
              <span className={`text-[10px] font-semibold ${m.textSub} uppercase tracking-wider`}>Quality</span>
              <span className={`text-[10px] font-bold ${scoreCnt >= 4 ? 'text-green-500' : scoreCnt >= 2 ? 'text-yellow-500' : 'text-red-500'}`}>{scoreCnt}/5</span>
              <span className={`text-[10px] ${m.textMuted}`} title={qualityHint}>
                1 pt each
              </span>
              {qualityChecks}
            </div>
          ))}
          {visibleLint.length > 0 && (
            <button
              type="button"
              onClick={() => setLintOpen(p => !p)}
              aria-expanded={lintOpen}
              className={`flex items-center gap-1 text-[10px] font-semibold ${m.textSub} hover:text-yellow-400 transition-colors`}
            >
              <Ic n="AlertTriangle" size={9} className="text-yellow-500" />
              {visibleLint.length} lint {visibleLint.length === 1 ? 'hint' : 'hints'}
              <Ic n={lintOpen ? 'ChevronUp' : 'ChevronDown'} size={8} />
            </button>
          )}
        </div>
      )}

      {/* Lint detail (expandable) */}
      {lintOpen && visibleLint.length > 0 && (
        <div className={`${m.surface} border ${m.border} rounded-lg px-3 py-2 flex flex-col gap-1`} data-testid="prompt-lint-hints">
          {visibleLint.map(issue => {
            const fix = getLintQuickFixMeta(issue.id);
            return (
            <div key={issue.id} className={`flex items-start justify-between gap-2 text-xs ${
              issue.severity === 'warning' ? 'text-yellow-400' : m.textAlt
            }`}>
              <span className="flex-1">{issue.message}</span>
              {fix && (
                <button
                  type="button"
                  onClick={() => handleLintQuickFix(issue.id)}
                  className="shrink-0 min-h-11 text-amber-300 hover:text-amber-200 text-xs underline"
                >
                  {fix.label}
                </button>
              )}
              <button
                type="button"
                onClick={() => dismissHint(issue.id)}
                className="shrink-0 min-h-11 text-xs underline"
              >
                Dismiss hint
                <span className="sr-only">: {issue.message}</span>
              </button>
            </div>
            );
          })}
        </div>
      )}
    </>
  );
  const onboardingRunway = splitLayout && showOnboardingCards && (
    <section className="pl-split-runway" data-testid="write-onboarding" aria-label="Activation runway">
      <div className="pl-split-runway-head">
        <div className="pl-split-runway-copy">
          <p className="pl-eyebrow">Activation runway · {completedActivationMilestones}/3</p>
          <p className="pl-split-runway-helper">
            {activationPrimaryAction?.helper || 'The first-run loop is complete. Keep iterating, comparing, and saving stronger prompts.'}
          </p>
        </div>
        <div className="pl-split-runway-actions">
          {activationPrimaryAction && typeof activationPrimaryAction.onClick === 'function' && (
            <button
              type="button"
              onClick={activationPrimaryAction.onClick}
              className={`ui-control inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${accentSolidClass}`}
            >
              <Ic n={activationPrimaryAction.label === 'Open Evaluate' ? 'FlaskConical' : 'Wand2'} size={11} />
              {activationPrimaryAction.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => setOnboardingDismissed(true)}
            className={`ui-control inline-flex items-center rounded-lg px-3 py-1.5 text-xs font-semibold ${m.btn} ${m.textAlt}`}
          >
            Dismiss
          </button>
        </div>
      </div>
      <ol className="pl-split-runway-steps" aria-label="First-run milestones">
        {activationMilestones.map((step) => (
          <li key={step.label} data-complete={step.complete ? 'true' : 'false'} title={step.description}>
            <span aria-hidden="true">{step.complete ? '✓' : '·'}</span> {step.label}
            <span className="sr-only">{step.complete ? ' (done)' : ' (to do)'}</span>
          </li>
        ))}
      </ol>
    </section>
  );
  const promptShortcuts = contextControls && (
    <PromptShortcuts
      m={m} recentPrompts={recentPrompts} quickInject={quickInject}
      loadEntry={loadEntry} copy={copy} bumpUse={bumpUse}
      accentTextClass={accentTextClass} accentHoverTextClass={accentHoverTextClass}
    />
  );
  const sourceSections = (
    <>
      {promptShortcuts}

      {/* Split Pane keeps first-run guidance to one compact strip in the source
          pane, so the action is reachable at every width (the Result pane is a
          separate tab below 60rem) and it adds no scrolling. The stacked
          layout keeps its fuller How Write works card below. */}
      {onboardingRunway}

      {draftFollowUpOrigin && <FollowUpOrigin origin={draftFollowUpOrigin} library={lib.library} onOpenParent={onOpenFollowUpParent} m={m} />}
      {/* ── Input ── */}
      <div className={splitLayout ? 'pl-create-split-input' : undefined}>
        {inputTools}
        {promptField}
      </div>

      {sourceQuality}
    </>
  );
  const generationEstimate = <RunCostEstimate text={raw} />;
  const copyAs = <CopyAsMenu text={raw} title={saveTitle} preparePromptText={preparePromptText} onCopy={writeClipboard || copy} />;
  const actionRow = (
      <div className="pl-write-actions-inner flex flex-col gap-1.5" data-testid="write-action-row">
        <EditorActions
          m={m}
          compact={compact}
          onCaptureContext={onCaptureContext}
          enhMode={enhMode}
          onEnhanceModeChange={setEnhMode}
          onEnhance={enhance}
          onRunCases={runAllCases}
          onSave={quickSave}
          saveLabel={getPrimarySaveLabel(editingId)}
          onClear={clearEditor}
          onCancelEnhance={cancelEnhance}
          loading={loading}
          hasInput={Boolean(raw.trim())}
          runningCases={runningCases}
          batchProgress={batchProgress}
          testCaseCount={currentTestCases.length}
          hasSavablePrompt={hasSavablePrompt}
          enhanceShortcutLabel={`${primaryModKey}+Enter`}
          runCasesLocked={runCasesLocked}
          groupSecondary={splitLayout}
          secondaryOnly={boxed}
          generationInDialog={desktopSplit}
          generationDetails={desktopSplit ? generationEstimate : null}
          extraActions={desktopSplit ? copyAs : null}
          showSave={!splitLayout || !enhanced}
          hasResult={Boolean(enhanced)}
          draftText={raw}
          enhancedText={enhanced}
          onLoadTemplate={onLoadTemplate}
          onSaveTemplate={onSaveTemplate}
        />

        {!desktopSplit && <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {!boxed && <HostedQuotaBadge m={m} colorMode={colorMode} onOpenSettings={openOptions} />}
          {!boxed && generationEstimate}
          {copyAs}
        </div>}

        {/* Status + test cases merged indicator strip */}
        {(loading || batchProgress.active || optimisticSaveVisible || (editingId && currentTestCases.length > 0)) && (
          <div className={`flex items-center justify-between gap-2 ${m.surface} border ${m.border} rounded-lg px-3 py-1.5`}>
            <div className="flex items-center gap-3 min-w-0 text-[11px]">
              {loading && (
                <span className={`flex items-center gap-1.5 ${m.textSub}`}>
                  <span className="w-2.5 h-2.5 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
                  {streaming ? 'Streaming…' : 'Preparing…'}
                </span>
              )}
              {!loading && batchProgress.active && (
                <span className={`flex items-center gap-1.5 ${m.textSub}`}>
                  <span className="w-2.5 h-2.5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                  Batch {Math.min(batchProgress.completed, batchProgress.total)}/{batchProgress.total}
                  {batchProgress.currentLabel ? ` · ${batchProgress.currentLabel}` : ''}
                </span>
              )}
              {!loading && !batchProgress.active && optimisticSaveVisible && (
                <span className={`flex items-center gap-1.5 text-green-400`}>
                  <Ic n="Check" size={10} />
                  Save ready
                </span>
              )}
              {editingId && currentTestCases.length > 0 && (
                <span className={`flex items-center gap-1 ${m.textSub}`}>
                  <Ic n="FlaskConical" size={9} />
                  {currentTestCases.length} test {currentTestCases.length === 1 ? 'case' : 'cases'}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {hasSavablePrompt && !showSave && !loading && !splitLayout && (
                <button
                  type="button"
                  onClick={quickSave}
                  className="text-[10px] font-semibold text-orange-300 hover:text-orange-200 transition-colors"
                >
                  {getPrimarySaveLabel(editingId)}
                </button>
              )}
              {loading && (
                <button
                  type="button"
                  onClick={cancelEnhance}
                  className={`text-[10px] font-semibold transition-colors ${m.textAlt} hover:text-red-400`}
                >
                  Cancel
                </button>
              )}
              {editingId && currentTestCases.length > 0 && !loading && (
                <button onClick={runAllCases} disabled={runningCases}
                  className="flex items-center gap-1 text-[10px] text-blue-400 hover:text-blue-300 disabled:opacity-40 font-semibold transition-colors">
                  {runningCases ? <span className="w-2.5 h-2.5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" /> : <Ic n="FlaskConical" size={9} />}
                  {runCasesLocked ? 'Run All Pro' : (batchProgress.active ? `${Math.min(batchProgress.completed, batchProgress.total)}/${batchProgress.total}` : 'Run All')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
  );
  const runHistory = (
    <div className={`${m.surface} border ${m.border} rounded-lg pl-split-recent`} data-testid="result-run-history">
      <button type="button" onClick={() => setShowEvalHistory(p => !p)}
        className={`w-full flex justify-between items-center px-3 py-2 text-xs font-semibold ${m.textSub} uppercase tracking-wider`}>
        <span>{editingId ? `Run History (${evalRuns.length})` : `Recent Runs (${evalRuns.length})`}</span>
        <Ic n={showEvalHistory ? 'ChevronUp' : 'ChevronDown'} size={10} />
      </button>
      {showEvalHistory && evalRuns.length > 0 && (
        <div className="px-3 pb-3 flex flex-col gap-2 max-h-56 overflow-y-auto">
          {evalRuns.map((run) => (
            <div key={run.id} className={`${m.codeBlock} border ${m.border} rounded-lg p-2.5 text-xs`}>
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className={`font-semibold truncate ${accentTextClass}`}>{run.variantLabel || run.promptTitle}</span>
                <span className={m.textMuted}>{new Date(run.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
              </div>
              <div className={`flex flex-wrap gap-2 mb-1 ${m.textMuted}`}>
                <span className="uppercase">{run.mode}</span>
                <span>{run.provider}</span>
                <span>{run.model}</span>
                <span>{run.latencyMs}ms</span>
                {run.goldenScore != null && (
                  <span className={`font-semibold ${run.goldenScore >= goldenThreshold ? 'text-emerald-400' : 'text-red-400'}`}>
                    golden {Math.round(run.goldenScore * 100)}%
                  </span>
                )}
              </div>
              <p className={`${m.textBody} leading-relaxed whitespace-pre-wrap`}>{(run.output || '').slice(0, 220)}{run.output && run.output.length > 220 ? '…' : ''}</p>
              {run.output && (
                <div className="mt-1 flex flex-wrap gap-3">
                  <button onClick={() => copy(run.output, 'Run output copied')}
                    className={`flex items-center gap-1 text-xs px-2 py-1 rounded-md font-semibold transition-colors ${copyBtn}`}>
                    <Ic n="Copy" size={10} />Copy output
                  </button>
                  {editingId && (
                    <button
                      onClick={() => lib.pinGoldenResponse(editingId, {
                        text: run.output,
                        runId: run.id,
                        provider: run.provider,
                        model: run.model,
                      })}
                      className="flex items-center gap-1 text-emerald-400 hover:text-emerald-300 transition-colors font-semibold"
                    >
                      <Ic n="Save" size={10} />Pin as Golden
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {showEvalHistory && evalRuns.length === 0 && (
        <div className={`ui-empty-state px-3 pb-3 text-xs ${m.textMuted}`}>No saved runs yet.</div>
      )}
    </div>
  );
  useShownError(error?.userMessage);
  const resultSections = (
    <>
      {/* Error (moved into scroll area so it doesn't eat fixed space) */}
      {error && (
        <div role="alert" aria-live="assertive" className={`rounded-xl border p-3 ${colorMode === 'dark' ? 'border-red-500/35 bg-red-950/24' : 'border-red-300 bg-red-50'}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className={`text-[11px] font-semibold uppercase tracking-wider ${colorMode === 'dark' ? 'text-red-300' : 'text-red-700'}`}>Recovery</p>
              <p className={`mt-1 text-sm font-semibold ${colorMode === 'dark' ? 'text-red-100' : 'text-red-800'}`}>{error.userMessage}</p>
            </div>
            <Ic n="AlertTriangle" size={14} className={`${colorMode === 'dark' ? 'text-red-300' : 'text-red-600'} shrink-0 mt-0.5`} />
          </div>
          {error.suggestions?.length > 0 && (
            <div className="mt-2">
              <p className={`text-[10px] font-semibold uppercase tracking-wider ${colorMode === 'dark' ? 'text-red-200/80' : 'text-red-700/80'}`}>Next steps</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {error.suggestions.map((suggestion, index) => (
                  <span key={index} className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] ${colorMode === 'dark' ? 'border-red-400/20 bg-red-500/10 text-red-100' : 'border-red-200 bg-white text-red-700'}`}>
                    {suggestion}
                  </span>
                ))}
              </div>
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {error.actions?.includes('continue') && (
              <button
                type="button"
                onClick={() => enhance(undefined, { continue: true })}
                className={`ui-control inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${accentSolidClass}`}
              >
                <Ic n="RefreshCw" size={11} />
                Continue
              </button>
            )}
            {error.actions?.includes('retry_larger') && (
              <button
                type="button"
                onClick={() => enhance(undefined, { retryLarger: true })}
                className={`ui-control inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${m.btn} ${m.textAlt}`}
              >
                <Ic n="RefreshCw" size={11} />
                Retry with a larger limit
              </button>
            )}
            {error.actions?.includes('retry') && (
              <button
                type="button"
                onClick={() => enhance()}
                className={`ui-control inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${accentSolidClass}`}
              >
                <Ic n="RefreshCw" size={11} />
                Try Again
              </button>
            )}
            {error.actions?.includes('open_provider_settings') && (
              <button
                type="button"
                onClick={openOptions}
                className={`ui-control inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${m.btn} ${m.textAlt}`}
              >
                <Ic n="Settings" size={11} />
                Provider Settings
              </button>
            )}
          </div>
        </div>
      )}

      {splitLayout && showWorkbenchEmptyState && (
        <section className="pl-split-result-empty" data-testid="split-result-empty" aria-labelledby="split-result-empty-title">
          <div className="pl-split-result-empty-copy">
            <p className="pl-eyebrow">Result</p>
            <h2 id="split-result-empty-title">Enhanced results land here</h2>
            <p>
              Expanded, Refined, and Rebuilt show up in this pane after you click Refine Prompt or press {primaryModKey}+Enter.
            </p>
          </div>
          <ul className="pl-split-result-modes" aria-label="Result types">
            <li><strong>Expanded</strong><span>Fuller instructions and relevant detail</span></li>
            <li><strong>Refined</strong><span>Clearer wording, same approach</span></li>
            <li><strong>Rebuilt</strong><span>Different structure, same goal</span></li>
          </ul>
          {evalRuns.length > 0 && runHistory}
        </section>
      )}

      {showOnboardingCards && !splitLayout && (
        <div className={`${m.surface} border ${m.border} rounded-xl p-4`} data-testid="write-onboarding">
          <div className={`flex items-start justify-between gap-3 ${compact ? 'flex-col' : ''}`}>
            <div className="min-w-0">
              <p className={`text-[11px] font-semibold uppercase tracking-[0.24em] ${accentTextClass}`}>How Write works</p>
              <h2 className={`mt-2 text-lg font-semibold ${m.text}`}>
                {hasDraftInput ? 'Draft in the editor. Refine when ready.' : 'Start with a draft or load a starter.'}
              </h2>
              <p className={`mt-1 text-sm ${m.textMuted}`}>
                {hasDraftInput
                  ? 'Run one pass to tighten the draft, then save the keepers to Library and evaluate them side by side.'
                  : 'Use a Quick starter above or paste your own draft. Prompt Lab keeps the write-refine-save loop in one place.'}
              </p>
            </div>
            <span className="flex items-center gap-2">
              <span className={`inline-flex items-center rounded-full border border-amber-400/30 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide ${accentBadgeClass}`}>
                {primaryModKey}+Enter to refine
              </span>
              <button
                type="button"
                onClick={() => setOnboardingDismissed(true)}
                className={`ui-control inline-flex items-center rounded-lg px-3 py-1.5 text-xs font-semibold ${m.btn} ${m.textAlt}`}
              >
                Dismiss
              </button>
            </span>
          </div>
          <div className={`mt-4 grid gap-2 ${compact ? 'grid-cols-1' : 'grid-cols-3'}`}>
            <div className={`${m.codeBlock} border ${m.border} rounded-lg px-3 py-2`}>
              <p className={`text-[10px] font-semibold uppercase tracking-wider ${accentTextClass}`}>Start</p>
              <p className={`mt-1 text-sm ${m.text}`}>Load a Quick starter or paste a draft.</p>
            </div>
            <div className={`${m.codeBlock} border ${m.border} rounded-lg px-3 py-2`}>
              <p className={`text-[10px] font-semibold uppercase tracking-wider ${accentTextClass}`}>Refine</p>
              <p className={`mt-1 text-sm ${m.text}`}>Generate a fuller, clearer version with the settings that fit the task.</p>
            </div>
            <div className={`${m.codeBlock} border ${m.border} rounded-lg px-3 py-2`}>
              <p className={`text-[10px] font-semibold uppercase tracking-wider ${accentTextClass}`}>Keep</p>
              <p className={`mt-1 text-sm ${m.text}`}>Save strong versions to Library and run cases when you need proof.</p>
            </div>
          </div>
          <div className={`mt-4 rounded-xl border ${accentFieldClass} ${m.codeBlock} p-3`}>
            <div className={`flex items-start justify-between gap-3 ${compact ? 'flex-col' : ''}`}>
              <div className="min-w-0">
                <p className={`text-[11px] font-semibold uppercase tracking-[0.24em] ${accentTextClass}`}>Activation runway</p>
                <h3 className={`mt-2 text-base font-semibold ${m.text}`}>{completedActivationMilestones}/3 milestones</h3>
                <p className={`mt-1 text-sm ${m.textMuted}`}>
                  {activationPrimaryAction?.helper || 'The first-run loop is complete. Keep iterating, comparing, and saving stronger prompts.'}
                </p>
              </div>
              {activationPrimaryAction && typeof activationPrimaryAction.onClick === 'function' && (
                <button
                  type="button"
                  onClick={activationPrimaryAction.onClick}
                  className={`ui-control inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${accentSolidClass}`}
                >
                  <Ic n={activationPrimaryAction.label === 'Open Evaluate' ? 'FlaskConical' : 'Wand2'} size={11} />
                  {activationPrimaryAction.label}
                </button>
              )}
            </div>
            <div className={`mt-3 grid gap-2 ${compact ? 'grid-cols-1' : 'grid-cols-3'}`}>
              {activationMilestones.map((step) => (
                <div key={step.label} className={`rounded-lg border px-3 py-2 ${step.complete ? 'border-orange-400/35 bg-orange-500/10' : `${m.border} ${m.surface}`}`}>
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${step.complete ? 'bg-orange-500/90 text-white' : `${m.btn} ${m.textMuted}`}`}>
                      {step.complete ? '✓' : '·'}
                    </span>
                    <p className={`text-xs font-semibold uppercase tracking-wider ${step.complete ? accentTextClass : m.textSub}`}>{step.label}</p>
                  </div>
                  <p className={`mt-1 text-xs leading-relaxed ${m.textMuted}`}>{step.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Enhanced results */}
      {!loading && error && streamPreview && <div className={`${m.surface} border ${m.border} rounded-xl p-3`}>
        <p className={`text-xs font-semibold ${m.text}`}>{incompleteResponseHeading(error)}</p>
        <pre className={`${m.codeBlock} mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-lg p-3 text-xs`}>{streamPreview}</pre>
      </div>}
      {(loading || hasResultEditor) && <>
        {loading && !hasResultEditor && (
          <div className={`${m.surface} border ${m.border} rounded-xl p-3`}>
            <div className={`flex justify-between items-start gap-3 mb-3 ${compact ? 'flex-col' : ''}`}>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-xs uppercase tracking-widest font-semibold ${accentTextClass}`}>Results</span>
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${accentBadgeClass}`}>
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-200 animate-pulse" />
                    {streaming ? 'Streaming' : 'Preparing'}
                  </span>
                </div>
                <p className={`mt-1 text-xs ${m.textMuted}`}>Output stays live while the request is in flight.</p>
              </div>
            </div>
            <div className="pl-skeleton-stack">
              <div className="pl-skeleton-line w-4/5" />
              <div className="pl-skeleton-line w-full" />
              <div className="pl-skeleton-line w-11/12" />
            </div>
            {streamPreview && (
              <div className={`${m.codeBlock} border ${m.border} rounded-lg p-3 text-xs leading-relaxed whitespace-pre-wrap mt-3 max-h-56 overflow-y-auto`}>
                {streamPreview}
              </div>
            )}
          </div>
        )}
        {hasResultEditor && <>
          <PostEnhanceResults
            key={resultContextRevision}
            m={m}
            compact={compact}
            raw={raw}
            enhanced={enhanced}
            setEnhanced={setEnhanced}
            variants={variants}
            resultMeta={resultMeta}
            setResultMeta={setResultMeta}
            copy={copy}
            enhance={enhance}
            dismiss={dismissResult}
            editingId={editingId}
            lib={lib}
            evalRuns={editingId
              ? evalRuns
              : evalRuns.filter((run) => run.id === resultMeta?.runId)}
            showInlineSaveBar={showInlineSaveBar}
            saveTitle={saveTitle}
            setSaveTitle={setSaveTitle}
            suggestedSaveTitle={suggestedSaveTitle}
            canSavePanel={canSavePanel}
            quickSave={quickSave}
            quickSaveAsNew={quickSaveAsNew}
            lastSaveReceipt={lastSaveReceipt}
            openSavePanel={openSavePanel}
            currentEntry={currentEntry}
            onCandidateSelection={onCandidateSelection}
            splitWorkspace={splitLayout}
            collapseVerdict={desktopSplit}
            saveBarTarget={splitLayout ? saveBarTarget : null}
            explicitSaveLabels={contextControls}
          />
          {/* Follow-up suggestions */}
          {Boolean((enhanced || '').trim()) && !loading && typeof fetchFollowUps === 'function' && (
            <div data-testid="follow-up-panel" className={`${m.surface} border ${m.border} rounded-lg p-3`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`text-xs font-semibold ${m.textSub} uppercase tracking-wider`}>Follow-up Prompts</span>
                <button
                  type="button"
                  data-testid="suggest-follow-ups"
                  onClick={fetchFollowUps}
                  aria-busy={followUpsLoading}
                  aria-disabled={followUpsLoading || undefined}
                  className={`ui-control rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${m.btn} ${m.textAlt} ${followUpsLoading ? 'opacity-40' : ''}`}
                >
                  {followUpsLoading ? 'Suggesting…' : followUps.length > 0 ? 'Refresh' : 'Suggest Follow-ups'}
                </button>
              </div>
              {setFollowUpSourceRunId && <label className={`mt-2 block text-xs ${m.textSub}`}>
                Follow-up source
                <select aria-label="Follow-up source" value={followUpSourceRunId} onChange={event => setFollowUpSourceRunId(event.target.value)}
                  className={`mt-1 min-h-11 w-full rounded-lg border px-2 ${m.input} ${m.text}`}>
                  <option value="">Current enhanced prompt</option>
                  {followUpRuns.map(run => <option key={run.id} value={run.id}>Run output: {run.promptTitle || run.variantLabel || 'Untitled'} · {run.model || 'Unknown model'} · {new Date(run.createdAt).toLocaleString()}</option>)}
                </select>
              </label>}
              <p className={`mt-2 text-xs ${m.textSub}`}>{describeFollowUpSource({ sourceKind: followUpSource?.kind || 'enhanced-prompt' })}. Prompt-based suggestions do not have a task answer unless you select a saved run output.</p>
              {followUpsLoading && cancelFollowUps && <button type="button" onClick={cancelFollowUps} className={`mt-1 min-h-11 px-2 rounded ${m.btn} ${m.textBody}`}>Cancel suggestions</button>}
              {followUpsError && (
                <p className="mt-2 text-xs text-red-400">{followUpsError}</p>
              )}
              <p className={`mt-1 text-xs ${m.textSub}`}>Add to Compose creates a block. Prompt Chains is the separate pipeline runner.</p>
              {followUps.length > 0 && (
                <div className="mt-2 flex flex-col gap-2">
                  {followUps.map((suggestion, index) => (
                    <div key={suggestion.id || `${suggestion.title}-${index}`} className={`${m.codeBlock} border ${m.border} rounded-lg p-2.5`}>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <span className={`text-xs font-bold ${accentTextClass} truncate`}>{suggestion.title}</span>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => onUseFollowUp?.(suggestion)}
                            className={`min-h-11 px-2 text-xs ${m.textAlt} ${accentHoverTextClass} transition-colors`}
                          >
                            Use in Write
                          </button>
                          <button
                            type="button"
                            onClick={() => onChainFollowUp?.(suggestion)}
                            className={`min-h-11 px-2 text-xs ${m.textAlt} ${accentHoverTextClass} transition-colors`}
                          >
                            Add to Compose
                          </button>
                          <button
                            type="button"
                            onClick={() => copy(suggestion.prompt)}
                            aria-label={`Copy follow-up: ${suggestion.title}`}
                            className={`${m.textAlt} hover:text-white transition-colors`}
                          >
                            <Ic n="Copy" size={10} />
                          </button>
                        </div>
                      </div>
                      <p className={`text-xs ${m.textAlt} leading-relaxed whitespace-pre-wrap`}>{suggestion.prompt}</p>
                      {onSaveFollowUp && <button type="button" onClick={() => onSaveFollowUp(suggestion)} disabled={Boolean(savedFollowUps[suggestion.id])}
                        className={`mt-2 min-h-11 rounded-lg px-3 text-xs font-semibold ${m.btn} ${m.textBody} disabled:opacity-50`}>{savedFollowUps[suggestion.id] ? 'Saved to Library' : 'Save to Library'}</button>}
                      <FollowUpOrigin key={suggestion.id} origin={suggestion.origin} library={lib.library} onOpenParent={onOpenFollowUpParent} m={m} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {runHistory}

          {/* Golden benchmark (collapsible) */}
          {editingId && goldenResponse && (
            <GoldenBenchmark
              m={m}
              editingId={editingId}
              goldenResponse={goldenResponse}
              goldenSimilarity={goldenSimilarity}
              goldenThreshold={goldenThreshold}
              goldenVerdict={goldenVerdict}
              comparisonText={comparisonText}
              comparisonSourceLabel={comparisonSourceLabel}
              lib={lib}
              raw={raw}
            />
          )}
        </>}
      </>}
    </>
  );

  const boxProps = {
    field: promptField, loading, hasResult: Boolean(enhanced), hasInput: hasDraftInput,
    onRefine: enhance, shortcutLabel: `${primaryModKey}+Enter`,
    settings: {
      mode: enhMode, onModeChange: setEnhMode, onTransform: modeId => enhance(undefined, { modeId }),
      draftText: raw, enhancedText: enhanced, onLoadTemplate, onSaveTemplate,
    },
    settingsFooter: (
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <HostedQuotaBadge m={m} colorMode={colorMode} onOpenSettings={openOptions} />
        {generationEstimate}
      </div>
    ),
  };
  if (firstScreen) {
    return (
      <div className={shellClass}>
        <WriteFirstScreen
          m={m} colorMode={colorMode} titleId="first-screen-title"
          tools={(writeToolsOpen || mdPreview) && <>{inputTools}{copyAs}</>} quality={sourceQuality}
          origin={draftFollowUpOrigin && <FollowUpOrigin origin={draftFollowUpOrigin} library={lib.library} onOpenParent={onOpenFollowUpParent} m={m} />}
          onboarding={onboardingRunway}
          {...boxProps}
          starters={quickInject} onUseStarter={onUseStarter}
        />
      </div>
    );
  }

  if (splitLayout) {
    return (
      <div className={shellClass}>
        <div className={`pl-create-split pl-create-graphite ${scrollWithWorkspace ? 'is-flow' : ''}`} data-active-pane={activePane} data-create-theme={colorMode}>
          <div className="pl-create-split-switch" role="group" aria-label="Workspace pane">
            <button type="button" aria-pressed={activePane === 'source'} aria-controls="create-source-pane" onClick={() => setActivePane('source')}>Source</button>
            <button type="button" aria-pressed={activePane === 'result'} aria-controls="create-result-pane" onClick={() => setActivePane('result')}>
              Result
              {loading && <span className="pl-create-split-dot motion-safe:animate-pulse" aria-hidden="true" />}
            </button>
            {desktopSplit && activePane === 'result' && hasResultEditor && (
              <button type="button" className="pl-result-refine-action" onClick={enhance}
                disabled={loading || !hasDraftInput}>Refine again</button>
            )}
          </div>
          <div className="pl-create-split-grid">
            <section id="create-source-pane" data-pane="source" aria-label="Source prompt" className="pl-create-split-pane">
              <div className="pl-create-split-source">
                {boxed ? (
                  <>
                    {onboardingRunway}
                    {draftFollowUpOrigin && <FollowUpOrigin origin={draftFollowUpOrigin} library={lib.library} onOpenParent={onOpenFollowUpParent} m={m} />}
                    <WriteBox m={m} {...boxProps} tools={inputTools} settingsOpen={boxSettingsOpen} onSettingsOpenChange={setBoxSettingsOpen} />
                    {sourceQuality}
                    {actionRow}
                    {promptShortcuts}
                  </>
                ) : <>{sourceSections}{actionRow}</>}
              </div>
            </section>
            <section id="create-result-pane" data-pane="result" aria-label="Enhanced result" className="pl-create-split-pane">
              <div className="pl-create-result-frame">
              <div ref={setSaveBarTarget} className="pl-result-save-slot" />
              {/* Narrow widths jump here when a refine starts, which hides the
                  source pane's Cancel; CSS hides this bar again once both panes show. */}
              {loading && (
                <div className="pl-create-split-run-bar" data-testid="result-pane-run-bar">
                  <span role="status" className="flex items-center gap-1.5 text-xs font-semibold">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-300 motion-safe:animate-pulse" aria-hidden="true" />
                    {streaming ? 'Streaming…' : 'Preparing…'}
                  </span>
                  <button
                    type="button"
                    onClick={cancelEnhance}
                    className="ui-control inline-flex items-center justify-center gap-1 px-3 bg-slate-700 hover:bg-slate-600 text-white rounded-lg py-2 text-xs font-semibold transition-colors"
                  >
                    <Ic n="Square" size={10} />
                    Cancel
                  </button>
                </div>
              )}
              <div id="create-result-review" className="pl-create-result-review space-y-3" role="region" aria-label="Result review content" tabIndex={!scrollWithWorkspace || desktopSplit ? 0 : undefined}>
                {resultSections}
              </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    );
  }

  if (pinActions) {
    return (
      <div className={`${shellClass} pl-write-column is-pinned-actions`}>
        <div className="pl-write-frame">
          <div className="pl-write-scroll">
            {sourceSections}
            <div className="space-y-3" role="region" aria-label="Enhancement results">
              {resultSections}
            </div>
          </div>
          <div className="pl-write-actions">{actionRow}</div>
        </div>
      </div>
    );
  }

  return (
    <div className={`${shellClass} pl-write-column`}>
      <div className={contentClass}>
        <div className={scrollWithWorkspace ? undefined : 'min-h-0 shrink overflow-y-auto'}>
          {sourceSections}
          {actionRow}
        </div>

        {/* ── Scrollable results container ── */}
        <div className={resultsClass} role="region" aria-label="Enhancement results" tabIndex={scrollWithWorkspace ? undefined : 0}>
          {resultSections}
        </div>
      </div>
    </div>
  );
}

/** Golden benchmark comparison – extracted to keep the main component focused. */
function GoldenBenchmark({ m, editingId, goldenResponse, goldenSimilarity, goldenThreshold, goldenVerdict, comparisonText, comparisonSourceLabel, lib, raw }) {
  const [show, setShow] = useState(true);
  return (
    <div className={`${m.surface} border ${m.border} rounded-lg`}>
      <button
        type="button"
        onClick={() => setShow(p => !p)}
        className={`w-full flex justify-between items-center px-3 py-2 text-xs font-semibold ${m.textSub} uppercase tracking-wider`}
      >
        <span>Golden Benchmark</span>
        <Ic n={show ? 'ChevronUp' : 'ChevronDown'} size={10} />
      </button>
      {show && (
        <div className="px-3 pb-3 flex flex-col gap-3">
          <div className={`${m.codeBlock} border ${m.border} rounded-lg p-3`}>
            <div className="flex items-start justify-between gap-3 mb-2">
              <div>
                <p className="text-xs font-semibold text-emerald-400 uppercase tracking-wider">Pinned Golden</p>
                <p className={`text-xs ${m.textMuted} mt-1`}>
                  {goldenResponse.provider || 'Unknown provider'}
                  {goldenResponse.model ? ` · ${goldenResponse.model}` : ''}
                  {goldenResponse.pinnedAt ? ` · ${new Date(goldenResponse.pinnedAt).toLocaleString()}` : ''}
                </p>
              </div>
              <button
                onClick={() => lib.clearGoldenResponse(editingId)}
                className="flex items-center gap-1 text-xs text-red-400 hover:text-red-300 transition-colors font-semibold"
              >
                <Ic n="Trash2" size={10} />Clear Golden
              </button>
            </div>
            <div className="flex items-center justify-between gap-3 mb-1">
              <span className={`text-xs ${m.textSub}`}>Similarity vs {comparisonSourceLabel.toLowerCase()}</span>
              <span className={`text-xs font-semibold ${goldenVerdict === 'fail' ? 'text-red-400' : 'text-emerald-400'}`}>
                {Math.round(goldenSimilarity * 100)}%
                {goldenVerdict && <span className="ml-1">({goldenVerdict})</span>}
              </span>
            </div>
            <div className={`relative w-full h-2 rounded-full overflow-hidden ${m.input} border ${m.border}`}>
              <div className={`h-full transition-all ${goldenVerdict === 'fail' ? 'bg-red-500' : 'bg-emerald-500'}`} style={{ width: `${Math.max(0, Math.min(100, goldenSimilarity * 100))}%` }} />
              <div className="absolute top-0 bottom-0 w-px bg-white/50" style={{ left: `${goldenThreshold * 100}%` }} title={`Threshold: ${Math.round(goldenThreshold * 100)}%`} />
            </div>
            <div className="flex items-center justify-between gap-2 mt-2">
              <label htmlFor="golden-pass-threshold" className={`text-xs ${m.textMuted}`}>Pass threshold</label>
              <div className="flex items-center gap-2">
                <input
                  id="golden-pass-threshold"
                  type="range" min="0" max="100" step="5"
                  value={Math.round(goldenThreshold * 100)}
                  onChange={(e) => lib.setGoldenThreshold(editingId, Number(e.target.value) / 100)}
                  className="w-20 h-1 accent-emerald-500"
                />
                <span className={`text-xs font-mono ${m.textSub} w-8 text-right`}>{Math.round(goldenThreshold * 100)}%</span>
              </div>
            </div>
          </div>
          {comparisonText ? (
            <div>
              <p className={`text-xs ${m.textSub} font-semibold mb-1 uppercase tracking-wider`}>
                Word Diff: Golden vs {comparisonSourceLabel}
              </p>
              <div className={`${m.codeBlock} border ${m.border} rounded-lg p-3 text-sm leading-loose`}>
                {wordDiff(goldenResponse.text, comparisonText).map((d, i) => {
                  const className = `${d.t === 'add' ? m.diffAdd : d.t === 'del' ? m.diffDel : m.diffEq} px-0.5 rounded mr-0.5`;
                  if (d.t === 'add') return <ins key={i} className={className}>{d.v}</ins>;
                  if (d.t === 'del') return <del key={i} className={className}>{d.v}</del>;
                  return <span key={i} className={className}>{d.v}</span>;
                })}
              </div>
            </div>
          ) : (
            <p className={`text-xs ${m.textMuted}`}>No enhanced output or eval run output is available to compare yet.</p>
          )}
        </div>
      )}
    </div>
  );
}
