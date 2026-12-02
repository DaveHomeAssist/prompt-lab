import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_RUN_NOTICE,
  deliverFinishedRun,
  planLongRunNotice,
  playFinishChime,
  readRunNoticePrefs,
  requestNotificationPermission,
  RUN_NOTICE_KEY,
  setDocumentTitleMarker,
  showRunNotification,
  writeRunNoticePrefs,
} from '../lib/runNotices.js';

describe('long-run notices', () => {
  afterEach(() => {
    localStorage.clear();
    document.title = '';
    vi.restoreAllMocks();
  });

  it('stays quiet under the threshold and for a focused long run skips the browser alert', () => {
    expect(planLongRunNotice({ elapsedMs: 4999, thresholdMs: 5000, focused: true })).toEqual({
      toast: false, chime: false, browser: false, title: false, deferToast: false,
    });
    expect(planLongRunNotice({
      elapsedMs: 5000,
      thresholdMs: 5000,
      focused: true,
      hidden: false,
      browserEnabled: true,
      permission: 'granted',
    })).toMatchObject({ toast: true, chime: true, browser: false, title: false, deferToast: false });
  });

  it('alerts in the background only when the preference is on and permission was granted', () => {
    const away = { elapsedMs: 10000, thresholdMs: 5000, hidden: true, focused: false, permission: 'granted' };
    expect(planLongRunNotice({ ...away, browserEnabled: false }).browser).toBe(false);
    expect(planLongRunNotice({ ...away, browserEnabled: true, permission: 'denied' }).browser).toBe(false);
    expect(planLongRunNotice({ ...away, browserEnabled: true })).toMatchObject({
      browser: true, title: true, deferToast: true, chime: true,
    });
  });

  it('persists a known threshold and leaves browser alerts off by default', () => {
    expect(readRunNoticePrefs()).toEqual(DEFAULT_RUN_NOTICE);
    expect(writeRunNoticePrefs({ thresholdMs: 999, browserNotifications: true })).toEqual({
      thresholdMs: 5000,
      browserNotifications: true,
    });
    writeRunNoticePrefs({ thresholdMs: 30000, browserNotifications: false });
    expect(JSON.parse(localStorage.getItem(RUN_NOTICE_KEY)).thresholdMs).toBe(30000);
  });

  it('toasts and chimes a focused long run without asking Notification', () => {
    const notify = vi.fn();
    const playChime = vi.fn();
    const NotificationImpl = vi.fn();
    NotificationImpl.permission = 'granted';
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const plan = deliverFinishedRun({
      label: 'Enhance',
      elapsedMs: 8000,
      notify,
      env: { playChime, Notification: NotificationImpl, document, storage: localStorage },
    });
    expect(plan.toast).toBe(true);
    expect(notify).toHaveBeenCalledWith('Enhance finished.');
    expect(playChime).toHaveBeenCalledTimes(1);
    expect(NotificationImpl).not.toHaveBeenCalled();
  });

  it('defers the toast, marks the title, and sends one notification when the window is hidden', () => {
    writeRunNoticePrefs({ thresholdMs: 5000, browserNotifications: true });
    const notify = vi.fn();
    const notifications = [];
    function NotificationImpl(title, options) {
      this.title = title;
      this.options = options;
      notifications.push(this);
    }
    NotificationImpl.permission = 'granted';
    const doc = {
      visibilityState: 'hidden',
      hasFocus: () => false,
      title: 'Prompt Lab',
      addEventListener() {},
      removeEventListener() {},
      defaultView: { focus: vi.fn(), addEventListener() {}, removeEventListener() {} },
    };
    deliverFinishedRun({
      label: 'Compare',
      elapsedMs: 12000,
      notify,
      env: {
        document: doc,
        storage: localStorage,
        Notification: NotificationImpl,
        playChime: () => {},
        setTitleMarker: (on) => { doc.title = on ? `● ${doc.title.replace(/^●\s+/, '')}` : doc.title.replace(/^●\s+/, ''); },
        deferUntilVisible: (callback) => { doc.show = callback; return () => {}; },
      },
    });
    expect(notify).not.toHaveBeenCalled();
    expect(doc.title).toBe('● Prompt Lab');
    expect(notifications).toHaveLength(1);
    expect(notifications[0].title).toBe('Compare finished.');
    expect(notifications[0].options.body).not.toMatch(/prompt text/i);
    doc.visibilityState = 'visible';
    doc.hasFocus = () => true;
    doc.show();
    expect(notify).toHaveBeenCalledTimes(1);
    notifications[0].onclick();
    expect(doc.defaultView.focus).toHaveBeenCalled();
  });

  it('clears the title marker when the window is viewed again', () => {
    document.title = 'Prompt Lab';
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    setDocumentTitleMarker(true);
    expect(document.title).toBe('● Prompt Lab');
    document.hasFocus.mockReturnValue(true);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    window.dispatchEvent(new Event('focus'));
    expect(document.title).toBe('Prompt Lab');
  });

  it('does not request notification permission again after a decision', async () => {
    const requestPermission = vi.fn(async () => 'granted');
    function NotificationImpl() {}
    NotificationImpl.permission = 'granted';
    NotificationImpl.requestPermission = requestPermission;
    await expect(requestNotificationPermission(NotificationImpl)).resolves.toBe('granted');
    expect(requestPermission).not.toHaveBeenCalled();

    function Undecided() {}
    Undecided.permission = 'default';
    Undecided.requestPermission = requestPermission;
    await expect(requestNotificationPermission(Undecided)).resolves.toBe('granted');
    expect(requestPermission).toHaveBeenCalledTimes(1);
    await expect(requestNotificationPermission(null)).resolves.toBe('unsupported');
  });

  it('plays a chime through the Web Audio API and skips it when audio is missing', () => {
    expect(playFinishChime(null)).toBe(false);
    const started = [];
    function AudioContextImpl() {}
    AudioContextImpl.prototype.currentTime = 0;
    AudioContextImpl.prototype.destination = {};
    AudioContextImpl.prototype.createOscillator = () => ({
      frequency: {},
      connect() {},
      start() { started.push('start'); },
      stop() { started.push('stop'); },
    });
    AudioContextImpl.prototype.createGain = () => ({
      gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect() {},
    });
    AudioContextImpl.prototype.close = () => {};
    expect(playFinishChime(AudioContextImpl)).toBe(true);
    expect(started).toEqual(['start', 'stop']);
  });

  it('returns null from showRunNotification unless permission is already granted', () => {
    function Denied() {}
    Denied.permission = 'denied';
    expect(showRunNotification({ title: 'Enhance finished.', NotificationImpl: Denied })).toBeNull();
  });
});
