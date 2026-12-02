import { safeArtwork } from './libraryPresentation.js';
import { normalizeTagList } from './tagSchema.js';
import { cleanTypedTag } from './tagSuggestions.js';
import { safeArtworkColor } from './artworkColors.js';

export const BULK_METADATA_FIELDS = Object.freeze(['owner', 'purpose', 'status', 'riskLevel', 'compatibility']);
const STATUSES = new Set(['', 'draft', 'active', 'deprecated']);
const RISKS = new Set(['', 'low', 'medium', 'high']);

export function entryRevision(entry) {
  return `${entry?.updatedAt || entry?.updated_at || ''}|${entry?.metadata?.libraryGeneration || ''}`;
}

export function selectionSnapshots(entries = []) {
  return entries.filter((entry) => entry?.id).map((entry) => ({ id: entry.id, revision: entryRevision(entry) }));
}

function clock(entry) {
  const value = entry?.updatedAt || entry?.updated_at || entry?.createdAt || 0;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Prefer the newer copy when memory and the stored library disagree. */
export function freshestEntries(memoryEntries = [], storedJson = '') {
  let stored = [];
  try { stored = JSON.parse(storedJson || '[]'); } catch { stored = []; }
  const storedMap = new Map((Array.isArray(stored) ? stored : []).filter((entry) => entry?.id).map((entry) => [entry.id, entry]));
  const seen = new Set();
  const merged = memoryEntries.map((entry) => {
    seen.add(entry.id);
    const disk = storedMap.get(entry.id);
    if (!disk) return entry;
    return clock(disk) > clock(entry) ? disk : entry;
  });
  for (const [id, disk] of storedMap) {
    if (!seen.has(id)) merged.push(disk);
  }
  return merged;
}

export function staleSelectionIds(snapshots = [], freshEntries = []) {
  const fresh = new Map(freshEntries.filter((entry) => entry?.id).map((entry) => [entry.id, entry]));
  return snapshots.filter((snapshot) => !fresh.has(snapshot.id) || entryRevision(fresh.get(snapshot.id)) !== snapshot.revision).map((snapshot) => snapshot.id);
}

export function mixedField(entries, read) {
  const values = entries.map((entry) => read(entry));
  const first = JSON.stringify(values[0] ?? '');
  const mixed = values.some((value) => JSON.stringify(value ?? '') !== first);
  return { mixed, value: mixed ? null : (values[0] ?? '') };
}

function cleanText(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

export function sanitizeBulkPatch(patch = {}) {
  const next = {};
  if (patch.artwork && typeof patch.artwork === 'object') {
    const artwork = {};
    if (patch.artwork.clear) artwork.clear = true;
    if (typeof patch.artwork.icon === 'string') artwork.icon = patch.artwork.icon;
    if (typeof patch.artwork.emoji === 'string') artwork.emoji = patch.artwork.emoji;
    if (typeof patch.artwork.image === 'string') artwork.image = patch.artwork.image;
    if (patch.artwork.color === '' || safeArtworkColor(patch.artwork.color)) artwork.color = patch.artwork.color === '' ? '' : safeArtworkColor(patch.artwork.color);
    if (Object.keys(artwork).length) next.artwork = artwork;
  }
  const addTags = normalizeTagList(patch.addTags || []);
  const removeTags = normalizeTagList(patch.removeTags || []);
  if (addTags.length) next.addTags = addTags;
  if (removeTags.length) next.removeTags = removeTags;
  if (patch.metadata && typeof patch.metadata === 'object') {
    const metadata = {};
    if (Object.prototype.hasOwnProperty.call(patch.metadata, 'owner')) metadata.owner = cleanText(patch.metadata.owner, 80);
    if (Object.prototype.hasOwnProperty.call(patch.metadata, 'purpose')) metadata.purpose = cleanText(patch.metadata.purpose, 400);
    if (Object.prototype.hasOwnProperty.call(patch.metadata, 'status') && STATUSES.has(patch.metadata.status)) metadata.status = patch.metadata.status;
    if (Object.prototype.hasOwnProperty.call(patch.metadata, 'riskLevel') && RISKS.has(patch.metadata.riskLevel)) metadata.riskLevel = patch.metadata.riskLevel;
    if (Object.prototype.hasOwnProperty.call(patch.metadata, 'compatibility')) {
      metadata.compatibility = normalizeTagList(Array.isArray(patch.metadata.compatibility)
        ? patch.metadata.compatibility
        : String(patch.metadata.compatibility || '').split(','));
    }
    if (Object.keys(metadata).length) next.metadata = metadata;
  }
  if (patch.labelColors && typeof patch.labelColors === 'object') {
    const labelColors = {};
    for (const [name, color] of Object.entries(patch.labelColors)) {
      const cleaned = cleanTypedTag(name);
      if (cleaned) labelColors[cleaned] = safeArtworkColor(color) || 'slate';
    }
    if (Object.keys(labelColors).length) next.labelColors = labelColors;
  }
  return next;
}

export function applyBulkPatch(entry, rawPatch) {
  const patch = sanitizeBulkPatch(rawPatch);
  if (!entry) return entry;
  let next = entry;
  if (patch.artwork) {
    const current = safeArtwork(entry.metadata?.artwork);
    let artwork = current;
    if (patch.artwork.clear) artwork = { icon: '', image: '' };
    else if (patch.artwork.emoji) artwork = safeArtwork({ emoji: patch.artwork.emoji, ...(patch.artwork.color ? { color: patch.artwork.color } : current.color ? { color: current.color } : {}) });
    else if (patch.artwork.icon || patch.artwork.image) artwork = safeArtwork({ ...current, ...patch.artwork, emoji: '' });
    else artwork = safeArtwork({ ...current, ...patch.artwork });
    next = { ...next, metadata: { ...(next.metadata || {}), artwork } };
  }
  if (patch.addTags || patch.removeTags) {
    const remove = new Set((patch.removeTags || []).map((tag) => tag.toLowerCase()));
    const tags = normalizeTagList([...(next.tags || []).filter((tag) => !remove.has(tag.toLowerCase())), ...(patch.addTags || [])]);
    const colors = { ...(next.metadata?.labelColors || {}) };
    for (const tag of remove) {
      const key = Object.keys(colors).find((name) => name.toLowerCase() === tag);
      if (key) delete colors[key];
    }
    next = { ...next, tags, metadata: { ...(next.metadata || {}), ...(next.metadata?.labelColors || patch.removeTags ? { labelColors: colors } : {}) } };
  }
  if (patch.metadata) {
    next = { ...next, metadata: { ...(next.metadata || {}), ...patch.metadata } };
  }
  if (patch.labelColors) {
    next = { ...next, metadata: { ...(next.metadata || {}), labelColors: { ...(next.metadata?.labelColors || {}), ...patch.labelColors } } };
  }
  return next;
}

export function applyBulkToLibrary(library = [], ids = [], patch) {
  const selected = new Set(ids);
  return library.map((entry) => (selected.has(entry.id) ? applyBulkPatch(entry, patch) : entry));
}

export function describeBulkPatch(entries, rawPatch) {
  const patch = sanitizeBulkPatch(rawPatch);
  const lines = [`${entries.length} ${entries.length === 1 ? 'prompt' : 'prompts'}`];
  if (patch.artwork?.clear) lines.push('Clear artwork');
  else if (patch.artwork) lines.push('Update artwork');
  if (patch.addTags?.length) lines.push(`Add tags: ${patch.addTags.join(', ')}`);
  if (patch.removeTags?.length) lines.push(`Remove tags: ${patch.removeTags.join(', ')}`);
  if (patch.metadata) lines.push(`Update ${Object.keys(patch.metadata).join(', ')}`);
  if (patch.labelColors) lines.push(`Label colors: ${Object.keys(patch.labelColors).join(', ')}`);
  return lines;
}

export function patchIsEmpty(patch) {
  return Object.keys(sanitizeBulkPatch(patch)).length === 0;
}
