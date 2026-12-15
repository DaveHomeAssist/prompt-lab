import { beforeEach, describe, expect, it } from 'vitest';
import {
  APPEARANCE_KEY,
  applyAppearance,
  normalizeAppearance,
  readAppearance,
  writeAppearance,
} from '../lib/appearance.js';

describe('appearance settings', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('style');
    delete document.documentElement.dataset.appFont;
    delete document.documentElement.dataset.scratchFont;
    delete document.documentElement.dataset.textSize;
  });

  it('keeps only the local font stacks and known sizes', () => {
    const next = normalizeAppearance({ appFont: 'remote', scratchFont: 'serif', textSize: 'huge' });
    expect(next).toEqual({ appFont: 'sans', scratchFont: 'serif', textSize: 'medium' });
    const applied = applyAppearance({ appFont: 'mono', scratchFont: 'inherit', textSize: 'large' });
    expect(applied).toEqual({ appFont: 'mono', scratchFont: 'inherit', textSize: 'large' });
    const root = document.documentElement;
    expect(root.style.getPropertyValue('--pl-app-font')).toContain('ui-monospace');
    expect(root.style.getPropertyValue('--pl-app-font')).not.toMatch(/https?:|url\(/i);
    expect(root.style.getPropertyValue('--pl-scratch-font')).toBe('inherit');
    expect(root.style.getPropertyValue('--pl-text-size')).toBe('18px');
    expect(root.dataset).toMatchObject({ appFont: 'mono', scratchFont: 'inherit', textSize: 'large' });
  });

  it('persists and restores the choice', () => {
    writeAppearance({ appFont: 'serif', scratchFont: 'mono', textSize: 'small' });
    expect(JSON.parse(localStorage.getItem(APPEARANCE_KEY))).toEqual({
      appFont: 'serif',
      scratchFont: 'mono',
      textSize: 'small',
    });
    document.documentElement.removeAttribute('style');
    applyAppearance(readAppearance());
    expect(document.documentElement.style.getPropertyValue('--pl-app-font')).toContain('Georgia');
    expect(document.documentElement.style.getPropertyValue('--pl-scratch-font')).toContain('monospace');
    expect(document.documentElement.style.getPropertyValue('--pl-text-size')).toBe('15px');
  });
});
