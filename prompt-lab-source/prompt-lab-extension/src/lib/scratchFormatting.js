// Markers for the Scratch controls that standard Markdown does not name.
// Stored as plain text so save, reload, export, and import keep the formatting.

export const SCRATCH_TEXT_COLORS = Object.freeze([
  { id: 'orange', label: 'Orange' },
  { id: 'red', label: 'Red' },
  { id: 'amber', label: 'Amber' },
  { id: 'green', label: 'Green' },
  { id: 'blue', label: 'Blue' },
  { id: 'violet', label: 'Violet' },
  { id: 'slate', label: 'Slate' },
]);

const COLOR_IDS = new Set(SCRATCH_TEXT_COLORS.map((color) => color.id));

export function scratchColorClass(id) {
  return COLOR_IDS.has(id) ? `md-color md-color-${id}` : '';
}

export function scratchColorPattern() {
  return new RegExp(`\\{(${SCRATCH_TEXT_COLORS.map((color) => color.id).join('|')})\\}(.+?)\\{/\\1\\}`, 'g');
}
