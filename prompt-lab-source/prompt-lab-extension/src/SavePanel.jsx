import { useMemo, useRef } from 'react';
import Ic from './icons';
import SaveTagsField from './SaveTagsField.jsx';
import useDialogA11y from './hooks/useDialogA11y.js';
import { getPrimarySaveLabel, SAVE_LABELS } from './lib/promptLifecycle.js';
import { suggestTitleAlternatives } from './lib/titleSuggestions.js';
import { useModelSuggestions } from './hooks/useModelSuggestions.js';

export default function SavePanel({
  m, primaryModKey, saveTargetId, saveTitle, setSaveTitle,
  saveCollection, setSaveCollection, saveTags, setSaveTags,
  libraryTags = [], tagSourceText = '',
  changeNote, setChangeNote, collections,
  showNewColl, setShowNewColl, newCollName, setNewCollName,
  commitNewCollection, doSave, doSaveAsNew, closeSavePanel, canSavePanel,
  canUseCollections = true, onRequestCollectionsUpgrade,
  titleSourceText = '',
}) {
  const titleInputRef = useRef(null);
  const dialogRef = useDialogA11y({ onClose: closeSavePanel, initialFocusRef: titleInputRef });
  const primaryLabel = getPrimarySaveLabel(saveTargetId);
  const localTitles = useMemo(() => suggestTitleAlternatives(titleSourceText, { current: saveTitle }), [titleSourceText, saveTitle]);
  const titleAssist = useModelSuggestions('title', titleSourceText, localTitles, { limit: 5, selected: [saveTitle] });
  const titleIdeas = titleAssist.ideas;
  return (
    <div
      className={`fixed inset-0 z-[90] ${m.modalBg}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeSavePanel();
      }}
    >
    <aside
      ref={dialogRef}
      className={`pl-modal-panel absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l ${m.border} ${m.modal} shadow-2xl`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-panel-title"
      aria-describedby="save-panel-description"
      tabIndex={-1}
    >
      <div className={`flex items-start justify-between gap-3 border-b ${m.border} px-4 py-4`}>
        <div>
          <p id="save-panel-title" className={`text-sm font-semibold ${m.text}`}>
            {primaryLabel}
          </p>
          <p id="save-panel-description" className={`mt-1 text-xs ${m.textMuted}`}>
            {saveTargetId
              ? 'This stores the current draft/output as the next saved version for this prompt.'
              : 'This stores the current draft/output as a reusable prompt in your library.'}
          </p>
        </div>
        <button
          type="button"
          onClick={closeSavePanel}
          className={`ui-control rounded-lg p-2 ${m.btn} ${m.textAlt} transition-colors hover:text-orange-400`}
          aria-label="Close save panel"
        >
          <Ic n="X" size={14} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="flex flex-col gap-4">
          <div>
            <label htmlFor="save-prompt-title" className={`mb-1.5 block text-xs font-semibold uppercase tracking-wider ${m.textSub}`}>Title</label>
            <input
              id="save-prompt-title"
              ref={titleInputRef}
              className={`${m.input} w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 ${m.text}`}
              placeholder="Prompt title…"
              value={saveTitle}
              onChange={(e) => setSaveTitle(e.target.value)}
            />
            {titleIdeas.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Title suggestions">
                <span className={`text-[11px] ${m.textMuted}`}>Suggestions</span>
                {titleIdeas.map((idea) => (
                  <button
                    key={`${idea.source}-${idea.text}`}
                    type="button"
                    onClick={() => { setSaveTitle(idea.text); titleInputRef.current?.focus(); }}
                    className={`ui-control max-w-full truncate rounded-full border px-2.5 py-1 text-[11px] transition-colors ${m.border} ${m.btn} ${m.textAlt} hover:text-orange-400`}
                    aria-label={idea.source === 'model' ? `Use model title: ${idea.text}` : `Use title: ${idea.text}`}
                    title={idea.text}
                  >
                    {idea.text}{idea.source === 'model' ? ' · model' : ''}
                  </button>
                ))}
                {titleAssist.status === 'asking' && <span role="status" className={`text-[11px] ${m.textMuted}`}>Checking your model…</span>}
                {titleAssist.status === 'redacted' && <span role="status" className={`text-[11px] ${m.textMuted}`}>Sensitive text was redacted before the model saw it.</span>}
              </div>
            )}
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor="save-prompt-collection" className={`block text-xs font-semibold uppercase tracking-wider ${m.textSub}`}>Collection</label>
              {canUseCollections && !showNewColl && (
                <button
                  type="button"
                  onClick={() => setShowNewColl(true)}
                  className={`ui-control inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${m.btn} ${m.textAlt}`}
                >
                  <Ic n="Plus" size={11} />
                  New
                </button>
              )}
            </div>
            {canUseCollections ? (
              <div className="flex flex-col gap-2">
                <select
                  id="save-prompt-collection"
                  value={saveCollection}
                  onChange={(e) => setSaveCollection(e.target.value)}
                  className={`${m.input} w-full border rounded-lg px-3 py-2 text-sm ${m.text} focus:outline-none focus:border-orange-500`}
                >
                  <option value="">No Collection</option>
                  {collections.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                {showNewColl && (
                  <div className="flex gap-2">
                    <input
                      autoFocus
                      aria-label="New collection name"
                      className={`flex-1 ${m.input} border rounded-lg px-3 py-2 text-sm ${m.text} focus:outline-none focus:border-orange-500`}
                      placeholder="New collection name…"
                      value={newCollName}
                      onChange={(e) => setNewCollName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitNewCollection();
                        if (e.key === 'Escape') {
                          setNewCollName('');
                          setShowNewColl(false);
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={commitNewCollection}
                      className="ui-control rounded-lg bg-orange-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-500"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className={`${m.codeBlock} rounded-lg border px-3 py-2 text-xs leading-relaxed ${m.border} ${m.textMuted}`}>
                Collections are part of Prompt Lab Pro. Save to the library now, then upgrade when you want grouped prompt sets.
                {typeof onRequestCollectionsUpgrade === 'function' && (
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={onRequestCollectionsUpgrade}
                      className="ui-control rounded-lg bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-orange-500"
                    >
                      Unlock Collections
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <SaveTagsField m={m} saveTags={saveTags} setSaveTags={setSaveTags} libraryTags={libraryTags} sourceText={tagSourceText} />

          {saveTargetId && (
            <div>
              <label htmlFor="save-prompt-change-note" className={`mb-1.5 block text-xs font-semibold uppercase tracking-wider ${m.textSub}`}>Change Note</label>
              <input
                id="save-prompt-change-note"
                className={`${m.input} w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-500 ${m.text}`}
                placeholder="What changed? (optional)"
                value={changeNote}
                onChange={(e) => setChangeNote(e.target.value)}
              />
            </div>
          )}
        </div>
      </div>

      <div className={`border-t ${m.border} px-4 py-4`}>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="save-to-library"
            onClick={() => doSave()}
            disabled={!canSavePanel}
            className="pl-primary-button flex-1"
          >
            <Ic n="Save" size={12} />
            {primaryLabel} {primaryModKey}+S
          </button>
          {saveTargetId && (
            <button
              type="button"
              onClick={() => doSaveAsNew?.()}
              disabled={!canSavePanel}
              className="pl-secondary-button flex-1"
            >
              <Ic n="CopyPlus" size={12} /> {SAVE_LABELS.saveCopy}
            </button>
          )}
          <button
            type="button"
            onClick={closeSavePanel}
            className={`ui-control rounded-lg px-4 text-sm transition-colors ${m.btn} ${m.textBody}`}
          >
            Close
          </button>
        </div>
      </div>
    </aside>
    </div>
  );
}
