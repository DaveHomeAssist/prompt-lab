/** localStorage key for the Settings two-pane Create workspace preference. */
export const CREATE_LAYOUT_STORAGE_KEY = 'pl2-create-layout';

/**
 * Layout used when the key is missing or the stored value is not a choice.
 * Split Pane is the factory default. Extension storage is not used: the
 * preference lives only in localStorage, and usePersistedState does not write
 * the fallback until the Settings toggle changes it. A missing key is therefore
 * both a fresh install and an unmodified factory default.
 */
export const CREATE_LAYOUT_DEFAULT = 'split';

const CREATE_LAYOUTS = new Set(['split', 'stacked']);

/**
 * Resolve the stored Settings layout.
 * `stacked` is kept because the toggle is the only writer, so that value is
 * an explicit opt-out. `split` is an explicit opt-in from before this default
 * (or a later choice to turn it back on). Anything else uses the factory default.
 * @param {unknown} stored
 * @returns {'split' | 'stacked'}
 */
export function resolveCreateLayout(stored) {
  return CREATE_LAYOUTS.has(stored) ? stored : CREATE_LAYOUT_DEFAULT;
}
