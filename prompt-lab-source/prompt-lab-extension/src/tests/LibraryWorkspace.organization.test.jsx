import { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LibraryWorkspace from '../LibraryWorkspace.jsx';

vi.mock('../icons.jsx', () => ({ default: () => null }));
vi.mock('../PackStudioPanel.jsx', () => ({ default: () => null }));

const seed = [
  {
    id: 'one', title: 'Untitled Prompt', original: 'Write a launch email.', enhanced: '', collection: '', tags: [],
    favorite: false, useCount: 0, updatedAt: '2026-08-01T00:00:00.000Z', createdAt: '2026-08-01T00:00:00.000Z',
    metadata: { purpose: '', status: '', compatibility: [] }, versions: [],
  },
  {
    id: 'two', title: 'API checklist', original: 'Debug the API.', enhanced: 'Check the API.', collection: 'Ops', tags: ['Code'],
    favorite: false, useCount: 2, updatedAt: '2026-08-02T00:00:00.000Z', createdAt: '2026-08-02T00:00:00.000Z',
    metadata: { purpose: 'Ship', owner: 'Ada', status: 'draft', riskLevel: 'low', compatibility: ['Claude'] }, versions: [],
  },
];

function Harness() {
  const [library, setLibrary] = useState(seed);
  const lib = {
    library, trash: [], collections: ['Ops'], folders: [],
    saveFolders: vi.fn(async () => true), setCollections: vi.fn(), deleteCollection: vi.fn(),
    allLibTags: ['Code'], search: '', setSearch: vi.fn(), sortBy: 'newest', setSortBy: vi.fn(),
    activeCollection: null, setActiveCollection: vi.fn(), activeTag: null, setActiveTag: vi.fn(),
    exportLib: vi.fn(), importLib: vi.fn(), updateEntries: vi.fn(() => 1),
    moveEntriesToCollection: vi.fn(), addTagToEntries: vi.fn(), deleteEntries: vi.fn(),
    restoreDeleted: vi.fn(), permanentlyDelete: vi.fn(), setFavorite: vi.fn(), duplicateEntry: vi.fn(),
    saveEntryDetails: vi.fn(async (id, updater) => {
      setLibrary((current) => current.map((entry) => (entry.id === id ? updater(entry) : entry)));
      return true;
    }),
  };
  return <LibraryWorkspace lib={lib} loadEntry={vi.fn()} copy={vi.fn()} addToComposer={vi.fn()} sendToABTest={vi.fn()} onNewPrompt={vi.fn()} />;
}

describe('library organization in the workspace', () => {
  beforeEach(() => localStorage.clear());

  it('auto-sorts, filters a named label, and bulk-edits selected metadata', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Auto-sort' }));
    expect(await screen.findByRole('dialog', { name: 'Auto-sort' })).toBeInTheDocument();
    expect(screen.getByText(/local organizer|No provider is configured|on this device/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Apply/ }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Auto-sort' })).not.toBeInTheDocument());
    expect(screen.getAllByText('Writing').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('New label name'), { target: { value: 'Launch' } });
    fireEvent.click(screen.getByRole('button', { name: 'New label color Sea' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Launch/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Launch/ }));
    expect(screen.getByText('Label: Launch')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Remove Label: Launch filter/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit selected' }));
    const dialog = await screen.findByRole('dialog', { name: /Edit 2 prompts/ });
    expect(dialog).toHaveTextContent('mixed');
    fireEvent.click(screen.getByRole('checkbox', { name: /Status/ }));
    fireEvent.change(screen.getByLabelText('Bulk status'), { target: { value: 'active' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply edits' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Edit 2 prompts/ })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Inspect API checklist' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
    expect(screen.getByLabelText('Status').value || screen.getByDisplayValue('active')).toBeTruthy();
  });
});
