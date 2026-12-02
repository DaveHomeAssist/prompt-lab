// Long-run finish signals. Prompt text never leaves the page in the notice.

export const RUN_NOTICE_KEY = 'pl2-run-notices';
export const RUN_NOTICE_EVENT = 'pl-run-notice-change';
export const LONG_RUN_THRESHOLDS = Object.freeze([5000, 10000, 30000]);
export const DEFAULT_RUN_NOTICE = Object.freeze({
  thresholdMs: 5000,
  browserNotifications: false,
});

const TITLE_MARKER = '● ';
let titleClearInstalled = false;

function installTitleClear(doc) {
  if (titleClearInstalled || !doc?.addEventListener) return;
  titleClearInstalled = true;
  const win = doc.defaultView || globalThis;
  const clear = () => {
    const visible = doc.visibilityState !== 'hidden';
    const focused = typeof doc.hasFocus === 'function' ? doc.hasFocus() : true;
    if (visible && focused) setDocumentTitleMarker(false, doc);
  };
  win.addEventListener?.('focus', clear);
  doc.addEventListener('visibilitychange', clear);
}

export function normalizeRunNoticePrefs(value) {
  const source = value && typeof value === 'object' ? value : {};
  const threshold = Number(source.thresholdMs);
  return {
    thresholdMs: LONG_RUN_THRESHOLDS.includes(threshold) ? threshold : DEFAULT_RUN_NOTICE.thresholdMs,
    browserNotifications: source.browserNotifications === true,
  };
}

export function readRunNoticePrefs(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(RUN_NOTICE_KEY);
    if (!raw) return { ...DEFAULT_RUN_NOTICE };
    return normalizeRunNoticePrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_RUN_NOTICE };
  }
}

export function writeRunNoticePrefs(prefs, storage = globalThis.localStorage) {
  const next = normalizeRunNoticePrefs(prefs);
  try { storage?.setItem?.(RUN_NOTICE_KEY, JSON.stringify(next)); } catch { /* keep the live choice */ }
  try { globalThis.dispatchEvent?.(new CustomEvent(RUN_NOTICE_EVENT, { detail: next })); } catch { /* no window */ }
  return next;
}

export function planLongRunNotice({
  elapsedMs,
  thresholdMs = DEFAULT_RUN_NOTICE.thresholdMs,
  hidden = false,
  focused = true,
  browserEnabled = false,
  permission = 'default',
} = {}) {
  const long = Number(elapsedMs) >= Number(thresholdMs);
  if (!long) {
    return { toast: false, chime: false, browser: false, title: false, deferToast: false };
  }
  const away = Boolean(hidden) || focused === false;
  return {
    toast: true,
    chime: true,
    browser: Boolean(browserEnabled) && permission === 'granted' && away,
    title: away,
    deferToast: away,
  };
}

export function setDocumentTitleMarker(on, doc = globalThis.document) {
  if (!doc) return;
  const current = String(doc.title || '');
  const stripped = current.replace(/^●\s+/, '');
  doc.title = on ? `${TITLE_MARKER}${stripped}` : stripped;
  if (on) installTitleClear(doc);
}

export function playFinishChime(AudioContextImpl = globalThis.AudioContext || globalThis.webkitAudioContext) {
  if (typeof AudioContextImpl !== 'function') return false;
  try {
    const context = new AudioContextImpl();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime || 0;
    oscillator.frequency.value = 880;
    oscillator.connect(gain);
    gain.connect(context.destination);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.04, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    oscillator.start(now);
    oscillator.stop(now + 0.2);
    oscillator.onended = () => {
      context.close?.();
    };
    return true;
  } catch {
    return false;
  }
}

export async function requestNotificationPermission(NotificationImpl = globalThis.Notification) {
  if (typeof NotificationImpl !== 'function') return 'unsupported';
  const current = NotificationImpl.permission;
  if (current === 'granted' || current === 'denied') return current;
  try {
    const result = await NotificationImpl.requestPermission();
    return result === 'granted' || result === 'denied' ? result : 'denied';
  } catch {
    return 'denied';
  }
}

export function showRunNotification({
  title,
  body,
  NotificationImpl = globalThis.Notification,
  target = globalThis,
} = {}) {
  if (typeof NotificationImpl !== 'function' || NotificationImpl.permission !== 'granted') return null;
  try {
    const notification = new NotificationImpl(title, {
      body,
      tag: 'promptlab-run-finished',
      silent: true,
    });
    notification.onclick = () => {
      try { target.focus?.(); } catch { /* the page can still show the result */ }
      try { notification.close?.(); } catch { /* already closed */ }
    };
    return notification;
  } catch {
    return null;
  }
}

export function deferUntilVisible(callback, doc = globalThis.document, win = globalThis) {
  if (typeof callback !== 'function') return () => {};
  let done = false;
  const show = () => {
    if (done) return;
    const visible = !doc || doc.visibilityState !== 'hidden';
    const focused = typeof doc?.hasFocus === 'function' ? doc.hasFocus() : true;
    if (!visible || !focused) return;
    done = true;
    cleanup();
    callback();
  };
  const cleanup = () => {
    doc?.removeEventListener?.('visibilitychange', show);
    win?.removeEventListener?.('focus', show);
  };
  doc?.addEventListener?.('visibilitychange', show);
  win?.addEventListener?.('focus', show);
  return cleanup;
}

export function deliverFinishedRun({
  label = 'Run',
  elapsedMs,
  notify,
  toastMode = 'always',
  env = {},
} = {}) {
  const doc = env.document || globalThis.document;
  const storage = env.storage || globalThis.localStorage;
  const prefs = readRunNoticePrefs(storage);
  const hidden = doc?.visibilityState === 'hidden';
  const focused = typeof doc?.hasFocus === 'function' ? doc.hasFocus() : true;
  const NotificationImpl = env.Notification || globalThis.Notification;
  const plan = planLongRunNotice({
    elapsedMs,
    thresholdMs: prefs.thresholdMs,
    hidden,
    focused,
    browserEnabled: prefs.browserNotifications,
    permission: NotificationImpl?.permission || 'unsupported',
  });
  if (!plan.toast) return plan;

  const message = `${label} finished.`;
  (env.playChime || playFinishChime)();
  if (plan.title) (env.setTitleMarker || setDocumentTitleMarker)(true, doc);
  if (plan.browser) {
    (env.showNotification || showRunNotification)({
      title: message,
      body: 'A long prompt run finished in the background.',
      NotificationImpl,
      target: env.target || doc?.defaultView || globalThis,
    });
  }

  const wantsToast = toastMode === 'always' || (toastMode === 'when-away' && plan.deferToast);
  if (wantsToast && typeof notify === 'function') {
    if (plan.deferToast) (env.deferUntilVisible || deferUntilVisible)(() => notify(message), doc, env.window || globalThis);
    else notify(message);
  }
  return plan;
}
