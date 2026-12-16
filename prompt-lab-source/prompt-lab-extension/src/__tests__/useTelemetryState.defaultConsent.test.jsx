import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/platform.js', async (importOriginal) => ({
  ...(await importOriginal()),
  isExtension: false,
}));

import useTelemetryState from '../hooks/useTelemetryState.js';

// shared/telemetryConsent.js: usage telemetry defaults on outside opt-in
// regions, with a stored choice always winning. Vitest runs in worker threads,
// where a runtime TZ change does not reach Intl, so the tests stub the time
// zone that Intl reports.
function useTimeZone(timeZone) {
  const original = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function resolvedOptions() {
    return { ...original.call(this), timeZone };
  });
}

describe('useTelemetryState default consent', () => {
  const originalFetch = global.fetch;
  let setGoogleAnalyticsConsent;

  function sentBodies() {
    return global.fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
  }

  beforeEach(() => {
    localStorage.clear();
    useTimeZone('America/New_York');
    setGoogleAnalyticsConsent = vi.fn();
    window.PromptLabGoogleAnalytics = { setConsent: setGoogleAnalyticsConsent };
    global.fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
    localStorage.clear();
    delete window.PromptLabGoogleAnalytics;
  });

  it('defaults on outside opt-in regions and marks events with a default basis', async () => {
    const { result } = renderHook(() => useTelemetryState({ notify: vi.fn() }));

    expect(result.current.consentGiven).toBe('granted');
    expect(result.current.consentBasis).toBe('default');
    expect(result.current.telemetryEnabled).toBe(true);
    expect(localStorage.getItem('pl_telemetry_consent')).toBe(null);

    await act(async () => {
      await result.current.track('app.opened', { section: 'create' });
    });

    expect(sentBodies()[0]).toMatchObject({
      kind: 'event',
      event: 'app.opened',
      telemetryEnabled: true,
      consentBasis: 'default',
    });
  });

  it('keeps Google Analytics off until the user makes an explicit choice', async () => {
    const { result } = renderHook(() => useTelemetryState({ notify: vi.fn() }));

    await waitFor(() => expect(setGoogleAnalyticsConsent).toHaveBeenLastCalledWith(false));

    act(() => result.current.grantConsent());
    await waitFor(() => expect(result.current.consentBasis).toBe('explicit'));
    await waitFor(() => expect(setGoogleAnalyticsConsent).toHaveBeenLastCalledWith(true));
  });

  it('turning it off stops events and sends no withdrawal when nothing went out', async () => {
    const { result } = renderHook(() => useTelemetryState({ notify: vi.fn() }));

    act(() => result.current.denyConsent());
    await waitFor(() => expect(result.current.consentGiven).toBe('denied'));

    await act(async () => {
      await result.current.track('app.opened');
    });

    expect(result.current.consentBasis).toBe('explicit');
    expect(localStorage.getItem('pl_telemetry_consent')).toBe('denied');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('turning it off after events went out asks the server to delete them', async () => {
    const { result } = renderHook(() => useTelemetryState({ notify: vi.fn() }));

    await act(async () => {
      await result.current.track('app.opened');
    });
    await waitFor(() => expect(result.current.lastSyncedAt).not.toBe(''));
    act(() => result.current.denyConsent());

    await waitFor(() => {
      expect(sentBodies().filter((body) => body.kind === 'withdraw')).toHaveLength(1);
    });
  });

  it('a stored denial wins over the default', async () => {
    localStorage.setItem('pl_telemetry_consent', 'denied');
    const { result } = renderHook(() => useTelemetryState({ notify: vi.fn() }));

    expect(result.current.consentGiven).toBe('denied');
    expect(result.current.consentBasis).toBe('explicit');
    await act(async () => {
      await result.current.track('app.opened');
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('keeps the explicit prompt in European time zones', async () => {
    vi.restoreAllMocks();
    useTimeZone('Europe/Berlin');
    const { result } = renderHook(() => useTelemetryState({ notify: vi.fn() }));

    expect(result.current.consentGiven).toBe(null);
    expect(result.current.consentBasis).toBe(null);
    await act(async () => {
      await result.current.track('app.opened');
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
