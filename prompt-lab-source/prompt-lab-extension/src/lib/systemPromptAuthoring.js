// Local system-prompt authoring. This rearranges text the user already wrote.
// It does not call a provider and it does not invent permissions or tools.

const SECTION_ORDER = ['role', 'constraints', 'precedence', 'tools'];

export const SYSTEM_PROMPT_HEADINGS = Object.freeze({
  role: '## Role',
  constraints: '## Constraints',
  precedence: '## Precedence',
  tools: '## Tools and output format',
});

const ALREADY_STRUCTURED = /##\s*Role[\s\S]*##\s*Constraints[\s\S]*##\s*Precedence[\s\S]*##\s*Tools and output format/i;

function classifyLine(line) {
  const lowered = line.toLowerCase();
  if (/\b(precedence|takes? priority|overrides?|when they conflict)\b/.test(lowered)) return 'precedence';
  if (/\b(tools?|function calls?|output format|respond in|return json|markdown|schema)\b/.test(lowered)) return 'tools';
  if (/\b(must not|do not|don't|never|forbidden|constraint|shall not|cannot|must|required)\b/.test(lowered)) return 'constraints';
  return 'role';
}

function sectionBody(key, lines) {
  if (lines.length) return lines.join('\n');
  if (key === 'constraints') return 'Not specified. Do not infer permissions that the source did not state.';
  if (key === 'tools') return 'Not specified. Use only tools and output formats named in the source.';
  return 'Not specified.';
}

export function structureSystemPrompt(source) {
  const text = String(source || '').replace(/\r\n/g, '\n').trim();
  if (!text) return { ok: false, reason: 'empty', template: '', changed: false };
  if (ALREADY_STRUCTURED.test(text)) {
    return { ok: true, reason: 'already-structured', template: text, changed: false };
  }
  const buckets = { role: [], constraints: [], precedence: [], tools: [] };
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    buckets[classifyLine(line)].push(line.trimEnd());
  }
  const template = SECTION_ORDER
    .map((key) => `${SYSTEM_PROMPT_HEADINGS[key]}\n${sectionBody(key, buckets[key])}`)
    .join('\n\n');
  return { ok: true, reason: 'structured', template, changed: template !== text };
}
