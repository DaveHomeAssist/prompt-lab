import { isDesktopAppSurface } from './billing.js';
import { isExtension } from './platform.js';

export const HELP_GUIDE_PATH = '/guide.html';
export const HELP_GUIDE_ABSOLUTE_URL = 'https://promptlab.tools/guide.html';

/** Hosted web stays on this origin. Extension and desktop open the public guide. */
export function helpGuideHref() {
  if (isExtension || isDesktopAppSurface()) return HELP_GUIDE_ABSOLUTE_URL;
  return HELP_GUIDE_PATH;
}
