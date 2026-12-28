import { describe, expect, it } from 'vitest';
import {
  PACK_IMPORT_BUDGETS,
  assertImportJsonBudget,
  assertImportTextBudget,
} from '../lib/importLimits.js';
import { detectDuplicates, importPresetPack, preparePresetPackImport } from '../lib/presetImport.js';

function packWith(count, extras = {}) {
  return {
    version: '1.0.0',
    type: 'prompt-pack',
    id: 'budget-pack',
    title: 'Budget Pack',
    presets: Array.from({ length: count }, (_, index) => ({
      id: `preset-${index + 1}`,
      title: extras.title || `Preset ${index + 1}`,
      prompt: extras.prompt || `Prompt body ${index + 1}`,
      summary: 'Summary',
      tags: ['budget'],
      category: extras.category || `Area ${index % 3}`,
    })),
  };
}

describe('preset import budgets', () => {
  it('rejects oversized raw text before JSON.parse would run', () => {
    const huge = `{"title":"${'x'.repeat(PACK_IMPORT_BUDGETS.decodedChars)}"}`;
    expect(() => assertImportTextBudget(huge)).toThrow(/too large/);
  });

  it('rejects packs over the record budget', () => {
    expect(() => assertImportJsonBudget(packWith(PACK_IMPORT_BUDGETS.records + 1))).toThrow(/record count/);
    expect(() => preparePresetPackImport(packWith(PACK_IMPORT_BUDGETS.records + 1))).toThrow(/record count/);
  });

  it('rejects overlong strings, titles, metadata depth, and collection counts', () => {
    expect(() => assertImportJsonBudget(packWith(1, { prompt: 'p'.repeat(PACK_IMPORT_BUDGETS.stringLength + 1) }))).toThrow(/string length/);
    expect(() => assertImportJsonBudget(packWith(1, { title: 't'.repeat(PACK_IMPORT_BUDGETS.titleLength + 1) }))).toThrow(/title length/);

    let nested = { leaf: true };
    for (let i = 0; i < PACK_IMPORT_BUDGETS.metadataDepth + 2; i += 1) nested = { child: nested };
    expect(() => assertImportJsonBudget({ ...packWith(1), metadata: nested })).toThrow(/metadata depth/);

    const manyCollections = packWith(PACK_IMPORT_BUDGETS.collections + 1);
    manyCollections.presets.forEach((preset, index) => { preset.category = `Collection ${index}`; });
    expect(() => assertImportJsonBudget(manyCollections)).toThrow(/collections/);
  });

  it('keeps a pack at the record budget importable', () => {
    const prepared = preparePresetPackImport(packWith(3));
    expect(prepared.validation.valid).toBe(true);
    expect(prepared.pack.presets).toHaveLength(3);
  });
});

describe('bounded duplicate detection', () => {
  it('still flags similar titles and exact prompt matches', () => {
    const incoming = [
      { id: 'a', title: 'Prompt Navigation Cleanup', prompt: 'one' },
      { id: 'b', title: 'Other', prompt: 'Exact body text for hash match' },
    ];
    const existing = [
      { id: 'x', title: 'Navigation Cleanup Prompt', enhanced: 'two' },
      { id: 'y', title: 'Unrelated', enhanced: 'Exact body text for hash match' },
    ];
    const result = detectDuplicates(incoming, existing);
    expect(result).toEqual(expect.arrayContaining([
      expect.objectContaining({ reason: 'title-similar', a: expect.objectContaining({ id: 'a' }) }),
      expect.objectContaining({ reason: 'prompt-exact-match', a: expect.objectContaining({ id: 'b' }) }),
    ]));
  });

  it('caps conflict results and stays responsive on large packs', () => {
    const incoming = Array.from({ length: 400 }, (_, index) => ({
      id: `in-${index}`,
      title: `Shared Title ${index % 20}`,
      prompt: `Incoming body ${index}`,
    }));
    const existing = Array.from({ length: 400 }, (_, index) => ({
      id: `ex-${index}`,
      title: `Shared Title ${index % 20} extra`,
      enhanced: `Existing body ${index}`,
    }));
    const started = Date.now();
    const result = detectDuplicates(incoming, existing);
    expect(Date.now() - started).toBeLessThan(1500);
    expect(result.length).toBeLessThanOrEqual(PACK_IMPORT_BUDGETS.conflicts);
    expect(result.length).toBeGreaterThan(0);
  });

  it('does not treat unrelated long titles as duplicates after the compare cap', () => {
    const incoming = [{ id: 'a', title: `${'alpha '.repeat(40)}one`, prompt: 'left' }];
    const existing = [{ id: 'b', title: `${'omega '.repeat(40)}two`, enhanced: 'right' }];
    expect(detectDuplicates(incoming, existing)).toEqual([]);
  });

  it('still skips exact duplicates after title matches fill the preview cap', async () => {
    const existing = [
      ...Array.from({ length: 20 }, (_, index) => ({
        id: `near-${index}`,
        title: `Shared Title ${index}`,
        enhanced: `Existing near body ${index}`,
      })),
      ...Array.from({ length: 300 }, (_, index) => ({
        id: `exact-${index}`,
        title: `Exact ${index}`,
        enhanced: `Exact body ${index}`,
      })),
    ];
    const incoming = [
      { id: 'similar-first', title: 'Shared Title 0 extra', prompt: 'Incoming similar body' },
      ...Array.from({ length: 300 }, (_, index) => ({
        id: `in-${index}`,
        title: `Incoming ${index}`,
        prompt: `Exact body ${index}`,
      })),
    ];
    const conflicts = detectDuplicates(incoming, existing, { maxConflicts: 5 });
    const exactIds = new Set(conflicts.filter((item) => item.reason === 'prompt-exact-match').map((item) => item.a.id));
    expect(exactIds.size).toBe(300);

    const save = async () => true;
    const result = await importPresetPack({
      version: '1.0.0',
      type: 'prompt-pack',
      id: 'exact-after-cap',
      title: 'Exact after cap',
      presets: incoming.map((preset) => ({ ...preset, summary: 'Summary', tags: ['budget'], category: 'Area' })),
    }, { load: async () => existing, save });
    expect(result.skipped.filter((item) => item.reason === 'prompt-exact-match')).toHaveLength(300);
    expect(result.imported.map((item) => item.id)).toEqual(['similar-first']);
  });

  it('returns a skipped invalid-pack result when import exceeds the budget', async () => {
    const save = async () => true;
    const result = await importPresetPack(packWith(PACK_IMPORT_BUDGETS.records + 1), { load: async () => [], save });
    expect(result.imported).toEqual([]);
    expect(result.skipped[0].reason).toBe('invalid-pack');
  });
});
