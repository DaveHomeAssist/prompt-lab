import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import EditorActions from '../EditorActions.jsx';
import { GENERATION_STORAGE_KEY } from '../lib/generationOptions.js';
vi.mock('../icons.jsx', () => ({ default: () => null }));

const baseProps = {
  m: { input: 'bg-slate-900', text: 'text-slate-100', dangerGhost: 'border border-red-500/30 text-red-300' },
  enhMode: 'expanded', onEnhanceModeChange: vi.fn(), onEnhance: vi.fn(), onRunCases: vi.fn(),
  onSave: vi.fn(), onClear: vi.fn(), loading: false, hasInput: true, runningCases: false,
  batchProgress: { active: false, completed: 0, total: 0 }, testCaseCount: 3, hasSavablePrompt: true,
  onCancelEnhance: vi.fn(), enhanceShortcutLabel: 'Cmd+Enter',
};
function Harness() {
  const [mode, setMode] = useState('expanded');
  return <EditorActions {...baseProps} enhMode={mode} onEnhanceModeChange={setMode} />;
}

describe('EditorActions', () => {
  beforeEach(() => { localStorage.removeItem(GENERATION_STORAGE_KEY); vi.clearAllMocks(); });
  it('demotes the destructive action to Reset Draft', () => {
    render(<EditorActions {...baseProps} />);
    expect(screen.getByRole('button', { name: /reset draft/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /refine prompt cmd\+enter/i })).toBeInTheDocument();
  });
  it('shows cancel while enhance is in flight and disables generation choices', () => {
    render(<EditorActions {...baseProps} loading />);
    expect(screen.getByRole('button', { name: /cancel/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Image' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Code' })).toBeDisabled();
    expect(screen.getByLabelText('Intended destination')).toBeDisabled();
    expect(screen.getByLabelText('API model')).toBeDisabled();
  });
  it('says that Run Cases checks the saved prompt answers', () => {
    render(<EditorActions {...baseProps} />);
    expect(screen.getByTitle(/case input/).title).toBe('Runs the saved prompt on each case input and checks the answer.');
  });

  it('uses independent clean labels and shared ember/gold action styling', () => {
    render(<EditorActions {...baseProps} />);
    expect(screen.getByRole('radio', { name: 'General' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Image' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('radio', { name: 'Code' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('radiogroup', { name: 'API provider' })).toBeInTheDocument();
    expect(screen.getByLabelText('Intended destination')).toHaveValue('general');
    expect(screen.getByRole('radio', { name: 'Expanded' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Refined' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Rebuilt' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Claude' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'ChatGPT' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: '⚖️ Balanced' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /refine prompt cmd\+enter/i })).toHaveClass('pl-primary-button');
    expect(screen.getByRole('button', { name: /run cases/i })).toHaveClass('border', 'border-amber-400/35', 'bg-amber-500/15', 'text-amber-100');
  });
  it('keeps the locked Pro action inside the warm shared accent system', () => {
    render(<EditorActions {...baseProps} runCasesLocked />);
    expect(screen.getByRole('button', { name: /run cases pro/i })).toHaveClass('border', 'border-orange-400/35', 'bg-orange-500/12', 'text-orange-100');
    const badge = screen.getByTestId('pro-badge');
    expect(badge).toHaveClass('bg-orange-500/20', 'text-orange-50');
    expect(badge).toHaveTextContent('Pro');
    expect(screen.getByRole('button', { name: 'Run Cases Pro feature' })).toContainElement(badge);
  });
  it('shows no Pro badge when batch runs are available', () => {
    render(<EditorActions {...baseProps} />);
    expect(screen.getByRole('button', { name: 'Run Cases' })).toBeInTheDocument();
    expect(screen.queryByTestId('pro-badge')).not.toBeInTheDocument();
  });
  it('persists independent task, target, strategy and budget choices', () => {
    const mounted = render(<Harness />);
    fireEvent.click(screen.getByRole('radio', { name: 'Code' }));
    fireEvent.change(screen.getByLabelText('Intended destination'), { target: { value: 'claude' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Rebuilt' }));
    fireEvent.click(screen.getByText(/Generation options/));
    fireEvent.change(screen.getByLabelText('Generation output budget'), { target: { value: '8192' } });
    expect(JSON.parse(localStorage.getItem(GENERATION_STORAGE_KEY))).toMatchObject({
      task: 'code', target: 'claude', strategy: 'rebuilt', budget: 8192, alternatives: true,
    });
    mounted.unmount();
    render(<EditorActions {...baseProps} enhMode="rebuilt" />);
    expect(screen.getByRole('radio', { name: 'Code' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Image' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByLabelText('Intended destination')).toHaveValue('claude');
    expect(screen.getByRole('radio', { name: 'Rebuilt' })).toHaveAttribute('aria-checked', 'true');
  });
  it('keeps Image as a first-class task and can turn the three default results off', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('radio', { name: 'Image' }));
    expect(screen.getByRole('radio', { name: 'Image' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('default-results')).toHaveTextContent('Expanded');
    expect(screen.getByTestId('default-results')).toHaveTextContent('Refined');
    expect(screen.getByTestId('default-results')).toHaveTextContent('Rebuilt');
    fireEvent.click(screen.getByText(/Generation options/));
    fireEvent.click(screen.getByRole('checkbox', { name: /Generate alternatives/ }));
    expect(JSON.parse(localStorage.getItem(GENERATION_STORAGE_KEY))).toMatchObject({ task: 'image', alternatives: false });
    expect(screen.getByRole('radio', { name: 'Expanded' })).toBeInTheDocument();
  });
  it('keeps explicit shortening without exposing the removed JSON or Tighter choices', () => {
    render(<EditorActions {...baseProps} />);
    fireEvent.click(screen.getByText(/Generation options/));
    fireEvent.click(screen.getByRole('button', { name: 'Shorten source' }));
    expect(baseProps.onEnhance).toHaveBeenLastCalledWith(undefined, { modeId: 'shorten' });
    expect(screen.queryByRole('button', { name: /JSON/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Tighter' })).not.toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Preferred primary candidate' }).textContent).toBe('ExpandedRefinedRebuilt');
  });
  it('groups secondary actions under More and hides Save when the result owns it', () => {
    const onClear = vi.fn();
    const onNewPrompt = vi.fn();
    render(<EditorActions {...baseProps} onClear={onClear} onNewPrompt={onNewPrompt} groupSecondary showSave={false} hasResult />);
    const more = screen.getByTestId('editor-more-actions');
    expect(screen.queryByRole('button', { name: 'Save as new prompt' })).toBeNull();
    expect(screen.getByTestId('refine-action')).toHaveTextContent('Refine again Cmd+Enter');
    expect(more).toContainElement(screen.getByRole('button', { name: 'Run Cases' }));
    expect(screen.queryByRole('button', { name: /New prompt/ })).not.toBeInTheDocument();
    more.open = true;
    fireEvent.click(screen.getByRole('button', { name: /Reset Draft/ }));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(more.open).toBe(false);
  });

  it('closes the More menu on Escape', () => {
    render(<EditorActions {...baseProps} groupSecondary />);
    const more = screen.getByTestId('editor-more-actions');
    more.open = true;
    fireEvent.keyDown(screen.getByRole('button', { name: 'Run Cases' }), { key: 'Escape' });
    expect(more.open).toBe(false);
  });

  it('keeps every action inline in the stacked layout', () => {
    render(<EditorActions {...baseProps} />);
    expect(screen.queryByTestId('editor-more-actions')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save as new prompt' })).toBeInTheDocument();
    expect(screen.getByTestId('refine-action')).toHaveTextContent('Refine Prompt Cmd+Enter');
  });
});
