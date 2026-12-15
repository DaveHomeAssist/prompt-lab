import { safeArtworkColor, ARTWORK_COLORS } from './artworkColors.js';
import { cleanTypedTag } from './tagSuggestions.js';
import { normalizeTagList } from './tagSchema.js';

export const CUSTOM_LABELS_KEY = 'pl2-custom-labels';
export const LABEL_COLORS = ARTWORK_COLORS;

function storageOf(storage) {
  if (storage) return storage;
  if (typeof localStorage === 'undefined') return null;
  return localStorage;
}

export function normalizeLabels(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const labels = [];
  for (const item of value) {
    const name = cleanTypedTag(item?.name || '');
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    labels.push({
      id: String(item?.id || key).slice(0, 80),
      name,
      color: safeArtworkColor(item?.color) || 'slate',
    });
  }
  return labels;
}

export function readLabels(storage) {
  const store = storageOf(storage);
  try {
    return normalizeLabels(JSON.parse(store?.getItem(CUSTOM_LABELS_KEY) || '[]'));
  } catch {
    return [];
  }
}

export function writeLabels(labels, storage) {
  const store = storageOf(storage);
  if (!store) return false;
  try {
    store.setItem(CUSTOM_LABELS_KEY, JSON.stringify(normalizeLabels(labels)));
    return true;
  } catch {
    return false;
  }
}

export function createLabel(labels, { name, color } = {}) {
  const cleaned = cleanTypedTag(name);
  if (!cleaned) return { ok: false, error: 'Enter a label name up to 32 characters.', labels: normalizeLabels(labels) };
  const current = normalizeLabels(labels);
  if (current.some((label) => label.name.toLowerCase() === cleaned.toLowerCase())) {
    return { ok: false, error: `${cleaned} is already a label.`, labels: current };
  }
  const next = [...current, { id: cleaned.toLowerCase(), name: cleaned, color: safeArtworkColor(color) || 'ember' }];
  return { ok: true, error: '', labels: next, label: next.at(-1) };
}

export function renameLabel(labels, id, name) {
  const cleaned = cleanTypedTag(name);
  const current = normalizeLabels(labels);
  const target = current.find((label) => label.id === id);
  if (!target) return { ok: false, error: 'That label is no longer available.', labels: current };
  if (!cleaned) return { ok: false, error: 'Enter a label name up to 32 characters.', labels: current };
  if (current.some((label) => label.id !== id && label.name.toLowerCase() === cleaned.toLowerCase())) {
    return { ok: false, error: `${cleaned} is already a label.`, labels: current };
  }
  const next = current.map((label) => (label.id === id ? { ...label, name: cleaned } : label));
  return { ok: true, error: '', labels: next, label: next.find((label) => label.id === id), previousName: target.name };
}

export function recolorLabel(labels, id, color) {
  const safe = safeArtworkColor(color);
  const current = normalizeLabels(labels);
  if (!safe || !current.some((label) => label.id === id)) return { ok: false, error: 'Choose a label color.', labels: current };
  return { ok: true, error: '', labels: current.map((label) => (label.id === id ? { ...label, color: safe } : label)) };
}

export function labelColorFor(tag, labels = []) {
  const match = normalizeLabels(labels).find((label) => label.name.toLowerCase() === String(tag || '').toLowerCase());
  return match?.color || '';
}

export function entryMatchesLabel(entry, name) {
  const key = String(name || '').toLowerCase();
  return (entry?.tags || []).some((tag) => String(tag).toLowerCase() === key);
}

export function renameLabelOnEntry(entry, from, to) {
  const source = String(from || '').toLowerCase();
  const nextName = cleanTypedTag(to);
  if (!source || !nextName) return entry;
  const tags = normalizeTagList((entry.tags || []).map((tag) => (tag.toLowerCase() === source ? nextName : tag)));
  const colors = { ...(entry.metadata?.labelColors || {}) };
  const previous = Object.keys(colors).find((key) => key.toLowerCase() === source);
  if (previous) {
    colors[nextName] = colors[previous];
    if (previous !== nextName) delete colors[previous];
  }
  return { ...entry, tags, metadata: { ...(entry.metadata || {}), labelColors: colors } };
}

export function labelsFromEntries(entries = [], current = []) {
  const merged = [...normalizeLabels(current)];
  for (const entry of entries || []) {
    const catalog = Array.isArray(entry?.metadata?.labelCatalog) ? entry.metadata.labelCatalog : [];
    for (const label of normalizeLabels(catalog)) {
      if (!merged.some((item) => item.name.toLowerCase() === label.name.toLowerCase())) merged.push(label);
      else {
        const index = merged.findIndex((item) => item.name.toLowerCase() === label.name.toLowerCase());
        if (index >= 0 && label.color) merged[index] = { ...merged[index], color: label.color };
      }
    }
    const colors = entry?.metadata?.labelColors;
    if (!colors || typeof colors !== 'object') continue;
    for (const [name, color] of Object.entries(colors)) {
      const cleaned = cleanTypedTag(name);
      if (!cleaned) continue;
      const index = merged.findIndex((item) => item.name.toLowerCase() === cleaned.toLowerCase());
      if (index >= 0) merged[index] = { ...merged[index], color: safeArtworkColor(color) || merged[index].color };
      else merged.push({ id: cleaned.toLowerCase(), name: cleaned, color: safeArtworkColor(color) || 'slate' });
    }
  }
  return normalizeLabels(merged);
}

/** Copies the catalog onto one entry so a workspace export keeps unused labels. */
export function stampLabelCatalog(entry, labels) {
  if (!entry) return entry;
  return { ...entry, metadata: { ...(entry.metadata || {}), labelCatalog: normalizeLabels(labels) } };
}

export function withLabelColor(entry, name, color) {
  const cleaned = cleanTypedTag(name);
  if (!cleaned) return entry;
  return {
    ...entry,
    tags: normalizeTagList([...(entry.tags || []), cleaned]),
    metadata: {
      ...(entry.metadata || {}),
      labelColors: { ...(entry.metadata?.labelColors || {}), [cleaned]: safeArtworkColor(color) || 'slate' },
    },
  };
}
