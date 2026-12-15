import { useMemo, useState } from 'react';
import './LibraryPromptPreview.css';

const LATEST = 'latest';

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function formatSavedAt(value) {
  const time = Date.parse(value || '');
  return Number.isFinite(time) ? new Date(time).toLocaleString() : '';
}

/**
 * Everything the Library can show for a prompt, latest saved first.
 * Variants are alternate enhance candidates; versions are earlier saves
 * (`entry.versions` holds snapshots of past content, newest last).
 */
export function previewChoices(entry) {
  if (!entry) return [];
  const hasEnhanced = hasText(entry.enhanced);
  const choices = [{
    id: LATEST,
    group: 'latest',
    label: hasEnhanced ? 'Latest enhanced' : 'Original',
    text: hasEnhanced ? entry.enhanced : (entry.original || ''),
    fallback: !hasEnhanced,
  }];
  (Array.isArray(entry.variants) ? entry.variants : []).forEach((variant, index) => {
    if (!hasText(variant?.content)) return;
    choices.push({
      id: `variant:${variant.id || index}`,
      group: 'variants',
      label: variant.label || `Variant ${index + 1}`,
      text: variant.content,
    });
  });
  const versions = Array.isArray(entry.versions) ? entry.versions : [];
  for (let index = versions.length - 1; index >= 0; index -= 1) {
    const version = versions[index];
    const text = hasText(version?.enhanced) ? version.enhanced : (version?.original || '');
    if (!hasText(text)) continue;
    const savedAt = formatSavedAt(version.savedAt);
    choices.push({
      id: `version:${version.id || index}`,
      group: 'versions',
      label: `Version ${index + 1}${savedAt ? ` · ${savedAt}` : ''}`,
      text,
    });
  }
  return choices;
}

function copyLabel(choice) {
  if (choice.fallback) return 'Copy original';
  if (choice.group === 'variants') return 'Copy variant';
  if (choice.group === 'versions') return 'Copy version';
  return 'Copy enhanced';
}

/**
 * Primary Library pane: the selected prompt's latest saved enhanced text,
 * shown as soon as a prompt is selected. Falls back to the original when no
 * enhanced text exists. Other saved texts are a read-only pick; restoring
 * stays in Version history. Remount per prompt (key by id) so a pick never
 * carries over to another prompt.
 */
export default function LibraryPromptPreview({ entry, unsaved = false, onCopy }) {
  const choices = useMemo(() => previewChoices(entry), [entry]);
  const [choiceId, setChoiceId] = useState(LATEST);
  const shown = choices.find((choice) => choice.id === choiceId) || choices[0];
  if (!shown) return null;
  const isLatest = shown.id === LATEST;
  const variants = choices.filter((choice) => choice.group === 'variants');
  const versions = choices.filter((choice) => choice.group === 'versions');
  const showOriginal = isLatest && !shown.fallback && hasText(entry.original) && entry.original !== shown.text;

  return <div className="pl-inspector-content-view pl-library-prompt-preview">
    {unsaved && <p className="pl-library-preview-unsaved" role="status">
      <strong>Unsaved changes in the Editor.</strong> Showing the last saved text.
    </p>}
    {choices.length > 1 && <label className="pl-library-preview-picker">
      Showing
      <select value={shown.id} onChange={(event) => setChoiceId(event.target.value)}>
        <option value={LATEST}>{choices[0].label} (current)</option>
        {variants.length > 0 && <optgroup label="Variants">
          {variants.map((choice) => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
        </optgroup>}
        {versions.length > 0 && <optgroup label="Earlier versions">
          {versions.map((choice) => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
        </optgroup>}
      </select>
    </label>}
    <section aria-label="Prompt preview" data-preview-choice={shown.id}>
      <div>
        <h3>{shown.label}</h3>
        <button type="button" onClick={() => onCopy?.(shown.text)}>{copyLabel(shown)}</button>
      </div>
      {shown.fallback && <small className="pl-library-preview-note">No enhanced version yet. Showing the original prompt.</small>}
      {!isLatest && <small className="pl-library-preview-note">Viewing a saved {shown.group === 'variants' ? 'variant' : 'version'}. Restore earlier versions from Version history.</small>}
      <pre>{shown.text}</pre>
    </section>
    {showOriginal && <details className="pl-library-preview-original">
      <summary>Original prompt</summary>
      <section aria-label="Original prompt"><div><h3>Original</h3><button type="button" onClick={() => onCopy?.(entry.original)}>Copy original</button></div><pre>{entry.original}</pre></section>
    </details>}
  </div>;
}
