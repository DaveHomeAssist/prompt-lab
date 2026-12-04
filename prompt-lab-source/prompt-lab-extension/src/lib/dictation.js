// Web Speech helpers. The browser owns the microphone; this module only
// decides what to insert and how to describe a failure.

export function getSpeechRecognitionConstructor(root = globalThis) {
  if (!root) return null;
  return root.SpeechRecognition || root.webkitSpeechRecognition || null;
}

export function dictationSupported(root = globalThis) {
  return typeof getSpeechRecognitionConstructor(root) === 'function';
}

export function describeDictationError(error) {
  if (error === 'not-allowed' || error === 'service-not-allowed') return 'denied';
  if (error === 'audio-capture') return 'no-microphone';
  if (error === 'aborted' || error === 'no-speech') return 'silent';
  return 'error';
}

export function transcriptFromResults(results) {
  const list = results || [];
  let committed = '';
  let interim = '';
  for (let index = 0; index < list.length; index += 1) {
    const result = list[index];
    const chunk = result?.[0]?.transcript || '';
    if (result?.isFinal) committed += chunk;
    else interim += chunk;
  }
  return { committed, interim, text: `${committed}${interim}` };
}

export function applyDictatedText(base, range, spoken) {
  const source = typeof base === 'string' ? base : '';
  const start = Math.max(0, Math.min(Number(range?.start) || 0, source.length));
  const end = Math.max(start, Math.min(Number(range?.end ?? start) || 0, source.length));
  const insertion = typeof spoken === 'string' ? spoken : '';
  return {
    text: `${source.slice(0, start)}${insertion}${source.slice(end)}`,
    selectionStart: start,
    selectionEnd: start + insertion.length,
  };
}

export function startDictationSession({
  Recognition,
  onUpdate,
  onState,
  lang,
} = {}) {
  if (typeof Recognition !== 'function') {
    onState?.('unsupported');
    return {
      supported: false,
      stop() {},
      cancel() {},
    };
  }

  const recognition = new Recognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = lang || globalThis.navigator?.language || 'en-US';

  let stopped = false;
  let cancelled = false;
  let active = false;
  // Chrome ends a continuous session on a pause and starts a new result list.
  // Speech from the ended session has to travel with the next one, or the
  // field is rewritten from the original caret and the earlier words vanish.
  let carried = '';
  let sessionSpoken = '';

  recognition.onresult = (event) => {
    if (cancelled || stopped) return;
    const transcript = transcriptFromResults(event?.results);
    sessionSpoken = transcript.text;
    onUpdate?.({
      committed: carried + transcript.committed,
      interim: transcript.interim,
      text: carried + transcript.text,
    });
  };
  recognition.onerror = (event) => {
    const kind = describeDictationError(event?.error);
    if (kind === 'silent') return;
    stopped = true;
    onState?.(kind === 'denied' ? 'denied' : kind === 'no-microphone' ? 'no-microphone' : 'error');
  };
  recognition.onend = () => {
    if (cancelled || stopped) {
      onState?.('idle');
      return;
    }
    carried += sessionSpoken;
    sessionSpoken = '';
    try {
      recognition.start();
    } catch {
      stopped = true;
      onState?.('error');
    }
  };

  try {
    recognition.start();
    if (!stopped) {
      active = true;
      onState?.('recording');
    }
  } catch {
    stopped = true;
    onState?.('error');
  }

  return {
    supported: true,
    active,
    stop() {
      stopped = true;
      try { recognition.stop(); } catch { onState?.('idle'); }
    },
    cancel() {
      cancelled = true;
      stopped = true;
      try { recognition.abort(); } catch { /* already closed */ }
      onState?.('idle');
    },
  };
}
