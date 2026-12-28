import { describe, expect, it, vi } from 'vitest';

vi.mock('../lib/platform.js', () => ({
  isExtension: true,
}));

vi.mock('../lib/billing.js', () => ({
  isDesktopAppSurface: () => false,
}));

describe('helpGuideHref in the extension', () => {
  it('opens the public guide on promptlab.tools', async () => {
    const { helpGuideHref, HELP_GUIDE_ABSOLUTE_URL } = await import('../lib/helpGuide.js');
    expect(helpGuideHref()).toBe(HELP_GUIDE_ABSOLUTE_URL);
    expect(helpGuideHref()).toContain('guide.html');
  });
});
