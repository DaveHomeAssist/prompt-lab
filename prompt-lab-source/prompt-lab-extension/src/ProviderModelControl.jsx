import { useEffect, useState } from 'react';
import { PROVIDER_SETTINGS_CHANGED } from './lib/providerSettingsEvents.js';
import { PROVIDER_SETTINGS_KEY, modelChoicesFor, providerChoices, readProviderChoice, writeProviderChoice } from './lib/activeProviderChoice.js';

/** Prominent API provider and model control. Independent of task and destination. */
export default function ProviderModelControl({ m, disabled = false }) {
  const [choice, setChoice] = useState(() => readProviderChoice());
  useEffect(() => {
    const refresh = (event) => {
      if (event?.type === 'storage' && event.key != null && event.key !== PROVIDER_SETTINGS_KEY) return;
      setChoice(readProviderChoice());
    };
    window.addEventListener('storage', refresh);
    window.addEventListener(PROVIDER_SETTINGS_CHANGED, refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener(PROVIDER_SETTINGS_CHANGED, refresh);
    };
  }, []);

  const choices = providerChoices();
  const models = modelChoicesFor(choice.provider);
  const knownModel = models.some(item => item.id === choice.model);
  const selectClass = `ui-control ${m.input} border rounded-lg px-2 py-1.5 text-xs ${m.text} min-w-0 w-full`;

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
            onClick={() => setChoice(writeProviderChoice({ provider: item.id }))}
          >
            {item.label}
          </button>
        ))}
      </div>
      <label className={`min-w-0 text-xs ${m.textSub}`}>
        Model
        <input
          aria-label="API model"
          className={selectClass}
          list={`api-models-${choice.provider}`}
          value={choice.model}
          disabled={disabled}
          spellCheck="false"
          onChange={event => setChoice(writeProviderChoice({ provider: choice.provider, model: event.target.value }))}
        />
      </label>
      <datalist id={`api-models-${choice.provider}`}>
        {models.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        {!knownModel && choice.model && <option value={choice.model}>{choice.model}</option>}
      </datalist>
      <p className={`text-xs ${m.textMuted}`}>This provider runs Enhance, Compare, chat, and chains. It does not change the prompt task or the intended destination.</p>
    </div>
  );
}
