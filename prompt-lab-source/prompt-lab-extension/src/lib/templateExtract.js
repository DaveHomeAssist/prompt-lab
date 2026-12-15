// Turn a concrete prompt into a reusable {{variable}} template locally.
// Sensitive values become placeholders with no default, so the secret is not
// copied into the template. The source string is never mutated.

import { scanForPII } from './piiEngine.js';
import { parsePromptVariables } from './promptVariables.js';
import { isGhostVar } from '../promptUtils.js';

const EXISTING_PLACEHOLDER = /\{\{[^{}]+\}\}/g;
const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'for', 'of', 'in', 'on', 'with', 'from',
  'this', 'that', 'your', 'you', 'write', 'return', 'please', 'role', 'prompt',
]);
const NAME_STOP = new Set([
  ...STOP_WORDS, 'invite', 'explain', 'send', 'use', 'address', 'keep', 'make', 'create',
  'add', 'show', 'tell', 'ask', 'help', 'review', 'draft', 'summarize', 'describe', 'list',
  'give', 'provide', 'enhanced', 'contact', 'remind', 'then',
]);

function slugName(value, fallback) {
  const words = String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((word) => word && !STOP_WORDS.has(word))
    .slice(0, 3);
  let name = words.join('_').replace(/^[^a-z]+/, '').slice(0, 28);
  if (name.length < 2) name = fallback;
  if (!/^[a-z]/.test(name)) name = `value_${name}`.replace(/^value_value_/, 'value_');
  return name.slice(0, 28) || fallback;
}

function nameIsReserved(name, taken) {
  return taken.has(name) || isGhostVar(name);
}

function uniqueName(base, taken) {
  let name = slugName(base, 'detail');
  if (!nameIsReserved(name, taken)) {
    taken.add(name);
    return name;
  }
  let index = 2;
  while (nameIsReserved(`${name}_${index}`, taken)) index += 1;
  const next = `${name}_${index}`.slice(0, 32);
  taken.add(next);
  return next;
}

function overlaps(ranges, start, end) {
  return ranges.some((range) => start < range.end && end > range.start);
}

export function extractGenericTemplate(text) {
  const source = typeof text === 'string' ? text : '';
  if (!source.trim()) {
    return { ok: false, reason: 'empty', template: '', variables: [], redacted: [], changed: false };
  }

  const kept = [];
  const working = source.replace(EXISTING_PLACEHOLDER, (match) => {
    const token = `\u0000K${kept.length}\u0000`;
    kept.push(match);
    return token;
  });

  const taken = new Set(parsePromptVariables(source).map((variable) => variable.name));
  const ranges = [];

  const { findings } = scanForPII(working);
  for (const finding of findings) {
    const value = working.slice(finding.start, finding.end);
    if (!value || value.includes('\u0000')) continue;
    ranges.push({
      start: finding.start,
      end: finding.end,
      value,
      sensitive: true,
      base: slugName(finding.placeholder || finding.type || 'secret', 'secret'),
      kind: 'sensitive',
      includeDefault: false,
    });
  }

  const addPattern = (regex, build) => {
    for (const match of working.matchAll(regex)) {
      const raw = match[0];
      const start = match.index ?? 0;
      if (!raw || raw.includes('\u0000') || raw.includes('{{')) continue;
      const built = build(raw, match);
      if (!built) continue;
      const value = built.value || raw;
      const rangeStart = start + (built.startAdjust || 0);
      const rangeEnd = rangeStart + value.length;
      if (rangeEnd <= rangeStart || overlaps(ranges, rangeStart, rangeEnd)) continue;
      ranges.push({
        start: rangeStart,
        end: rangeEnd,
        value,
        sensitive: false,
        includeDefault: false,
        ...built,
        value,
        start: rangeStart,
        end: rangeEnd,
      });
    }
  };

  addPattern(/https?:\/\/[^\s<>"')\]]+/gi, (value) => {
    const trimmedUrl = value.replace(/[.,);]+$/, '');
    if (!trimmedUrl) return null;
    return { base: 'url', kind: 'url', includeDefault: false, value: trimmedUrl };
  });

  addPattern(/\b\d{4}-\d{2}-\d{2}\b/g, () => ({ base: 'date', kind: 'date', includeDefault: true }));
  addPattern(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2},\s+\d{4}\b/gi, () => ({
    base: 'date', kind: 'date', includeDefault: true,
  }));
  addPattern(/"([^"\n]{2,120})"|'([^'\n]{2,120})'|`([^`\n]{2,80})`/g, (value) => {
    const inner = value.slice(1, -1);
    return {
      base: slugName(inner, 'detail'),
      kind: 'literal',
      includeDefault: inner.length <= 80 && !inner.includes('|') && !/[{}]/.test(inner),
      inner,
    };
  });
  addPattern(/@[A-Za-z0-9_]{2,32}\b/g, (value) => ({
    base: slugName(value.slice(1), 'handle'),
    kind: 'handle',
    includeDefault: true,
    inner: value,
  }));
  addPattern(/(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[A-Za-z0-9]{1,8}\b/g, () => ({
    base: 'path', kind: 'path', includeDefault: true,
  }));
  addPattern(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2}\b/g, (value) => {
    const words = value.split(/\s+/);
    const kept = NAME_STOP.has(words[0].toLowerCase()) ? words.slice(1) : words;
    if (kept.length < 2) return null;
    const name = kept.join(' ');
    const startAdjust = value.length - name.length;
    return {
      base: slugName(name, 'name'),
      kind: 'name',
      includeDefault: !name.includes('|'),
      inner: name,
      value: name,
      startAdjust,
    };
  });
  addPattern(/\b\d{4,}\b/g, () => ({ base: 'number', kind: 'number', includeDefault: true }));

  const accepted = [];
  ranges.sort((left, right) => left.start - right.start || right.end - left.end);
  let cursor = 0;
  for (const range of ranges) {
    if (range.start < cursor || range.end <= range.start) continue;
    accepted.push(range);
    cursor = range.end;
  }

  const bindings = [];
  const valueToName = new Map();
  let output = working;
  for (const range of [...accepted].reverse()) {
    const key = `${range.sensitive ? 's' : 'v'}:${range.value}`;
    let name = valueToName.get(key);
    if (!name) {
      name = uniqueName(range.base, taken);
      valueToName.set(key, name);
    }
    const inner = range.inner != null ? range.inner : range.value;
    const safeDefault = !range.sensitive && range.includeDefault === true
      && !/[{}|]/.test(inner)
      && inner.length <= 80;
    const token = safeDefault ? `{{${name}|${inner}}}` : `{{${name}}}`;
    output = `${output.slice(0, range.start)}${token}${output.slice(range.end)}`;
    const existing = bindings.find((item) => item.name === name);
    if (existing) existing.count += 1;
    else {
      bindings.push({
        name,
        count: 1,
        kind: range.kind,
        sensitive: range.sensitive === true,
        defaultValue: safeDefault ? inner : null,
      });
    }
  }

  output = output.replace(/\u0000K(\d+)\u0000/g, (_, index) => kept[Number(index)] || '');
  bindings.reverse();
  return {
    ok: true,
    reason: output === source ? 'unchanged' : 'extracted',
    template: output,
    variables: bindings,
    redacted: bindings.filter((item) => item.sensitive).map((item) => ({ name: item.name, kind: item.kind })),
    changed: output !== source,
  };
}
