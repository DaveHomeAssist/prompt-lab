import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PresetImportPanel from '../PresetImportPanel.jsx';
import ProjectProfileBar from '../ProjectProfileBar.jsx';
import { IMPORT_LIMITS, readImportFile } from '../lib/importLimits.js';

const theme = new Proxy({}, { get: () => '' });
const sized = (name, size, text = '{}') => {
  const file = new File([text], name, { type: 'application/json' });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

afterEach(() => vi.restoreAllMocks());

describe('import size limits', () => {
  it('reads a file at the limit and refuses one byte more without reading it', async () => {
    const read = vi.spyOn(FileReader.prototype, 'readAsText');
    await expect(readImportFile(sized('a.json', IMPORT_LIMITS.profiles, '{"a":1}'), IMPORT_LIMITS.profiles)).resolves.toBe('{"a":1}');
    expect(read).toHaveBeenCalledTimes(1);
    await expect(readImportFile(sized('b.json', IMPORT_LIMITS.profiles + 1), IMPORT_LIMITS.profiles)).rejects.toThrow('too large');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('refuses an oversized prompt pack before reading it', async () => {
    const read = vi.spyOn(FileReader.prototype, 'readAsText');
    const { container } = render(<PresetImportPanel m={theme} lib={{ library: [] }} />);
    fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [sized('pack.json', IMPORT_LIMITS.pack + 1)] } });
    await screen.findByText(/too large/);
    expect(read).not.toHaveBeenCalled();
  });

  it('does not parse an oversized pasted pack', async () => {
    const parse = vi.spyOn(JSON, 'parse');
    const { container } = render(<PresetImportPanel m={theme} lib={{ library: [] }} />);
    const huge = `{"title":"${'x'.repeat(IMPORT_LIMITS.pack)}"}`;
    fireEvent.change(container.querySelector('textarea'), { target: { value: huge } });
    await screen.findByText(/too large/);
    expect(parse.mock.calls.some(([text]) => text === huge)).toBe(false);
  });

  it('refuses an oversized profile file, and still imports a normal one', async () => {
    const importText = vi.fn(() => ({ ok: true }));
    const state = { profiles: [], active: null, pickerOpen: false, previewOpen: false, managerOpen: true, runDisabled: false, preamble: '', error: '',
      setPickerOpen: vi.fn(), closePicker: vi.fn(), openManager: vi.fn(), closeManager: vi.fn(), setPreviewOpen: vi.fn(), setRunDisabled: vi.fn(), select: vi.fn(), importText };
    render(<div className="pl-app-shell"><ProjectProfileBar state={state} /></div>);
    const input = document.querySelector('input[type="file"]');
    await act(async () => { fireEvent.change(input, { target: { files: [sized('p.json', IMPORT_LIMITS.profiles + 1)] } }); });
    await screen.findByText(/too large/);
    expect(importText).not.toHaveBeenCalled();
    await act(async () => { fireEvent.change(input, { target: { files: [new File(['[1]'], 'ok.json')] } }); });
    await waitFor(() => expect(importText).toHaveBeenCalledWith('[1]'));
  });
});
