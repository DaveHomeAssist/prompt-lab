import { useEffect, useRef, useState } from 'react';
import { decodeShare, extractVars, fillTemplateVars, isGhostVar, resolveGhostVars, suggestTitleFromText } from '../promptUtils';
import { normalizeEntry } from '../lib/promptSchema.js';
import { normalizeError } from '../lib/errorTaxonomy.js';
import { useSessionRestore, useSessionSave } from './useSessionState.js';
import { ensureString } from '../lib/utils.js';
import { decodePackShare } from '../lib/packExport.js';
import { importPresetPack } from '../lib/presetImport.js';
import { linkEvalRunToPrompt } from '../experimentStore.js';
import { createSaveReceipt } from '../lib/promptLifecycle.js';
import { normalizeResultMeta } from '../lib/enhancementResult.js';
import { normalizeFollowUpOrigin } from '../lib/followUpProvenance.js';
import { linkScratchNoteToPrompt } from '../lib/sourceLink.js';
import { profileSaveStamp } from '../lib/projectProfiles.js';
import { normalizeTagList } from '../lib/tagSchema.js';

function hasSharedPayloadHash(hash = typeof window === 'undefined' ? '' : window.location.hash) {
  return hash.startsWith('#pack=') || hash.startsWith('#share=');
}

/**
 * Save/share/load controller around the library + session storage boundaries.
 */
export default function usePersistenceFlow({ ui, lib, editor, profileSendRef }) {
  const { notify, setTab, tab, setABVariant } = ui;
  const {
    raw, enhanced, variants, notes, resultMeta, enhMode,
    setRaw, setEnhanced, setVariants, setNotes, setResultMeta, setEnhMode,
    setComposerBlocks,
  } = editor;

  const [showSave, setShowSave] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editingVersionId, setEditingVersionId] = useState(null);
  const [saveTargetId, setSaveTargetId] = useState(null);
  const [saveSourceEntry, setSaveSourceEntry] = useState(null);
  const [saveTitle, setSaveTitle] = useState('');
  const [saveTags, setSaveTags] = useState([]);
  const [saveCollection, setSaveCollection] = useState('');
  const [changeNote, setChangeNote] = useState('');
  const [sourceNoteId, setSourceNoteId] = useState('');
  const [followUpOrigin, setFollowUpOriginState] = useState(null);
  const setFollowUpOrigin = value => setFollowUpOriginState(normalizeFollowUpOrigin(value));
  const [lastSaveReceipt, setLastSaveReceipt] = useState(null);
  const [showDiff, setShowDiff] = useState(false);
  const [sharedHashPending, setSharedHashPending] = useState(hasSharedPayloadHash);
  const [sharedHash, setSharedHash] = useState(() => typeof window === 'undefined' ? '' : window.location.hash);
  const [showNewColl, setShowNewColl] = useState(false);
  const [newCollName, setNewCollName] = useState('');
  const [varVals, setVarValsState] = useState({});
  const [showVarForm, setShowVarForm] = useState(false);
  const [pendingTemplate, setPendingTemplate] = useState(null);
  const [pendingTemplateTarget, setPendingTemplateTarget] = useState('editor');
  const templateLoadReqRef = useRef(0);
  const activeEntryRef = useRef(null);
  const varValsRef = useRef({});
  const sharedHashHandledRef = useRef(false);
  const observedHashRef = useRef(sharedHash);
  // HashRouter changes ordinary routes with history.replaceState, which does
  // not emit hashchange. A later identical share link is still a new import.
  const currentHash = typeof window === 'undefined' ? '' : window.location.hash;
  if (!hasSharedPayloadHash(currentHash)) observedHashRef.current = currentHash;
  // Changing the hash fires popstate synchronously, but hashchange is queued as
  // a separate task. React Router can re-render from popstate and route sync can
  // replace an unhandled #share=/#pack= fragment with #/ before hashchange runs.
  // Record the fragment during popstate, while it is still in the URL, and keep
  // a synchronous flag so route sync leaves an unhandled fragment alone.
  const sharedHashPendingRef = useRef(sharedHashPending);
  const sharedHashRef = useRef(sharedHash);
  useEffect(() => {
    const observeHash = (event) => {
      const hash = window.location.hash;
      // A hashchange delivered after route sync already rewrote the URL back to
      // #/ must not discard a fragment captured synchronously on popstate.
      if (event?.type === 'hashchange' && !hasSharedPayloadHash(hash)
        && sharedHashPendingRef.current && hasSharedPayloadHash(sharedHashRef.current)) return;
      if (hasSharedPayloadHash(hash) && hash === observedHashRef.current) return;
      observedHashRef.current = hash;
      sharedHashHandledRef.current = false;
      const pending = hasSharedPayloadHash(hash);
      sharedHashPendingRef.current = pending;
      sharedHashRef.current = hash;
      setSharedHash(hash);
      setSharedHashPending(pending);
    };
    window.addEventListener('popstate', observeHash);
    window.addEventListener('hashchange', observeHash);
    return () => {
      window.removeEventListener('popstate', observeHash);
      window.removeEventListener('hashchange', observeHash);
    };
  }, []);
  const markSharedHashHandled = () => {
    sharedHashPendingRef.current = false;
    setSharedHashPending(false);
  };
  const pendingSaveRef = useRef(null);
  const saveContextRef = useRef(0);
  const loadedDraftRevision = useRef(0);
  const editorTitleBeforeDetailsRef = useRef(null);

  const setVarVals = (valueOrUpdater) => {
    const next = typeof valueOrUpdater === 'function'
      ? valueOrUpdater(varValsRef.current)
      : valueOrUpdater;
    const normalized = next && typeof next === 'object' ? next : {};
    varValsRef.current = normalized;
    setVarValsState(normalized);
  };

  const sessionRestored = useSessionRestore({
    setRaw, setEnhanced, setVariants, setNotes, setResultMeta, setTab, setEnhMode,
    setEditingId, setEditingVersionId, setSaveTitle, setSaveTags, setSaveCollection, setSourceNoteId, setFollowUpOrigin,
  });
  const draftCheckpoint = useSessionSave({
    raw, enhanced, variants, notes, resultMeta, tab, enhMode,
    editingId, editingVersionId, saveTitle, saveTags, saveCollection, sourceNoteId, followUpOrigin,
  }, sessionRestored);

  // The Library fills `enhanced` with the source text when a prompt was never
  // refined. That copy is not a result, so it follows edits to the source. Left
  // alone it would freeze the old text, and Save and Copy would keep using it.
  // Opening another prompt or version starts over from what that one holds.
  const openPrompt = `${editingId || ''}:${editingVersionId || ''}`;
  const sourceCopyRef = useRef({ openPrompt, raw, enhanced });
  useEffect(() => {
    const before = sourceCopyRef.current;
    const isSourceCopy = before.openPrompt === openPrompt
      && before.raw === before.enhanced && enhanced === before.enhanced
      && !variants?.length && !resultMeta?.runId;
    if (enhanced && raw !== before.raw && isSourceCopy) {
      sourceCopyRef.current = { openPrompt, raw, enhanced: raw };
      setEnhanced(raw);
      setResultMeta?.(null);
      return;
    }
    sourceCopyRef.current = { openPrompt, raw, enhanced };
  }, [raw, enhanced, variants, resultMeta, openPrompt]);

  useEffect(() => {
    if (!sessionRestored || sharedHashHandledRef.current) return;
    // Prefer the fragment recorded synchronously on arrival: state can lag
    // behind when route sync rewrote the URL before this effect ran.
    const hash = sharedHashPendingRef.current && hasSharedPayloadHash(sharedHashRef.current)
      ? sharedHashRef.current
      : sharedHash;
    if (hash.startsWith('#pack=')) {
      if (!lib.libReady) return;
      markSharedHashHandled();
      const pack = decodePackShare(hash.slice(6));
      if (!pack) {
        sharedHashHandledRef.current = true;
        notify('Shared pack is invalid.');
        return;
      }
      sharedHashHandledRef.current = true;
      void importPresetPack(pack, {
        load: async () => lib.library,
        save: async (library) => {
          lib.setLibrary(library);
          return true;
        },
      }).then((result) => {
        setTab('library');
        notify(`Shared pack loaded: ${result.imported.length} imported, ${result.skipped.length} skipped.`);
      }).catch(() => notify('Shared pack could not be imported.'));
      return;
    }
    if (!hash.startsWith('#share=')) return;
    markSharedHashHandled();
    sharedHashHandledRef.current = true;

    const decoded = decodeShare(hash.slice(7));
    const normalized = normalizeEntry({ ...decoded, id: crypto.randomUUID() });
    if (!normalized) {
      notify('Shared prompt is invalid.');
      return;
    }

    if (raw.trim() || enhanced.trim() || variants.length || notes.trim() || editingId) {
      const snapshot = {
        reason: 'shared-import',
        editor: { raw, enhanced, variants, notes, resultMeta, enhMode, cursor: editor.cursor },
        persistence: { editingId, editingVersionId, saveTitle, saveTags, saveCollection, changeNote, sourceNoteId, followUpOrigin },
        resultTab: 'improved', workspaceView: 'editor',
      };
      if (!ui.onDisplaceDraft || ui.onDisplaceDraft(snapshot) === false) {
        notify('Shared prompt was not loaded because the current draft could not be preserved.');
        return;
      }
    }
    clearPersistenceState();
    setLastSaveReceipt(null);
    setTab('editor');
    setRaw(normalized.original);
    setEnhanced(normalized.enhanced);
    setVariants(normalized.variants || []);
    setNotes(normalized.notes || '');
    setResultMeta?.(normalized.resultMeta || null);
    setSaveTags(normalized.tags || []);
    setSaveTitle(normalized.title || '');
    setSourceNoteId(normalized.sourceNoteId || '');
    setShowSave(true);
    notify('Shared prompt loaded!');
  }, [lib.libReady, sessionRestored, sharedHash, sharedHashPending]);

  const copy = async (text, msg = 'Copied!') => {
    const value = ensureString(text);
    if (!value) {
      notify('Nothing to copy');
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      notify(msg);
    } catch (error) {
      try {
        const el = document.createElement('textarea');
        el.value = value;
        el.style.cssText = 'position:fixed;top:-9999px;opacity:0';
        document.body.appendChild(el);
        el.focus();
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        notify(msg);
      } catch (fallbackError) {
        notify(normalizeError(fallbackError, 'clipboard').userMessage || 'Copy unavailable');
      }
    }
  };

  const resetTemplateFlow = () => {
    setVarVals({});
    setShowVarForm(false);
    setPendingTemplate(null);
    setPendingTemplateTarget('editor');
  };

  const restoreEditorTitle = () => {
    if (editorTitleBeforeDetailsRef.current !== null) {
      setSaveTitle(editorTitleBeforeDetailsRef.current);
      editorTitleBeforeDetailsRef.current = null;
    }
  };

  const closeSavePanel = () => {
    saveContextRef.current += 1;
    restoreEditorTitle();
    setShowSave(false);
    setSaveTargetId(null);
    setSaveSourceEntry(null);
    setChangeNote('');
    setShowNewColl(false);
    setNewCollName('');
  };

  const openSavePanel = (entry = null) => {
    saveContextRef.current += 1;
    const explicitEntry = entry ? normalizeEntry(entry) : null;
    const loadedEntry = editingId ? lib.library.find((item) => item.id === editingId) || null : null;
    const activeEntry = explicitEntry || loadedEntry || activeEntryRef.current;
    const source = activeEntry?.enhanced || enhanced || raw;
    const samePrompt = !explicitEntry || explicitEntry.id === editingId;
    if (!samePrompt && editorTitleBeforeDetailsRef.current === null) {
      editorTitleBeforeDetailsRef.current = saveTitle;
    }
    setSaveTitle(current => samePrompt && ensureString(current).trim()
      ? current : activeEntry?.title || suggestTitleFromText(source));
    setSaveTargetId(activeEntry?.id || null);
    setSaveSourceEntry(explicitEntry);
    if (activeEntry) {
      setSaveTags(activeEntry.tags || []);
      setSaveCollection(activeEntry.collection || '');
      setSourceNoteId(activeEntry.sourceNoteId || '');
    } else {
      setSaveTags([]);
      setSaveCollection('');
      setSourceNoteId('');
    }
    setChangeNote('');
    setShowNewColl(false);
    setNewCollName('');
    setShowSave(true);
  };

  const routeResolvedEntry = (entry, target = 'editor') => {
    const normalized = normalizeEntry(entry);
    if (!normalized) return;

    if (target === 'editor') {
      saveContextRef.current += 1;
      loadedDraftRevision.current += 1;
      editorTitleBeforeDetailsRef.current = null;
      activeEntryRef.current = normalized;
      setEditingId(normalized.id);
      setEditingVersionId(normalized.currentVersionId);
      setFollowUpOrigin(normalized.metadata?.followUpOrigin);
      setRaw(normalized.original);
      setEnhanced(normalized.enhanced);
      setVariants(normalized.variants || []);
      setNotes(normalized.notes || '');
      setResultMeta?.(normalized.resultMeta || null);
      setSaveTags(normalized.tags || []);
      setSaveTitle(normalized.title);
      setSaveCollection(normalized.collection || '');
      setSourceNoteId(normalized.sourceNoteId || '');
      setShowSave(false);
      setSaveTargetId(null);
      setSaveSourceEntry(null);
      setShowDiff(false);
      if (typeof lib.bumpUse === 'function') {
        lib.bumpUse(normalized.id);
      }
      if (typeof lib.trackRecentAccess === 'function') {
        lib.trackRecentAccess(normalized.id);
      }
      setTab('editor');
      notify('Loaded into editor!');
      return;
    }

    if (target === 'ab:a' || target === 'ab:b') {
      const side = target.slice(-1);
      const promptText = normalized.enhanced || normalized.original;
      if (!promptText.trim() || typeof setABVariant !== 'function') return;
      setABVariant(side, promptText, { entryId: normalized.id, title: normalized.title });
      if (typeof lib.bumpUse === 'function') {
        lib.bumpUse(normalized.id);
      }
      if (typeof lib.trackRecentAccess === 'function') {
        lib.trackRecentAccess(normalized.id);
      }
      setTab('abtest');
      notify(`Loaded ${normalized.title || 'prompt'} into Variant ${side.toUpperCase()}`);
    }
  };

  // Fill every string the editor actually shows. The Write input is `original`.
  // The output box is the selected result candidate, which normalizeEntry builds
  // from the unfilled template before this fill, so updating `enhanced` alone
  // leaves both boxes on the placeholders while session state holds the fill.
  const buildResolvedEntry = (entry, values) => {
    const normalized = normalizeEntry(entry);
    if (!normalized) return null;
    const fill = (text) => fillTemplateVars(text, values);
    const variants = (normalized.variants || []).map((variant) => ({
      ...variant,
      content: fill(variant?.content || ''),
    }));
    // Revert matches these spans exactly against the candidate. Leaving the
    // placeholders here makes Accept/Revert miss the filled text, and reapply
    // can put the placeholder back into the draft.
    const sourceMeta = normalized.resultMeta && typeof normalized.resultMeta === 'object' ? normalized.resultMeta : null;
    const resultMeta = sourceMeta
      ? {
        ...sourceMeta,
        ...(Array.isArray(sourceMeta.candidates) ? {
          candidates: sourceMeta.candidates.map((candidate) => ({
            ...candidate,
            content: fill(candidate?.content || ''),
          })),
        } : {}),
        ...(Array.isArray(sourceMeta.reversibleEdits) ? {
          reversibleEdits: sourceMeta.reversibleEdits.map((edit) => (
            edit && typeof edit === 'object'
              ? { ...edit, before: fill(edit.before || ''), after: fill(edit.after || '') }
              : edit
          )),
        } : {}),
        ...(Array.isArray(sourceMeta.assumptions) ? {
          assumptions: sourceMeta.assumptions.map((assumption) => (
            assumption && typeof assumption === 'object'
              ? { ...assumption, addedText: fill(assumption.addedText || '') }
              : assumption
          )),
        } : {}),
      }
      : sourceMeta;
    return {
      ...normalized,
      original: fill(normalized.original),
      enhanced: fill(normalized.enhanced),
      variants,
      resultMeta,
    };
  };

  const applyEntry = (entry) => {
    routeResolvedEntry(entry, 'editor');
  };

  const detachFilledDraft = (resolved) => {
    // The filled text is a new unsaved draft. Clearing the source id (and the
    // snapshot save would copy versions from) makes Save create a new prompt.
    // The template keeps its experiment, scratch note, and follow-up origin:
    // a surviving runId would reassign that eval run to the new prompt.
    activeEntryRef.current = null;
    setEditingId(null);
    setEditingVersionId(null);
    setSaveTargetId(null);
    setSaveSourceEntry(null);
    setSourceNoteId('');
    setFollowUpOrigin(null);
    const meta = resolved?.resultMeta;
    if (meta && typeof meta === 'object') {
      setResultMeta?.({ ...meta, runId: '' });
    }
  };

  const applyTemplateWithVals = (entry, values, target = 'editor') => {
    const resolved = buildResolvedEntry(entry, values);
    if (!resolved) return;
    routeResolvedEntry(resolved, target);
    if (target === 'editor') detachFilledDraft(resolved);
  };

  const resolveEntryForTarget = async (entry, target = 'editor') => {
    const vars = extractVars(entry?.enhanced);
    if (vars.length === 0) {
      routeResolvedEntry(entry, target);
      return;
    }

    const reqId = templateLoadReqRef.current + 1;
    templateLoadReqRef.current = reqId;
    const ghostVars = vars.filter(isGhostVar);
    const manualVars = vars.filter((name) => !isGhostVar(name));
    const ghostVals = await resolveGhostVars(ghostVars);
    if (reqId !== templateLoadReqRef.current) return;

    if (manualVars.length === 0) {
      resetTemplateFlow();
      applyTemplateWithVals(entry, ghostVals, target);
      return;
    }

    setPendingTemplate(entry);
    setPendingTemplateTarget(target);
    setVarVals({
      ...Object.fromEntries(manualVars.map((name) => [name, ''])),
      ...ghostVals,
    });
    setShowVarForm(true);
  };

  const loadEntry = async (entry) => {
    await resolveEntryForTarget(entry, 'editor');
  };

  const deleteEntry = (entryId) => {
    const deletedSource = activeEntryRef.current?.id === entryId
      ? activeEntryRef.current
      : lib.library.find(entry => entry.id === entryId) || null;
    if (typeof lib.del !== 'function' || !lib.del(entryId)) return false;
    if (editingId !== entryId) return true;
    saveContextRef.current += 1;

    // Preserve the visible draft so it can be saved as a new prompt, but never
    // leave a deleted record ID as the active save target. The ID-less source
    // snapshot keeps versions, test cases, and metadata available to recovery.
    activeEntryRef.current = deletedSource ? { ...deletedSource, id: null } : null;
    setEditingId(null);
    setEditingVersionId(null);
    setSaveTargetId(current => current === entryId ? null : current);
    setSaveSourceEntry(current => current?.id === entryId ? null : current);
    setShowSave(false);
    setChangeNote('');
    return true;
  };

  const restoreEntryVersion = (entryId, version) => {
    if (typeof lib.restoreVersion !== 'function') return null;
    const restoredEntry = normalizeEntry(lib.restoreVersion(entryId, version));
    if (!restoredEntry || editingId !== restoredEntry.id) return restoredEntry;
    saveContextRef.current += 1;
    loadedDraftRevision.current += 1;

    // Restoration already wrote the library record. Synchronize the loaded
    // editor without routing through the normal load path, which would bump
    // usage and emit an unrelated "Loaded" notification.
    activeEntryRef.current = restoredEntry;
    setEditingId(restoredEntry.id);
    setEditingVersionId(restoredEntry.currentVersionId);
    setRaw(restoredEntry.original);
    setEnhanced(restoredEntry.enhanced);
    setVariants(restoredEntry.variants || []);
    setNotes(restoredEntry.notes || '');
    setResultMeta?.(restoredEntry.resultMeta || null);
    setSaveTitle(restoredEntry.title || '');
    setSaveTags(restoredEntry.tags || []);
    setSaveCollection(restoredEntry.collection || '');
    setSourceNoteId(restoredEntry.sourceNoteId || '');
    setSaveTargetId(null);
    setSaveSourceEntry(null);
    setChangeNote('');
    setShowSave(false);
    setShowDiff(false);
    return restoredEntry;
  };

  const sendEntryToABTest = async (entry, side) => {
    await resolveEntryForTarget(entry, `ab:${side}`);
  };

  const applyTemplate = () => {
    if (!pendingTemplate) return;
    applyTemplateWithVals(pendingTemplate, varValsRef.current, pendingTemplateTarget);
    resetTemplateFlow();
  };

  const skipTemplate = () => {
    if (!pendingTemplate) return;
    routeResolvedEntry(pendingTemplate, pendingTemplateTarget);
    resetTemplateFlow();
  };

  const doSave = (onSaved, overrides = {}) => {
    if (pendingSaveRef.current) return overrides.autosave ? null : pendingSaveRef.current;
    const saveContext = saveContextRef.current;
    setLastSaveReceipt(null);
    const contentSource = saveSourceEntry ? normalizeEntry(saveSourceEntry) : null;
    const originalValue = Object.prototype.hasOwnProperty.call(overrides, 'rawOverride')
      ? overrides.rawOverride
      : (contentSource?.original ?? raw);
    const enhancedValue = Object.prototype.hasOwnProperty.call(overrides, 'enhancedOverride')
      ? overrides.enhancedOverride
      : (contentSource?.enhanced ?? enhanced);
    const variantsValue = Object.prototype.hasOwnProperty.call(overrides, 'variantsOverride')
      ? overrides.variantsOverride
      : (contentSource?.variants ?? variants);
    const notesValue = Object.prototype.hasOwnProperty.call(overrides, 'notesOverride')
      ? overrides.notesOverride
      : (contentSource?.notes ?? notes);
    const resultMetaValue = Object.prototype.hasOwnProperty.call(overrides, 'resultMetaOverride')
      ? overrides.resultMetaOverride
      : (contentSource?.resultMeta ?? resultMeta);
    const result = normalizeResultMeta(resultMetaValue, { enhanced: contentSource?.enhanced ?? enhanced, variants: variantsValue });
    const candidate = result.candidates.find(item => item.id === result.selectedCandidateId);
    // A save can write different text from the reviewed result.
    // Capture the actual request before awaiting storage, never the later editor.
    const resultSnapshot = enhancedValue && enhancedValue === candidate?.content ? {
      raw: originalValue, content: enhancedValue, candidateId: candidate.id,
      label: candidate.label, runId: result.runId,
    } : null;
    const tagsValue = Object.prototype.hasOwnProperty.call(overrides, 'tagsOverride')
      ? overrides.tagsOverride
      : saveTags;
    const targetId = Object.prototype.hasOwnProperty.call(overrides, 'targetId')
      ? overrides.targetId
      : (saveTargetId ?? editingId);
    const stamped = profileSendRef
      ? profileSaveStamp(profileSendRef.current?.profile, {
        disabled: Boolean(profileSendRef.current?.disabled),
        isNew: !targetId || overrides.copyAsNew === true,
        tags: tagsValue,
      })
      : { tags: tagsValue };
    const titleValue = Object.prototype.hasOwnProperty.call(overrides, 'titleOverride')
      ? overrides.titleOverride
      : saveTitle;
    let collectionValue = Object.prototype.hasOwnProperty.call(overrides, 'collectionOverride')
      ? overrides.collectionOverride
      : saveCollection;
    // Free plans can't assign collections, but saving an edit must not strip
    // the membership an entry already has, so upgrading restores it intact.
    if (overrides.preserveExistingCollection === true && targetId && overrides.copyAsNew !== true) {
      const existingEntry = lib.library?.find(entry => entry.id === targetId);
      if (existingEntry && typeof existingEntry.collection === 'string') {
        collectionValue = existingEntry.collection;
      }
    }
    const metadata = {
      ...(contentSource?.metadata || lib.library?.find(entry => entry.id === targetId)?.metadata || activeEntryRef.current?.metadata || {}),
      ...(followUpOrigin && !contentSource ? { followUpOrigin } : {}),
    };
    const saved = lib.doSave({
      ...(overrides.autosave ? { autosave: true } : {}),
      raw: originalValue,
      enhanced: enhancedValue,
      variants: variantsValue,
      notes: notesValue,
      resultMeta: resultMetaValue,
      tags: normalizeTagList(stamped.tags),
      ...(profileSendRef ? { profileId: stamped.profileId, profileName: stamped.profileName } : {}),
      title: titleValue,
      collection: collectionValue,
      editingId: targetId,
      expectedVersionId: contentSource?.currentVersionId || (targetId === editingId ? editingVersionId : null),
      changeNote,
      metadata,
      sourceEntry: contentSource || activeEntryRef.current,
      sourceNoteId: contentSource?.sourceNoteId ?? sourceNoteId,
      savedFromDeletedTarget: Boolean(!contentSource && activeEntryRef.current && !activeEntryRef.current.id),
      copyAsNew: overrides.copyAsNew === true,
    });
    const completeSave = (saved) => {
      // The saved snapshot remains valid, but must not relink a newer draft or
      // close another prompt's panel after the user changes editing context.
      if (saveContext !== saveContextRef.current) return saved;
      // A rejected write returns null; keep the save panel and buffers so the
      // user can retry or copy instead of losing the draft to a false success.
      if (!saved?.id) return saved;
      if (saved?.id) {
        activeEntryRef.current = {
          ...(contentSource || activeEntryRef.current || {}),
          id: saved.id,
          title: saved.title || titleValue,
          original: originalValue,
          enhanced: enhancedValue,
          variants: variantsValue,
          notes: notesValue,
          resultMeta: resultMetaValue,
          tags: tagsValue,
          collection: collectionValue,
          sourceNoteId: contentSource?.sourceNoteId ?? sourceNoteId,
          metadata,
        };
        if (!contentSource) {
          setEditingId(saved.id);
          setEditingVersionId(saved.versionId || null);
        }
        if (overrides.autosave) {
          setSaveTitle(current => current === saveTitle ? (saved.title || titleValue) : current);
        } else {
          setSaveTitle(saved.title || titleValue);
        }
        const savedSourceNoteId = contentSource?.sourceNoteId ?? sourceNoteId;
        const receipt = createSaveReceipt(saved, {
          action: targetId && saved.savedAsNew !== true ? 'version' : 'new',
          sourceNoteId: savedSourceNoteId,
        });
        setLastSaveReceipt({ ...receipt, resultSnapshot });
        if (savedSourceNoteId) linkScratchNoteToPrompt(savedSourceNoteId, saved.id);
        if (resultMetaValue?.runId) {
          void linkEvalRunToPrompt(resultMetaValue.runId, saved.id, saved.versionId)
            .then(() => typeof onSaved === 'function' && onSaved(saved.id));
        } else if (typeof onSaved === 'function') {
          onSaved(saved.id);
        }
      }
      if (overrides.autosave) return saved;
      restoreEditorTitle();
      setSaveTargetId(null);
      setSaveSourceEntry(null);
      setChangeNote('');
      setSourceNoteId('');
      setShowSave(false);
      return saved;
    };
    if (!saved?.then) return completeSave(saved);
    pendingSaveRef.current = saved.then(completeSave).finally(() => { pendingSaveRef.current = null; });
    return pendingSaveRef.current;
  };

  const addToComposer = (entry) => {
    setComposerBlocks((prev) => [
      ...prev,
      { id: crypto.randomUUID(), label: entry.title, content: entry.enhanced, sourceId: entry.id,
        ...(entry.metadata?.followUpOrigin ? { followUpOrigin: normalizeFollowUpOrigin(entry.metadata.followUpOrigin) } : {}) },
    ]);
    if (typeof lib.bumpUse === 'function') {
      lib.bumpUse(entry.id);
    }
    if (typeof lib.trackRecentAccess === 'function') {
      lib.trackRecentAccess(entry.id);
    }
    notify('Added to Composer!');
  };

  const clearPersistenceState = () => {
    saveContextRef.current += 1;
    templateLoadReqRef.current += 1;
    activeEntryRef.current = null;
    editorTitleBeforeDetailsRef.current = null;
    setFollowUpOrigin(null);
    setSourceNoteId('');
    setShowSave(false);
    setEditingId(null);
    setEditingVersionId(null);
    setSaveTargetId(null);
    setSaveSourceEntry(null);
    setSaveTitle('');
    setSaveTags([]);
    setSaveCollection('');
    setChangeNote('');
    setShowDiff(false);
    setShowNewColl(false);
    setNewCollName('');
    resetTemplateFlow();
  };

  return {
    showSave, setShowSave,
    followUpOrigin, setFollowUpOrigin,
    editingId, setEditingId, editingVersionId, setEditingVersionId,
    saveTargetId,
    hasPanelSaveSource: Boolean(saveSourceEntry),
    saveTitle, setSaveTitle,
    saveTags, setSaveTags,
    saveCollection, setSaveCollection,
    changeNote, setChangeNote,
    sourceNoteId, setSourceNoteId,
    lastSaveReceipt,
    dismissSaveReceipt: () => setLastSaveReceipt(null),
    showDiff, setShowDiff,
    sharedHashPending, sharedHashPendingRef, draftCheckpoint, sessionRestored, loadedDraftRevision: loadedDraftRevision.current,
    showNewColl, setShowNewColl,
    newCollName, setNewCollName,
    varVals, setVarVals,
    showVarForm, setShowVarForm,
    pendingTemplate,
    copy,
    closeSavePanel,
    openSavePanel,
    doSave,
    applyEntry,
    loadEntry,
    deleteEntry,
    restoreEntryVersion,
    sendEntryToABTest,
    applyTemplate,
    skipTemplate,
    addToComposer,
    clearPersistenceState,
  };
}
