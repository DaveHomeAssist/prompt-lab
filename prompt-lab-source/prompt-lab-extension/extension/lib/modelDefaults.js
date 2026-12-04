// Provider model IDs as of December 2026. Both extension runtimes share this list.
export const FLAGSHIP_MODELS = Object.freeze({
  anthropic: 'claude-fable-5-2',
  openai: 'gpt-6.2-astra',
  gemini: 'gemini-4-carbon',
  openrouter: 'anthropic/claude-fable-5.2',
});

export function needsReasoningTestBudget(model) {
  return Object.values(FLAGSHIP_MODELS).includes(model) || /^claude-(opus|sonnet|haiku)-5(?:-|$)/.test(model);
}

export function openAiUsesCompletionTokenLimit(model) {
  return /^gpt-6(?:[.-]|$)/.test(model);
}

export function resolveRequestModel(provider, payload, configured, fallback) {
  const requested = payload?.model;
  if (payload?.provider === provider && requested) return requested;
  // Older generic requests carried the Anthropic default even when another
  // provider was selected. A model-scoped request should include its provider.
  const genericAnthropic = requested === FLAGSHIP_MODELS.anthropic || requested === 'claude-sonnet-4-6';
  return configured || (provider !== 'anthropic' && genericAnthropic ? '' : requested) || fallback;
}
