import { describe, expect, it } from 'vitest';
import { formatBuildLabel } from '../buildIdentity.js';

const build = { version: '1.9.0', release: false, date: '2026-12-26', revision: '5572cf3' };

describe('build label', () => {
  it('shows version, build date and short revision', () => {
    expect(formatBuildLabel(build)).toBe('1.9.0-dev · Dec 26 · 5572cf3');
  });

  it('tells two builds of the same version and day apart', () => {
    expect(formatBuildLabel({ ...build, revision: 'c7e6974' })).not.toBe(formatBuildLabel(build));
  });

  it('shows no -dev marker on a release', () => {
    expect(formatBuildLabel({ ...build, release: true })).toBe('1.9.0 · Dec 26 · 5572cf3');
  });

  it('leaves out a date it does not have', () => {
    expect(formatBuildLabel({ ...build, date: '' })).toBe('1.9.0-dev · 5572cf3');
    expect(formatBuildLabel({ ...build, date: '2026-13-40' })).toBe('1.9.0-dev · 5572cf3');
  });
});
