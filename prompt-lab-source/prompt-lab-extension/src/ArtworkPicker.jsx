import { useEffect, useId, useRef, useState } from 'react';
import Ic from './icons.jsx';
import { useRecentArtwork } from './lib/recentArtwork.js';
import { ARTWORK_COLORS } from './lib/artworkColors.js';
import { EMOJI_CATEGORIES } from './lib/emojiCatalog.js';
import { ARTWORK_ICONS, MAX_ARTWORK_BYTES, safeArtwork, safeEmoji } from './lib/libraryPresentation.js';
import './libraryOrganization.css';

function artworkStyle(artwork) {
  return artwork.color ? { '--pl-artwork-swatch': `var(--pl-artwork-${artwork.color}, currentColor)` } : undefined;
}

export function Artwork({ value, fallback = 'FileText' }) {
  const artwork = safeArtwork(value);
  const [failedImage, setFailedImage] = useState('');
  return <span className="pl-artwork" data-artwork-color={artwork.color || undefined} style={artworkStyle(artwork)} aria-hidden="true">{artwork.image && failedImage !== artwork.image
    ? <img src={artwork.image} alt="" onError={() => setFailedImage(artwork.image)} /> : artwork.emoji ? <span className="pl-artwork-emoji">{artwork.emoji}</span> : <Ic n={artwork.icon === 'Code' ? 'Braces' : artwork.icon || fallback} size={18} />}</span>;
}

const ARTWORK_TABS = [
  { id: 'icons', label: 'Icons' },
  { id: 'emoji', label: 'Emoji' },
  { id: 'image', label: 'Image' },
  { id: 'recent', label: 'Recent' },
];

const withColor = (artwork, next) => safeArtwork({ ...next, ...(artwork.color ? { color: artwork.color } : {}) });

export function ArtworkControls({ value, onChange, disabled = false, label = 'Artwork', onReadyChange, suggestions = [] }) {
  const [error, setError] = useState('');
  const recent = useRecentArtwork();
  const artwork = safeArtwork(value);
  const tabsId = useId();
  const [activeTab, setActiveTab] = useState(() => artwork.image ? 'image' : artwork.emoji ? 'emoji' : 'icons');
  const [emojiInput, setEmojiInput] = useState(artwork.emoji || '');
  const [categoryId, setCategoryId] = useState(EMOJI_CATEGORIES[0].id);
  const [reading, setReading] = useState(false);
  const mounted = useRef(true);
  const pickerRef = useRef(null);
  const category = EMOJI_CATEGORIES.find((item) => item.id === categoryId) || EMOJI_CATEGORIES[0];
  const focusRecentChoice = () => requestAnimationFrame(() => {
    (pickerRef.current?.querySelector('[data-artwork-choice]') || pickerRef.current?.querySelector('[data-artwork-tab="recent"]'))?.focus();
  });
  const selectTab = (id) => {
    if (id === activeTab) return;
    if (activeTab === 'emoji' && emojiInput && !safeEmoji(emojiInput)) {
      setEmojiInput(artwork.emoji || '');
      setError('');
    }
    setActiveTab(id);
  };
  const moveTabFocus = (event, index) => {
    const last = ARTWORK_TABS.length - 1;
    const nextIndex = {
      ArrowLeft: index === 0 ? last : index - 1,
      ArrowRight: index === last ? 0 : index + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (nextIndex == null) return;
    event.preventDefault();
    const next = ARTWORK_TABS[nextIndex].id;
    selectTab(next);
    pickerRef.current?.querySelector(`[data-artwork-tab="${next}"]`)?.focus();
  };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { setEmojiInput(artwork.emoji || ''); }, [artwork.emoji, artwork.icon, artwork.image]);
  useEffect(() => { onReadyChange?.(!reading && (activeTab !== 'emoji' || !emojiInput || Boolean(safeEmoji(emojiInput)))); }, [reading, activeTab, emojiInput, onReadyChange]);
  const chooseEmoji = (emoji) => {
    const safe = safeEmoji(emoji);
    if (!safe) { setError('Choose one emoji, including a flag or a combined emoji.'); return; }
    onChange(withColor(artwork, { icon: '', image: '', emoji: safe }), { emojiCommit: true });
    setEmojiInput(safe);
    setError('');
  };
  const chooseColor = (color) => {
    const next = { icon: artwork.icon, image: artwork.image, ...(artwork.emoji ? { emoji: artwork.emoji } : {}), ...(color ? { color } : {}) };
    onChange(safeArtwork(next));
    setError('');
  };
  const moveEmojiFocus = (event) => {
    const buttons = [...(pickerRef.current?.querySelectorAll('[data-emoji-choice]') || [])];
    const index = buttons.indexOf(document.activeElement);
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 8, ArrowUp: -8 }[event.key];
    if (index < 0 || !step) return;
    const next = buttons[index + step];
    if (!next) return;
    event.preventDefault();
    next.focus();
  };
  const readImage = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > MAX_ARTWORK_BYTES) {
      setError('Choose a PNG, JPEG or WebP image up to 64 KB.'); return;
    }
    setReading(true);
    try {
      const image = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file);
      });
      if (!safeArtwork({ image }).image) throw new Error('Invalid image');
      const preview = new Image();
      preview.src = image;
      await preview.decode();
      if (!preview.naturalWidth || !preview.naturalHeight) throw new Error('Invalid image');
      if (mounted.current) { onChange(withColor(artwork, { ...artwork, image, emoji: '' })); setError(''); }
    } catch { if (mounted.current) setError('This image could not be read. Try another file.'); }
    finally { if (mounted.current) setReading(false); }
  };
  const previewName = artwork.emoji || (artwork.image ? 'Image' : artwork.icon || 'No artwork yet');
  return <fieldset ref={pickerRef} className="pl-artwork-picker pl-artwork-picker-v2" disabled={disabled || reading}>
    <legend>{label}</legend>
    <Artwork value={artwork} />
    <div className="pl-artwork-picker-preview"><strong>{previewName}</strong><small>Artwork preview</small></div>
    <div className="pl-artwork-tabs" role="tablist" aria-label="Artwork sources">
      {ARTWORK_TABS.map(({ id, label: tabLabel }, index) => <button key={id} type="button"
        id={`${tabsId}-tab-${id}`} data-artwork-tab={id} role="tab" aria-selected={id === activeTab}
        aria-controls={`${tabsId}-panel-${id}`} tabIndex={id === activeTab ? 0 : -1}
        onClick={() => selectTab(id)} onKeyDown={event => moveTabFocus(event, index)}>{tabLabel}</button>)}
    </div>
    <div className="pl-artwork-panel" role="tabpanel" id={`${tabsId}-panel-icons`}
      aria-labelledby={`${tabsId}-tab-icons`} hidden={activeTab !== 'icons'}>
      {suggestions.length > 0 && <div className="pl-artwork-suggestions">
        <strong>Suggested for this prompt</strong>
        <div className="pl-artwork-recent-list" role="group" aria-label={`${label} suggestions`}>
          {suggestions.map(item => {
            const name = item.emoji || item.icon;
            return <button key={name} type="button" className="ui-control pl-artwork-suggestion" data-artwork-suggestion aria-label={`Use suggested ${name}`} title={`Use ${name}`} onClick={() => { const chosen = safeArtwork(item); onChange(withColor(artwork, chosen), { emojiCommit: Boolean(chosen.emoji) }); setError(''); }}><Artwork value={item} /></button>;
          })}
        </div>
      </div>}
      <div className="pl-artwork-section">
        <div className="pl-artwork-options">{ARTWORK_ICONS.map(icon => <button key={icon} type="button" aria-label={`${label}: ${icon}`} aria-pressed={!artwork.image && !artwork.emoji && artwork.icon === icon} title={icon} onClick={() => { onChange(withColor(artwork, { icon, image: '' })); setEmojiInput(''); setError(''); }}><Ic n={icon === 'Code' ? 'Braces' : icon} size={16} /></button>)}</div>
      </div>
    </div>
    <div className="pl-artwork-panel pl-artwork-section" role="tabpanel" id={`${tabsId}-panel-emoji`}
      aria-labelledby={`${tabsId}-tab-emoji`} hidden={activeTab !== 'emoji'}>
      <div className="pl-emoji-categories" role="tablist" aria-label="Emoji categories">
        {EMOJI_CATEGORIES.map((item) => <button key={item.id} type="button" role="tab" aria-selected={item.id === category.id} onClick={() => setCategoryId(item.id)}>{item.label}</button>)}
      </div>
      <div className="pl-emoji-grid" role="group" aria-label="Emoji choices" data-testid="artwork-emoji-grid" onKeyDown={moveEmojiFocus}>
        {category.emoji.map((emoji) => <button key={emoji} type="button" data-emoji-choice aria-label={`Use emoji ${emoji}`} aria-pressed={artwork.emoji === emoji} onClick={() => chooseEmoji(emoji)}>{emoji}</button>)}
      </div>
      {/* Emoji pick and clear commit immediately. Icon, image, and color stay a draft until Apply or Save details, so Escape can still discard them. */}
      <label className="pl-artwork-emoji-input">Or paste an emoji<input aria-label={`${label} emoji`} value={emojiInput} placeholder="Paste one emoji" onChange={event => {
        const input = event.target.value; setEmojiInput(input);
        const emoji = safeEmoji(input);
        if (emoji) chooseEmoji(emoji);
        else if (!input) { onChange(safeArtwork({ icon: artwork.icon, image: artwork.image, ...(artwork.color ? { color: artwork.color } : {}) }), { emojiCommit: Boolean(artwork.emoji) }); setError(''); }
        else setError('Choose one emoji, including a flag or a combined emoji.');
      }} /></label>
    </div>
    <div className="pl-artwork-panel pl-artwork-section" role="tabpanel" id={`${tabsId}-panel-image`}
      aria-labelledby={`${tabsId}-tab-image`} hidden={activeTab !== 'image'}>
      <label className="pl-artwork-upload">Choose image<input type="file" accept="image/png,image/jpeg,image/webp" aria-label={`${label} image`} onChange={readImage} /></label>
      {reading && <p role="status">Reading image…</p>}
      <small>PNG, JPEG or WebP · up to 64 KB · stored locally</small>
    </div>
    <div className="pl-artwork-panel pl-artwork-section" role="tabpanel" id={`${tabsId}-panel-recent`}
      aria-labelledby={`${tabsId}-tab-recent`} hidden={activeTab !== 'recent'}>
      {recent.entries.length > 0 && <div className="pl-artwork-recents">
        <div className="pl-artwork-recents-heading"><strong>Recently used</strong>{recent.entries.some(item => !item.pinned) && <button type="button" onClick={() => { if (recent.clear()) focusRecentChoice(); }}>Clear recently used</button>}</div>
        {recent.entries.some(item => item.pinned) && <small>Pinned choices stay when history is cleared.</small>}
        <div className="pl-artwork-recent-list" role="group" aria-label={`${label} recently used`}>
          {recent.entries.map((item, index) => {
            const name = item.image ? `image ${index + 1}` : item.emoji || item.icon;
            return <div className="pl-artwork-recent-choice" data-pinned={Boolean(item.pinned)} key={item.image || item.emoji || item.icon}>
              <button type="button" className="ui-control" data-artwork-choice aria-label={`Use recent ${name}`} title={`Use ${name}`} onClick={() => { const chosen = safeArtwork(item); onChange(chosen, { emojiCommit: Boolean(chosen.emoji) }); setError(''); }}><Artwork value={item} /></button>
              <button type="button" className="ui-control" aria-label={`${item.pinned ? 'Unpin' : 'Pin'} recent ${name}`} aria-pressed={Boolean(item.pinned)} title={item.pinned ? 'Unpin artwork' : 'Pin artwork'} onClick={event => { const button = event.currentTarget; if (recent.togglePin(item)) requestAnimationFrame(() => { if (button.isConnected) { button.focus(); button.scrollIntoView?.({ block: 'nearest' }); } }); }}><Ic n="Pin" size={14} /></button>
              <button type="button" className="ui-control" aria-label={`Remove recent ${name}`} title="Remove from artwork history" onClick={() => { if (recent.remove(item)) focusRecentChoice(); }}><Ic n="X" size={14} /></button>
            </div>;
          })}
        </div>
      </div>}
      {!recent.entries.length && <small>No recent artwork yet.</small>}
      {recent.error && <p role="alert">{recent.error}</p>}
    </div>
    <div className="pl-artwork-section">
      <strong>Color</strong>
      <div className="pl-artwork-colors" role="group" aria-label={`${label} color`}>
        <button type="button" aria-label={`${label} color: None`} aria-pressed={!artwork.color} onClick={() => chooseColor('')}><span className="pl-artwork-swatch" data-artwork-color="none" aria-hidden="true" /><span>None</span></button>
        {ARTWORK_COLORS.map((color) => <button key={color.id} type="button" aria-label={`${label} color: ${color.label}`} aria-pressed={artwork.color === color.id} onClick={() => chooseColor(color.id)}><span className="pl-artwork-swatch" data-artwork-color={color.id} aria-hidden="true" /><span>{color.label}</span></button>)}
      </div>
    </div>
    <button type="button" onClick={() => { onChange({ icon: '', image: '' }, { emojiCommit: Boolean(artwork.emoji) }); setEmojiInput(''); setError(''); }}>Clear artwork</button>
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}

export default function ArtworkPicker(props) {
  return <details className="pl-artwork-details"><summary><Artwork value={props.value} />{props.label || 'Artwork'}</summary><ArtworkControls {...props} /></details>;
}
