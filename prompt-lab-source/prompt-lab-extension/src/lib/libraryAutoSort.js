import { normalizeTagList } from './tagSchema.js';
import { suggestTags } from './tagSuggestions.js';
import { suggestTitleAlternatives } from './titleSuggestions.js';
import { parseModelJson } from './modelAssist.js';

const UNTITLED = /^(untitled( prompt)?|new prompt|prompt)$/i;

export function entryExcerpt(entry, limit = 280) {
  return String(entry?.enhanced || entry?.original || '').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function weakTitle(title) {
  const value = String(title || '').trim();
  return !value || UNTITLED.test(value);
}

/** A local grouping plan. Nothing here is written until the person accepts a row. */
export function localAutoSortPlan(entries = []) {
  return entries.filter((entry) => entry?.id).map((entry) => {
    const body = entryExcerpt(entry, 1600);
    const text = `${entry.title || ''}\n${body}`;
    const addTags = suggestTags(text, { selected: entry.tags || [], libraryTags: entry.tags || [], limit: 3 });
    const suggestedCollection = String(entry.collection || '').trim() || addTags[0] || 'General';
    const suggestedTitle = suggestTitleAlternatives(body, { current: entry.title || '', limit: 1 })[0] || '';
    return {
      id: entry.id,
      title: entry.title || 'Untitled Prompt',
      revision: `${entry.updatedAt || entry.updated_at || ''}|${entry.metadata?.libraryGeneration || ''}`,
      collection: entry.collection || '',
      suggestedCollection,
      applyCollection: !(entry.collection || '').trim() && suggestedCollection !== (entry.collection || ''),
      addTags,
      applyTags: addTags.length > 0,
      suggestedTitle,
      applyTitle: Boolean(weakTitle(entry.title) && suggestedTitle),
      source: 'local',
    };
  });
}

export function parseOrganizationReply(text, allowedIds = []) {
  const parsed = parseModelJson(text);
  const rows = Array.isArray(parsed?.assignments) ? parsed.assignments : Array.isArray(parsed) ? parsed : [];
  const allowed = new Set(allowedIds);
  return rows.map((row) => {
    const id = String(row?.id || '');
    if (!id || (allowed.size && !allowed.has(id))) return null;
    const addTags = normalizeTagList(row?.addTags || row?.tags || []).slice(0, 4);
    const suggestedCollection = String(row?.collection || row?.group || '').trim().slice(0, 60);
    const suggestedTitle = String(row?.title || '').trim().slice(0, 80);
    if (!suggestedCollection && !addTags.length && !suggestedTitle) return null;
    return { id, suggestedCollection, addTags, suggestedTitle };
  }).filter(Boolean);
}

export function mergeOrganization(localPlan, modelRows) {
  if (!modelRows?.length) return localPlan;
  const byId = new Map(modelRows.map((row) => [row.id, row]));
  return localPlan.map((row) => {
    const model = byId.get(row.id);
    if (!model) return row;
    const suggestedCollection = model.suggestedCollection || row.suggestedCollection;
    const addTags = normalizeTagList([...(model.addTags || []), ...row.addTags]).slice(0, 4);
    const suggestedTitle = model.suggestedTitle || row.suggestedTitle;
    return {
      ...row,
      suggestedCollection,
      applyCollection: !(row.collection || '').trim() && Boolean(suggestedCollection) && suggestedCollection !== row.collection,
      addTags,
      applyTags: addTags.length > 0,
      suggestedTitle,
      applyTitle: Boolean(!row.title || UNTITLED.test(row.title)) && Boolean(suggestedTitle) && suggestedTitle.toLowerCase() !== String(row.title || '').toLowerCase(),
      source: 'model',
    };
  });
}

/** Applies only the checked fields. Prompt text is never rewritten. */
export function applyAutoSortRow(entry, row) {
  if (!entry || !row) return entry;
  let next = entry;
  if (row.applyCollection && row.suggestedCollection && row.suggestedCollection !== (entry.collection || '')) {
    next = { ...next, collection: row.suggestedCollection };
  }
  if (row.applyTags && row.addTags?.length) {
    next = { ...next, tags: normalizeTagList([...(next.tags || []), ...row.addTags]) };
  }
  if (row.applyTitle && row.suggestedTitle && row.suggestedTitle !== entry.title) {
    next = { ...next, title: row.suggestedTitle };
  }
  return next;
}

export function acceptedAutoSortRows(plan = []) {
  return plan.filter((row) => row.applyCollection || row.applyTags || row.applyTitle);
}
