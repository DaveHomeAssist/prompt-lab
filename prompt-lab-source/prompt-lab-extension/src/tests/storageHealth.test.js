import { afterEach, describe, expect, it } from 'vitest';
import { saveJson } from '../lib/storage.js';
import { persistScratchState, SCRATCH_KEY } from '../lib/scratchSchema.js';
import {
  isQuotaError,
  noteStorageWrite,
  resetStorageHealth,
  STORAGE_FULL_MESSAGE,
  storageQuotaFull,
} from '../lib/storageHealth.js';

function quotaError(overrides = {}) {
  const error = new Error(overrides.message || 'storage full');
  if (overrides.name) error.name = overrides.name;
  if (overrides.code !== undefined) error.code = overrides.code;
  return error;
}

afterEach(() => {
  resetStorageHealth();
  localStorage.clear();
});

describe('QuotaExceededError detection', () => {
  it.each([
    ['QuotaExceededError name', quotaError({ name: 'QuotaExceededError' })],
    ['Firefox NS_ERROR_DOM_QUOTA_REACHED', quotaError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })],
    ['legacy code 22', quotaError({ name: 'Error', code: 22 })],
    ['Firefox code 1014', quotaError({ name: 'Error', code: 1014 })],
  ])('treats %s as a quota error', (_label, error) => {
    expect(isQuotaError(error)).toBe(true);
  });

  it('does not treat a generic save failure as a quota error', () => {
    expect(isQuotaError(new Error('QuotaExceededError'))).toBe(false);
    expect(isQuotaError(new Error('SecurityError'))).toBe(false);
    expect(isQuotaError(null)).toBe(false);
  });

  it('keeps STORAGE_FULL_MESSAGE short and actionable', () => {
    expect(STORAGE_FULL_MESSAGE).toMatch(/Browser storage is full/);
    expect(STORAGE_FULL_MESSAGE).toMatch(/still safe in this tab/);
    expect(STORAGE_FULL_MESSAGE).toMatch(/retry/);
  });
});

describe('saveJson quota propagation', () => {
  it('returns false and marks storage full when localStorage throws QuotaExceededError', () => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function quota() {
      throw new DOMException('Storage full', 'QuotaExceededError');
    };
    try {
      expect(saveJson('pl2-library', [{ id: 'a' }])).toBe(false);
      expect(storageQuotaFull()).toBe(true);
    } finally {
      Storage.prototype.setItem = setItem;
    }
  });

  it('returns false without marking storage full for a non-quota write error', () => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function blocked() {
      throw new Error('SecurityError');
    };
    try {
      expect(saveJson('pl2-library', [])).toBe(false);
      expect(storageQuotaFull()).toBe(false);
    } finally {
      Storage.prototype.setItem = setItem;
    }
  });
});

describe('Scratch persist quota propagation', () => {
  it('records a QuotaExceededError from the Scratch writer', () => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function quota(key, value) {
      if (key === SCRATCH_KEY) throw new DOMException('quota', 'QuotaExceededError');
      return setItem.call(this, key, value);
    };
    try {
      const result = persistScratchState({
        pads: [{ id: 'one', name: 'One', content: 'unsaved', timestamp: 10 }],
        activePadId: 'one',
        revision: 1,
        tombstones: {},
      });
      expect(result.ok).toBe(false);
      expect(result.error?.name).toBe('QuotaExceededError');
      expect(storageQuotaFull()).toBe(true);
    } finally {
      Storage.prototype.setItem = setItem;
    }
  });
});

describe('noteStorageWrite', () => {
  it('clears a key only after that key saves again', () => {
    noteStorageWrite('pl2-session-pl2-session', quotaError({ name: 'QuotaExceededError' }));
    expect(storageQuotaFull()).toBe(true);
    noteStorageWrite('pl2-library');
    expect(storageQuotaFull()).toBe(true);
    noteStorageWrite('pl2-session-pl2-session');
    expect(storageQuotaFull()).toBe(false);
  });
});
