// App and Scratch type settings. Families are local stacks only — no font downloads.

export const APPEARANCE_KEY = 'pl2-appearance';
export const APPEARANCE_EVENT = 'pl-appearance-change';

export const APP_FONTS = Object.freeze({
  sans: {
    id: 'sans',
    label: 'System sans',
    stack: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  },
  serif: {
    id: 'serif',
    label: 'Serif',
    stack: 'Georgia, "Iowan Old Style", "Palatino Linotype", Palatino, serif',
  },
  mono: {
    id: 'mono',
    label: 'Monospace',
    stack: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
  },
});

export const SCRATCH_FONTS = Object.freeze({
  inherit: { id: 'inherit', label: 'Match the app', stack: 'inherit' },
  ...APP_FONTS,
});

export const TEXT_SIZES = Object.freeze({
  small: { id: 'small', label: 'Small', px: '15px' },
  medium: { id: 'medium', label: 'Medium', px: '16px' },
  large: { id: 'large', label: 'Large', px: '18px' },
});

export const DEFAULT_APPEARANCE = Object.freeze({
  appFont: 'sans',
  scratchFont: 'inherit',
  textSize: 'medium',
});

export function normalizeAppearance(value) {
  const source = value && typeof value === 'object' ? value : {};
  return {
    appFont: APP_FONTS[source.appFont] ? source.appFont : DEFAULT_APPEARANCE.appFont,
    scratchFont: SCRATCH_FONTS[source.scratchFont] ? source.scratchFont : DEFAULT_APPEARANCE.scratchFont,
    textSize: TEXT_SIZES[source.textSize] ? source.textSize : DEFAULT_APPEARANCE.textSize,
  };
}

export function readAppearance(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(APPEARANCE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE };
    return normalizeAppearance(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function applyAppearance(prefs, root) {
  const next = normalizeAppearance(prefs);
  const target = root || (typeof document !== 'undefined' ? document.documentElement : null);
  if (!target?.style?.setProperty) return next;
  target.style.setProperty('--pl-app-font', APP_FONTS[next.appFont].stack);
  target.style.setProperty('--pl-scratch-font', SCRATCH_FONTS[next.scratchFont].stack);
  target.style.setProperty('--pl-text-size', TEXT_SIZES[next.textSize].px);
  if (target.dataset) {
    target.dataset.appFont = next.appFont;
    target.dataset.scratchFont = next.scratchFont;
    target.dataset.textSize = next.textSize;
  }
  return next;
}

export function writeAppearance(prefs, storage = globalThis.localStorage) {
  const next = normalizeAppearance(prefs);
  try { storage?.setItem?.(APPEARANCE_KEY, JSON.stringify(next)); } catch { /* keep the live choice */ }
  applyAppearance(next);
  try { globalThis.dispatchEvent?.(new CustomEvent(APPEARANCE_EVENT, { detail: next })); } catch { /* no window */ }
  return next;
}

if (typeof document !== 'undefined') {
  try { applyAppearance(readAppearance()); } catch { /* storage can be blocked */ }
}
