import { useEffect, useId, useRef } from 'react';
import Ic from './icons.jsx';
import useDictation from './hooks/useDictation.js';

const FALLBACK = {
  unsupported: "Dictation isn't available in this browser.",
  denied: 'Microphone permission was denied.',
  'no-microphone': 'No microphone is available.',
  error: 'Dictation stopped. Try again.',
};

export default function DictationControl({
  getText,
  getSelection,
  applyText,
  disabled = false,
  label = 'Dictate',
  bindStop,
}) {
  const dictation = useDictation({ getText, getSelection, applyText, disabled });
  const fallback = FALLBACK[dictation.status];
  const fallbackId = useId();
  const stopRef = useRef(dictation.stop);
  stopRef.current = dictation.stop;
  useEffect(() => {
    if (typeof bindStop !== 'function') return undefined;
    bindStop(() => stopRef.current());
    return () => bindStop(() => {});
  }, [bindStop]);

  if (dictation.status === 'recording') {
    return (
      <span className="pl-dictation pl-dictation-live" role="group" aria-label={label} data-dictation-state="recording">
        <span className="pl-dictation-dot" data-recording="true" aria-hidden="true" />
        <span aria-live="polite" className="pl-dictation-status">
          {dictation.preview ? `Hearing: ${dictation.preview}` : 'Recording'}
        </span>
        <button type="button" className="ui-control pl-dictation-button" onClick={dictation.stop} aria-pressed="true" data-testid="dictation-stop">Stop</button>
        <button type="button" className="ui-control pl-dictation-button" onClick={dictation.cancel} data-testid="dictation-cancel">Cancel</button>
      </span>
    );
  }

  return (
    <span className="pl-dictation" data-dictation-state={dictation.status}>
      <button
        type="button"
        className="ui-control pl-dictation-button"
        onClick={dictation.start}
        disabled={disabled || dictation.status === 'unsupported'}
        aria-label={label}
        data-testid="dictation-button"
        title={fallback || label}
        aria-describedby={fallback ? fallbackId : undefined}
      >
        <Ic n="Mic" size={12} />
        <span>Dictate</span>
      </button>
      {fallback && <span id={fallbackId} className="pl-dictation-fallback">{fallback}</span>}
    </span>
  );
}
