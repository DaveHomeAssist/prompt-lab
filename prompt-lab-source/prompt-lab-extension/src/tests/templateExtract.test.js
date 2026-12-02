import { describe, expect, it } from 'vitest';
import { extractGenericTemplate } from '../lib/templateExtract.js';

const SECRET = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCD';

describe('extract a reusable template', () => {
  it('parameterizes specifics and strips sensitive values without defaults', () => {
    const source = [
      'Write a launch email for Jane Doe about the "Trailkeeper" app.',
      'Send it to person@example.com on 2026-04-01.',
      `Use the key ${SECRET} and the guide at https://example.com/docs.`,
      'Address {{audience}} directly.',
      'The notes live in src/lib/launch.js.',
    ].join('\n');
    const result = extractGenericTemplate(source);
    expect(result.ok).toBe(true);
    expect(result.changed).toBe(true);
    expect(result.template).toContain('{{audience}}');
    expect(result.template).toContain('{{jane_doe|Jane Doe}}');
    expect(result.template).toContain('{{trailkeeper|Trailkeeper}}');
    expect(result.template).toContain('{{email}}');
    expect(result.template).toContain('{{date_2|2026-04-01}}');
    expect(result.template).not.toMatch(/\{\{date(\||\}\})/);
    expect(result.template).toContain('{{api_key}}');
    expect(result.template).toContain('{{url}}');
    expect(result.template).toContain('{{path|src/lib/launch.js}}');
    expect(result.template).not.toContain(SECRET);
    expect(result.template).not.toContain('person@example.com');
    expect(result.template).not.toContain(`{{api_key|${SECRET}}}`);
    expect(result.redacted.map((item) => item.name)).toEqual(expect.arrayContaining(['email', 'api_key']));
    expect(source).toContain(SECRET);
  });

  it('reuses one placeholder for a repeated value and leaves a generic prompt unchanged', () => {
    const repeated = extractGenericTemplate('Invite Ada Lovelace, then remind Ada Lovelace.');
    expect(repeated.template.match(/\{\{ada_lovelace\|Ada Lovelace\}\}/g)).toHaveLength(2);
    const plain = extractGenericTemplate('Explain the current repository in two paragraphs.');
    expect(plain).toMatchObject({ ok: true, changed: false, template: 'Explain the current repository in two paragraphs.' });
    expect(extractGenericTemplate('  ')).toMatchObject({ ok: false, reason: 'empty', template: '' });
  });

  it('does not allocate ghost variable names and keeps ones the user already wrote', () => {
    const generated = extractGenericTemplate('Schedule the release for 2027-04-01 and copy the "clipboard".');
    expect(generated.template).toContain('{{date_2|2027-04-01}}');
    expect(generated.template).toContain('{{clipboard_2|clipboard}}');
    expect(generated.template).not.toMatch(/\{\{(date|clipboard)(\||\}\})/);
    const existing = extractGenericTemplate('Keep {{date}} and also mention 2027-04-01.');
    expect(existing.template).toContain('{{date}}');
    expect(existing.template).toContain('{{date_2|2027-04-01}}');
  });

  it('keeps an already parameterized template stable', () => {
    const once = extractGenericTemplate('Write about "Trailkeeper" for {{audience}}.');
    const twice = extractGenericTemplate(once.template);
    expect(twice.template).toContain('{{audience}}');
    expect(twice.template).toContain('{{trailkeeper|Trailkeeper}}');
    expect(twice.template).not.toContain('{{trailkeeper|{{trailkeeper');
  });
});
