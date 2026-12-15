import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useLibraryAutosave, { LIBRARY_AUTOSAVE_DELAY_MS } from '../hooks/useLibraryAutosave.js';

const initial = {
  ready: true, paused: false, context: 0, promptId: null, versionId: null,
  signature: 'draft', completedRunId: null,
};
const tick = () => act(async () => vi.advanceTimersByTimeAsync(LIBRARY_AUTOSAVE_DELAY_MS));

describe('Library autosave', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps fresh typing as a draft and saves a newly completed run once', async () => {
    const save = vi.fn().mockResolvedValue({ id: 'prompt', versionId: 'v1' });
    const { rerender } = renderHook(useLibraryAutosave, { initialProps: { ...initial, save } });
    await tick();
    rerender({ ...initial, save, signature: 'typed text' });
    await tick();
    expect(save).not.toHaveBeenCalled();
    rerender({ ...initial, save, signature: 'completed text', completedRunId: 'run' });
    await tick();
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('coalesces edits, keeps one prompt identity, and skips an unchanged loaded prompt', async () => {
    const entry = { ...initial, promptId: 'prompt', versionId: 'v1' };
    const save = vi.fn().mockResolvedValue({ id: entry.promptId, versionId: 'v2' });
    const { rerender } = renderHook(useLibraryAutosave, { initialProps: { ...entry, save } });
    await tick();
    expect(save).not.toHaveBeenCalled();
    rerender({ ...entry, save, signature: 'first edit' });
    await act(() => vi.advanceTimersByTimeAsync(500));
    rerender({ ...entry, save, signature: 'second edit' });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(save).not.toHaveBeenCalled();
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
    rerender({ ...entry, save, versionId: 'v2', signature: 'second edit' });
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('reports unsaved edits until the Library has them, including while paused', async () => {
    const entry = { ...initial, promptId: 'prompt', versionId: 'v1' };
    const save = vi.fn().mockResolvedValue({ id: entry.promptId, versionId: 'v2' });
    const { result, rerender } = renderHook(useLibraryAutosave, { initialProps: { ...entry, save } });
    await tick();
    expect(result.current.dirty).toBe(false);
    rerender({ ...entry, save, signature: 'edit during a run', paused: true });
    expect(result.current.dirty).toBe(true);
    await tick();
    expect(save).not.toHaveBeenCalled();
    expect(result.current.dirty).toBe(true);
    rerender({ ...entry, save, signature: 'edit during a run' });
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
    rerender({ ...entry, save, versionId: 'v2', signature: 'edit during a run' });
    expect(result.current.dirty).toBe(false);
  });

  it('never reports a draft with no Library prompt as unsaved prompt edits', async () => {
    const save = vi.fn();
    const { result, rerender } = renderHook(useLibraryAutosave, { initialProps: { ...initial, save } });
    await tick();
    rerender({ ...initial, save, signature: 'new draft text' });
    expect(result.current.dirty).toBe(false);
  });

  it('cancels a pending edit when the editor switches to a different prompt', async () => {
    const entry = { ...initial, promptId: 'first', versionId: 'v1' };
    const save = vi.fn();
    const { rerender } = renderHook(useLibraryAutosave, { initialProps: { ...entry, save } });
    rerender({ ...entry, save, signature: 'first edit' });
    rerender({ ...entry, save, promptId: 'second', signature: 'another prompt' });
    await tick();
    expect(save).not.toHaveBeenCalled();
  });

  it('preserves a failed write for explicit retry without looping', async () => {
    const save = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'prompt', versionId: 'v1' });
    const { result } = renderHook(useLibraryAutosave, {
      initialProps: { ...initial, save, completedRunId: 'run' },
    });
    await tick();
    expect(result.current.status).toBe('failed');
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
    act(() => result.current.retry());
    await tick();
    expect(save).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('idle');
  });

  it('keeps edits made while a prior save is awaiting acknowledgement', async () => {
    const entry = { ...initial, promptId: 'prompt', versionId: 'v1' };
    let resolveSave;
    const save = vi.fn()
      .mockReturnValueOnce(new Promise(resolve => { resolveSave = resolve; }))
      .mockResolvedValue({ id: entry.promptId, versionId: 'v3' });
    const { rerender } = renderHook(useLibraryAutosave, { initialProps: { ...entry, save } });
    rerender({ ...entry, save, signature: 'first edit' });
    await tick();
    rerender({ ...entry, save, signature: 'later edit' });
    await act(async () => {
      resolveSave({ id: entry.promptId, versionId: 'v2' });
      rerender({ ...entry, save, versionId: 'v2', signature: 'later edit' });
    });
    await tick();
    expect(save).toHaveBeenCalledTimes(2);
  });
});
