import { fillTemplateVars, isGhostVar, resolveGhostVars } from '../promptUtils';
import { parsePromptVariables } from './promptVariables.js';
import { ensureString } from './utils.js';

/** The text a saved prompt runs with: its improved version, or the original. */
export function savedPromptText(entry) {
  return ensureString(entry?.enhanced).trim() || ensureString(entry?.original).trim();
}

/**
 * Builds the messages that run a saved prompt on one case input. A prompt with
 * exactly one variable to fill takes the input there. Any other prompt is sent
 * as the instructions, with the input as the user message.
 */
export async function buildTestCaseMessages(promptText, inputText) {
  const names = parsePromptVariables(promptText).map(variable => variable.name);
  const manual = names.filter(name => !isGhostVar(name));
  const values = await resolveGhostVars(names.filter(isGhostVar));
  if (manual.length === 1) {
    return { messages: [{ role: 'user', content: fillTemplateVars(promptText, { ...values, [manual[0]]: inputText }) }] };
  }
  return { system: fillTemplateVars(promptText, values), messages: [{ role: 'user', content: inputText }] };
}
