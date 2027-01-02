import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GENERATION_OPTIONS, STRATEGIES, TARGETS, TASKS, buildGenerationSystemPrompt, normalizeGenerationOptions,
} from '../lib/generationOptions.js';
import { BUILTIN_AUTHORING_MODES } from '../lib/authoringModes.js';

// D-INT-4: General is the mode with no coding or agent assumptions.
const CODING = /\b(?:cod(?:e|ing)|program(?:ming)?|software|developer|framework|runtime|language|architecture|edge cases?|error handling|api|functions?|tests?)\b/i;
const AGENT = /\b(?:agents?|agentic|autonomous|tools?|permissions?|hand-?offs?|sub-?agents?|workflows?|role)\b/i;
const MODEL = /\b(?:claude|chatgpt|gpt|gemini|xml)\b/i;

// The tag list is the user's own vocabulary, so it is left out here.
const general = (extra = {}) => buildGenerationSystemPrompt(
  normalizeGenerationOptions({ ...DEFAULT_GENERATION_OPTIONS, ...extra }), [],
);

describe('General mode stays neutral', () => {
  it('is what a new user gets', () => {
    expect(normalizeGenerationOptions(null)).toMatchObject({ authoringMode: 'general', task: 'general', target: 'general' });
    expect(TASKS[0].id).toBe('general');
    expect(TARGETS[0].id).toBe('general');
    expect(BUILTIN_AUTHORING_MODES[0].id).toBe('general');
  });

  it.each(STRATEGIES.flatMap(({ id }) => [[id, true], [id, false]]))(
    'assumes no coding, agent or model in %s with alternatives %s',
    (strategy, alternatives) => {
      const text = general({ strategy, alternatives });
      expect(text).not.toMatch(CODING);
      expect(text).not.toMatch(AGENT);
      expect(text).not.toMatch(MODEL);
      expect(text).not.toContain('Authoring mode:');
    },
  );

  it('would notice each specialised choice', () => {
    expect(general({ task: 'code' })).toMatch(CODING);
    expect(general({ authoringMode: 'agent' })).toMatch(AGENT);
    expect(general({ target: 'claude' })).toMatch(MODEL);
    expect(general({ target: 'chatgpt' })).toMatch(MODEL);
  });

  it('tells the model not to invent a technical or persona frame', () => {
    const text = general();
    expect(text).toMatch(/Do not invent an audience[^.]*\bstack\b/);
    expect(text).toContain('do not introduce new placeholders or generic expert-persona filler');
  });
});
