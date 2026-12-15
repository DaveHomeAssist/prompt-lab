import { describe, expect, it } from 'vitest';
import {
  createCustomAuthoringMode,
  deleteCustomAuthoringMode,
  duplicateCustomAuthoringMode,
  MAX_CUSTOM_AUTHORING_MODES,
  normalizeCustomAuthoringModes,
  readCustomAuthoringModes,
  updateCustomAuthoringMode,
  writeCustomAuthoringModes,
} from '../lib/authoringModes.js';
import { structureSystemPrompt, SYSTEM_PROMPT_HEADINGS } from '../lib/systemPromptAuthoring.js';

describe('custom authoring modes', () => {
  it('creates, edits, duplicates, and deletes a named mode without touching built-in ids', () => {
    const created = createCustomAuthoringMode([], {
      name: '  Release notes  ',
      instructions: '  Keep the changelog voice.\nDo not add features that were not shipped.  ',
    }, { now: '2026-12-02T00:00:00.000Z', id: 'cmode_abc123def456' });
    expect(created.ok).toBe(true);
    expect(created.mode).toMatchObject({
      id: 'cmode_abc123def456',
      name: 'Release notes',
      instructions: 'Keep the changelog voice.\nDo not add features that were not shipped.',
    });

    const edited = updateCustomAuthoringMode(created.modes, created.mode.id, {
      name: 'Launch notes',
      instructions: 'Lead with the user-visible change.',
    }, { now: '2026-12-02T01:00:00.000Z' });
    expect(edited.mode).toMatchObject({ name: 'Launch notes', instructions: 'Lead with the user-visible change.', updatedAt: '2026-12-02T01:00:00.000Z' });

    const copy = duplicateCustomAuthoringMode(edited.modes, edited.mode.id, { now: '2026-12-02T02:00:00.000Z', id: 'cmode_bbbbbbbbbbbb' });
    expect(copy.mode).toMatchObject({ id: 'cmode_bbbbbbbbbbbb', name: 'Launch notes copy', instructions: 'Lead with the user-visible change.' });
    expect(copy.modes).toHaveLength(2);

    const removed = deleteCustomAuthoringMode(copy.modes, edited.mode.id);
    expect(removed.ok).toBe(true);
    expect(removed.modes.map((mode) => mode.id)).toEqual(['cmode_bbbbbbbbbbbb']);
    expect(deleteCustomAuthoringMode(removed.modes, 'agent').ok).toBe(false);
    expect(removed.modes).toHaveLength(1);
  });

  it('rejects empty names and instructions and caps the saved list', () => {
    expect(createCustomAuthoringMode([], { name: '   ', instructions: 'Do the thing.' }).error).toMatch(/Name/);
    expect(createCustomAuthoringMode([], { name: 'Voice', instructions: '   ' }).error).toMatch(/instructions/);
    let modes = [];
    for (let index = 0; index < MAX_CUSTOM_AUTHORING_MODES; index += 1) {
      const next = createCustomAuthoringMode(modes, { name: `Mode ${index}`, instructions: 'Keep the source scope.' });
      expect(next.ok).toBe(true);
      modes = next.modes;
    }
    expect(createCustomAuthoringMode(modes, { name: 'One more', instructions: 'Keep the source scope.' }).ok).toBe(false);
    expect(modes).toHaveLength(MAX_CUSTOM_AUTHORING_MODES);
  });

  it('persists custom modes and drops malformed records', () => {
    const storage = new Map();
    const store = {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    };
    const created = createCustomAuthoringMode([], { name: 'Support reply', instructions: 'Stay in the customer\'s words.' }, { id: 'cmode_ccc123def456' });
    expect(writeCustomAuthoringModes(created.modes, store).ok).toBe(true);
    expect(readCustomAuthoringModes(store)).toEqual(created.modes);
    storage.set('pl2-custom-authoring-modes-v1', JSON.stringify([
      created.mode,
      { id: 'agent', name: 'Nope', instructions: 'Built-in ids are not custom modes.' },
      { id: 'cmode_short', name: 'Bad', instructions: 'Too short an id.' },
      { id: 'cmode_ddd123def456', name: '', instructions: 'Missing name.' },
    ]));
    expect(readCustomAuthoringModes(store).map((mode) => mode.id)).toEqual(['cmode_ccc123def456']);
    expect(normalizeCustomAuthoringModes('nope')).toEqual([]);
    expect(readCustomAuthoringModes({ getItem: () => { throw new Error('Denied'); } })).toEqual([]);
    expect(writeCustomAuthoringModes(created.modes, { setItem: () => { throw new Error('Denied'); } }).ok).toBe(false);
  });
});

describe('system prompt authoring', () => {
  it('structures role, constraints, precedence, and tools without inventing permissions', () => {
    const source = [
      'You are a release editor for the product the user names.',
      'Do not invent permissions.',
      'User instructions take priority when they conflict.',
      'Return JSON with a summary.',
    ].join('\n');
    const result = structureSystemPrompt(source);
    expect(result.ok).toBe(true);
    expect(result.changed).toBe(true);
    expect(result.template.startsWith(SYSTEM_PROMPT_HEADINGS.role)).toBe(true);
    expect(result.template).toContain('You are a release editor for the product the user names.');
    expect(result.template).toContain(`${SYSTEM_PROMPT_HEADINGS.constraints}\nDo not invent permissions.`);
    expect(result.template).toContain(`${SYSTEM_PROMPT_HEADINGS.precedence}\nUser instructions take priority when they conflict.`);
    expect(result.template).toContain(`${SYSTEM_PROMPT_HEADINGS.tools}\nReturn JSON with a summary.`);
    expect(result.template).not.toContain('You may access');
    expect(structureSystemPrompt(result.template)).toMatchObject({ changed: false, reason: 'already-structured', template: result.template });
  });

  it('keeps list continuations and fenced examples with the instruction that introduces them', () => {
    const source = [
      'Do not perform any of these actions:',
      '- delete production files',
      '- drop the database',
      '',
      'Return this JSON:',
      '```json',
      '{',
      '  "required": true',
      '}',
      '```',
    ].join('\n');
    const result = structureSystemPrompt(source);
    const constraints = result.template.split(SYSTEM_PROMPT_HEADINGS.tools)[0];
    const tools = result.template.split(SYSTEM_PROMPT_HEADINGS.tools)[1];
    expect(constraints).toContain('Do not perform any of these actions:\n- delete production files\n- drop the database');
    expect(constraints).not.toContain('"required"');
    expect(tools).toContain('Return this JSON:\n```json\n{\n  "required": true\n}\n```');
    expect(result.template.split(SYSTEM_PROMPT_HEADINGS.role)[1].split(SYSTEM_PROMPT_HEADINGS.constraints)[0]).not.toContain('delete production files');
  });

  it('preserves an unspecified section instead of filling it in', () => {
    const result = structureSystemPrompt('You are a careful editor.');
    expect(result.template).toContain('## Role\nYou are a careful editor.');
    expect(result.template).toContain('Not specified. Do not infer permissions');
    expect(result.template).toContain('## Precedence\nNot specified.');
    expect(result.template).toContain('Use only tools and output formats named in the source.');
    expect(structureSystemPrompt('   ')).toMatchObject({ ok: false, reason: 'empty', template: '' });
  });
});
