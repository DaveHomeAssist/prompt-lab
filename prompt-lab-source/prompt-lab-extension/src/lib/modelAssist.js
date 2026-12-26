import { scanSensitiveData, redactPayload } from '../piiScanner.js';
import { withProviderKeys } from './providerKeyStore.js';
import { extractTextFromAnthropic } from '../promptUtils.js';

const PROVIDER_SETTING_KEYS = ['apiKey', 'openaiApiKey', 'geminiApiKey', 'openrouterApiKey', 'ollamaBaseUrl'];

/** True when this device already has a provider key or a local Ollama address. */
export function providerConfigured(storage = globalThis.localStorage) {
  try {
    const settings = withProviderKeys(JSON.parse(storage?.getItem?.('pl2-provider-settings') || 'null') || {});
    return Boolean( PROVIDER_SETTING_KEYS.some((key) => String(settings[key] || '').trim()));
  } catch {
    return false;
  }
}

export function parseModelJson(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : raw;
  const objectStart = body.indexOf('{');
  const objectEnd = body.lastIndexOf('}');
  const arrayStart = body.indexOf('[');
  const arrayEnd = body.lastIndexOf(']');
  const slice = objectStart >= 0 && objectEnd > objectStart
    ? body.slice(objectStart, objectEnd + 1)
    : arrayStart >= 0 && arrayEnd > arrayStart
      ? body.slice(arrayStart, arrayEnd + 1)
      : '';
  if (!slice) return null;
  try { return JSON.parse(slice); } catch { return null; }
}

export function buildSuggestionPayload(kind, text, { current = '', selected = [] } = {}) {
  const source = String(text || '').slice(0, 4000);
  const instruction = kind === 'title'
    ? 'Suggest up to 3 short prompt titles. Reply with JSON only: {"titles":["..."]}. Do not repeat the current title.'
    : 'Suggest up to 4 short tags. Reply with JSON only: {"tags":["..."]}. Skip tags the person already selected.';
  return {
    max_tokens: 280,
    messages: [
      { role: 'system', content: `${instruction} Do not include the prompt's secrets.` },
      { role: 'user', content: JSON.stringify({ current, selected, text: source }) },
    ],
  };
}

export function buildOrganizationPayload(items) {
  return {
    max_tokens: 900,
    messages: [
      {
        role: 'system',
        content: 'Organize a personal prompt library. Reply with JSON only: {"assignments":[{"id":"","collection":"","addTags":[],"title":""}]}. Keep a title blank when the current title is already specific. Do not rewrite prompt text.',
      },
      { role: 'user', content: JSON.stringify({ items }) },
    ],
  };
}

/**
 * Sends one organization or suggestion request. Sensitive text is redacted
 * before it leaves the device. Callers keep the local result when this throws.
 */
export async function requestModelText({ payload, callModel, signal, scan = scanSensitiveData, redact = redactPayload } = {}) {
  if (typeof callModel !== 'function') throw new Error('No model is available.');
  const { matches } = scan({ payload });
  const safePayload = matches?.length ? redact(payload, matches) : payload;
  const data = await callModel(safePayload, { signal });
  return { text: extractTextFromAnthropic(data), redacted: Boolean(matches?.length) };
}

export function mergeSuggestionLists(local = [], model = [], limit = 4) {
  const seen = new Set();
  const ideas = [];
  for (const idea of [
    ...local.map((text) => ({ text, source: 'local' })),
    ...model.map((text) => ({ text, source: 'model' })),
  ]) {
    const key = String(idea.text || '').trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    ideas.push({ text: idea.text, source: idea.source });
    if (ideas.length >= limit) break;
  }
  return ideas;
}
