import { useState } from 'react';
import Ic from './icons';
import useDialogA11y from './hooks/useDialogA11y.js';
import useGenerationOptions from './hooks/useGenerationOptions.js';
import useCustomAuthoringModes from './hooks/useCustomAuthoringModes.js';
import { BUILTIN_AUTHORING_MODES, isCustomAuthoringModeId } from './lib/authoringModes.js';
import { structureSystemPrompt } from './lib/systemPromptAuthoring.js';
import { extractGenericTemplate } from './lib/templateExtract.js';
import { parsePromptVariables } from './lib/promptVariables.js';
import { scanForPII } from './lib/piiEngine.js';

const CREDENTIAL_TYPES = new Set([
  'api_key',
  'bearer_token',
  'secret_value',
  'labeled_secret',
  'possible_secret',
  'basic_auth',
  'credit_card',
  'ssn',
]);

function reviewFindings(text, kind) {
  const findings = scanForPII(text).findings;
  const blocking = kind === 'template'
    ? findings
    : findings.filter((finding) => CREDENTIAL_TYPES.has(finding.type));
  return { findings, blocking };
}

const EMPTY_THEME = {
  input: '', text: '', textSub: '', textAlt: '', textMuted: '', btn: '',
  surface: '', border: '', modal: '', modalBg: '',
};

function templateTitle(text) {
  const line = String(text || '')
    .split('\n')
    .map((item) => item.replace(/^#+\s*/, '').trim())
    .find(Boolean) || 'Reusable template';
  const clipped = line.slice(0, 60);
  if (clipped.toLowerCase().startsWith('template')) return clipped.slice(0, 80);
  return `Template: ${clipped}`.slice(0, 80);
}

function AuthoringReviewDialog({ m, review, onChange, onLoad, onSave, onExtractDraft, onClose }) {
  const dialogRef = useDialogA11y({ open: Boolean(review), onClose });
  if (!review) return null;
  const variables = parsePromptVariables(review.text);
  const { findings, blocking } = reviewFindings(review.text, review.kind);
  const blocked = blocking.length > 0;
  const theme = { ...EMPTY_THEME, ...m };
  return (
    <div className={`fixed inset-0 z-[90] flex items-center justify-center p-4 ${theme.modalBg || 'bg-black/70'}`} data-dialog-scrim="true">
      <div
        ref={dialogRef}
        className={`pl-modal-panel flex max-h-[90vh] w-full max-w-lg flex-col gap-3 overflow-y-auto rounded-xl border p-5 ${theme.modal} ${theme.text}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="authoring-review-title"
        data-testid="authoring-review"
        tabIndex={-1}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="authoring-review-title" className="text-sm font-bold">{review.title}</h2>
          <button type="button" onClick={onClose} aria-label="Close review" className={`min-h-11 min-w-11 rounded-lg p-2 ${theme.textSub}`}>
            <Ic n="X" size={15} />
          </button>
        </div>
        <p className={`text-xs ${theme.textAlt}`}>{review.description}</p>
        {review.notice && <p className={`text-xs ${theme.textSub}`}>{review.notice}</p>}
        {blocked && (
          <p role="alert" className="text-xs text-red-500">
            This text still contains sensitive data. Remove it before loading or saving. Nothing has been stored.
          </p>
        )}
        {!blocked && findings.length > 0 && (
          <p className={`text-xs ${theme.textSub}`}>Contact details from the source are still in this draft. Review them before you load or save.</p>
        )}
        <label className={`text-xs ${theme.textSub}`}>
          Review text
          <textarea
            aria-label="Reviewed authoring text"
            className={`mt-1 min-h-40 w-full rounded-lg border px-3 py-2 text-sm ${theme.input} ${theme.text}`}
            value={review.text}
            onChange={(event) => onChange(event.target.value)}
          />
        </label>
        {variables.length > 0 && (
          <ul aria-label="Template variables" className={`flex flex-wrap gap-1.5 text-xs ${theme.textSub}`}>
            {variables.map((variable) => (
              <li key={variable.name} className="rounded-full border px-2 py-0.5 font-mono">{`{{${variable.name}}}`}</li>
            ))}
          </ul>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            className="pl-primary-button ui-control min-h-11 flex-1 rounded-lg px-3 py-2 text-sm font-semibold"
            disabled={blocked || !review.text.trim() || !onLoad}
            onClick={() => onLoad(review.text, templateTitle(review.text))}
          >
            Load into editor
          </button>
          <button
            type="button"
            className={`ui-control min-h-11 flex-1 rounded-lg border px-3 py-2 text-sm font-semibold ${theme.btn}`}
            disabled={blocked || !review.text.trim() || !onSave}
            onClick={() => onSave({
              title: templateTitle(review.text),
              text: review.text,
              kind: review.kind,
            })}
          >
            Save template
          </button>
        </div>
        {review.draftAvailable && (
          <button type="button" className={`text-left text-xs underline ${theme.textAlt}`} onClick={onExtractDraft}>
            Extract the current draft instead
          </button>
        )}
        {review.status && <p role="status" className={`text-xs ${theme.textSub}`}>{review.status}</p>}
      </div>
    </div>
  );
}

export default function AuthoringModeControls({
  m = EMPTY_THEME,
  disabled = false,
  draftText = '',
  enhancedText = '',
  onLoadTemplate,
  onSaveTemplate,
  onStrategyReset,
  // Places the mode picker and the rest separately. Same state, same actions.
  layout = null,
}) {
  const theme = { ...EMPTY_THEME, ...m };
  const { options, update } = useGenerationOptions();
  const custom = useCustomAuthoringModes();
  const [form, setForm] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [review, setReview] = useState(null);
  const selectClass = `ui-control ${theme.input} border rounded-lg px-2 py-1.5 text-xs ${theme.text} min-w-0 w-full`;
  const selectedCustom = custom.modes.find((mode) => mode.id === options.authoringMode);
  const missingCustom = isCustomAuthoringModeId(options.authoringMode) && !selectedCustom;
  const hint = selectedCustom
    ? selectedCustom.instructions
    : (BUILTIN_AUTHORING_MODES.find((mode) => mode.id === options.authoringMode)?.description
      || 'Choose an authoring mode. Expanded, Refined, and Rebuilt stay available.');

  const choose = (id, mode) => {
    const selected = mode || custom.modes.find((item) => item.id === id);
    update({
      authoringMode: id,
      authoringInstruction: selected?.instructions || '',
      authoringName: selected?.name || '',
    });
    onStrategyReset?.();
  };

  const saveForm = () => {
    if (!form) return;
    const saved = form.id
      ? custom.updateMode(form.id, form)
      : custom.createMode(form);
    if (!saved.mode) return;
    choose(saved.mode.id, saved.mode);
    setForm(null);
  };

  const openExtract = (text, label, draftAvailable) => {
    const result = extractGenericTemplate(text);
    if (!result.ok) return;
    const notice = result.redacted.length
      ? 'Sensitive values were removed and were not kept as defaults.'
      : (result.changed ? '' : 'No specific values were generalized. You can still save this text as a template.');
    setReview({
      kind: 'template',
      title: 'Reusable template',
      description: `Extracted from the ${label}. The open prompt stays as it is until you load this template. Save stores a separate library prompt.`,
      notice,
      text: result.template,
      draftAvailable,
      status: '',
    });
  };

  const extract = () => {
    const enhanced = String(enhancedText || '');
    const draft = String(draftText || '');
    if (enhanced.trim()) openExtract(enhanced, 'enhanced prompt', Boolean(draft.trim()));
    else openExtract(draft, 'current draft', false);
  };

  const structure = () => {
    const draft = String(draftText || '').trim() ? draftText : enhancedText;
    const result = structureSystemPrompt(draft);
    if (!result.ok) return;
    choose('system');
    setReview({
      kind: 'system',
      title: 'System prompt',
      description: result.reason === 'already-structured'
        ? 'This draft already has Role, Constraints, Precedence, and Tools and output format. The open prompt stays as it is until you load it.'
        : 'The draft was organized into Role, Constraints, Precedence, and Tools and output format. Nothing was invented, and the open prompt stays as it is until you load it.',
      notice: 'System prompt mode is selected for the next Refine. Permissions are not inferred.',
      text: result.template,
      draftAvailable: false,
      status: '',
    });
  };

  const loadReview = (text, title) => {
    onLoadTemplate?.(text, title);
    setReview(null);
  };

  const saveReview = async (payload) => {
    if (!onSaveTemplate) return;
    let saved = null;
    try {
      saved = await onSaveTemplate(payload);
    } catch {
      saved = null;
    }
    setReview((current) => (current ? {
      ...current,
      status: saved?.id
        ? 'Saved to your library as a separate prompt. The open prompt was not changed.'
        : 'The template could not be saved. The open prompt was not changed.',
    } : current));
  };

  const canExtract = Boolean(String(enhancedText || '').trim() || String(draftText || '').trim());
  const canStructure = canExtract;

  const choice = (
      <label className={`min-w-0 text-xs ${theme.textSub}`}>{layout ? 'Mode' : 'Authoring mode'}
        <select
          aria-label={layout ? 'Mode' : 'Authoring mode'}
          className={selectClass}
          value={options.authoringMode}
          disabled={disabled}
          onChange={(event) => choose(event.target.value)}
        >
          <optgroup label="Built in">
            {BUILTIN_AUTHORING_MODES.map((mode) => (
              <option key={mode.id} value={mode.id}>{mode.label}</option>
            ))}
          </optgroup>
          {(custom.modes.length > 0 || missingCustom) && (
            <optgroup label="Custom">
              {custom.modes.map((mode) => (
                <option key={mode.id} value={mode.id}>{mode.name}</option>
              ))}
              {missingCustom && <option value={options.authoringMode}>Unavailable custom mode</option>}
            </optgroup>
          )}
        </select>
      </label>
  );
  const rest = (
    <>
      <p className={`text-xs ${theme.textMuted}`}>{hint}</p>
      {selectedCustom && !form && (
        <div className="flex flex-wrap gap-2" aria-label="Custom mode actions">
          <button type="button" className={`ui-control rounded-lg px-2.5 py-1.5 text-xs ${theme.btn}`} disabled={disabled} onClick={() => { setConfirmDeleteId(''); setForm({ id: selectedCustom.id, name: selectedCustom.name, instructions: selectedCustom.instructions }); }}>Edit</button>
          <button type="button" className={`ui-control rounded-lg px-2.5 py-1.5 text-xs ${theme.btn}`} disabled={disabled} onClick={() => {
            const saved = custom.duplicateMode(selectedCustom.id);
            if (saved.mode) choose(saved.mode.id, saved.mode);
          }}>Duplicate</button>
          {confirmDeleteId === selectedCustom.id ? (
            <>
              <button type="button" className="ui-control rounded-lg border border-red-500/40 px-2.5 py-1.5 text-xs text-red-400" disabled={disabled} onClick={() => {
                const saved = custom.deleteMode(selectedCustom.id);
                if (saved.ok) choose('general');
                setConfirmDeleteId('');
              }}>Delete this mode</button>
              <button type="button" className={`ui-control rounded-lg px-2.5 py-1.5 text-xs ${theme.btn}`} onClick={() => setConfirmDeleteId('')}>Keep mode</button>
            </>
          ) : (
            <button type="button" className={`ui-control rounded-lg px-2.5 py-1.5 text-xs ${theme.btn}`} disabled={disabled} onClick={() => setConfirmDeleteId(selectedCustom.id)}>Delete</button>
          )}
        </div>
      )}
      {form ? (
        <form className="space-y-2" data-testid="custom-mode-form" onSubmit={(event) => { event.preventDefault(); saveForm(); }}>
          <label className={`block text-xs ${theme.textSub}`}>Mode name
            <input aria-label="Mode name" className={selectClass} value={form.name} maxLength={60} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </label>
          <label className={`block text-xs ${theme.textSub}`}>Rewrite instructions
            <textarea aria-label="Rewrite instructions" className={`${selectClass} min-h-24`} value={form.instructions} maxLength={4000} onChange={(event) => setForm({ ...form, instructions: event.target.value })} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="pl-primary-button ui-control rounded-lg px-3 py-1.5 text-xs font-semibold">Save mode</button>
            <button type="button" className={`ui-control rounded-lg px-3 py-1.5 text-xs ${theme.btn}`} onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <button type="button" className={`ui-control rounded-lg px-3 py-1.5 text-xs ${theme.btn}`} disabled={disabled} onClick={() => { setConfirmDeleteId(''); setForm({ name: '', instructions: '' }); }}>
          New custom mode
        </button>
      )}
      {(custom.error) && <p role="alert" className="text-xs text-red-500">{custom.error}</p>}
      <div className="flex flex-wrap gap-2" aria-label="Authoring actions">
        <button type="button" className={`ui-control rounded-lg px-3 py-1.5 text-xs ${theme.btn}`} disabled={disabled || !canStructure} onClick={structure}>
          Structure system prompt
        </button>
        <button type="button" className={`ui-control rounded-lg px-3 py-1.5 text-xs ${theme.btn}`} disabled={disabled || !canExtract} onClick={extract}>
          Extract template
        </button>
      </div>
      <AuthoringReviewDialog
        m={theme}
        review={review}
        onChange={(text) => setReview((current) => (current ? { ...current, text, status: '' } : current))}
        onLoad={onLoadTemplate ? loadReview : undefined}
        onSave={onSaveTemplate ? saveReview : undefined}
        onExtractDraft={review?.draftAvailable ? () => openExtract(draftText, 'current draft', false) : undefined}
        onClose={() => setReview(null)}
      />
    </>
  );
  if (layout) return layout({ choice, rest });

  return (
    <div className="w-full min-w-0 space-y-2" data-testid="authoring-mode-controls">
      {choice}
      {rest}
    </div>
  );
}
