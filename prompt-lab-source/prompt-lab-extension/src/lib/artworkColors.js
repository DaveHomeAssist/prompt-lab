// Shared swatches for prompt artwork and custom labels. Ids are stored;
// the hex values stay in CSS so a saved library never carries raw styles.
export const ARTWORK_COLORS = Object.freeze([
  { id: 'ember', label: 'Ember' },
  { id: 'gold', label: 'Gold' },
  { id: 'leaf', label: 'Leaf' },
  { id: 'sea', label: 'Sea' },
  { id: 'violet', label: 'Violet' },
  { id: 'rose', label: 'Rose' },
  { id: 'slate', label: 'Slate' },
]);

export const ARTWORK_COLOR_IDS = Object.freeze(ARTWORK_COLORS.map((color) => color.id));

export function safeArtworkColor(value) {
  return ARTWORK_COLOR_IDS.includes(value) ? value : '';
}
