import { useId, useState } from 'react';
import GenerationControls from './GenerationControls.jsx';
import useGenerationOptions from './hooks/useGenerationOptions.js';
import useProviderChoice from './hooks/useProviderChoice.js';
import { BUILTIN_AUTHORING_MODES } from './lib/authoringModes.js';

const modeLabel = options => BUILTIN_AUTHORING_MODES.find(mode => mode.id === options.authoringMode)?.label
  || options.authoringName || 'Custom mode';

/**
 * Hosted Write prompt box (Q-043): the prompt, one settings button and one
 * Refine button. The first screen and the workspace beside a result share it.
 * It keeps no copy of the draft or the choices.
 */
export function WriteBox({
  m, tools, field, hasInput, loading = false, hasResult = false, onRefine, shortcutLabel,
  settings, settingsFooter, settingsOpen, onSettingsOpenChange,
}) {
  const [choice] = useProviderChoice();
  const { options } = useGenerationOptions();
  const settingsId = useId();
  return (
    <div className="pl-write-box">
      {tools && <div className="pl-write-box-tools">{tools}</div>}
      {field}
      {settingsOpen && (
        <div id={settingsId} className="pl-write-box-settings" data-testid="write-box-settings">
          <GenerationControls m={m} grouped disabled={loading} {...settings} footer={settingsFooter} />
        </div>
      )}
      <div className="pl-write-box-footer">
        <button type="button" className="pl-write-box-toggle" data-testid="generation-settings-toggle"
          aria-expanded={settingsOpen} aria-controls={settingsOpen ? settingsId : undefined}
          onClick={() => onSettingsOpenChange(!settingsOpen)}>
          <span className="sr-only">Generation settings: </span>
          <strong>{choice.model}</strong> · {modeLabel(options)} · {settingsOpen ? 'Close' : 'Change'}
        </button>
        <button type="button" className="pl-primary-button pl-write-box-refine" data-testid="refine-action"
          title={shortcutLabel} disabled={loading || !hasInput} aria-busy={loading} onClick={onRefine}>
          {loading ? 'Refining...' : hasResult ? 'Refine again' : 'Refine prompt'}
        </button>
      </div>
    </div>
  );
}

/** Hosted Write before the first result: one question, one box, one button. */
export default function WriteFirstScreen({
  m, colorMode, titleId, tools, quality, origin, onboarding, starters = [], onUseStarter, ...box
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const startersId = useId();
  return (
    <div className="pl-create-split pl-create-graphite pl-first-screen" data-testid="first-screen" data-create-theme={colorMode}>
      <section className="pl-first-screen-column" aria-labelledby={titleId}>
        {origin}
        <h2 id={titleId} className="pl-first-screen-title">What do you want the AI to do?</h2>
        <WriteBox m={m} {...box} tools={tools} settingsOpen={settingsOpen} onSettingsOpenChange={setSettingsOpen} />
        {tools && quality}
        {!settingsOpen && starters.length > 0 && (
          <div className="pl-first-screen-starters" role="group" aria-labelledby={startersId}>
            <span id={startersId}>Or start from</span>
            {starters.map(entry => (
              <button key={entry.id} type="button" aria-label={`Load ${entry.title}`} onClick={() => onUseStarter(entry)}>{entry.title}</button>
            ))}
          </div>
        )}
        {onboarding}
      </section>
    </div>
  );
}
