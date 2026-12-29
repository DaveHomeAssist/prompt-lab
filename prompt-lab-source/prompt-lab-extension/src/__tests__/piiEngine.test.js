import { describe, expect, it } from 'vitest';
import { patterns, redactText, scanForPII } from '../lib/piiEngine.js';
import { resolveChatContext } from '../lib/promptChat.js';
import { PROSE_KEPT_CASES, SECRET_REDACTION_CASES } from './secretRedactionCases.js';
import patternSpec from '../../../shared/pii-patterns.json' with { type: 'json' };
import redactionFixtures from '../../../shared/pii-redaction-fixtures.json' with { type: 'json' };

describe('piiEngine', () => {
  it('exposes the shared built-in registry', () => {
    expect(patterns).toEqual(expect.objectContaining({
      ssn: expect.any(Object),
      credit_card: expect.any(Object),
      email: expect.any(Object),
      phone: expect.any(Object),
      ip: expect.any(Object),
      bearer_token: expect.objectContaining({ label: 'Bearer token', placeholder: 'BEARER_TOKEN' }),
    }));
  });

  it('detects multiple built-in PII types from a string', () => {
    const { hasPII, findings } = scanForPII(
      'Reach me at test@example.com, 212-555-7890, 192.168.0.10, and 123-45-6789.',
    );

    expect(hasPII).toBe(true);
    expect(findings.map((finding) => finding.type)).toEqual(
      expect.arrayContaining(['email', 'phone', 'ip', 'ssn']),
    );
  });

  it('validates credit cards with Luhn', () => {
    expect(scanForPII('4111 1111 1111 1111').findings.some((finding) => finding.type === 'credit_card')).toBe(true);
    expect(scanForPII('4111 1111 1111 1112').findings.some((finding) => finding.type === 'credit_card')).toBe(false);
  });

  it('detects AWS access key IDs as API credentials', () => {
    const { findings } = scanForPII('aws AKIAIOSFODNN7EXAMPLE');

    expect(findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'api_key', value: 'AKIAIOSFODNN7EXAMPLE' }),
    ]));
  });

  it('supports limiting enabled patterns', () => {
    const { findings } = scanForPII('test@example.com 123-45-6789', {
      patterns: {
        email: true,
        ssn: false,
      },
    });

    expect(findings).toHaveLength(1);
    expect(findings[0].type).toBe('email');
  });

  it('redacts findings with configurable placeholder style', () => {
    const text = 'Email test@example.com and call 212-555-7890.';
    const findings = scanForPII(text).findings;

    expect(redactText(text, { findings })).toBe('Email EMAIL and call PHONE.');
    expect(redactText(text, { findings, placeholderStyle: 'brackets' })).toBe('Email [EMAIL] and call [PHONE].');
  });
});

describe('piiEngine send-time redaction regressions', () => {
  describe('secret_value captures the whole value', () => {
    it('replaces the full secret, not just its first 10 characters', () => {
      const text = 'password: correcthorsebatterystaple';
      const { findings } = scanForPII(text);

      expect(findings).toEqual([
        expect.objectContaining({ type: 'secret_value', value: 'correcthorsebatterystaple', start: 10, end: 35 }),
      ]);
      expect(redactText(text)).toBe('password: SECRET');
    });

    it.each([
      ['double-quoted', 'token = "abcdefghijklmnop1234"', 'token = "SECRET"'],
      ['single-quoted and followed by text', "secret: 'abcdefghijklmnop1234' and more text", "secret: 'SECRET' and more text"],
      ['followed by a query-string delimiter', 'client_secret=abcdefghijklmnop1234&next=1', 'client_secret=SECRET&next=1'],
      ['a dot-joined JWT', 'token: eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlMTIzNDU2', 'token: SECRET'],
      ['base64-padded', 'secret = c3VwZXJzZWNyZXR2YWx1ZQ==', 'secret = SECRET'],
      ['followed by a sentence period', 'The password: correcthorsebatterystaple.', 'The password: SECRET.'],
      // Residual gaps from the Oct 5 fix: punctuation inside a bare value and spaces inside a quoted one.
      ['a bare value with punctuation', 'password: correct!horse#battery$staple', 'password: SECRET'],
      ['a double-quoted passphrase with spaces', 'password: "my secret phrase here"', 'password: "SECRET"'],
      ['a single-quoted passphrase with spaces', "secret = 'open sesame please'", "secret = 'SECRET'"],
      ['a connection-string field', 'Password=abc!def123456;Database=prod', 'Password=SECRET;Database=prod'],
      ['a bare value with punctuation before a comma', 'token: abc!def123456, then continue', 'token: SECRET, then continue'],
    ])('redacts the whole value when it is %s', (_name, text, expected) => {
      expect(redactText(text)).toBe(expected);
    });

    it('has no upper length cap, so a very long secret is still replaced whole', () => {
      expect(redactText(`password: ${'a'.repeat(200)}`)).toBe('password: SECRET');
    });

    it.each([
      'The password must be at least 12 characters long.',
      'Never share your password: it is private.',
      'Use a strong password and rotate the token regularly.',
      'password: short',
      'password: {{db_password}}',
      'Set the password = $DB_PASSWORD_PROD before deploying.',
    ])('leaves ordinary prose and template references alone: %s', (text) => {
      expect(scanForPII(text)).toEqual({ hasPII: false, findings: [] });
      expect(redactText(text)).toBe(text);
    });
  });

  describe('api_key assignment captures the whole value', () => {
    it('does not stop at a hyphen inside the value', () => {
      expect(redactText('api_key: abcdefghijkl-mnopqrstuvwxyz')).toBe('API_KEY');
    });

    it('redacts a hyphenated provider key sent in an x-api-key header', () => {
      expect(redactText('x-api-key: sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCD')).toBe('x-API_KEY');
    });

    it('redacts a colon value that contains symbols', () => {
      expect(redactText('api_key: x#9abcdefghijklmnop')).toBe('API_KEY');
      expect(redactText('x-api-key: x#9abcdefghijklmnop')).toBe('x-API_KEY');
      expect(redactText('apikey: Zq!8mN#4pL0vR2tY')).toBe('API_KEY');
    });

    it('redacts a quoted key name in JSON or a dict literal', () => {
      expect(redactText('{"apiKey": "Zq!8mN#4pL0vR2tYabc"}')).toBe('{"API_KEY"}');
      expect(redactText("{'api_key': 'Zq!8mN#4pL0vR2tYabc'}")).toBe("{'API_KEY'}");
    });

    it('keeps sentence punctuation after the value', () => {
      expect(redactText('Set api_key: abcdEFGH1234ijkl.')).toBe('Set API_KEY.');
    });

    it('leaves references and links alone', () => {
      for (const text of [
        'api_key: {{OPENAI_API_KEY}}',
        'api_key: ${OPENAI_API_KEY}',
        'api_key: $OPENAI_API_KEY_PROD',
        'api_key: process.env.OPENAI_API_KEY',
        'api key: https://example.com/settings/keys',
      ]) {
        expect(redactText(text)).toBe(text);
      }
    });
  });

  describe('ssn', () => {
    it('leaves a bare nine-digit order or tracking number alone', () => {
      for (const text of ['Order 123456789 shipped', 'Tracking 987654321', 'id 123456789']) {
        expect(redactText(text)).toBe(text);
        expect(scanForPII(text).findings.filter((finding) => finding.type === 'ssn')).toEqual([]);
      }
    });

    it('still redacts the dashed form anywhere', () => {
      expect(redactText('Reach me at 123-45-6789.')).toBe('Reach me at SSN.');
      expect(redactText('SSN 123-45-6789')).toBe('SSN SSN');
    });

    it('redacts an undashed or spaced number that follows an SSN label', () => {
      expect(redactText('ssn: 123456789')).toBe('ssn: SSN');
      expect(redactText('SSN is 123 45 6789')).toBe('SSN is SSN');
      expect(redactText('Social Security Number: 123456789')).toBe('Social Security Number: SSN');
      expect(redactText('social security no. 123-45-6789')).toBe('social security no. SSN');
    });
  });

  describe('bearer_token', () => {
    it('detects a bare Authorization bearer token', () => {
      const text = 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789';
      const { hasPII, findings } = scanForPII(text);

      expect(hasPII).toBe(true);
      expect(findings).toEqual([
        expect.objectContaining({
          type: 'bearer_token',
          placeholder: 'BEARER_TOKEN',
          value: 'abcdefghijklmnopqrstuvwxyz0123456789',
          start: 22,
          end: 58,
        }),
      ]);
      expect(redactText(text)).toBe('Authorization: Bearer BEARER_TOKEN');
      expect(redactText(text, { placeholderStyle: 'brackets' })).toBe('Authorization: Bearer [BEARER_TOKEN]');
    });

    it.each([
      ['a lowercase scheme', 'authorization: bearer abcdefghijklmnopqrstuvwxyz0123456789', 'authorization: bearer BEARER_TOKEN'],
      ['an uppercase scheme', 'AUTHORIZATION: BEARER abcdefghijklmnopqrstuvwxyz0123456789', 'AUTHORIZATION: BEARER BEARER_TOKEN'],
      [
        'a curl header with text after it',
        'curl -H "Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789" https://api.example.com',
        'curl -H "Authorization: Bearer BEARER_TOKEN" https://api.example.com',
      ],
      [
        'a JWT',
        'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlMTIzNDU2',
        'Authorization: Bearer BEARER_TOKEN',
      ],
    ])('redacts %s', (_name, text, expected) => {
      expect(redactText(text)).toBe(expected);
    });

    it('does not double-redact a token that is also an API key', () => {
      const text = 'Authorization: Bearer sk-abcdefghijklmnopqrstuvwxyz0123 and then more text';
      const { findings } = scanForPII(text);

      // One region, one finding. On an exact tie the more specific api_key label wins.
      expect(findings).toHaveLength(1);
      expect(findings[0]).toEqual(expect.objectContaining({ type: 'api_key', value: 'sk-abcdefghijklmnopqrstuvwxyz0123' }));
      expect(redactText(text)).toBe('Authorization: Bearer API_KEY and then more text');
    });

    it('covers the whole token when it extends past the API key match inside it', () => {
      const text = 'Authorization: Bearer ghp_abcdefghijklmnopqrstuvwxyz0123456789.extra-segment_here ok';
      const { findings } = scanForPII(text);

      expect(findings).toEqual([expect.objectContaining({ type: 'bearer_token' })]);
      expect(redactText(text)).toBe('Authorization: Bearer BEARER_TOKEN ok');
    });

    it.each([
      'The bearer of this letter is trusted.',
      'Bearer authentication is described in RFC 6750.',
      'Send Bearer {{token}} with the request.',
      'Send Bearer $API_TOKEN with the request.',
      'Authorization: Bearer short',
      'The pallbearer abcdefghijklmnopqrstuvwxyz0123456789 arrived.',
    ])('leaves prose, placeholders and short values alone: %s', (text) => {
      expect(scanForPII(text)).toEqual({ hasPII: false, findings: [] });
      expect(redactText(text)).toBe(text);
    });

    it('can be switched off like every other detector', () => {
      const text = 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789';

      expect(scanForPII(text, { patterns: { bearer_token: false } }).hasPII).toBe(false);
      expect(scanForPII(text, { enabledTypes: ['email'] }).hasPII).toBe(false);
      expect(scanForPII(text, { enabledTypes: ['bearer_token'] }).hasPII).toBe(true);
    });
  });

  describe('phone numbers with a leading paren or plus', () => {
    it.each([
      ['parenthesized area code', 'Contact jane.doe@example.com or (555) 123-4567.', 'Contact EMAIL or PHONE.'],
      ['parenthesized area code with no space', 'call (555)123-4567 now', 'call PHONE now'],
      ['plus-prefixed country code', 'call +1 555 123 4567 now', 'call PHONE now'],
      ['plus-prefixed country code and parenthesized area code', 'call +1 (555) 123-4567 now', 'call PHONE now'],
      ['plain dashed number before a period', 'call 555-123-4567.', 'call PHONE.'],
    ])('redacts a %s as one span', (_name, text, expected) => {
      expect(redactText(text)).toBe(expected);
    });

    it('includes the opening paren in the reported finding', () => {
      const text = 'Contact jane.doe@example.com or (555) 123-4567.';
      const phone = scanForPII(text).findings.find((finding) => finding.type === 'phone');

      expect(phone).toEqual(expect.objectContaining({ value: '(555) 123-4567', start: 32, end: 46 }));
    });

    it('still needs a word boundary before bare digits', () => {
      expect(scanForPII('ref abc5551234567 only').findings.some((finding) => finding.type === 'phone')).toBe(false);
    });
  });

  describe('overlapping findings', () => {
    it('keeps one finding when a phone-shaped local part belongs to an email address', () => {
      const text = 'mail 5551234567@example.com please';
      const { findings } = scanForPII(text);

      expect(findings).toEqual([expect.objectContaining({ type: 'email', start: 5, end: 27 })]);
      expect(redactText(text)).toBe('mail EMAIL please');
    });

    it('keeps the text after an assignment that is both an api_key and a secret_value', () => {
      const text = 'private_key: abcdefghij1234567890 and then more words';

      expect(scanForPII(text).findings).toHaveLength(1);
      expect(redactText(text)).toBe('API_KEY and then more words');
    });

    it('widens the kept finding on a partial overlap so no tail survives', () => {
      const text = 'Contact jane.doe@example.com now';
      const options = { customPatterns: ['Contact jane'] };
      const { findings } = scanForPII(text, options);

      expect(findings).toEqual([
        expect.objectContaining({ type: 'custom', value: 'Contact jane.doe@example.com', start: 0, end: 28 }),
      ]);
      expect(redactText(text, options)).toBe('REDACTED now');
    });

    it('resolves overlaps in findings supplied by the caller', () => {
      const text = 'mail 5551234567@example.com please';
      const findings = [
        { type: 'phone', placeholder: 'PHONE', value: '5551234567', start: 5, end: 15 },
        { type: 'email', placeholder: 'EMAIL', value: '5551234567@example.com', start: 5, end: 27 },
      ];

      expect(redactText(text, { findings })).toBe('mail EMAIL please');
    });
  });
});

describe('current provider keys, env files, and other credential shapes', () => {
  it.each(SECRET_REDACTION_CASES)('redacts %s', (_name, input, expected, secret) => {
    expect(redactText(input)).toBe(expected);
    expect(redactText(input)).not.toContain(secret);
  });

  it('keeps the existing placeholder shape for a bracketed redaction', () => {
    expect(redactText('key sk-proj-FAKEFAKEFAKEFAKEFAKE', { placeholderStyle: 'brackets' })).toBe('key [API_KEY]');
  });

  it('treats an unquoted passphrase as one span through the end of the line', () => {
    const text = 'password: correct horse battery staple';
    expect(scanForPII(text).findings).toEqual([
      expect.objectContaining({ type: 'secret_value', value: 'correct horse battery staple', placeholder: 'SECRET' }),
    ]);
  });

  it.each(PROSE_KEPT_CASES)('leaves ordinary prose alone: %s', (text) => {
    expect(scanForPII(text)).toEqual({ hasPII: false, findings: [] });
    expect(redactText(text)).toBe(text);
  });

  it('redacts a real key inside a 200KB near-miss paste within a time bound', () => {
    const secret = 'sk-ant-api03-FAKEFAKEFAKEFAKEFAKEFAKE0123456789';
    const chunk = 'sk- eyJ password: ab -----BEGIN NOT A KEY----- AKIA ghp_ xoxb- sk_live_ whsec_ github_pat_ AIza The token sits on the desk. ';
    let big = '';
    while (big.length < 50000) big += 'eyJ';
    while (big.length < 100000) big += 'sk-';
    while (big.length < 150000) big += '-----BEGIN ';
    while (big.length < 200000) big += chunk;
    big = `${big.slice(0, 200000)}\n${secret}\n`;

    const started = performance.now();
    const redacted = redactText(big);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(big.length).toBeGreaterThan(200000);
    expect(redacted).not.toContain(secret);
    expect(redacted).toContain('API_KEY');
  });
});

describe('chat context', () => {
  it('redacts a fake key in every section of the assembled context', () => {
    const fakeKey = `sk-ant-${'fake0'.repeat(8)}`;
    const { context } = resolveChatContext({
      source: 'both',
      draft: `Draft uses ${fakeKey}`,
      enhanced: `Enhanced uses ${fakeKey}`,
      custom: `Notes use ${fakeKey}`,
    });
    expect(context.split(fakeKey)).toHaveLength(4);
    expect(scanForPII(context).findings).toHaveLength(3);
    expect(redactText(context)).not.toContain(fakeKey);
  });
});

describe('shared sensitive-data spec', () => {
  it('compiles the pattern file the iOS app ships', () => {
    expect(Object.keys(patterns)).toEqual(patternSpec.detectors.map((detector) => detector.id));
    for (const detector of patternSpec.detectors) {
      const pattern = patterns[detector.id];
      expect(pattern.label).toBe(detector.label);
      expect(pattern.placeholder).toBe(detector.placeholder);
      if (detector.regex) {
        expect(pattern.regex.source).toBe(detector.regex);
        expect(pattern.regex.flags).toBe(detector.flags);
      } else {
        expect(pattern.regex).toBeUndefined();
      }
    }
  });

  it('matches the fixture corpus consumed by the iOS tests', () => {
    for (const fixture of redactionFixtures.cases) {
      expect({ name: fixture.name, text: redactText(fixture.input) }).toEqual({ name: fixture.name, text: fixture.plain });
      expect({ name: fixture.name, text: redactText(fixture.input, { placeholderStyle: 'brackets' }) }).toEqual({ name: fixture.name, text: fixture.brackets });
      expect({
        name: fixture.name,
        findings: scanForPII(fixture.input).findings.map(({ type, start, end, placeholder }) => ({ type, start, end, placeholder })),
      }).toEqual({ name: fixture.name, findings: fixture.findings });
    }
  });
});
