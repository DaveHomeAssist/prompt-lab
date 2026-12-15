import { describe, expect, it } from 'vitest';
import {
  applyDictatedText,
  describeDictationError,
  dictationSupported,
  getSpeechRecognitionConstructor,
  startDictationSession,
  transcriptFromResults,
} from '../lib/dictation.js';

describe('dictation helpers', () => {
  it('finds a standard or prefixed speech recognizer', () => {
    expect(getSpeechRecognitionConstructor({})).toBeNull();
    expect(dictationSupported({})).toBe(false);
    const Standard = function Standard() {};
    const Prefixed = function Prefixed() {};
    expect(getSpeechRecognitionConstructor({ SpeechRecognition: Standard, webkitSpeechRecognition: Prefixed })).toBe(Standard);
    expect(getSpeechRecognitionConstructor({ webkitSpeechRecognition: Prefixed })).toBe(Prefixed);
  });

  it('names permission, missing-microphone, and other failures', () => {
    expect(describeDictationError('not-allowed')).toBe('denied');
    expect(describeDictationError('service-not-allowed')).toBe('denied');
    expect(describeDictationError('audio-capture')).toBe('no-microphone');
    expect(describeDictationError('no-speech')).toBe('silent');
    expect(describeDictationError('network')).toBe('error');
  });

  it('keeps the live interim separate from committed speech', () => {
    const transcript = transcriptFromResults([
      { isFinal: true, 0: { transcript: 'hello ' } },
      { isFinal: false, 0: { transcript: 'wor' } },
    ]);
    expect(transcript).toEqual({ committed: 'hello ', interim: 'wor', text: 'hello wor' });
  });

  it('replaces the selected range and parks the caret after the new speech', () => {
    expect(applyDictatedText('alpha beta gamma', { start: 6, end: 10 }, 'word')).toEqual({
      text: 'alpha word gamma',
      selectionStart: 6,
      selectionEnd: 10,
    });
    expect(applyDictatedText('hello', { start: 5, end: 5 }, ' there')).toEqual({
      text: 'hello there',
      selectionStart: 5,
      selectionEnd: 11,
    });
  });

  it('keeps speech from an ended recognition session when the next one starts', () => {
    const updates = [];
    let recognition;
    class Recognition {
      constructor() { recognition = this; }
      start() { this.starts = (this.starts || 0) + 1; }
      stop() { this.onend?.(); }
      abort() { this.onend?.(); }
    }
    const session = startDictationSession({
      Recognition,
      onUpdate: (transcript) => updates.push(transcript.text),
      onState: () => {},
    });
    recognition.onresult({ results: [{ isFinal: true, 0: { transcript: 'hello ' } }] });
    recognition.onend();
    recognition.onresult({ results: [{ isFinal: false, 0: { transcript: 'world' } }] });
    expect(updates).toEqual(['hello ', 'hello world']);
    expect(recognition.starts).toBe(2);
    session.stop();
  });

  it('reports an unsupported session instead of throwing', () => {
    const states = [];
    const session = startDictationSession({ onState: (state) => states.push(state) });
    expect(session.supported).toBe(false);
    expect(states).toEqual(['unsupported']);
    session.stop();
    session.cancel();
  });
});
