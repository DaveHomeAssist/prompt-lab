import { useState } from 'react';
import { ARTWORK_COLORS } from './lib/artworkColors.js';

export default function CustomLabelsPanel({ labels = [], active = '', onCreate, onRename, onRecolor, onFilter }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState('ember');
  const [editing, setEditing] = useState('');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const create = async () => {
    const result = await onCreate?.({ name, color });
    if (result?.ok === false) { setError(result.error || 'The label was not saved.'); return; }
    setName(''); setError('');
  };
  return <section className="pl-custom-labels" data-testid="custom-labels" aria-label="Custom labels">
    <p className="pl-eyebrow">Labels</p>
    <div className="pl-custom-label-row">
      <input aria-label="New label name" value={name} placeholder="Label name" onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); create(); } }} />
      <button type="button" onClick={create}>Add label</button>
    </div>
    <div className="pl-artwork-colors" role="group" aria-label="New label color">
      {ARTWORK_COLORS.map((swatch) => <button key={swatch.id} type="button" aria-label={`New label color ${swatch.label}`} aria-pressed={color === swatch.id} onClick={() => setColor(swatch.id)}><span className="pl-artwork-swatch" data-artwork-color={swatch.id} aria-hidden="true" /><span>{swatch.label}</span></button>)}
    </div>
    {labels.map((label) => <div key={label.id} className="pl-custom-label-row">
      <button type="button" aria-pressed={active === label.name} onClick={() => onFilter?.(active === label.name ? '' : label.name)}>
        <span className="pl-label-chip" data-label-color={label.color}><span className="pl-label-dot" />{label.name}</span>
      </button>
      {editing === label.id
        ? <><input aria-label={`Rename ${label.name}`} value={draft} onChange={(event) => setDraft(event.target.value)} /><button type="button" onClick={async () => { const result = await onRename?.(label.id, draft); if (result?.ok === false) { setError(result.error); return; } setEditing(''); setError(''); }}>Save label name</button></>
        : <button type="button" onClick={() => { setEditing(label.id); setDraft(label.name); }}>Rename</button>}
      <select aria-label={`Color for ${label.name}`} value={label.color} onChange={(event) => onRecolor?.(label.id, event.target.value)}>
        {ARTWORK_COLORS.map((swatch) => <option key={swatch.id} value={swatch.id}>{swatch.label}</option>)}
      </select>
    </div>)}
    {labels.length === 0 && <small>Name a label and pair it with a color. It shows on prompt cards and can filter the library.</small>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
