import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ChainRunnerPanel from '../ChainRunnerPanel.jsx';
import { callModel } from '../api.js';

vi.mock('../api.js', () => ({ callModel: vi.fn() }));
vi.mock('../experimentStore.js', () => ({ listRunsByTrace: vi.fn(async () => []) }));
vi.mock('../lib/runPersistence.js', () => ({ initRunPersistence: vi.fn() }));
vi.mock('../icons.jsx', () => ({ default: () => null }));

const m = {
  border: '', surface: '', textSub: '', btn: '', textAlt: '', textMuted: '',
  input: '', text: '', textBody: '', codeBlock: '',
};

const library = [{
  id: 'chain-1',
  title: 'Profile scan chain',
  metadata: { chain: { version: 1, steps: [{ label: 'Summarize', template: 'Summarize {{input}}' }] } },
}];

function profile(instructions) {
  return {
    id: 'profile-1',
    name: 'Fixture profile',
    instructions,
    outputFormat: 'Plain text',
    selected: true,
    createdAt: '2026-11-23T12:00:00.000Z',
    updatedAt: '2026-11-23T12:00:00.000Z',
  };
}

function renderPanel(profileSendRef, notify = vi.fn()) {
  render(<ChainRunnerPanel
    m={m}
    library={library}
    notify={notify}
    copy={vi.fn()}
    onSendToEditor={vi.fn()}
    onClose={vi.fn()}
    profileSendRef={profileSendRef}
  />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Chain input' }), { target: { value: 'the fixture' } });
  return notify;
}

describe('ChainRunnerPanel profile-sensitive-data scan', () => {
  beforeEach(() => {
    callModel.mockReset();
    callModel.mockResolvedValue({ content: [{ text: 'Done' }] });
  });

  it('blocks a sensitive profile before the provider is called', async () => {
    const notify = renderPanel({
      current: { profile: profile('Contact private.person@example.com.'), disabled: false },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Run Chain' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining('sensitive data detected')));
    expect(callModel).not.toHaveBeenCalled();
  });

  it('sends the scanned profile payload and honors the per-run opt-out', async () => {
    const profileSendRef = {
      current: { profile: profile('Use concise language.'), disabled: false },
    };
    renderPanel(profileSendRef);
    fireEvent.click(screen.getByRole('button', { name: 'Run Chain' }));
    await waitFor(() => expect(callModel).toHaveBeenCalledTimes(1));
    expect(callModel.mock.calls[0][0]).toMatchObject({
      system: expect.stringContaining('Use concise language.'),
      messages: [{ role: 'user', content: 'Summarize the fixture' }],
    });

    await waitFor(() => expect(screen.getByRole('button', { name: 'Run Chain' })).toBeEnabled());
    profileSendRef.current = { ...profileSendRef.current, disabled: true };
    callModel.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Run Chain' }));
    await waitFor(() => expect(callModel).toHaveBeenCalledTimes(1));
    expect(callModel.mock.calls[0][0].system).toBeUndefined();
  });
});
