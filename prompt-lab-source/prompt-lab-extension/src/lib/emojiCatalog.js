// A built-in emoji set so artwork can be chosen without pasting. One grapheme
// per cell; combined emoji stay a single choice for safeEmoji.
export const EMOJI_CATEGORIES = Object.freeze([
  {
    id: 'smileys',
    label: 'Smileys',
    emoji: ['😀', '😊', '😎', '🤩', '😉', '😇', '🤔', '😴', '🤓', '🥳', '😅', '🙂', '😤', '🤝', '👍', '👀'],
  },
  {
    id: 'people',
    label: 'People',
    emoji: ['👋', '✍️', '🧑‍💻', '👩‍🔬', '👨‍🎨', '👩‍🏫', '🧑‍🚀', '🦸', '🧙', '🧑‍🍳', '👷', '🕵️', '👩‍💼', '🧑‍🌾', '🙋', '🗣️'],
  },
  {
    id: 'nature',
    label: 'Nature',
    emoji: ['🌱', '🌿', '🌸', '🌻', '🍀', '🌲', '🌙', '⭐', '☀️', '🌈', '🔥', '💧', '🌊', '❄️', '⚡', '🐝'],
  },
  {
    id: 'food',
    label: 'Food',
    emoji: ['☕', '🍵', '🍎', '🍋', '🍞', '🧀', '🍕', '🍜', '🍰', '🍪', '🥑', '🍇', '🥕', '🍯', '🍷', '🥗'],
  },
  {
    id: 'activity',
    label: 'Activity',
    emoji: ['🎯', '🏆', '🎮', '🎲', '🧩', '🎨', '🎭', '🎬', '🎤', '🎧', '📚', '✏️', '📝', '📌', '🧪', '🔬'],
  },
  {
    id: 'travel',
    label: 'Travel',
    emoji: ['🏠', '🏢', '🚀', '✈️', '🚗', '🚢', '🗺️', '🧭', '⛺', '🗽', '🗼', '🌋', '🏝️', '🛤️', '🚦', '🌍'],
  },
  {
    id: 'objects',
    label: 'Objects',
    emoji: ['💡', '🔑', '🔒', '📎', '📁', '📦', '🛠️', '⚙️', '💻', '📱', '⌨️', '📷', '🔍', '💎', '🎁', '🧲'],
  },
  {
    id: 'symbols',
    label: 'Symbols',
    emoji: ['✅', '❌', '⚠️', '💬', '💡', '❤️', '⭐', '🔖', '🏁', '♻️', '➕', '➖', '❓', '❗', '💯', '🆕'],
  },
]);

export function emojiInCategory(categoryId) {
  return EMOJI_CATEGORIES.find((category) => category.id === categoryId)?.emoji || EMOJI_CATEGORIES[0].emoji;
}
