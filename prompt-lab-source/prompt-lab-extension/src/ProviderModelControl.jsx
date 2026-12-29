import useProviderChoice from './hooks/useProviderChoice.js';
import { modelChoicesFor, providerChoices } from './lib/activeProviderChoice.js';

/** Prominent API provider and model control. Independent of task and destination. */
export default function ProviderModelControl({ m, disabled = false, grouped = false }) {
  const [choice, setChoice] = useProviderChoice();
  const choices = providerChoices();
  const models = modelChoicesFor(choice.provider);
  const knownModel = models.some(item => item.id === choice.model);
  const selectClass = `ui-control ${m.input} border rounded-lg px-2 py-1.5 text-xs ${m.text} min-w-0 w-full`;

  const modelField = (
    <>
      <label className={`min-w-0 text-xs ${m.textSub}`}>
        Model
        <input
          aria-label={grouped ? 'Model' : 'API model'}
          className={selectClass}
          list={`api-models-${choice.provider}`}
          value={choice.model}
          disabled={disabled}
          spellCheck="false"
          onChange={event => setChoice({ provider: choice.provider, model: event.target.value })}
        />
      </label>
      <datalist id={`api-models-${choice.provider}`}>
        {models.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        {!knownModel && choice.model && <option value={choice.model}>{choice.model}</option>}
      </datalist>
    </>
  );

  if (grouped) {
    return (
      <>
        <label className={`min-w-0 text-xs ${m.textSub}`}>
          Provider
          <select aria-label="Provider" className={selectClass} value={choice.provider} disabled={disabled}
            onChange={event => setChoice({ provider: event.target.value })}>
            {choices.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        {modelField}
      </>
    );
  }

  return (
    <div className="pl-provider-control" data-testid="api-provider" aria-label="API provider and model">
      <p className="pl-eyebrow">API</p>
      <div role="radiogroup" aria-label="API provider" className="pl-choice-bar">
        {choices.map(item => (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={choice.provider === item.id}
            disabled={disabled}
            onClick={() => setChoice({ provider: item.id })}
          >
            {item.label}
          </button>
        ))}
      </div>
      {modelField}
      <p className={`text-xs ${m.textMuted}`}>This provider runs Enhance, Compare, chat, and chains. It does not change the prompt task or the intended destination.</p>
    </div>
  );
}
