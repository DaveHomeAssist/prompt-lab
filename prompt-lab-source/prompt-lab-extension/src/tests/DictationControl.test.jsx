import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DictationControl from '../DictationControl.jsx';

vi.mock('../icons.jsx', () => ({ default: () => <span aria-hidden="true" /> }));

class FakeRecognition {
  constructor() { FakeRecognition.latest = this; }
  start() {
    this.started = true;
    if (FakeRecognition.errorOnStart) this.onerror?.({ error: FakeRecognition.errorOnStart });
  }
  stop() { this.stopped = true; this.onend?.(); }
  abort() { this.aborted = true; this.onend?.(); }
}

function Harness({ selection } = {}) {
  const [text, setText] = useState('Hello ');
  return (
    <>
      <textarea aria-label="Draft" value={text} onChange={(event) => setText(event.target.value)} />
      <DictationControl
        label="Dictate prompt"
        getText={() => text}
        getSelection={() => selection || { start: text.length, end: text.length }}
        applyText={(next) => setText(next)}
      />
    </>
  );
}

describe('DictationControl', () => {
  beforeEach(() => {
    FakeRecognition.latest = null;
    FakeRecognition.errorOnStart = '';
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
  });
  afterEach(() => {
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
  });

  it('shows a disabled fallback when speech recognition is missing', () => {
    render(<Harness />);
    expect(screen.getByRole('button', { name: 'Dictate prompt' })).toBeDisabled();
    expect(screen.getByText("Dictation isn't available in this browser.")).toBeInTheDocument();
  });

  it('inserts the live transcript, then keeps it on stop and drops it on cancel', () => {
    window.SpeechRecognition = FakeRecognition;
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Dictate prompt' }));
    expect(screen.getByRole('group', { name: 'Dictate prompt' })).toHaveAttribute('data-dictation-state', 'recording');
    expect(document.querySelector('[data-recording="true"]')).toBeTruthy();

    act(() => {
      FakeRecognition.latest.onresult({ results: [{ isFinal: false, 0: { transcript: 'wor' } }] });
    });
    expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('Hello wor');
    expect(screen.getByText('Hearing: wor')).toBeInTheDocument();

    act(() => {
      FakeRecognition.latest.onresult({ results: [{ isFinal: true, 0: { transcript: 'world' } }] });
    });
    expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('Hello world');
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('Hello world');
    expect(FakeRecognition.latest.stopped).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Dictate prompt' }));
    act(() => {
      FakeRecognition.latest.onresult({ results: [{ isFinal: false, 0: { transcript: ' extra' } }] });
    });
    expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('Hello world extra');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('Hello world');
    expect(FakeRecognition.latest.aborted).toBe(true);
  });

  it('appends the next utterance after the recognizer restarts', () => {
    window.SpeechRecognition = FakeRecognition;
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Dictate prompt' }));
    act(() => {
      FakeRecognition.latest.onresult({ results: [{ isFinal: true, 0: { transcript: 'world ' } }] });
    });
    act(() => { FakeRecognition.latest.onend(); });
    act(() => {
      FakeRecognition.latest.onresult({ results: [{ isFinal: false, 0: { transcript: 'again' } }] });
    });
    expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('Hello world again');
  });

  it('stops a live session before the caller changes documents', () => {
    window.SpeechRecognition = FakeRecognition;
    const stops = [];
    function SwitchingHarness() {
      const [text, setText] = useState('Alpha');
      const [note, setNote] = useState('alpha');
      return (
        <>
          <textarea aria-label="Draft" value={text} onChange={(event) => setText(event.target.value)} />
          <button type="button" onClick={() => {
            stops.at(-1)?.();
            setNote('beta');
            setText('Beta');
          }}>Switch note</button>
          <DictationControl
            key={note}
            label="Dictate prompt"
            bindStop={(stop) => { stops.push(stop); }}
            getText={() => text}
            getSelection={() => ({ start: text.length, end: text.length })}
            applyText={(next) => setText(next)}
          />
          <span>{note}</span>
        </>
      );
    }
    render(<SwitchingHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Dictate prompt' }));
    act(() => {
      FakeRecognition.latest.onresult({ results: [{ isFinal: true, 0: { transcript: ' spoken' } }] });
    });
    expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('Alpha spoken');
    const recognition = FakeRecognition.latest;
    fireEvent.click(screen.getByRole('button', { name: 'Switch note' }));
    expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('Beta');
    act(() => {
      recognition.onresult({ results: [{ isFinal: false, 0: { transcript: ' leaked' } }] });
    });
    expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('Beta');
  });

  it('uses the prefixed recognizer and explains a denied microphone', () => {
    window.webkitSpeechRecognition = FakeRecognition;
    FakeRecognition.errorOnStart = 'not-allowed';
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Dictate prompt' }));
    expect(screen.getByText('Microphone permission was denied.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });
});
