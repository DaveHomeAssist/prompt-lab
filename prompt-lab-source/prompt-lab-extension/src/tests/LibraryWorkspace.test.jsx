import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LibraryWorkspace from '../LibraryWorkspace.jsx';

vi.mock('../icons.jsx', () => ({ default: () => null }));
vi.mock('../PackStudioPanel.jsx', () => ({ default: () => <div>Pack Studio loaded</div> }));

const entries = [
  {
    id: 'favorite',
    title: 'Favorite prompt',
    original: 'Draft a brief about {{topic}}',
    enhanced: 'Create a reusable brief about {{topic}} in JSON.',
    favorite: true,
    collection: 'Ops',
    tags: ['template'],
    useCount: 4,
    updatedAt: '2026-08-20T00:00:00Z',
    createdAt: '2026-08-18T00:00:00Z',
    sourceNoteId: 'note-7',
    metadata: {
      purpose: 'Handoff', owner: 'Dave', status: 'active', riskLevel: 'low', compatibility: ['Claude'],
      suite: { verdict: 'pass', passed: 1, total: 1 },
    },
    versions: [{
      id: 'v1', enhanced: 'Create an earlier brief about {{topic}}.', original: 'Draft a brief.',
      variants: [], notes: '', savedAt: '2026-08-19T00:00:00Z', changeNote: 'Initial save',
    }],
    inputs: [{ key: 'topic', label: 'Topic', type: 'text', required: true }],
    variants: [{ label: 'Tighter', content: 'Briefly explain {{topic}}.' }],
    notes: 'Keep this concise.',
    testCases: [{ id: 'case-1', name: 'JSON contract', input: 'AI safety', expectedTraits: ['valid JSON'], exclusions: ['preamble'] }],
    goldenResponse: { text: '{"brief":"example"}' },
    goldenThreshold: 0.8,
  },
  {
    id: 'incomplete', title: 'Incomplete prompt', enhanced: 'Draft content', original: '', favorite: false,
    collection: '', tags: [], useCount: 0, updatedAt: '2026-08-19T00:00:00Z', createdAt: '2026-08-19T00:00:00Z',
    metadata: { purpose: '', status: '', compatibility: [] }, versions: [], inputs: [], variants: [], testCases: [],
  },
];

function makeLib(overrides = {}) {
  return {
    library: entries,
    trash: [{ ...entries[1], id: 'trash', title: 'Deleted prompt', deletedAt: new Date().toISOString() }],
    filtered: entries,
    collections: ['Ops'], saveFolders: vi.fn().mockResolvedValue(true), setCollections: vi.fn(), deleteCollection: vi.fn(),
    allLibTags: ['template'],
    search: '', setSearch: vi.fn(),
    sortBy: 'newest', setSortBy: vi.fn(),
    activeCollection: null, setActiveCollection: vi.fn(),
    activeTag: null, setActiveTag: vi.fn(),
    exportLib: vi.fn(), importLib: vi.fn(),
    updateEntries: vi.fn(), moveEntriesToCollection: vi.fn(), addTagToEntries: vi.fn(), deleteEntries: vi.fn(),
    restoreDeleted: vi.fn(), permanentlyDelete: vi.fn(), setFavorite: vi.fn(), duplicateEntry: vi.fn(),
    del: vi.fn(() => true), restoreVersion: vi.fn(), trackRecentAccess: vi.fn(),
    ...overrides,
  };
}

// Selecting a prompt opens the Content tab; metadata fields live under Details.
function openDetails() {
  fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
}

function renderLibrary(options = {}) {
  const callbacks = {
    loadEntry: vi.fn(), copy: vi.fn(), addToComposer: vi.fn(), sendToABTest: vi.fn(),
    onNewPrompt: vi.fn(), onOpenScratchSource: vi.fn(), openBilling: vi.fn(),
    ...options.callbacks,
  };
  const lib = options.lib || makeLib();
  const view = render(<LibraryWorkspace lib={lib} {...callbacks} {...options.props} />);
  return { ...view, lib, callbacks };
}

describe('LibraryWorkspace', () => {
  it('makes starter packs reachable from the canonical Library index', () => {
    const lib = makeLib({ starterLibraries: [{ id: 'starter', name: 'Starter fixture', promptCount: 2, loaded: false }], loadStarterPack: vi.fn() });
    renderLibrary({ lib });
    fireEvent.click(screen.getByText('Starter Libraries'));
    fireEvent.click(screen.getByRole('button', { name: 'Load', exact: true }));
    expect(lib.loadStarterPack).toHaveBeenCalledWith('starter');
  });
  it('provides every smart view, tile/list density, and non-nested keyboard-selectable cards', () => {
    renderLibrary();

    for (const name of ['All prompts', 'Favorites', 'Templates', 'Incomplete']) {
      expect(screen.getByRole('button', { name: new RegExp(`^${name}\\d+$`) })).toBeInTheDocument();
    }
    // Recent describes its order instead of repeating the total; Frequently
    // used counts only the prompts that have uses (1 of the 2 fixtures).
    expect(screen.getByRole('button', { name: 'Recent, last opened first' })).toHaveAttribute('title', 'Last opened first');
    const frequent = screen.getByRole('button', { name: 'Frequently used1' });
    expect(frequent).toHaveAttribute('title', 'Most used first');
    expect(frequent.querySelector('small')).toHaveTextContent('1');
    fireEvent.click(screen.getByRole('button', { name: /Favorites/ }));
    expect(screen.getByText('Favorite prompt')).toBeInTheDocument();
    expect(screen.queryByText('Incomplete prompt')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Tile view'));
    const inspectButton = screen.getByRole('button', { name: 'Inspect Favorite prompt' });
    expect(within(inspectButton).queryByRole('button')).not.toBeInTheDocument();
    fireEvent.click(inspectButton);
    expect(inspectButton).toHaveAttribute('aria-pressed', 'true');
    const inspector = screen.getByRole('complementary', { name: 'Favorite prompt' });
    expect(inspector).toHaveTextContent('Create a reusable brief about {{topic}} in JSON.');
    openDetails();
    expect(inspector).toHaveTextContent('Handoff');
  });

  it('copies a share link for the selected prompt from the inspector', () => {
    const lib = makeLib({ getShareUrl: vi.fn(() => 'https://promptlab.tools/app/#share=abc') });
    const { callbacks } = renderLibrary({ lib });
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Favorite prompt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Share link' }));
    expect(lib.getShareUrl).toHaveBeenCalledWith(entries[0]);
    expect(callbacks.copy).toHaveBeenCalledWith('https://promptlab.tools/app/#share=abc', 'Share link copied');
  });

  it('asks before sharing a prompt with sensitive content and copies nothing when declined', () => {
    const secret = { ...entries[0], notes: 'api_key: fake-value' };
    const lib = makeLib({ library: [secret], filtered: [secret], getShareUrl: vi.fn(() => 'https://promptlab.tools/app/#share=abc') });
    const { callbacks } = renderLibrary({ lib });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Favorite prompt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Share link' }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(callbacks.copy).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Share link' }));
    expect(callbacks.copy).toHaveBeenCalledOnce();
    confirm.mockRestore();
  });

  it('does not offer a share link for a deleted prompt', () => {
    renderLibrary();
    fireEvent.click(screen.getByRole('button', { name: /Recently Deleted/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Deleted prompt' }));
    expect(screen.getByRole('button', { name: 'Restore prompt' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share link' })).not.toBeInTheDocument();
  });

  it('offers search, status filtering, visible filter chips, sort, and one clear action', () => {
    const { lib } = renderLibrary();

    fireEvent.change(screen.getByTestId('library-search'), { target: { value: 'Draft content' } });
    expect(lib.setSearch).toHaveBeenCalledWith('Draft content');
    expect(screen.getByText('Search: Draft content')).toBeInTheDocument();
    expect(screen.getByText('Incomplete prompt')).toBeInTheDocument();
    expect(screen.queryByText('Favorite prompt')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'draft' } });
    expect(screen.getByText('Status: draft')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Sort prompts'), { target: { value: 'a-z' } });
    expect(lib.setSortBy).toHaveBeenCalledWith('a-z');

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(lib.setSearch).toHaveBeenLastCalledWith('');
    expect(lib.setActiveTag).toHaveBeenLastCalledWith(null);
    expect(lib.setActiveCollection).toHaveBeenLastCalledWith(null);
  });

  it('supports complete normal and trash bulk workflows', () => {
    const { lib, callbacks } = renderLibrary();

    fireEvent.click(screen.getByLabelText('Select Favorite prompt'));
    fireEvent.click(screen.getByLabelText('Select Incomplete prompt'));
    expect(screen.getByRole('toolbar', { name: 'Bulk actions' })).toHaveTextContent('2 selected');
    fireEvent.click(screen.getByRole('button', { name: 'Favorite' }));
    expect(lib.updateEntries).toHaveBeenCalledWith(['favorite', 'incomplete'], expect.any(Function));

    fireEvent.click(screen.getByLabelText('Select Favorite prompt'));
    fireEvent.change(screen.getByLabelText('Move selected prompts to collection'), { target: { value: 'Ops' } });
    expect(lib.moveEntriesToCollection).toHaveBeenCalledWith(['favorite'], 'Ops');

    fireEvent.click(screen.getByLabelText('Select Favorite prompt'));
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Bulk actions' })).getByRole('button', { name: 'Copy' }));
    expect(callbacks.copy).toHaveBeenCalledWith(expect.stringContaining('Create a reusable brief'));

    fireEvent.click(screen.getByRole('button', { name: /Recently Deleted/ }));
    fireEvent.click(screen.getByLabelText('Select Deleted prompt'));
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Bulk actions' })).getByRole('button', { name: 'Restore' }));
    expect(lib.restoreDeleted).toHaveBeenCalledWith('trash');
  });

  it('edits full metadata and exposes content, variable, variant, note, test, and version inspectors', () => {
    const { lib } = renderLibrary();
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Favorite prompt' }));
    // Selecting a prompt opens Content first; Details is one tab away.
    expect(screen.getByRole('tab', { name: 'Content' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Prompt preview')).toHaveTextContent('Create a reusable brief about {{topic}} in JSON.');
    fireEvent.click(screen.getByRole('tab', { name: 'Details' }));

    fireEvent.change(screen.getByLabelText('Owner'), { target: { value: 'Prompt Team' } });
    fireEvent.change(screen.getByLabelText('Risk'), { target: { value: 'medium' } });
    fireEvent.change(screen.getByLabelText('Tags'), { target: { value: 'template, reviewed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save details' }));
    expect(lib.updateEntries).toHaveBeenCalledWith(['favorite'], expect.any(Function));
    const updater = lib.updateEntries.mock.calls.at(-1)[1];
    const updated = updater(entries[0]);
    expect(updated.metadata).toMatchObject({ owner: 'Prompt Team', riskLevel: 'medium' });
    expect(updated.tags).toEqual(['template', 'reviewed']);

    const detailsTab = screen.getByRole('tab', { name: 'Details' });
    fireEvent.keyDown(detailsTab.closest('[role="tablist"]'), { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Content' })).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByRole('tab', { name: 'Variables' }));
    expect(screen.getByText('{{topic}}')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Variants' }));
    expect(screen.getByText('Tighter')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
    expect(screen.getByText('Keep this concise.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Tests' }));
    expect(screen.getByText('JSON contract')).toBeInTheDocument();
    expect(screen.getByText('Golden response')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Version history' }));
    expect(screen.getByLabelText('Word-level changes')).toBeInTheDocument();
    expect(screen.getByText(/Restoring is nondestructive/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore as current' }));
    expect(lib.restoreVersion).toHaveBeenCalledWith('favorite', expect.objectContaining({ id: 'v1' }));
  });

  it('routes item destinations and leaves New Prompt to the shared header', () => {
    const { callbacks, container, lib } = renderLibrary();
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Favorite prompt' }));
    expect(container.firstChild).toHaveClass('has-inspector-selection');

    fireEvent.click(screen.getByRole('button', { name: 'Open source in Scratch' }));
    expect(callbacks.onOpenScratchSource).toHaveBeenCalledWith('note-7', entries[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Open in Editor' }));
    fireEvent.click(screen.getByRole('button', { name: 'Composer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    expect(callbacks.loadEntry).toHaveBeenCalledWith(entries[0]);
    expect(callbacks.addToComposer).toHaveBeenCalledWith(entries[0]);
    expect(callbacks.sendToABTest).toHaveBeenCalledWith(entries[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Unfavorite prompt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate prompt' }));
    expect(lib.setFavorite).toHaveBeenCalledWith('favorite');
    expect(lib.duplicateEntry).toHaveBeenCalledWith('favorite');

    fireEvent.click(screen.getByRole('button', { name: 'Back to prompts' }));
    expect(container.firstChild).not.toHaveClass('has-inspector-selection');
    expect(screen.queryByRole('button', { name: 'New Prompt' })).not.toBeInTheDocument();
  });

  it('manages collections without prompt dialogs and keeps import, export, and packs connected', async () => {
    const { lib } = renderLibrary();
    fireEvent.click(screen.getByRole('button', { name: 'Manage collections' }));
    fireEvent.change(screen.getByLabelText('New collection name'), { target: { value: 'Research' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(lib.saveFolders).toHaveBeenCalledTimes(1));
    expect(lib.saveFolders.mock.calls[0][0].map(folder => folder.collection)).toEqual(['Ops', 'Research']);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled());

    fireEvent.click(screen.getByRole('button', { name: 'Rename / Move' }));
    fireEvent.change(screen.getByLabelText('Rename Ops'), { target: { value: 'Operations' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(lib.saveFolders).toHaveBeenCalledTimes(2));
    expect(lib.saveFolders.mock.calls[1][0][0].collection).toBe('Operations');
    await waitFor(() => expect(screen.queryByLabelText('Rename Ops')).not.toBeInTheDocument());
    fireEvent.click(screen.getByLabelText('Remove folder Ops, keep prompts'));
    await waitFor(() => expect(lib.saveFolders).toHaveBeenCalledTimes(3));
    expect(lib.saveFolders.mock.calls[2][0]).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(lib.exportLib).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Open pack studio' }));
    expect(screen.getByText('Pack Studio loaded')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    fireEvent.change(screen.getByLabelText('Import Prompt Lab workspace'), { target: { files: [new File(['{}'], 'library.json', { type: 'application/json' })] } });
    expect(lib.importLib).toHaveBeenCalledTimes(1);
  });

  it('routes locked export, import, packs, and collections through entitlement controls', () => {
    const { callbacks } = renderLibrary({
      props: { canUseCollections: false, canExportLibrary: false, canImportLibrary: false, canUsePacks: false },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Export Pro' }));
    fireEvent.click(screen.getByRole('button', { name: 'Unlock pack studio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import Pro' }));
    fireEvent.click(screen.getByRole('button', { name: 'Unlock collections' }));
    expect(callbacks.openBilling.mock.calls.map(([feature]) => feature)).toEqual(['export', 'packs', 'import', 'collections']);
  });

  it('gives icon-only card and inspector actions tooltips and a pressed favorite state', () => {
    renderLibrary();
    expect(screen.getByRole('button', { name: 'Copy Favorite prompt' })).toHaveAttribute('title', 'Copy prompt');
    const favorite = screen.getByRole('button', { name: 'Unfavorite Favorite prompt' });
    expect(favorite).toHaveAttribute('aria-pressed', 'true');
    expect(favorite).toHaveAttribute('title', 'Remove from favorites');
    expect(screen.getByRole('button', { name: 'Favorite Incomplete prompt' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Favorite prompt' }));
    expect(screen.getByRole('button', { name: 'Duplicate prompt' })).toHaveAttribute('title', 'Duplicate prompt');
    expect(screen.getByRole('button', { name: 'Move prompt to Recently Deleted' })).toHaveAttribute('title', 'Move to Recently Deleted');
  });

  it('keeps the bulk selection when Clear all widens the filters', () => {
    renderLibrary();
    fireEvent.change(screen.getByTestId('library-search'), { target: { value: 'Draft content' } });
    fireEvent.click(screen.getByLabelText('Select Incomplete prompt'));
    expect(screen.getByRole('toolbar', { name: 'Bulk actions' })).toHaveTextContent('1 selected');
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.getByRole('toolbar', { name: 'Bulk actions' })).toHaveTextContent('1 selected');
    expect(screen.getByLabelText('Select Incomplete prompt')).toBeChecked();
  });

  it('filters prompts whose status is not set', () => {
    renderLibrary();
    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: '__not_set__' } });
    expect(screen.getByText('Status: not set')).toBeInTheDocument();
    expect(screen.getByText('Incomplete prompt')).toBeInTheDocument();
    expect(screen.queryByText('Favorite prompt')).not.toBeInTheDocument();
  });

  it('keeps unsaved Details edits per prompt across switching, closing and entry updates, without a dialog', () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { rerender, lib, callbacks } = renderLibrary();
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Favorite prompt' }));
    openDetails();
    fireEvent.change(screen.getByLabelText('Owner'), { target: { value: 'Unsaved owner' } });

    fireEvent.click(screen.getByRole('button', { name: 'Inspect Incomplete prompt' }));
    openDetails();
    expect(screen.getByLabelText('Title')).toHaveValue('Incomplete prompt');
    expect(screen.getByLabelText('Owner')).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Favorite prompt' }));
    openDetails();
    expect(screen.getByLabelText('Owner')).toHaveValue('Unsaved owner');

    fireEvent.click(screen.getByRole('button', { name: 'Close prompt inspector' }));
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Favorite prompt' }));
    openDetails();
    expect(screen.getByLabelText('Owner')).toHaveValue('Unsaved owner');

    // A background change to the entry (Favorite toggle bumps updatedAt) keeps the draft.
    const toggled = { ...lib, library: lib.library.map(entry => entry.id === 'favorite' ? { ...entry, favorite: false, updatedAt: '2026-09-01T00:00:00Z' } : entry) };
    rerender(<LibraryWorkspace lib={toggled} {...callbacks} />);
    expect(screen.getByLabelText('Owner')).toHaveValue('Unsaved owner');
    expect(confirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.getByLabelText('Owner')).toHaveValue('Dave');
    expect(screen.queryByRole('button', { name: 'Discard changes' })).not.toBeInTheDocument();
    confirm.mockRestore();
  });

  it('Save details clears the kept draft so the saved entry shows afterwards', async () => {
    const saveEntryDetails = vi.fn().mockResolvedValue(true);
    renderLibrary({ lib: makeLib({ saveEntryDetails }) });
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Favorite prompt' }));
    openDetails();
    fireEvent.change(screen.getByLabelText('Owner'), { target: { value: 'New owner' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save details' }));
    await waitFor(() => expect(saveEntryDetails).toHaveBeenCalledWith('favorite', expect.any(Function)));
    // The mock library did not change, so a reopened prompt shows the stored entry, not the old draft.
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Incomplete prompt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Favorite prompt' }));
    openDetails();
    expect(screen.getByLabelText('Owner')).toHaveValue('Dave');
  });

  it('deletes a trash selection forever through one bulk call and keeps the selection if nothing changed', () => {
    const permanentlyDeleteEntries = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(1);
    renderLibrary({ lib: makeLib({ permanentlyDeleteEntries }) });
    fireEvent.click(screen.getByRole('button', { name: /Recently Deleted/ }));
    fireEvent.click(screen.getByLabelText('Select Deleted prompt'));
    const toolbar = screen.getByRole('toolbar', { name: 'Bulk actions' });
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Delete forever' }));
    expect(permanentlyDeleteEntries).toHaveBeenCalledWith(['trash']);
    expect(screen.getByText('No prompts were changed. Your selection is still active.')).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Bulk actions' })).getByRole('button', { name: 'Delete forever' }));
    expect(screen.getByText('Permanently deleted 1 prompt.')).toBeInTheDocument();
    expect(screen.queryByRole('toolbar', { name: 'Bulk actions' })).not.toBeInTheDocument();
  });

  it('keeps Recently Deleted recoverable and shows the 30-day retention contract', () => {
    const { lib } = renderLibrary();
    fireEvent.click(screen.getByRole('button', { name: /Recently Deleted/ }));
    expect(screen.getByText('Items are permanently removed after 30 days.')).toBeInTheDocument();
    expect(screen.getByText(/days left|Removed today/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(lib.restoreDeleted).toHaveBeenCalledWith('trash');
    fireEvent.click(screen.getByLabelText('Permanently delete Deleted prompt'));
    expect(lib.permanentlyDelete).toHaveBeenCalledWith('trash');
  });
});

// DHA-20: the layout toggle shipped with the workspace redesign, but the choice
// was held in plain useState and reset on every remount. These cover the
// persistence contract and that tile cards keep their affordances.
describe('LibraryWorkspace layout preference', () => {
  const KEY = 'pl2-library-layout';

  beforeEach(() => {
    localStorage.clear();
  });

  function resultsList() {
    return screen.getByRole('list', { name: 'Saved prompts' });
  }

  it('defaults to list view', () => {
    renderLibrary();
    expect(resultsList().className).toContain('is-list');
    expect(screen.getByLabelText('List view')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Tile view')).toHaveAttribute('aria-pressed', 'false');
  });

  it('switches to tiles and records the choice', () => {
    renderLibrary();
    fireEvent.click(screen.getByLabelText('Tile view'));

    expect(resultsList().className).toContain('is-tiles');
    expect(screen.getByLabelText('Tile view')).toHaveAttribute('aria-pressed', 'true');
    expect(JSON.parse(localStorage.getItem(KEY))).toBe('tiles');
  });

  it('restores the chosen layout on a fresh mount', () => {
    const first = renderLibrary();
    fireEvent.click(screen.getByLabelText('Tile view'));
    first.unmount();

    // A remount stands in for navigating away and back, or reloading.
    renderLibrary();
    expect(resultsList().className).toContain('is-tiles');
    expect(screen.getByLabelText('Tile view')).toHaveAttribute('aria-pressed', 'true');
  });

  it('falls back to list when the stored value is unusable', () => {
    localStorage.setItem(KEY, JSON.stringify('mosaic'));
    renderLibrary();
    expect(resultsList().className).toContain('is-list');

    localStorage.setItem(KEY, 'not json');
    renderLibrary();
    expect(screen.getAllByRole('list', { name: 'Saved prompts' })[1].className).toContain('is-list');
  });

  it('keeps card actions and identifying metadata in tile view', () => {
    renderLibrary();
    fireEvent.click(screen.getByLabelText('Tile view'));

    const [tile] = within(resultsList()).getAllByRole('listitem');

    // Identification and organisation survive the denser layout.
    expect(within(tile).getByText('Favorite prompt')).toBeInTheDocument();
    expect(within(tile).getByText('Ops')).toBeInTheDocument();
    expect(within(tile).getByText('#template')).toBeInTheDocument();
    expect(within(tile).getByText('4 uses')).toBeInTheDocument();

    // And so do the actions needed to select and open a prompt.
    expect(within(tile).getByLabelText('Select Favorite prompt')).toBeInTheDocument();
    expect(within(tile).getByLabelText('Inspect Favorite prompt')).toBeInTheDocument();
  });
  it('copies the inspected prompt under its own id, not the prompt open in Write', () => {
    const { callbacks } = renderLibrary();
    fireEvent.click(screen.getByRole('button', { name: 'Copy Favorite prompt' }));
    expect(callbacks.copy).toHaveBeenCalledWith(
      expect.stringContaining('{{topic}}'),
      undefined,
      { promptKey: 'id:favorite' },
    );

    fireEvent.click(screen.getByRole('button', { name: 'Inspect Favorite prompt' }));
    const inspector = screen.getByRole('complementary', { name: 'Favorite prompt' });
    fireEvent.click(within(inspector).getByRole('button', { name: 'Copy', exact: true }));
    expect(callbacks.copy).toHaveBeenLastCalledWith(
      expect.stringContaining('{{topic}}'),
      undefined,
      { promptKey: 'id:favorite' },
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Content' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy original' }));
    expect(callbacks.copy).toHaveBeenLastCalledWith(
      'Draft a brief about {{topic}}',
      undefined,
      { promptKey: 'id:favorite' },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Copy enhanced' }));
    expect(callbacks.copy).toHaveBeenLastCalledWith(
      'Create a reusable brief about {{topic}} in JSON.',
      undefined,
      { promptKey: 'id:favorite' },
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Variants' }));
    const variant = within(inspector).getByText('Briefly explain {{topic}}.').closest('section');
    fireEvent.click(within(variant).getByRole('button', { name: 'Copy' }));
    expect(callbacks.copy).toHaveBeenLastCalledWith(
      'Briefly explain {{topic}}.',
      undefined,
      { promptKey: 'id:favorite' },
    );
  });

  it('sorts newly loaded starter prompts before newer-authored older imports', () => {
    const starter = { ...entries[1], id: 'starter', title: 'Loaded starter', createdAt: '2020-01-01T00:00:00Z', updatedAt: '2020-01-01T00:00:00Z', metadata: { packLoadedAt: '2026-09-05T00:00:00Z' } };
    renderLibrary({ lib: makeLib({ library: [entries[0], starter] }) });
    expect(within(screen.getByRole('list', { name: 'Saved prompts' })).getAllByRole('listitem')[0]).toHaveTextContent('Loaded starter');
  });

  it('returns to All prompts when the active collection disappears', () => {
    const lib = makeLib({ activeCollection: 'Ops' });
    const { rerender, callbacks } = renderLibrary({ lib });
    fireEvent.click(screen.getByRole('button', { name: /^Ops/ }));
    rerender(<LibraryWorkspace lib={{ ...lib, collections: [], activeCollection: null, library: entries.map(entry => ({ ...entry, collection: '' })) }} {...callbacks} />);
    expect(screen.getByRole('list', { name: 'Saved prompts' })).toHaveTextContent('Favorite prompt');
    expect(screen.getByRole('button', { name: /^All prompts/ })).toHaveAttribute('aria-current', 'page');
  });

  it('clears the removed tag when leaving an invalid tag view', () => {
    const lib = makeLib({ activeTag: 'template' });
    const { rerender, callbacks } = renderLibrary({ lib });
    fireEvent.click(screen.getByRole('button', { name: '#template', exact: true }));
    rerender(<LibraryWorkspace lib={{ ...lib, allLibTags: [], library: entries.map(entry => ({ ...entry, tags: [] })) }} {...callbacks} />);
    expect(lib.setActiveTag).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole('button', { name: /^All prompts/ })).toHaveAttribute('aria-current', 'page');
  });

});

// Regression: "Batch test-case runs" shipped with no reachable way to create a
// case. The only Add Case control lived in LibraryPanel, which App never mounts
// once the Library became a workspace, and the Tests tab here was read-only and
// told users to "open the prompt in Evaluate", which has no case form either.
describe('LibraryWorkspace test cases', () => {
  // App always passes the theme tokens; TestCasesPanel reads them.
  const m = { textSub: '', codeBlock: '', border: '', input: '', text: '', textBody: '', textMuted: '' };
  const renderCases = (props = {}) => renderLibrary({ props: { m, ...props } });

  const boardCase = {
    id: 'case-board', promptId: 'favorite', title: 'Board summary', input: 'Summarize the outage for the board',
    expectedTraits: ['brief'], expectedExclusions: ['jargon'], notes: '',
  };
  const otherCase = {
    id: 'case-other', promptId: 'incomplete', title: 'Unrelated case', input: 'Something else',
    expectedTraits: [], expectedExclusions: [], notes: '',
  };

  function makeControls(overrides = {}) {
    return {
      evalRuns: [], runningCases: false,
      caseFormPromptId: null, editingCaseId: null,
      caseTitle: '', setCaseTitle: vi.fn(), caseInput: '', setCaseInput: vi.fn(),
      caseTraits: '', setCaseTraits: vi.fn(), caseExclusions: '', setCaseExclusions: vi.fn(),
      caseNotes: '', setCaseNotes: vi.fn(),
      openCaseForm: vi.fn(), resetCaseForm: vi.fn(), saveCaseForPrompt: vi.fn(),
      loadCaseIntoEditor: vi.fn(), runSingleCase: vi.fn(), removeCase: vi.fn(),
      ...overrides,
    };
  }

  function openTestsTab(title) {
    fireEvent.click(screen.getByRole('button', { name: `Inspect ${title}` }));
    fireEvent.click(screen.getByRole('tab', { name: 'Tests' }));
  }

  it('offers an Add Case control for a saved prompt that has no tests yet', () => {
    const testCaseControls = makeControls();
    renderCases({ testCasesByPrompt: {}, testCaseControls });
    openTestsTab('Incomplete prompt');

    const region = screen.getByRole('region', { name: 'Test cases' });
    expect(within(region).getByText(/Test Cases \(0\)/)).toBeInTheDocument();
    fireEvent.click(within(region).getByRole('button', { name: 'Add Case' }));
    expect(testCaseControls.openCaseForm).toHaveBeenCalledWith('incomplete');
  });

  it('shows the case form inside the inspector for the open prompt and saves it', () => {
    const testCaseControls = makeControls({ caseFormPromptId: 'incomplete', caseTitle: 'Tone', caseInput: 'Reply politely' });
    renderCases({ testCasesByPrompt: {}, testCaseControls });
    openTestsTab('Incomplete prompt');

    const inspector = screen.getByRole('complementary', { name: 'Incomplete prompt' });
    expect(within(inspector).getByLabelText('Test case title')).toHaveValue('Tone');
    expect(within(inspector).getByLabelText('Test case prompt input')).toHaveValue('Reply politely');
    fireEvent.change(within(inspector).getByLabelText('Test case prompt input'), { target: { value: 'Reply politely to a refund request' } });
    expect(testCaseControls.setCaseInput).toHaveBeenCalledWith('Reply politely to a refund request');
    fireEvent.click(within(inspector).getByRole('button', { name: 'Save Case' }));
    expect(testCaseControls.saveCaseForPrompt).toHaveBeenCalledWith('incomplete');
  });

  it('lists only the selected prompt’s cases and routes Edit, Use, Run and Delete', () => {
    const testCaseControls = makeControls();
    renderCases({ testCasesByPrompt: { favorite: [boardCase], incomplete: [otherCase] }, testCaseControls });
    openTestsTab('Favorite prompt');

    const region = screen.getByRole('region', { name: 'Test cases' });
    expect(within(region).getByText(/Test Cases \(1\)/)).toBeInTheDocument();
    expect(region).toHaveTextContent('Board summary');
    expect(region).toHaveTextContent('Expect: brief');
    expect(region).toHaveTextContent('Avoid: jargon');
    expect(region).not.toHaveTextContent('Unrelated case');

    fireEvent.click(within(region).getByRole('button', { name: 'Edit' }));
    expect(testCaseControls.openCaseForm).toHaveBeenCalledWith('favorite', boardCase);
    fireEvent.click(within(region).getByRole('button', { name: 'Use' }));
    expect(testCaseControls.loadCaseIntoEditor).toHaveBeenCalledWith(boardCase);
    fireEvent.click(within(region).getByRole('button', { name: 'Run' }));
    expect(testCaseControls.runSingleCase).toHaveBeenCalledWith(boardCase, 'Favorite prompt');
    fireEvent.click(within(region).getByRole('button', { name: 'Delete' }));
    expect(testCaseControls.removeCase).toHaveBeenCalledWith(boardCase);
  });

  it('points to Create for running every case only once cases exist', () => {
    const first = renderCases({ testCasesByPrompt: {}, testCaseControls: makeControls() });
    openTestsTab('Incomplete prompt');
    expect(screen.queryByText(/Run all cases from Create/)).not.toBeInTheDocument();
    first.unmount();

    renderCases({ testCasesByPrompt: { favorite: [boardCase] }, testCaseControls: makeControls() });
    openTestsTab('Favorite prompt');
    expect(screen.getByText('Run all cases from Create: choose Open in Editor, then Test Enhancer.')).toBeInTheDocument();
    // The control it names exists in the same inspector.
    expect(screen.getByRole('button', { name: 'Open in Editor' })).toBeInTheDocument();
  });

  it('labels cases embedded in the prompt as read-only, apart from runnable cases', () => {
    renderCases({ testCasesByPrompt: { favorite: [boardCase] }, testCaseControls: makeControls() });
    openTestsTab('Favorite prompt');

    expect(screen.getByText('Included with this prompt (read-only)')).toBeInTheDocument();
    expect(screen.getByText('JSON contract')).toBeInTheDocument();
    const region = screen.getByRole('region', { name: 'Test cases' });
    expect(region).not.toHaveTextContent('JSON contract');
  });

  it('keeps the golden-response pointer accurate: shown only when none is pinned', () => {
    const view = renderCases({ testCasesByPrompt: {}, testCaseControls: makeControls() });
    openTestsTab('Incomplete prompt');
    expect(screen.getByText(/No golden response pinned\. Pin a golden response from a Create run, or promote one from Evaluate → Compare\./)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('Evaluate to add cases');
    view.unmount();

    renderCases({ testCasesByPrompt: {}, testCaseControls: makeControls() });
    openTestsTab('Favorite prompt');
    expect(screen.getByText('Golden response')).toBeInTheDocument();
    expect(screen.queryByText(/No golden response pinned/)).not.toBeInTheDocument();
  });

  it('stays read-only, without a misleading instruction, when no case controls are connected', () => {
    renderLibrary();
    openTestsTab('Incomplete prompt');

    expect(screen.queryByRole('region', { name: 'Test cases' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Case' })).not.toBeInTheDocument();
    expect(screen.getByText('No tests saved.')).toBeInTheDocument();
    expect(screen.getByText('Pin a golden response from a Create run, or promote one from Evaluate → Compare.')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('Evaluate to add cases');
  });

  it('does not offer case management for a prompt in Recently Deleted', () => {
    renderCases({ testCasesByPrompt: {}, testCaseControls: makeControls() });
    fireEvent.click(screen.getByRole('button', { name: /Recently Deleted/ }));
    openTestsTab('Deleted prompt');

    expect(screen.queryByRole('region', { name: 'Test cases' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Case' })).not.toBeInTheDocument();
    expect(screen.getByText('Restore this prompt to add test cases.')).toBeInTheDocument();
  });
});

describe('LibraryWorkspace Pro badges (product call 3)', () => {
  it('marks locked Compare and Collections with a Pro feature badge', () => {
    const { callbacks } = renderLibrary({ props: { compareLocked: true, canUseCollections: false } });
    const collections = screen.getByRole('button', { name: 'Collections Pro feature' });
    fireEvent.click(collections);
    expect(callbacks.openBilling).toHaveBeenCalledWith('collections');
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Favorite prompt' }));
    const compare = screen.getByRole('button', { name: 'Compare Pro feature' });
    fireEvent.click(compare);
    expect(callbacks.sendToABTest).toHaveBeenCalledWith(entries[0]);
    expect(screen.getByRole('button', { name: 'Open in Editor' }).querySelector('[data-testid="pro-badge"]')).toBeNull();
  });

  it('shows no Pro badges when Compare and Collections are available', () => {
    renderLibrary();
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Favorite prompt' }));
    expect(screen.getByRole('button', { name: 'Compare' })).toBeInTheDocument();
    expect(screen.queryByTestId('pro-badge')).not.toBeInTheDocument();
  });
});

it('records shared recent artwork only after a collection save succeeds', async () => {
  localStorage.clear();
  const lib = makeLib(); lib.saveFolders.mockResolvedValueOnce(false).mockResolvedValue(true);
  renderLibrary({ lib });
  fireEvent.click(screen.getByRole('button', { name: 'Manage collections' }));
  fireEvent.click(screen.getByRole('button', { name: 'Artwork', exact: true }));
  fireEvent.click(screen.getByText('Collection artwork', { selector: 'summary' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Emoji', exact: true }));
  fireEvent.change(screen.getByLabelText('Collection artwork emoji'), { target: { value: '🧪' } });
  await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  expect(localStorage.getItem('pl2-recent-artwork')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Icons', exact: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Collection artwork: Star', exact: true }));
  await waitFor(() => expect(JSON.parse(localStorage.getItem('pl2-recent-artwork'))[0].icon).toBe('Star'));
});

describe('Library phone toolbar', () => {
  afterEach(() => { delete window.matchMedia; });

  it('keeps search on the toolbar and moves filters and import tools behind Filters and …', () => {
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: query === '(max-width: 640px)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const { lib } = renderLibrary();
    expect(screen.getByTestId('library-search')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters', exact: true })).toBeInTheDocument();
    expect(screen.queryByLabelText('Filter by status')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export', exact: true })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Filters', exact: true }));
    const sheet = screen.getByRole('dialog', { name: 'Library filters' });
    expect(within(sheet).getByLabelText('Filter by status')).toBeInTheDocument();
    expect(within(sheet).getByLabelText('Filter by project profile')).toBeInTheDocument();
    expect(within(sheet).getByLabelText('Sort prompts')).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Gallery view' }));
    expect(screen.queryByRole('dialog', { name: 'Library filters' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Library actions', exact: true }));
    const menu = screen.getByRole('group', { name: 'Library actions' });
    fireEvent.click(within(menu).getByRole('button', { name: 'Export', exact: true }));
    expect(lib.exportLib).toHaveBeenCalledTimes(1);
    expect(within(menu).getByRole('button', { name: 'Open pack studio' })).toBeInTheDocument();
    expect(within(menu).getByRole('button', { name: 'Import', exact: true })).toBeInTheDocument();
  });
});
