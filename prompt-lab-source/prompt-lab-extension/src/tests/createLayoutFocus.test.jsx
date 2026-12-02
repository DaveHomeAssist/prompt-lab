import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import CreateEditorPane from '../CreateEditorPane.jsx';

vi.mock('../icons.jsx', () => ({ default: () => null }));
vi.mock('../MarkdownPreview.jsx', () => ({ default: ({ text }) => <div>{text}</div> }));

function pane(overrides = {}) {
  const noop = vi.fn();
  return (
    <CreateEditorPane
      m={{ surface: '', border: '', borderHov: '', text: '', textAlt: '', textBody: '', textSub: '', textMuted: '', btn: '', input: '', codeBlock: '', scoreGood: '', scoreBad: '', notesBg: '', notesText: '', diffAdd: '', diffDel: '', diffEq: '' }}
      compact={false}
      pageScroll={false}
      colorMode="dark"
      quickInject={[]}
      recentPrompts={[]}
      loadEntry={noop}
      copy={noop}
      bumpUse={noop}
      showCreateContext
      currentEntry={null}
      suggestedSaveTitle="Untitled prompt"
      canSavePanel={false}
      openSavePanel={noop}
      openSection={noop}
      raw="Draft prompt body"
      setRaw={noop}
      updateCursor={noop}
      mdPreview={false}
      setMdPreview={noop}
      wc={3}
      score={null}
      inp=""
      lintIssues={[]}
      lintOpen={false}
      setLintOpen={noop}
      handleLintFix={noop}
      enhMode="balanced"
      setEnhMode={noop}
      enhance={noop}
      runAllCases={noop}
      clearEditor={noop}
      cancelEnhance={noop}
      loading={false}
      runningCases={false}
      batchProgress={{ active: false, completed: 0, total: 0 }}
      currentTestCases={[]}
      hasSavablePrompt={false}
      primaryModKey="Ctrl"
      streaming={false}
      optimisticSaveVisible={false}
      showSave={false}
      error={null}
      openOptions={noop}
      enhanced="Refined prompt output"
      setEnhanced={noop}
      enhMdPreview={false}
      setEnhMdPreview={noop}
      resultTab="improved"
      setResultTab={noop}
      resultTabs={[{ id: 'improved', label: 'Improved' }]}
      activeResultTab="improved"
      copyBtn=""
      showInlineSaveBar={false}
      saveTitle=""
      setSaveTitle={noop}
      quickSave={noop}
      editingId={null}
      goldenResponse={null}
      goldenSimilarity={0}
      goldenThreshold={0.8}
      goldenVerdict=""
      comparisonText=""
      comparisonSourceLabel=""
      lib={{}}
      variants={[]}
      showNotes={false}
      notes=""
      evalRuns={[]}
      libraryCount={1}
      evalRunCount={0}
      onLoadQuickStartPrompt={noop}
      onOpenEvaluate={noop}
      showEvalHistory={false}
      setShowEvalHistory={noop}
      streamPreview=""
      runCasesLocked={false}
      splitLayout
      {...overrides}
    />
  );
}

describe('split-pane draft focus', () => {
  it('returns to the source pane when a follow-up draft asks for focus', async () => {
    const onFocusHandled = vi.fn();
    const view = render(pane({ loading: true, enhanced: '', focusPending: false }));
    await waitFor(() => expect(document.querySelector('.pl-create-split')).toHaveAttribute('data-active-pane', 'result'));

    view.rerender(pane({ loading: false, enhanced: 'Refined prompt output', focusPending: false }));
    expect(document.querySelector('.pl-create-split')).toHaveAttribute('data-active-pane', 'result');

    view.rerender(pane({
      loading: false,
      enhanced: 'Refined prompt output',
      focusPending: true,
      onFocusHandled,
    }));
    await waitFor(() => {
      expect(document.querySelector('.pl-create-split')).toHaveAttribute('data-active-pane', 'source');
      expect(document.activeElement).toBe(screen.getByTestId('prompt-input'));
    });
    expect(onFocusHandled).toHaveBeenCalled();
  });
});
