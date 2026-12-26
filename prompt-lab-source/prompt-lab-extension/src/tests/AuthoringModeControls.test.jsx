import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AuthoringModeControls from '../AuthoringModeControls.jsx';
import { CUSTOM_AUTHORING_STORAGE_KEY } from '../lib/authoringModes.js';
import { GENERATION_STORAGE_KEY } from '../lib/generationOptions.js';

vi.mock('../icons.jsx', () => ({ default: () => null }));

const SECRET = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCD';
const theme = {
  input: 'bg-slate-900', text: 'text-slate-100', textSub: 'text-slate-300', textAlt: 'text-slate-200',
  textMuted: 'text-slate-500', btn: 'bg-slate-800', modal: 'bg-slate-950', modalBg: 'bg-black/70', border: 'border-white/10',
};

function renderControls(props = {}) {
  return render(
    <AuthoringModeControls
      m={theme}
      draftText={'Write a launch email for Jane Doe about the "Trailkeeper" app. Contact person@example.com.'}
      onLoadTemplate={vi.fn()}
      onSaveTemplate={vi.fn(async () => ({ id: 'saved-template' }))}
      onStrategyReset={vi.fn()}
      {...props}
    />,
  );
}

describe('AuthoringModeControls', () => {
  beforeEach(() => {
    localStorage.removeItem(GENERATION_STORAGE_KEY);
    localStorage.removeItem(CUSTOM_AUTHORING_STORAGE_KEY);
  });

  it('selects Agent, Notion, and System prompt without changing the strategy', () => {
    const onStrategyReset = vi.fn();
    renderControls({ onStrategyReset });
    const select = screen.getByLabelText('Authoring mode');
    expect(screen.getByRole('option', { name: 'Agent' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Notion' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'System prompt' })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'agent' } });
    expect(select).toHaveValue('agent');
    expect(screen.getByText(/Flag missing facts/i)).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'notion' } });
    expect(screen.getByText(/database IDs/i)).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'system' } });
    expect(screen.getByText(/Do not infer permissions/i)).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(GENERATION_STORAGE_KEY))).toMatchObject({
      strategy: 'expanded', authoringMode: 'system', authoringInstruction: '',
    });
    expect(onStrategyReset).toHaveBeenCalled();
  });

  it('creates, edits, duplicates, and deletes a custom mode', () => {
    const view = renderControls();
    fireEvent.click(screen.getByRole('button', { name: 'New custom mode' }));
    fireEvent.change(screen.getByLabelText('Mode name'), { target: { value: 'Release notes' } });
    fireEvent.change(screen.getByLabelText('Rewrite instructions'), { target: { value: 'Keep the changelog voice.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save mode' }));
    expect(screen.getByLabelText('Authoring mode').value).toMatch(/^cmode_/);
    expect(screen.getByText('Keep the changelog voice.')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(GENERATION_STORAGE_KEY)).authoringInstruction).toBe('Keep the changelog voice.');

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Rewrite instructions'), { target: { value: 'Lead with the user-visible change.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save mode' }));
    expect(screen.getByText('Lead with the user-visible change.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(screen.getByRole('option', { name: 'Release notes copy' })).toBeInTheDocument();
    expect(screen.getByLabelText('Authoring mode')).toHaveTextContent('Release notes copy');

    const stored = JSON.parse(localStorage.getItem(CUSTOM_AUTHORING_STORAGE_KEY));
    expect(stored).toHaveLength(2);
    view.unmount();
    renderControls();
    expect(screen.getAllByRole('option', { name: 'Release notes' }).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Authoring mode'), { target: { value: stored[0].id } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete this mode' }));
    expect(screen.queryByRole('option', { name: 'Release notes' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Authoring mode')).toHaveValue('general');
  });

  it('extracts a template for review, then loads or saves it without requiring the draft to change first', async () => {
    const onLoadTemplate = vi.fn();
    const onSaveTemplate = vi.fn(async () => ({ id: 'saved-template' }));
    const draft = `Write about "Trailkeeper" for Jane Doe. Key ${SECRET}.`;
    renderControls({ draftText: draft, enhancedText: '', onLoadTemplate, onSaveTemplate });
    fireEvent.click(screen.getByRole('button', { name: 'Extract template' }));
    const dialog = screen.getByRole('dialog', { name: 'Reusable template' });
    expect(dialog).toHaveTextContent('current draft');
    expect(dialog).toHaveTextContent('{{trailkeeper|Trailkeeper}}');
    expect(dialog).not.toHaveTextContent(SECRET);
    const reviewed = screen.getByLabelText('Reviewed authoring text');
    fireEvent.click(screen.getByRole('button', { name: 'Load into editor' }));
    expect(onLoadTemplate).toHaveBeenCalledWith(expect.stringContaining('{{trailkeeper|Trailkeeper}}'), expect.stringMatching(/Template:/));
    expect(onLoadTemplate.mock.calls[0][0]).not.toContain(SECRET);
  });

  it('prefers the enhanced prompt and can extract the draft instead', async () => {
    const onLoadTemplate = vi.fn();
    const onSaveTemplate = vi.fn(async () => ({ id: 'saved-template' }));
    const draft = `Write about "Trailkeeper" for Jane Doe. Key ${SECRET}.`;
    renderControls({
      draftText: draft,
      enhancedText: 'Enhanced "Northstar" for Ada Lovelace.',
      onLoadTemplate,
      onSaveTemplate,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Extract template' }));
    expect(screen.getByRole('dialog', { name: 'Reusable template' })).toHaveTextContent('enhanced prompt');
    expect(screen.getByLabelText('Reviewed authoring text').value).toContain('Northstar');
    fireEvent.click(screen.getByRole('button', { name: 'Extract the current draft instead' }));
    expect(screen.getByLabelText('Reviewed authoring text').value).toContain('Trailkeeper');
    fireEvent.click(screen.getByRole('button', { name: 'Save template' }));
    expect(onSaveTemplate).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'template',
      text: expect.stringContaining('{{trailkeeper|Trailkeeper}}'),
    }));
    expect(await screen.findByText(/Saved to your library/i)).toBeInTheDocument();
  });

  it('structures a system prompt for review and blocks saving when a secret is put back', async () => {
    const onLoadTemplate = vi.fn();
    const onSaveTemplate = vi.fn(async () => ({ id: 'saved-system' }));
    renderControls({
      draftText: 'You are a release editor.\nDo not invent permissions.\nReturn JSON.',
      onLoadTemplate,
      onSaveTemplate,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Structure system prompt' }));
    const reviewed = screen.getByLabelText('Reviewed authoring text');
    expect(reviewed.value).toContain('## Role');
    expect(reviewed.value).toContain('## Constraints');
    expect(reviewed.value).toContain('## Precedence');
    expect(reviewed.value).toContain('## Tools and output format');
    expect(reviewed.value).toContain('Do not invent permissions.');
    expect(screen.getByLabelText('Authoring mode')).toHaveValue('system');
    fireEvent.change(reviewed, { target: { value: `${reviewed.value}\n${SECRET}` } });
    expect(screen.getByRole('alert')).toHaveTextContent(/sensitive data/i);
    expect(screen.getByRole('button', { name: 'Load into editor' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save template' })).toBeDisabled();
    expect(onLoadTemplate).not.toHaveBeenCalled();
    expect(onSaveTemplate).not.toHaveBeenCalled();
    fireEvent.change(reviewed, { target: { value: 'You are a release editor.\nContact person@example.com.' } });
    expect(screen.getByRole('button', { name: 'Load into editor' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Load into editor' }));
    expect(onLoadTemplate).toHaveBeenCalledWith(expect.stringContaining('person@example.com'), expect.any(String));
  });

  it.each([
    ['a labelled secret', '{"api_key": "Zq8fKe20LmXw91Tb"}'],
    ['a possible secret', 'the token is Zq8fKe20LmXw91Tb'],
    ['Basic credentials', 'Authorization: Basic ZmFrZXVzZXI6ZmFrZXBhc3M='],
  ])('blocks saving a system prompt that contains %s', (_name, secret) => {
    renderControls({ draftText: 'You are a release editor.\nReturn JSON.' });
    fireEvent.click(screen.getByRole('button', { name: 'Structure system prompt' }));
    const reviewed = screen.getByLabelText('Reviewed authoring text');
    fireEvent.change(reviewed, { target: { value: `${reviewed.value}\n${secret}` } });
    expect(screen.getByRole('button', { name: 'Save template' })).toBeDisabled();
  });
});
