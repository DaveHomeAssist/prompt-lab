import { describe, expect, it, vi } from 'vitest';

vi.mock('../lib/platform.js', () => ({
  isExtension: false,
}));

vi.mock('../lib/billing.js', () => ({
  isDesktopAppSurface: () => false,
}));

describe('helpGuideHref', () => {
  it('points the hosted web app at the local guide', async () => {
    const { helpGuideHref, HELP_GUIDE_PATH } = await import('../lib/helpGuide.js');
    expect(helpGuideHref()).toBe(HELP_GUIDE_PATH);
    expect(helpGuideHref()).toContain('guide.html');
  });
});
