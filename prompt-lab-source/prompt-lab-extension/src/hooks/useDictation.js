import { useEffect, useRef, useState } from 'react';
import {
  dictationSupported,
  getSpeechRecognitionConstructor,
  startDictationSession,
  applyDictatedText,
} from '../lib/dictation.js';

export default function useDictation({ getText, getSelection, applyText, disabled = false } = {}) {
  const supported = dictationSupported();
  const [status, setStatus] = useState(supported ? 'idle' : 'unsupported');
  const [preview, setPreview] = useState('');
  const sessionRef = useRef(null);
  const baseRef = useRef(null);
  const mountedRef = useRef(true);
  const getTextRef = useRef(getText);
  const getSelectionRef = useRef(getSelection);
  const applyTextRef = useRef(applyText);
  getTextRef.current = getText;
  getSelectionRef.current = getSelection;
  applyTextRef.current = applyText;

  const setSafeStatus = (next) => {
    if (mountedRef.current) setStatus(next);
  };

  const finish = (nextStatus = 'idle') => {
    sessionRef.current = null;
    baseRef.current = null;
    if (mountedRef.current) setPreview('');
    setSafeStatus(supported ? nextStatus : 'unsupported');
  };

  const stop = () => {
    sessionRef.current?.stop();
    finish('idle');
  };

  const cancel = () => {
    const base = baseRef.current;
    sessionRef.current?.cancel();
    sessionRef.current = null;
    if (base && typeof applyTextRef.current === 'function') {
      applyTextRef.current(base.text, { start: base.selectionStart, end: base.selectionEnd });
    }
    finish('idle');
  };

  const start = () => {
    if (disabled || !supported || sessionRef.current) return;
    const text = getTextRef.current?.() || '';
    const selection = getSelectionRef.current?.() || { start: text.length, end: text.length };
    const selectionStart = Number.isFinite(selection.start) ? selection.start : text.length;
    const selectionEnd = Number.isFinite(selection.end) ? selection.end : selectionStart;
    baseRef.current = { text, selectionStart, selectionEnd };
    const session = startDictationSession({
      Recognition: getSpeechRecognitionConstructor(),
      onUpdate: (transcript) => {
        const base = baseRef.current;
        if (!base || !mountedRef.current) return;
        const next = applyDictatedText(base.text, {
          start: base.selectionStart,
          end: base.selectionEnd,
        }, transcript.text);
        setPreview(transcript.text);
        applyTextRef.current?.(next.text, { start: next.selectionStart, end: next.selectionEnd });
      },
      onState: (next) => {
        if (!mountedRef.current) return;
        if (next === 'recording') {
          setStatus('recording');
          return;
        }
        if (next === 'denied' || next === 'no-microphone' || next === 'error') {
          sessionRef.current = null;
          setPreview('');
          setStatus(next);
          return;
        }
        if (!sessionRef.current) setStatus(supported ? 'idle' : 'unsupported');
      },
    });
    sessionRef.current = session.active ? session : null;
  };

  useEffect(() => () => {
    mountedRef.current = false;
    sessionRef.current?.stop();
    sessionRef.current = null;
  }, []);

  useEffect(() => {
    if (disabled && sessionRef.current) cancel();
  }, [disabled]);

  return { status, preview, supported, start, stop, cancel };
}
