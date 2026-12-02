import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useLongRunNotice from '../hooks/useLongRunNotice.js';
import { writeRunNoticePrefs } from '../lib/runNotices.js';

function Probe({ runs, notify }) {
  useLongRunNotice(runs, { notify });
  return null;
}

describe('useLongRunNotice', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('notifies when a run that passed the threshold finishes', () => {
    const notify = vi.fn();
    const { rerender } = render(<Probe runs={[{ id: 'enhance', active: false, label: 'Enhance' }]} notify={notify} />);
    rerender(<Probe runs={[{ id: 'enhance', active: true, label: 'Enhance' }]} notify={notify} />);
    act(() => { vi.advanceTimersByTime(5000); });
    rerender(<Probe runs={[{ id: 'enhance', active: false, label: 'Enhance' }]} notify={notify} />);
    expect(notify).toHaveBeenCalledWith('Enhance finished.');
  });

  it('stays quiet for a short run and for a batch that finishes while focused', () => {
    const notify = vi.fn();
    const { rerender } = render(<Probe runs={[{ id: 'batch', active: true, label: 'Batch run', toastMode: 'when-away' }]} notify={notify} />);
    act(() => { vi.advanceTimersByTime(1000); });
    rerender(<Probe runs={[{ id: 'batch', active: false, label: 'Batch run', toastMode: 'when-away' }]} notify={notify} />);
    expect(notify).not.toHaveBeenCalled();

    rerender(<Probe runs={[{ id: 'batch', active: true, label: 'Batch run', toastMode: 'when-away' }]} notify={notify} />);
    act(() => { vi.advanceTimersByTime(10000); });
    rerender(<Probe runs={[{ id: 'batch', active: false, label: 'Batch run', toastMode: 'when-away' }]} notify={notify} />);
    expect(notify).not.toHaveBeenCalled();
  });

  it('uses the saved threshold', () => {
    writeRunNoticePrefs({ thresholdMs: 30000, browserNotifications: false });
    const notify = vi.fn();
    const { rerender } = render(<Probe runs={[{ id: 'compare', active: true, label: 'Compare' }]} notify={notify} />);
    act(() => { vi.advanceTimersByTime(10000); });
    rerender(<Probe runs={[{ id: 'compare', active: false, label: 'Compare' }]} notify={notify} />);
    expect(notify).not.toHaveBeenCalled();
    rerender(<Probe runs={[{ id: 'compare', active: true, label: 'Compare' }]} notify={notify} />);
    act(() => { vi.advanceTimersByTime(30000); });
    rerender(<Probe runs={[{ id: 'compare', active: false, label: 'Compare' }]} notify={notify} />);
    expect(notify).toHaveBeenCalledWith('Compare finished.');
  });
});
