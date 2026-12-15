import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LibraryAutoSortDialog from '../LibraryAutoSortDialog.jsx';
import LibraryBulkEditDialog from '../LibraryBulkEditDialog.jsx';
import CustomLabelsPanel from '../CustomLabelsPanel.jsx';
import SaveTagsField from '../SaveTagsField.jsx';
import {
  acceptedAutoSortRows, applyAutoSortRow, localAutoSortPlan, mergeOrganization, parseOrganizationReply,
} from '../lib/libraryAutoSort.js';
import { buildSuggestionPayload, parseModelJson, providerConfigured, requestModelText } from '../lib/modelAssist.js';
import {
  createLabel, labelsFromEntries, readLabels, renameLabel, stampLabelCatalog, writeLabels, CUSTOM_LABELS_KEY,
} from '../lib/customLabels.js';
import {
  applyBulkToLibrary, describeBulkPatch, freshestEntries, mixedField, patchIsEmpty, selectionSnapshots, staleSelectionIds,
} from '../lib/bulkLibraryEdit.js';

const callModel = vi.hoisted(() => vi.fn());
vi.mock('../api.js', () => ({ callModel }));

afterEach(() => { cleanup(); localStorage.clear(); callModel.mockReset(); });

const writing = {
  id: 'write', title: 'Untitled Prompt', collection: '', tags: [], updatedAt: '2026-01-01T00:00:00.000Z',
  original: 'Write a blog post and proofread the email.', enhanced: '', metadata: {},
};
const kept = {
  id: 'kept', title: 'Release notes', collection: 'Ops', tags: ['Code'], updatedAt: '2026-01-02T00:00:00.000Z',
  original: 'Keep this exact prompt.', enhanced: 'Keep the saved output.', metadata: { owner: 'Ada', purpose: 'Ship', status: 'active' },
};

describe('auto-sort plans', () => {
  it('builds a local plan and leaves prompt text unchanged until a row is accepted', () => {
    const plan = localAutoSortPlan([writing, kept]);
    const untitled = plan.find((row) => row.id === 'write');
    expect(untitled.applyCollection).toBe(true);
    expect(untitled.suggestedCollection).toBe('Writing');
    expect(untitled.addTags).toContain('Writing');
    expect(untitled.applyTitle).toBe(true);
    expect(plan.find((row) => row.id === 'kept').applyCollection).toBe(false);
    const next = applyAutoSortRow(writing, { ...untitled, applyCollection: true, applyTags: true, applyTitle: true });
    expect(next.original).toBe(writing.original);
    expect(next.enhanced).toBe('');
    expect(next.collection).toBe('Writing');
    expect(next.title).not.toBe('Untitled Prompt');
    expect(acceptedAutoSortRows(plan.map((row) => ({ ...row, applyCollection: false, applyTags: false, applyTitle: false })))).toEqual([]);
  });

  it('prefers a model plan and falls back to the local one when the reply is empty', () => {
    const local = localAutoSortPlan([writing]);
    const model = parseOrganizationReply('```json\n{"assignments":[{"id":"write","collection":"Editorial","addTags":["newsletter"],"title":"Blog proofread"}]}\n```', ['write']);
    const merged = mergeOrganization(local, model);
    expect(merged[0]).toMatchObject({ source: 'model', suggestedCollection: 'Editorial', applyCollection: true });
    expect(merged[0].addTags).toContain('newsletter');
    expect(mergeOrganization(local, parseOrganizationReply('nope', ['write']))).toEqual(local);
    expect(parseOrganizationReply('{"assignments":[{"id":"other","collection":"Nope"}]}', ['write'])).toEqual([]);
  });
});

describe('model suggestions', () => {
  it('redacts a fake key before the model sees the prompt and keeps local ideas if the call fails', async () => {
    const secret = 'sk-abcdefghijklmnopqrstuvwxyz1234';
    const payload = buildSuggestionPayload('tags', `Debug this key ${secret}`, { selected: [] });
    const callModel = vi.fn(async (sent) => {
      expect(JSON.stringify(sent)).not.toContain(secret);
      expect(JSON.stringify(sent)).toContain('[API_KEY]');
      return { content: [{ type: 'text', text: '{"tags":["Code","Review"]}' }] };
    });
    const result = await requestModelText({ payload, callModel });
    expect(result.redacted).toBe(true);
    expect(parseModelJson(result.text).tags).toEqual(['Code', 'Review']);
    await expect(requestModelText({ payload, callModel: async () => { throw new Error('offline'); } })).rejects.toThrow('offline');
    expect(providerConfigured()).toBe(false);
  });

  it('shows local tags immediately and adds a model tag only after it is picked', async () => {
    localStorage.setItem('pl2-provider-settings', JSON.stringify({ apiKey: 'local-test-key' }));
    callModel.mockResolvedValue({ content: [{ type: 'text', text: '{"tags":["newsletter"]}' }] });
    const theme = new Proxy({}, { get: () => '' });
    function Field() {
      const [tags, setTags] = useState([]);
      return <><SaveTagsField m={theme} saveTags={tags} setSaveTags={setTags} sourceText="Write a blog post." /><output>{tags.join(',')}</output></>;
    }
    render(<Field />);
    expect(screen.getByRole('button', { name: 'Add suggested tag Writing' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add suggested tag Writing' }));
    expect(document.querySelector('output')).toHaveTextContent('Writing');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add model suggested tag newsletter' })).toBeInTheDocument());
    expect(document.querySelector('output')).toHaveTextContent('Writing');
    fireEvent.click(screen.getByRole('button', { name: 'Add model suggested tag newsletter' }));
    expect(document.querySelector('output')).toHaveTextContent('Writing,newsletter');
  });
});

describe('custom labels', () => {
  it('creates, renames, and restores named colors from an exported prompt', () => {
    const created = createLabel([], { name: 'Urgent', color: 'rose' });
    expect(created.ok).toBe(true);
    const renamed = renameLabel(created.labels, created.label.id, 'Later');
    const entry = stampLabelCatalog({
      id: 'one', tags: ['Later'], metadata: { labelColors: { Later: 'rose' }, purpose: 'Keep me' },
    }, renamed.labels);
    expect(writeLabels(renamed.labels)).toBe(true);
    expect(readLabels()[0]).toMatchObject({ name: 'Later', color: 'rose' });
    localStorage.removeItem(CUSTOM_LABELS_KEY);
    const restored = labelsFromEntries([entry], []);
    expect(restored).toEqual([expect.objectContaining({ name: 'Later', color: 'rose' })]);
    expect(entry.metadata.purpose).toBe('Keep me');
  });

  it('filters from the label control without applying the name until create succeeds', async () => {
    const onCreate = vi.fn(async () => ({ ok: false, error: 'Urgent is already a label.' }));
    const onFilter = vi.fn();
    render(<CustomLabelsPanel labels={[{ id: 'urgent', name: 'Urgent', color: 'rose' }]} onCreate={onCreate} onFilter={onFilter} onRename={async () => ({ ok: true })} onRecolor={async () => ({ ok: true })} />);
    fireEvent.click(screen.getByRole('button', { name: /Urgent/ }));
    expect(onFilter).toHaveBeenCalledWith('Urgent');
    fireEvent.change(screen.getByLabelText('New label name'), { target: { value: 'Urgent' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add label' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already a label');
  });
});

describe('bulk edit', () => {
  const library = [
    { id: 'a', title: 'A', original: 'keep a', tags: ['Code'], updatedAt: '2026-01-01T00:00:00.000Z', metadata: { owner: 'Ann', purpose: 'One', status: 'draft', artwork: { icon: 'Star' }, note: 'stay' } },
    { id: 'b', title: 'B', original: 'keep b', tags: ['Writing'], updatedAt: '2026-01-02T00:00:00.000Z', metadata: { owner: 'Bea', purpose: 'Two', status: 'active', artwork: { icon: 'Clock' } } },
    { id: 'c', title: 'C', original: 'untouched', tags: ['Code'], updatedAt: '2026-01-03T00:00:00.000Z', metadata: { owner: 'Cee', status: 'draft' } },
  ];

  it('updates only the allowlisted fields on the selected prompts', () => {
    expect(mixedField(library.slice(0, 2), (entry) => entry.metadata.owner).mixed).toBe(true);
    const next = applyBulkToLibrary(library, ['a', 'b'], {
      metadata: { owner: 'Team', status: 'active', extra: 'nope' },
      addTags: ['Review'],
      removeTags: ['Code'],
      artwork: { color: 'leaf' },
      labelColors: { Review: 'not-a-color' },
    });
    expect(next[2]).toBe(library[2]);
    expect(next[0].original).toBe('keep a');
    expect(next[0].metadata.owner).toBe('Team');
    expect(next[0].metadata.purpose).toBe('One');
    expect(next[0].metadata.status).toBe('active');
    expect(next[0].metadata.note).toBe('stay');
    expect(next[0].metadata.extra).toBeUndefined();
    expect(next[0].metadata.artwork).toMatchObject({ icon: 'Star', color: 'leaf' });
    expect(next[0].tags).toEqual(['Review']);
    expect(next[1].tags).toEqual(['Writing', 'Review']);
    expect(next[1].metadata.artwork.icon).toBe('Clock');
    expect(describeBulkPatch(library.slice(0, 2), { metadata: { owner: 'Team' } })).toContain('Update owner');
    expect(patchIsEmpty({})).toBe(true);
  });

  it('reports a stale selection from newer stored copies and keeps the form after a failed apply', async () => {
    const snapshots = selectionSnapshots(library.slice(0, 2));
    const stored = JSON.stringify([{ ...library[0], updatedAt: '2026-04-01T00:00:00.000Z' }]);
    const fresh = freshestEntries(library, stored);
    expect(staleSelectionIds(snapshots, fresh)).toEqual(['a']);
    const onApply = vi.fn(async () => ({ ok: false, reason: 'write' }));
    render(<LibraryBulkEditDialog entries={library.slice(0, 2)} labels={[{ id: 'review', name: 'Review', color: 'sea' }]} onApply={onApply} onClose={vi.fn()} />);
    expect(screen.getAllByText(/mixed/).length).toBeGreaterThan(1);
    fireEvent.click(screen.getByRole('checkbox', { name: /Owner/ }));
    fireEvent.change(screen.getByLabelText('Bulk owner'), { target: { value: 'Team' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply edits' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('was not saved');
    expect(screen.getByLabelText('Bulk owner')).toHaveValue('Team');
    expect(onApply).toHaveBeenCalledTimes(1);
  });
});

describe('auto-sort dialog', () => {
  it('previews the local plan and does not apply when the write fails', async () => {
    const onApply = vi.fn(async () => ({ ok: false, reason: 'write' }));
    render(<LibraryAutoSortDialog entries={[writing]} onApply={onApply} onClose={vi.fn()} />);
    expect(await screen.findByText('Untitled Prompt')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Apply/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('was not saved');
    expect(onApply).toHaveBeenCalled();
    const [rows] = onApply.mock.calls[0];
    expect(rows[0].id).toBe('write');
    expect(writing.original).toBe('Write a blog post and proofread the email.');
  });
});
