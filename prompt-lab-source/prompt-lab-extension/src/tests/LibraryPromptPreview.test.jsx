import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import LibraryPromptPreview, { previewChoices } from '../LibraryPromptPreview.jsx';
import LibraryWorkspace from '../LibraryWorkspace.jsx';

const enhancedEntry = {
  id: 'enhanced',
  title: 'Enhanced prompt',
  original: 'Draft a brief',
  enhanced: 'Write a structured brief with goals and risks.',
  variants: [{ id: 'tight', label: 'Tighter', content: 'Write a short brief.' }],
  versions: [
    { id: 'v1', original: 'Draft one', enhanced: 'First enhanced brief.', savedAt: '2026-11-01T10:00:00Z' },
    { id: 'v2', original: 'Draft two', enhanced: '', savedAt: '2026-11-02T10:00:00Z' },
  ],
  tags: [], collection: '', metadata: {}, updatedAt: '2026-12-01T00:00:00Z', createdAt: '2026-11-01T00:00:00Z',
};

const originalOnlyEntry = {
  id: 'original-only',
  title: 'Original only',
  original: 'Summarize the meeting notes.',
  enhanced: '',
  tags: [], collection: '', metadata: {}, updatedAt: '2026-12-02T00:00:00Z', createdAt: '2026-11-01T00:00:00Z',
};

function makeLib(library) {
  return {
    library, trash: [], filtered: library,
    collections: [], saveFolders: vi.fn().mockResolvedValue(true), setCollections: vi.fn(), deleteCollection: vi.fn(),
    allLibTags: [], search: '', setSearch: vi.fn(), sortBy: 'newest', setSortBy: vi.fn(),
    activeCollection: null, setActiveCollection: vi.fn(), activeTag: null, setActiveTag: vi.fn(),
    exportLib: vi.fn(), importLib: vi.fn(),
    updateEntries: vi.fn(), moveEntriesToCollection: vi.fn(), addTagToEntries: vi.fn(), deleteEntries: vi.fn(),
    restoreDeleted: vi.fn(), permanentlyDelete: vi.fn(), setFavorite: vi.fn(), duplicateEntry: vi.fn(),
    del: vi.fn(() => true), restoreVersion: vi.fn(), trackRecentAccess: vi.fn(),
  };
}

describe('previewChoices', () => {
  it('puts the latest enhanced text first, then variants, then earlier versions newest first', () => {
    const choices = previewChoices(enhancedEntry);
    expect(choices.map((choice) => choice.id)).toEqual(['latest', 'variant:tight', 'version:v2', 'version:v1']);
    expect(choices[0]).toMatchObject({ label: 'Latest enhanced', text: enhancedEntry.enhanced, fallback: false });
    // A saved version without enhanced text falls back to its original.
    expect(choices[2].text).toBe('Draft two');
  });

  it('falls back to the original when there is no enhanced text', () => {
    expect(previewChoices(originalOnlyEntry)).toEqual([
      expect.objectContaining({ id: 'latest', label: 'Original', text: 'Summarize the meeting notes.', fallback: true }),
    ]);
  });
});

describe('LibraryPromptPreview', () => {
  it('shows the latest enhanced text and copies it', () => {
    const onCopy = vi.fn();
    render(<LibraryPromptPreview entry={enhancedEntry} onCopy={onCopy} />);
    expect(screen.getByLabelText('Prompt preview')).toHaveTextContent(enhancedEntry.enhanced);
    expect(screen.getByLabelText('Showing')).toHaveValue('latest');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy enhanced' }));
    expect(onCopy).toHaveBeenLastCalledWith(enhancedEntry.enhanced);
    fireEvent.click(screen.getByRole('button', { name: 'Copy original' }));
    expect(onCopy).toHaveBeenLastCalledWith('Draft a brief');
  });

  it('shows the original with a label when no enhanced version exists, and no picker', () => {
    render(<LibraryPromptPreview entry={originalOnlyEntry} onCopy={vi.fn()} />);
    const preview = screen.getByLabelText('Prompt preview');
    expect(preview).toHaveTextContent('Summarize the meeting notes.');
    expect(preview).toHaveTextContent('No enhanced version yet');
    expect(screen.queryByLabelText('Showing')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy original' })).toBeInTheDocument();
  });

  it('lets the user view a variant or an earlier version without restoring it', () => {
    const onCopy = vi.fn();
    render(<LibraryPromptPreview entry={enhancedEntry} onCopy={onCopy} />);
    fireEvent.change(screen.getByLabelText('Showing'), { target: { value: 'version:v1' } });
    const preview = screen.getByLabelText('Prompt preview');
    expect(preview).toHaveTextContent('First enhanced brief.');
    expect(preview).toHaveTextContent('Restore earlier versions from Version history');
    fireEvent.click(screen.getByRole('button', { name: 'Copy version' }));
    expect(onCopy).toHaveBeenLastCalledWith('First enhanced brief.');

    fireEvent.change(screen.getByLabelText('Showing'), { target: { value: 'variant:tight' } });
    expect(screen.getByLabelText('Prompt preview')).toHaveTextContent('Write a short brief.');
  });

  it('marks unsaved Editor edits while still showing the saved text', () => {
    render(<LibraryPromptPreview entry={enhancedEntry} unsaved onCopy={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes in the Editor');
    expect(screen.getByLabelText('Prompt preview')).toHaveTextContent(enhancedEntry.enhanced);
  });
});

describe('Library selection shows the prompt first', () => {
  const callbacks = () => ({ loadEntry: vi.fn(), copy: vi.fn(), addToComposer: vi.fn(), sendToABTest: vi.fn() });

  it('opens the Content tab on selection, updates on a new selection, and resets the picker', () => {
    render(<LibraryWorkspace lib={makeLib([enhancedEntry, originalOnlyEntry])} {...callbacks()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Enhanced prompt' }));
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs.slice(0, 2)).toEqual(['Content', 'Details']);
    expect(screen.getByRole('tab', { name: 'Content' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Prompt preview')).toHaveTextContent(enhancedEntry.enhanced);

    fireEvent.change(screen.getByLabelText('Showing'), { target: { value: 'version:v1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Original only' }));
    expect(screen.getByLabelText('Prompt preview')).toHaveTextContent('Summarize the meeting notes.');

    // Details stays reachable and switching back to a prompt opens Content again, at the latest text.
    fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
    expect(screen.getByLabelText('Title')).toHaveValue('Original only');
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Enhanced prompt' }));
    expect(screen.getByRole('tab', { name: 'Content' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Showing')).toHaveValue('latest');
  });

  it('shows the unsaved marker only for the prompt with unsaved Editor edits', () => {
    const { rerender } = render(<LibraryWorkspace lib={makeLib([enhancedEntry, originalOnlyEntry])} unsavedPromptId="enhanced" {...callbacks()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Enhanced prompt' }));
    const inspector = screen.getByRole('complementary', { name: 'Enhanced prompt' });
    expect(within(inspector).getByRole('status')).toHaveTextContent('Unsaved changes in the Editor');
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Original only' }));
    expect(screen.queryByText(/Unsaved changes in the Editor/)).not.toBeInTheDocument();
    rerender(<LibraryWorkspace lib={makeLib([enhancedEntry, originalOnlyEntry])} unsavedPromptId={null} {...callbacks()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Enhanced prompt' }));
    expect(screen.queryByText(/Unsaved changes in the Editor/)).not.toBeInTheDocument();
  });
});
