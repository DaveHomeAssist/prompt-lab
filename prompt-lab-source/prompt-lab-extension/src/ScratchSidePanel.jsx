import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Ic from './icons';
import ScratchNoteRow from './ScratchNoteRow.jsx';
import DictationControl from './DictationControl.jsx';
import useScratchDurability from './hooks/useScratchDurability.js';
import { getScratchDurability, startScratchJournal } from './lib/scratchJournal.js';
import { FEEDBACK_NOTE_ID, mergeFeedbackText } from './lib/feedbackEntries.js';
import { useShownError } from './lib/shownErrors.js';
import {
  SCRATCH_CHANGED_EVENT,
  SCRATCH_KEY,
  buildDefaultScratchPayload,
  migrateScratchStorage,
  normalizeScratchPad,
  normalizeScratchPayload,
  persistScratchState,
} from './lib/scratchSchema.js';
import { clearUnsavedScratchDraft, keepUnsavedScratchDraft, readUnsavedScratchDraft } from './lib/scratchUnsavedDraft.js';
import { STORAGE_FULL_MESSAGE, storageQuotaFull } from './lib/storageHealth.js';

const AUTOSAVE_MS = 600;
const KEPT_UNSAVED_MESSAGE = 'Could not save this Scratch note. Its text comes back when you reopen the panel.';

function buildPadId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `pad-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function orderPads(pads) {
  const byRecent = (left, right) => right.updatedAt - left.updatedAt || left.name.localeCompare(right.name);
  return [...pads.filter((pad) => pad.pinned).sort(byRecent), ...pads.filter((pad) => !pad.pinned).sort(byRecent)];
}

// The Scratch tab of the panel beside the Write editor (WriteSidePanel). It
// reads and writes the same Scratch storage as the full Scratch destination,
// through the same revision-checked persistence, and is never mounted at the
// same time as that destination. Closing the panel or switching tabs unmounts
// it, which saves pending text first.
export default function ScratchSidePanel({
  m = {},
  colorMode = 'dark',
  notify,
  onInsert,
  onOpenInScratch,
  width = 360,
}) {
  const [padsState, setPadsState] = useState(() => buildDefaultScratchPayload('', Date.now()));
  const [text, setText] = useState('');
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const durability = useScratchDurability();
  const [localSaveState, setSaveState] = useState('idle');
  const [readError, setReadFailed] = useState(false);
  const [renameDraft, setRenameDraft] = useState(null);
  const readFailed = readError || durability.bootFailed;
  const saveState = durability.status === 'error' ? 'error'
    : durability.status === 'saving' && localSaveState !== 'dirty' ? 'saving' : localSaveState;
  const padsRef = useRef(padsState);
  const readFailedRef = useRef(false);
  const revisionRef = useRef(0);
  const textRef = useRef('');
  const timerRef = useRef(null);
  const textareaRef = useRef(null);
  const stopDictationRef = useRef(() => {});
  const caretRef = useRef(null);

  const activePad = padsState.pads.find((pad) => pad.id === padsState.activePadId) || padsState.pads[0];
  const orderedPads = useMemo(() => orderPads(padsState.pads), [padsState.pads]);
  const isDark = colorMode === 'dark';

  const applyState = (state) => {
    revisionRef.current = state.revision || revisionRef.current;
    padsRef.current = state;
    setPadsState(state);
  };

  const showPad = (pad, value = pad?.content || '') => {
    textRef.current = value;
    setText(value);
    setSelection({ start: 0, end: 0 });
  };

  // Show text that gained an entry elsewhere without moving the caret.
  const showMergedText = (value) => {
    if (value === textRef.current) return;
    const field = textareaRef.current;
    caretRef.current = field ? { start: field.selectionStart, end: field.selectionEnd } : null;
    textRef.current = value;
    setText(value);
  };
  useLayoutEffect(() => {
    const caret = caretRef.current;
    caretRef.current = null;
    if (caret) textareaRef.current?.setSelectionRange(caret.start, caret.end);
  }, [text]);

  const persist = (nextState, preferLocalIds = []) => {
    if (readFailedRef.current) return { ok: false };
    const result = persistScratchState(nextState, { lastKnownRevision: revisionRef.current, preferLocalIds, base: padsRef.current });
    if (result.ok) {
      applyState(result.state);
      // The save can add a feedback entry that another tab appended.
      const sent = nextState.pads.find((pad) => pad.id === nextState.activePadId);
      const saved = result.state.pads.find((pad) => pad.id === nextState.activePadId);
      if (sent && saved && sent.id === FEEDBACK_NOTE_ID && sent.content === textRef.current) showMergedText(saved.content);
    }
    return result;
  };

  const commit = (value) => {
    const current = padsRef.current;
    const activeId = current.activePadId;
    const stored = current.pads.find((pad) => pad.id === activeId);
    if (!stored) return true;
    if (stored.content === value && !['saving', 'error'].includes(getScratchDurability().status)) {
      clearUnsavedScratchDraft(activeId);
      return true;
    }
    const updatedAt = Date.now();
    setSaveState('saving');
    const result = persist({
      ...current,
      pads: current.pads.map((pad) => pad.id === activeId
        ? normalizeScratchPad({ ...pad, content: value, updatedAt, timestamp: updatedAt })
        : pad),
    }, [activeId]);
    if (result.ok && result.durable) {
      result.durable.then(() => {
        const kept = readUnsavedScratchDraft();
        if (kept && result.state.pads.some(pad => pad.id === kept.pad.id && pad.content === kept.text)) clearUnsavedScratchDraft(kept.pad.id);
      }, () => {
        if (getScratchDurability().status === 'error') keepUnsavedScratchDraft(stored, value);
      });
    } else if (result.ok) clearUnsavedScratchDraft(activeId);
    setSaveState(result.ok ? 'saved' : 'error');
    return result.ok;
  };

  const flush = () => {
    clearTimeout(timerRef.current);
    return commit(textRef.current);
  };

  // Save before the panel or this tab goes away. If that fails, keep the text
  // outside the panel so reopening it brings the text back instead of the
  // older note.
  const saveOrKeep = () => {
    if (flush()) return true;
    const current = padsRef.current;
    const pad = current.pads.find((item) => item.id === current.activePadId);
    if (pad && keepUnsavedScratchDraft(pad, textRef.current)) notify?.(storageQuotaFull() ? `${KEPT_UNSAVED_MESSAGE} ${STORAGE_FULL_MESSAGE}` : KEPT_UNSAVED_MESSAGE);
    return false;
  };

  const load = () => {
    if (getScratchDurability().bootFailed) return;
    const { payload, error, errorStage } = migrateScratchStorage();
    readFailedRef.current = Boolean(error && errorStage === 'read');
    setReadFailed(readFailedRef.current);
    if (readFailedRef.current) {
      setSaveState('error');
      return;
    }
    const unsaved = readUnsavedScratchDraft();
    if (unsaved) {
      // Bring back text that could not be saved when the panel last closed,
      // on its own note (restored if another tab removed it), and retry.
      const pads = payload.pads.some((pad) => pad.id === unsaved.pad.id) ? payload.pads : [...payload.pads, unsaved.pad];
      applyState({ ...payload, pads, activePadId: unsaved.pad.id });
      const target = pads.find((pad) => pad.id === unsaved.pad.id);
      // Entries added to the feedback note while the panel was closed stay.
      const value = target.id === FEEDBACK_NOTE_ID
        ? mergeFeedbackText({ base: unsaved.pad.content, local: unsaved.text, external: target.content }) : unsaved.text;
      showPad(target, value);
      commit(value);
      return;
    }
    applyState(payload);
    showPad(payload.pads.find((pad) => pad.id === payload.activePadId) || payload.pads[0]);
    setSaveState(error ? 'error' : 'idle');
  };

  useEffect(() => {
    load();
    // Mount-only read, matching the full Scratch destination.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the latest save for unmount without re-subscribing every render.
  // Unmounting covers every close and tab switch.
  const saveOrKeepRef = useRef(saveOrKeep);
  useEffect(() => { saveOrKeepRef.current = saveOrKeep; });
  useEffect(() => () => { saveOrKeepRef.current(); }, []);

  useEffect(() => {
    const adoptStored = (raw) => {
      let incoming = null;
      try { incoming = normalizeScratchPayload(JSON.parse(raw)); } catch { return; }
      if (!incoming) return;
      const current = padsRef.current;
      const stored = current.pads.find((pad) => pad.id === current.activePadId);
      const pendingEdits = stored ? textRef.current !== stored.content : Boolean(textRef.current);
      if (pendingEdits) return; // the next save merges through the revision check
      // Keep this panel's note selected while it still exists, as the full
      // Scratch page does, so the text shown always belongs to the active note.
      const keepId = incoming.pads.some((pad) => pad.id === current.activePadId) ? current.activePadId : incoming.activePadId;
      const nextActive = incoming.pads.find((pad) => pad.id === keepId) || incoming.pads[0];
      if (!nextActive) return;
      applyState({ ...incoming, activePadId: nextActive.id });
      if (nextActive.id === FEEDBACK_NOTE_ID && keepId === current.activePadId && nextActive.content.startsWith(textRef.current)) showMergedText(nextActive.content);
      else if (nextActive.content !== textRef.current) showPad(nextActive);
    };
    const onStorage = (event) => { if (event.key === SCRATCH_KEY && event.newValue) adoptStored(event.newValue); };
    const onLocalChange = () => adoptStored(localStorage.getItem(SCRATCH_KEY));
    window.addEventListener('storage', onStorage);
    window.addEventListener(SCRATCH_CHANGED_EVENT, onLocalChange);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(SCRATCH_CHANGED_EVENT, onLocalChange);
    };
  }, []);

  useEffect(() => {
    if (saveState !== 'saved') return undefined;
    const id = setTimeout(() => setSaveState('idle'), 2000);
    return () => clearTimeout(id);
  }, [saveState]);

  const onChange = (event) => {
    if (readFailed) return;
    const value = event.target.value;
    textRef.current = value;
    setText(value);
    setSaveState('dirty');
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => commit(value), AUTOSAVE_MS);
  };

  const endDictation = () => stopDictationRef.current();

  const selectPad = (padId) => {
    if (padId === padsRef.current.activePadId) return;
    endDictation();
    if (!flush()) return;
    const result = persist({ ...padsRef.current, activePadId: padId });
    if (!result.ok) { setSaveState('error'); return; }
    showPad(result.state.pads.find((pad) => pad.id === padId));
  };

  const beginRename = (pad) => {
    if (!pad || readFailed) return;
    if (pad.id !== padsRef.current.activePadId) {
      selectPad(pad.id);
      if (padsRef.current.activePadId !== pad.id) return;
    }
    setRenameDraft({ id: pad.id, value: pad.name || '' });
  };

  const commitRename = () => {
    if (!renameDraft) return;
    const name = renameDraft.value.trim();
    if (!name || name === padsRef.current.pads.find((pad) => pad.id === renameDraft.id)?.name) {
      setRenameDraft(null);
      return;
    }
    const updatedAt = Date.now();
    const result = persist({
      ...padsRef.current,
      pads: padsRef.current.pads.map((pad) => pad.id === renameDraft.id
        ? normalizeScratchPad({ ...pad, name, updatedAt, timestamp: updatedAt })
        : pad),
    }, [renameDraft.id]);
    if (!result.ok) setSaveState('error');
    setRenameDraft(null);
  };

  const createPad = () => {
    endDictation();
    if (!flush()) return;
    const now = Date.now();
    const current = padsRef.current;
    const pad = normalizeScratchPad({ id: buildPadId(), name: `Note ${current.pads.length + 1}`, content: '', createdAt: now, updatedAt: now });
    const result = persist({ ...current, pads: [...current.pads, pad], activePadId: pad.id }, [pad.id]);
    if (!result.ok) { setSaveState('error'); return; }
    showPad(pad);
    setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const selectedText = selection.end > selection.start ? text.slice(selection.start, selection.end) : '';
  const insert = () => {
    const value = selectedText || text;
    if (!value.trim()) return;
    onInsert?.(value);
    notify?.(selectedText ? 'Inserted the selected note text into the prompt.' : `Inserted ${activePad?.name || 'the note'} into the prompt.`);
  };

  const openInScratch = () => {
    if (!flush()) return;
    onOpenInScratch?.(padsRef.current.activePadId);
  };

  const trackSelection = (event) => {
    const { selectionStart = 0, selectionEnd = 0 } = event.currentTarget;
    setSelection({ start: selectionStart, end: selectionEnd });
  };

  const status = readFailed
    ? 'Notes could not be read. Stored data has not been overwritten.'
    : saveState === 'saving' ? 'Saving…'
      : saveState === 'saved' ? 'Saved'
        : saveState === 'error' ? 'Save failed. Your text is still here; keep typing or retry.'
          : saveState === 'dirty' ? 'Unsaved changes'
          : 'Saved locally';
  useShownError(readFailed || saveState === 'error' ? status : '');

  return (
    <div className="pl-write-scratch">
      <div className="pl-write-side-subheader">
        <p className={`text-[10px] ${m.textMuted || ''}`}>{padsState.pads.length} note{padsState.pads.length === 1 ? '' : 's'}</p>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" className="ui-control pl-secondary-button" onClick={createPad} disabled={readFailed} aria-label="New Scratch note"><Ic n="Plus" size={12} /></button>
          <button type="button" className="ui-control pl-secondary-button" onClick={openInScratch} disabled={readFailed} aria-label="Open this note in Scratch"><Ic n="ArrowRight" size={12} /></button>
        </div>
      </div>
      <nav className="pl-write-scratch-list" aria-label="Scratch notes">
        {orderedPads.map((pad) => (
          <ScratchNoteRow key={pad.id} m={m} pad={pad} active={pad.id === activePad?.id} isDark={isDark}
            density="compact" showDate={width >= 300} onSelect={selectPad} onRename={beginRename} />
        ))}
      </nav>
      <div className="pl-write-scratch-note">
        <div className="flex min-w-0 items-center justify-between gap-2">
          {renameDraft?.id === activePad?.id ? (
            <form className="min-w-0 flex-1" onSubmit={(event) => { event.preventDefault(); commitRename(); }}>
              <label className="sr-only" htmlFor="scratch-side-note-name">Note name</label>
              <input id="scratch-side-note-name" value={renameDraft.value} autoFocus onChange={(event) => setRenameDraft({ ...renameDraft, value: event.target.value })} onBlur={commitRename} onKeyDown={(event) => { if (event.key === 'Escape') setRenameDraft(null); }} className={`min-h-9 w-full rounded-lg border px-2 text-xs ${m.input || ''}`} />
            </form>
          ) : (
            <p className="min-w-0 truncate text-xs font-semibold" title="Double-click to rename" data-testid="scratch-side-title" onDoubleClick={() => beginRename(activePad)}>{activePad?.name || 'Scratch note'}</p>
          )}
          <p role="status" data-testid="scratch-side-save-status" data-save-state={saveState} className={`shrink-0 text-[10px] ${saveState === 'error' || readFailed ? 'text-red-500' : m.textMuted || ''}`}>{status}</p>
        </div>
        {!readFailed && saveState === 'error' && storageQuotaFull() && (
          <p role="alert" data-testid="scratch-side-storage-full" className="min-w-0 text-[10px] leading-snug text-red-500">{STORAGE_FULL_MESSAGE}</p>
        )}
        {readFailed && <button type="button" className="pl-text-button self-start text-xs" onClick={async () => {
          if (durability.bootFailed) await startScratchJournal();
          load();
        }}>Retry loading notes</button>}
        {!readFailed && saveState === 'error' && <button type="button" className="pl-text-button self-start text-xs" onClick={() => commit(textRef.current)}>Retry saving</button>}
        <textarea
          ref={textareaRef}
          value={text}
          onChange={onChange}
          onSelect={trackSelection}
          onKeyUp={trackSelection}
          onMouseUp={trackSelection}
          onBlur={() => flush()}
          readOnly={readFailed}
          aria-label="Scratch note text"
          data-side-autofocus
          spellCheck
          placeholder="Write a note. It saves automatically."
          className={`pl-write-scratch-editor ${m.input || ''}`}
        />
        <DictationControl
          label="Dictate into scratch"
          bindStop={(stop) => { stopDictationRef.current = stop; }}
          disabled={readFailed}
          getText={() => textRef.current || ''}
          getSelection={() => {
            const field = textareaRef.current;
            const value = textRef.current || '';
            return { start: field?.selectionStart ?? value.length, end: field?.selectionEnd ?? value.length };
          }}
          applyText={(value, range) => {
            if (readFailed) return;
            textRef.current = value;
            setText(value);
            setSelection({ start: range.start, end: range.end });
            setSaveState('dirty');
            clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => commit(value), AUTOSAVE_MS);
            setTimeout(() => {
              textareaRef.current?.focus();
              textareaRef.current?.setSelectionRange(range.start, range.end);
            }, 0);
          }}
        />
        <button type="button" className="ui-control pl-primary-button self-start" onClick={insert} disabled={readFailed || !(selectedText || text).trim()}>
          <Ic n="CopyPlus" size={12} /> {selectedText ? 'Insert selection into prompt' : 'Insert note into prompt'}
        </button>
      </div>
    </div>
  );
}
