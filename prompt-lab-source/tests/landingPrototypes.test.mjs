import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

const prototypesUrl = new URL('../prompt-lab-web/public/prototypes/', import.meta.url);
const docsPrototypesUrl = new URL('../../docs/prototypes/', import.meta.url);
const toolsHtml = await readFile(new URL('../prompt-lab-web/public/tools.html', import.meta.url), 'utf8');
const sitemap = await readFile(new URL('../prompt-lab-web/public/sitemap.xml', import.meta.url), 'utf8');
const vercelConfig = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));

const PAGES = ['index.html', 'thread-namer.html', 'prompt-explorer.html', 'prompt-library-v2.html', 'prompt-research.html'];
const FILES = [...PAGES, 'README.md', 'shared/proto.css', 'shared/proto.js'];

test('generated Pages prototypes match the hosted source', async () => {
  for (const filename of FILES) {
    const [canonical, generated] = await Promise.all([
      readFile(new URL(filename, prototypesUrl), 'utf8'),
      readFile(new URL(filename, docsPrototypesUrl), 'utf8'),
    ]);
    assert.equal(generated, canonical, `docs/prototypes/${filename} must match public/prototypes/${filename}`);
  }
  const [sourceEntries, docsEntries] = await Promise.all([
    readdir(prototypesUrl, { recursive: true }),
    readdir(docsPrototypesUrl, { recursive: true }),
  ]);
  assert.deepEqual(docsEntries.sort(), sourceEntries.sort(), 'docs/prototypes/ must hold exactly the hosted files');
});

test('prototype pages hold API keys, so they load no analytics and stay out of search', async () => {
  for (const filename of PAGES) {
    const html = await readFile(new URL(filename, prototypesUrl), 'utf8');
    assert.doesNotMatch(html, /google-analytics|googletagmanager/, `${filename} must not load analytics`);
    assert.match(html, /<meta name="robots" content="noindex,nofollow">/, `${filename} must be noindex`);
  }
  assert.doesNotMatch(sitemap, /\/prototypes\//);
});

test('Vercel serves both prototypes URL forms from the launcher', () => {
  const rewrites = vercelConfig.rewrites
    .filter(({ source }) => source === '/prototypes' || source === '/prototypes/')
    .map(({ source, destination }) => ({ source, destination }));

  assert.deepEqual(rewrites, [
    { source: '/prototypes', destination: '/prototypes/index.html' },
    { source: '/prototypes/', destination: '/prototypes/index.html' },
  ]);
});

test('the tools page links every prototype relatively, so preview, production and Pages all resolve', () => {
  for (const filename of PAGES.filter((name) => name !== 'index.html')) {
    assert.ok(
      toolsHtml.includes(`href="prototypes/${filename}"`),
      `tools.html should link /prototypes/${filename}`,
    );
  }
});

test('the Library loads the PromptLab app library on start and never writes to it', async () => {
  const html = await readFile(new URL('prompt-library-v2.html', prototypesUrl), 'utf8');
  assert.match(html, /const APP_LIBRARY_KEY = 'pl2-library';/);
  assert.match(html, /const synced = syncFromApp\(\);/);
  assert.doesNotMatch(html, /localStorage\.(setItem|removeItem|clear)\b/, 'the Library must only read the app library');
});

test('Thread Namer defaults to current OpenAI and Gemini models with a generous output budget', async () => {
  const html = await readFile(new URL('thread-namer.html', prototypesUrl), 'utf8');
  assert.match(html, /openai: \[\s*\{ id: 'gpt-6\.2-astra'/);
  assert.match(html, /gemini: \[\s*\{ id: 'gemini-4-carbon'/);
  assert.match(html, /const OUTPUT_TOKENS = 32000;/);
  assert.match(html, /const CUSTOM_OUTPUT_TOKENS = 8192;/, 'custom models get a cap older models accept');
  assert.equal((html.match(/gpt-4\.1-mini|gemini-2\.5-flash/g) || []).length, 2, 'the retired IDs appear only in RETIRED_DEFAULTS');
  assert.doesNotMatch(html, /effort: 'low'/);
});

