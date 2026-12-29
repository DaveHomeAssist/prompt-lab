import useGenerationOptions from './hooks/useGenerationOptions.js';
import { STRATEGIES, TASKS, TARGETS, OUTPUT_BUDGETS, resolveGenerationOptions } from './lib/generationOptions.js';
import AuthoringModeControls from './AuthoringModeControls.jsx';
import ProviderModelControl from './ProviderModelControl.jsx';

export default function GenerationControls({
  m, mode, onModeChange, onTransform, disabled = false,
  draftText = '', enhancedText = '', onLoadTemplate, onSaveTemplate,
  // Hosted prompt box (Q-043): the four everyday choices in one grid, the rest one step further.
  grouped = false,
  footer = null,
}) {
  const { options, update, error } = useGenerationOptions();
  const effective = resolveGenerationOptions(mode, options);
  const selectClass = `ui-control ${m.input} border rounded-lg px-2 py-1.5 text-xs ${m.text} min-w-0 w-full`;
  const primaryStrategy = STRATEGIES.some(item => item.id === effective.strategy) ? effective.strategy : options.strategy;
  const updateIndependentChoice = patch => {
    update({ task: effective.task, target: effective.target, ...patch });
    onModeChange(options.strategy);
  };
  const chooseStrategy = strategy => {
    update({ strategy });
    onModeChange(strategy);
  };
  const alternativesNote = (
        <p className={`text-xs ${m.textMuted}`}>
          {options.alternatives
            ? 'Enhance shows Expanded, Refined, and Rebuilt together. Refined keeps the approach. Rebuilt changes the structure and keeps the goal. The highlighted result is primary.'
            : 'Alternatives are off, so Enhance returns only the primary result. Turn them on to show Expanded, Refined, and Rebuilt together.'}
        </p>
  );
  const taskChoice = (
      <div className="pl-choice-block">
        <p className="pl-eyebrow">Task</p>
        <div role="radiogroup" aria-label="Task type" className="pl-choice-bar" data-testid="task-choices">
          {TASKS.map(item => (
            <button
              key={item.id}
              type="button"
              role="radio"
              title={item.description}
              aria-checked={effective.task === item.id}
              disabled={disabled}
              onClick={() => updateIndependentChoice({ task: item.id })}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
  );
  const otherChoices = (
    <>
      <label className={`min-w-0 text-xs ${m.textSub}`}>Intended destination
        <select aria-label="Intended destination" className={selectClass} value={effective.target} disabled={disabled}
          onChange={event => updateIndependentChoice({ target: event.target.value })}>
          {TARGETS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      <details className={`text-xs ${m.textSub}`}>
        <summary className="cursor-pointer py-1">Generation options · {STRATEGIES.find(item => item.id === primaryStrategy)?.label || primaryStrategy}</summary>
        <fieldset disabled={disabled} className="mt-2 flex min-w-0 flex-wrap gap-3 rounded-lg border p-2">
          <label className="min-w-0 flex-1">Requested output budget
            <select aria-label="Generation output budget" className={selectClass} value={options.budget} onChange={event => update({ budget: event.target.value })}>
              <option value="auto">Automatic</option>
              {OUTPUT_BUDGETS.map(limit => <option key={limit} value={limit}>{limit.toLocaleString()} tokens</option>)}
            </select>
          </label>
          <label className="pl-check-row flex w-full items-center gap-2">
            <input type="checkbox" checked={options.alternatives} onChange={event => update({ alternatives: event.target.checked })} />Generate alternatives (three candidates total)
          </label>
          <p className="w-full">The destination does not change your enhancement provider. Budgets cover the whole response; hosted and provider limits may be lower. Answer length stays as requested in your prompt. Shorten remains available. Saved Tighter and JSON results stay as they were saved.</p>
          <div className="flex flex-wrap gap-2" aria-label="Optional transformations">
            <button type="button" className={`ui-control rounded-lg px-3 py-1.5 ${m.btn}`} onClick={() => onTransform('shorten')}>Shorten source</button>
          </div>
        </fieldset>
      </details>
    </>
  );
  const authoringProps = {
    m, disabled, draftText, enhancedText, onLoadTemplate, onSaveTemplate,
    onStrategyReset: () => onModeChange(options.strategy),
  };
  const errorNote = error && <p role="alert" className="text-xs text-red-500">{error}</p>;

  if (grouped) {
    return (
      <div className="pl-generation-controls is-grouped" role="group" aria-label="Generation settings">
        <AuthoringModeControls {...authoringProps} layout={({ choice, rest }) => (
          <>
            <div className="pl-write-box-fields">
              <ProviderModelControl m={m} disabled={disabled} grouped />
              {choice}
              <label className={`min-w-0 text-xs ${m.textSub}`}>Rewrite style
                <select aria-label="Rewrite style" className={selectClass} value={primaryStrategy} disabled={disabled}
                  onChange={event => chooseStrategy(event.target.value)}>
                  {STRATEGIES.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>
            </div>
            <details className="pl-write-box-more" data-testid="more-generation-settings">
              <summary className="cursor-pointer text-xs font-semibold">More settings</summary>
              <div className="space-y-2">
                {rest}
                {taskChoice}
                {alternativesNote}
                {otherChoices}
                {footer}
              </div>
            </details>
          </>
        )} />
        {errorNote}
      </div>
    );
  }

  return (
    <div className="pl-generation-controls w-full min-w-0 basis-full space-y-2" aria-label="Generation settings">
      <ProviderModelControl m={m} disabled={disabled} />
      <AuthoringModeControls {...authoringProps} />
      {taskChoice}
      <div className="pl-choice-block">
        <p className="pl-eyebrow">Default results</p>
        <div role="radiogroup" aria-label="Preferred primary candidate" className="pl-choice-bar" data-testid="default-results">
          {STRATEGIES.map(item => (
            <button
              key={item.id}
              type="button"
              role="radio"
              title={item.description}
              aria-checked={primaryStrategy === item.id}
              disabled={disabled}
              onClick={() => chooseStrategy(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {alternativesNote}
      </div>
      {otherChoices}
      {errorNote}
    </div>
  );
}
