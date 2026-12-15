// Vercel Web Analytics restored Dec 14 2026 at Dave's request. This file replaces
// the PRIV-07 absent-guard (tests/vercel-analytics-absent.test.mjs): it now fails
// if the hosted web app or landing pages stop loading Vercel Web Analytics, and
// keeps Vercel Speed Insights and the extension/desktop bundles out of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { instrumentGoogleAnalytics } from '../prompt-lab-web/scripts/instrument-google-analytics.mjs';

const sourceDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOADER_TAG = '<script src="/vercel-analytics.js" defer><\/script>';
const SPEED_INSIGHTS = /@vercel\/speed-insights|\/_vercel\/speed-insights|vitals\.vercel-insights\.com/;
const VERCEL_ANALYTICS = /@vercel\/analytics|\/_vercel\/insights|va\.vercel-scripts\.com|vercel-analytics\.js/;
const HOSTED_PAGES = [
  'prompt-lab-web/index.html',
  'prompt-lab-web/app/index.html',
  'prompt-lab-web/public/404.html',
  'prompt-lab-web/public/guide.html',
  'prompt-lab-web/public/setup.html',
  'prompt-lab-web/public/tools.html',
  'prompt-lab-web/public/prompt-embed.html',
  'prompt-lab-web/public/privacy.html',
  'prompt-lab-web/public/terms.html',
];
const NON_WEB_ROOTS = [
  'prompt-lab-extension/src',
  'prompt-lab-extension/public',
  'prompt-lab-extension/panel.html',
  'prompt-lab-desktop',
];

async function* walk(target) {
  const full = path.join(sourceDir, target);
  let entries;
  try {
    entries = await readdir(full, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOTDIR') { yield full; return; }
    if (error.code === 'ENOENT') return;
    throw error;
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.') || /^(dist|target|src-tauri\/target)/.test(entry.name)) continue;
    const rel = path.join(target, entry.name);
    if (entry.isDirectory()) {
      if (/(__tests__|tests|e2e)$/.test(entry.name)) continue;
      yield* walk(rel);
    } else if (/\.(html|jsx?|mjs|tsx?|json)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      yield path.join(sourceDir, rel);
    }
  }
}

test('the Vercel Web Analytics loader adds /_vercel/insights/script.js on production hosts only', async () => {
  const loader = await readFile(path.join(sourceDir, 'prompt-lab-web/public/vercel-analytics.js'), 'utf8');
  assert.match(loader, /\/_vercel\/insights\/script\.js/);
  assert.match(loader, /'promptlab\.tools'/);
  assert.match(loader, /'www\.promptlab\.tools'/);
});

test('the hosted web build instruments every page with the Vercel Web Analytics loader, except companion and prototypes', async () => {
  const webPkg = JSON.parse(await readFile(path.join(sourceDir, 'prompt-lab-web/package.json'), 'utf8'));
  assert.match(webPkg.scripts.build, /instrument-google-analytics\.mjs dist/);

  const dir = await mkdtemp(path.join(tmpdir(), 'pl-vercel-analytics-'));
  try {
    const page = '<!doctype html><html><head><script src="/google-analytics.js" defer><\/script></head><body></body></html>';
    await writeFile(path.join(dir, 'index.html'), page);
    await mkdir(path.join(dir, 'app'));
    await writeFile(path.join(dir, 'app/index.html'), page);
    await mkdir(path.join(dir, 'companion'));
    await writeFile(path.join(dir, 'companion/index.html'), '<html><head></head><body></body></html>');
    await mkdir(path.join(dir, 'prototypes'));
    await writeFile(path.join(dir, 'prototypes/index.html'), '<html><head></head><body></body></html>');
    await instrumentGoogleAnalytics(dir);
    await instrumentGoogleAnalytics(dir); // idempotent: a second pass adds no duplicate
    for (const file of ['index.html', 'app/index.html']) {
      const html = await readFile(path.join(dir, file), 'utf8');
      assert.equal(html.split(LOADER_TAG).length - 1, 1, file + ' loads the Vercel Web Analytics loader once');
    }
    for (const file of ['companion/index.html', 'prototypes/index.html']) {
      assert.doesNotMatch(await readFile(path.join(dir, file), 'utf8'), /vercel-analytics\.js/, file + ' stays free of analytics');
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('hosted landing and app pages are pages the build instruments', async () => {
  for (const file of HOSTED_PAGES) {
    const html = await readFile(path.join(sourceDir, file), 'utf8');
    assert.match(html, /<\/head>/i, file + ' has a head the analytics instrumenter can extend');
  }
});

test('the GitHub Pages mirror publishes the Vercel Web Analytics loader', async () => {
  const publish = await readFile(path.join(sourceDir, 'scripts/publish-landing.mjs'), 'utf8');
  assert.match(publish, /\['vercel-analytics\.js', 'vercel-analytics\.js'\]/);
});

test('Vercel Speed Insights stays unloaded', async () => {
  const hits = [];
  for (const root of ['prompt-lab-web', ...NON_WEB_ROOTS]) {
    for await (const file of walk(root)) {
      if (SPEED_INSIGHTS.test(await readFile(file, 'utf8'))) hits.push(path.relative(sourceDir, file));
    }
  }
  assert.deepEqual(hits, []);
  for (const file of ['package.json', 'prompt-lab-web/package.json', 'prompt-lab-extension/package.json']) {
    const pkg = JSON.parse(await readFile(path.join(sourceDir, file), 'utf8'));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies };
    assert.equal(deps['@vercel/speed-insights'], undefined, file + ' must not add @vercel/speed-insights');
  }
});

test('the extension and desktop bundles do not load Vercel Web Analytics (Chrome Web Store remote code)', async () => {
  const hits = [];
  for (const root of NON_WEB_ROOTS) {
    for await (const file of walk(root)) {
      if (VERCEL_ANALYTICS.test(await readFile(file, 'utf8'))) hits.push(path.relative(sourceDir, file));
    }
  }
  assert.deepEqual(hits, []);
});
