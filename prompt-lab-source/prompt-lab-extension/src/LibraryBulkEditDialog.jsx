import { useMemo, useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ARTWORK_COLORS } from './lib/artworkColors.js';
import { ARTWORK_ICONS } from './lib/libraryPresentation.js';
import { describeBulkPatch, mixedField, patchIsEmpty, selectionSnapshots } from './lib/bulkLibraryEdit.js';
import Ic from './icons.jsx';

const EMPTY = {
  changeArtwork: false, clearArtwork: false, icon: '', emoji: '', color: '',
  addTags: '', removeTags: [],
  changeOwner: false, owner: '',
  changePurpose: false, purpose: '',
  changeStatus: false, status: '',
  changeRisk: false, riskLevel: '',
  changeCompatibility: false, compatibility: '',
  addLabels: [],
};

export default function LibraryBulkEditDialog({ entries, labels = [], onClose, onApply }) {
  const [draft, setDraft] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialogRef = useRef(null);
  const snapshots = useMemo(() => selectionSnapshots(entries), [entries]);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    try { if (!dialog.open) dialog.showModal(); }
    catch { dialog.setAttribute('open', ''); }
    return () => { if (typeof dialog.close === 'function' && dialog.open) dialog.close(); };
  }, []);
  const owner = mixedField(entries, (entry) => entry.metadata?.owner || '');
  const purpose = mixedField(entries, (entry) => entry.metadata?.purpose || '');
  const status = mixedField(entries, (entry) => entry.metadata?.status || '');
  const risk = mixedField(entries, (entry) => entry.metadata?.riskLevel || '');
  const compatibility = mixedField(entries, (entry) => (entry.metadata?.compatibility || []).join(', '));
  const sharedTags = [...new Set(entries.flatMap((entry) => entry.tags || []))];
  const set = (patch) => setDraft((current) => ({ ...current, ...patch }));
  const patch = {};
  if (draft.changeArtwork) {
    patch.artwork = draft.clearArtwork
      ? { clear: true }
      : { ...(draft.icon ? { icon: draft.icon } : {}), ...(draft.emoji ? { emoji: draft.emoji } : {}), ...(draft.color ? { color: draft.color } : {}) };
  }
  const addTags = [...draft.addTags.split(',').map((tag) => tag.trim()).filter(Boolean), ...draft.addLabels];
  if (addTags.length) patch.addTags = addTags;
  if (draft.removeTags.length) patch.removeTags = draft.removeTags;
  const metadata = {};
  if (draft.changeOwner) metadata.owner = draft.owner;
  if (draft.changePurpose) metadata.purpose = draft.purpose;
  if (draft.changeStatus) metadata.status = draft.status;
  if (draft.changeRisk) metadata.riskLevel = draft.riskLevel;
  if (draft.changeCompatibility) metadata.compatibility = draft.compatibility;
  if (Object.keys(metadata).length) patch.metadata = metadata;
  if (draft.addLabels.length) {
    patch.labelColors = Object.fromEntries(draft.addLabels.map((name) => [name, labels.find((label) => label.name === name)?.color || 'slate']));
  }
  const preview = describeBulkPatch(entries, patch);
  const apply = async () => {
    setBusy(true); setError('');
    try {
      const result = await onApply({ patch, snapshots });
      if (result?.ok === false) {
        setError(result.reason === 'stale'
          ? 'Some selected prompts changed before this edit was saved. The form is still here. Review and try again.'
          : 'The edit was not saved. Selected prompts stay as they were, and this form keeps your changes.');
        return;
      }
      onClose();
    } finally { setBusy(false); }
  };
  return createPortal(<dialog ref={dialogRef} className="pl-org-dialog" aria-labelledby="bulk-edit-title" data-testid="bulk-edit-dialog" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
    <form method="dialog" onSubmit={(event) => { event.preventDefault(); apply(); }}>
      <header>
        <div><p className="pl-eyebrow">Selection</p><h2 id="bulk-edit-title">Edit {entries.length} {entries.length === 1 ? 'prompt' : 'prompts'}</h2></div>
        <button type="button" onClick={onClose} disabled={busy}>Close</button>
      </header>
      <p>Only the fields you turn on are written. Other fields and unselected prompts stay as they are.</p>
      <div className="pl-bulk-edit-grid">
        <label><span><input type="checkbox" checked={draft.changeArtwork} onChange={(event) => set({ changeArtwork: event.target.checked })} /> Artwork</span>
          {draft.changeArtwork && <span>
            <label><input type="checkbox" checked={draft.clearArtwork} onChange={(event) => set({ clearArtwork: event.target.checked })} /> Clear artwork</label>
            <select aria-label="Bulk icon" value={draft.icon} onChange={(event) => set({ icon: event.target.value, emoji: '' })}><option value="">Keep icon</option>{ARTWORK_ICONS.map((icon) => <option key={icon}>{icon}</option>)}</select>
            <input aria-label="Bulk emoji" value={draft.emoji} placeholder="One emoji" onChange={(event) => set({ emoji: event.target.value, icon: '' })} />
            <select aria-label="Bulk color" value={draft.color} onChange={(event) => set({ color: event.target.value })}><option value="">Keep color</option>{ARTWORK_COLORS.map((color) => <option key={color.id} value={color.id}>{color.label}</option>)}</select>
          </span>}
        </label>
        <label>Add tags<input aria-label="Bulk add tags" value={draft.addTags} placeholder="research, draft" onChange={(event) => set({ addTags: event.target.value })} /></label>
        {sharedTags.length > 0 && <fieldset><legend>Remove tags</legend>{sharedTags.map((tag) => <label key={tag}><input type="checkbox" checked={draft.removeTags.includes(tag)} onChange={(event) => set({ removeTags: event.target.checked ? [...draft.removeTags, tag] : draft.removeTags.filter((item) => item !== tag) })} /> {tag}</label>)}</fieldset>}
        {labels.length > 0 && <fieldset><legend>Labels</legend>{labels.map((label) => <label key={label.id}><input type="checkbox" checked={draft.addLabels.includes(label.name)} onChange={(event) => set({ addLabels: event.target.checked ? [...draft.addLabels, label.name] : draft.addLabels.filter((item) => item !== label.name) })} /> <span className="pl-label-chip" data-label-color={label.color}><span className="pl-label-dot" />{label.name}</span></label>)}</fieldset>}
        <label><span><input type="checkbox" checked={draft.changeOwner} onChange={(event) => set({ changeOwner: event.target.checked, owner: event.target.checked && !owner.mixed ? owner.value : draft.owner })} /> Owner {owner.mixed ? '(mixed)' : owner.value ? `· ${owner.value}` : ''}</span>{draft.changeOwner && <input aria-label="Bulk owner" value={draft.owner} onChange={(event) => set({ owner: event.target.value })} />}</label>
        <label><span><input type="checkbox" checked={draft.changePurpose} onChange={(event) => set({ changePurpose: event.target.checked, purpose: event.target.checked && !purpose.mixed ? purpose.value : draft.purpose })} /> Purpose {purpose.mixed ? '(mixed)' : ''}</span>{draft.changePurpose && <textarea aria-label="Bulk purpose" value={draft.purpose} onChange={(event) => set({ purpose: event.target.value })} />}</label>
        <label><span><input type="checkbox" checked={draft.changeStatus} onChange={(event) => set({ changeStatus: event.target.checked })} /> Status {status.mixed ? '(mixed)' : status.value ? `· ${status.value}` : ''}</span>{draft.changeStatus && <select aria-label="Bulk status" value={draft.status} onChange={(event) => set({ status: event.target.value })}><option value="">Not set</option><option value="draft">Draft</option><option value="active">Active</option><option value="deprecated">Deprecated</option></select>}</label>
        <label><span><input type="checkbox" checked={draft.changeRisk} onChange={(event) => set({ changeRisk: event.target.checked })} /> Risk {risk.mixed ? '(mixed)' : risk.value ? `· ${risk.value}` : ''}</span>{draft.changeRisk && <select aria-label="Bulk risk" value={draft.riskLevel} onChange={(event) => set({ riskLevel: event.target.value })}><option value="">Not set</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select>}</label>
        <label><span><input type="checkbox" checked={draft.changeCompatibility} onChange={(event) => set({ changeCompatibility: event.target.checked, compatibility: event.target.checked && !compatibility.mixed ? compatibility.value : draft.compatibility })} /> Compatibility {compatibility.mixed ? '(mixed)' : ''}</span>{draft.changeCompatibility && <input aria-label="Bulk compatibility" value={draft.compatibility} onChange={(event) => set({ compatibility: event.target.value })} />}</label>
      </div>
      <section aria-label="Bulk edit preview"><strong>Preview</strong><ul>{preview.map((line) => <li key={line}>{line}</li>)}</ul></section>
      {error && <p role="alert">{error}</p>}
      <div className="pl-org-actions">
        <button type="button" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="submit" disabled={busy || patchIsEmpty(patch)}><Ic n="Check" size={13} /> {busy ? 'Saving…' : 'Apply edits'}</button>
      </div>
    </form>
  </dialog>, document.body);
}
