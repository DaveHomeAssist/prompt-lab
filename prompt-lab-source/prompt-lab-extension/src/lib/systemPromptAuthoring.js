// Local system-prompt authoring. This rearranges text the user already wrote.
// It does not call a provider and it does not invent permissions or tools.
// Lists and fenced examples stay with the instruction that introduces them.

const SECTION_ORDER = ['role', 'constraints', 'precedence', 'tools'];

export const SYSTEM_PROMPT_HEADINGS = Object.freeze({
  role: '## Role',
  constraints: '## Constraints',
  precedence: '## Precedence',
  tools: '## Tools and output format',
});

const ALREADY_STRUCTURED = /##\s*Role[\s\S]*##\s*Constraints[\s\S]*##\s*Precedence[\s\S]*##\s*Tools and output format/i;
const LIST_LINE = /^(?:[-*+]|\d+[.)])\s+/;

function classifyLine(line) {
  const lowered = line.toLowerCase();
  if (/\b(precedence|takes? priority|overrides?|when they conflict)\b/.test(lowered)) return 'precedence';
  if (/\b(tools?|function calls?|output format|respond in|return json|markdown|schema|json)\b/.test(lowered)) return 'tools';
  if (/\b(must not|do not|don't|never|forbidden|constraint|shall not|cannot|must|required)\b/.test(lowered)) return 'constraints';
  return 'role';
}

function isListLine(line) {
  return LIST_LINE.test(line.trim());
}

function isIndentedContinuation(line) {
  return /^(?:[ \t]{2,}|\t)\S/.test(line);
}

function leadLine(block) {
  return block.lines.find((line) => {
    const trimmed = line.trim();
    return trimmed && !trimmed.startsWith('```') && !isListLine(line) && !isIndentedContinuation(line);
  }) || block.lines.find((line) => line.trim()) || '';
}

function groupBlocks(text) {
  const lines = text.split('\n');
  const blocks = [];
  let block = null;
  let inFence = false;
  let pendingBlank = false;

  const ensure = (fresh) => {
    if (fresh || !block) {
      block = { lines: [] };
      blocks.push(block);
    }
    return block;
  };

  const append = (line, fresh = false) => {
    const target = ensure(fresh);
    if (pendingBlank && !fresh && target.lines.length) target.lines.push('');
    pendingBlank = false;
    target.lines.push(line);
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (inFence) {
      append(line);
      if (trimmed.startsWith('```')) inFence = false;
      continue;
    }
    if (!trimmed) {
      pendingBlank = true;
      continue;
    }
    if (trimmed.startsWith('```')) {
      append(line);
      inFence = true;
      continue;
    }
    if (isListLine(line) || isIndentedContinuation(line)) {
      append(line);
      continue;
    }
    append(line, true);
  }
  return blocks.filter((item) => item.lines.some((line) => line.trim()));
}

function sectionBody(key, blocks) {
  if (blocks.length) return blocks.join('\n');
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
  for (const block of groupBlocks(text)) {
    const body = block.lines.join('\n').trim();
    if (!body) continue;
    buckets[classifyLine(leadLine(block))].push(body);
  }
  const template = SECTION_ORDER
    .map((key) => `${SYSTEM_PROMPT_HEADINGS[key]}\n${sectionBody(key, buckets[key])}`)
    .join('\n\n');
  return { ok: true, reason: 'structured', template, changed: template !== text };
}
