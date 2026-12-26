// Q-013: every hosted HTML page shares an origin with /app/, where provider
// keys are stored. Each one needs its own script-src and connect-src, so an
// injected script cannot load from, or send a key to, an arbitrary host.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const webDir = fileURLToPath(new URL('../prompt-lab-web/', import.meta.url));

// Pages with no policy on purpose. Path relative to prompt-lab-web/, then why.
const EXCEPTIONS = {};

const skipDirs = new Set(['node_modules', 'dist', 'tests', 'test-results', 'playwright-report']);

function htmlFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return skipDirs.has(entry.name) ? [] : htmlFiles(path);
    return entry.name.endsWith('.html') ? [path] : [];
  });
}

function directives(html) {
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)?.[1];
  if (!csp) return null;
  return new Map(csp.split(';').map((part) => part.trim().split(/\s+/)).filter(([name]) => name)
    .map(([name, ...sources]) => [name, sources]));
}

const pages = htmlFiles(webDir).map((path) => ({ name: relative(webDir, path).replaceAll('\\', '/'), html: readFileSync(path, 'utf8') }));

test('the scan finds the hosted pages', () => {
  for (const name of ['index.html', 'app/index.html', 'mobile/index.html', 'public/tools.html', 'public/templates/index.html', 'public/prototypes/index.html']) {
    assert.ok(pages.some((page) => page.name === name), name);
  }
});

for (const { name, html } of pages) {
  test(`${name}: limits where scripts load from and where they can connect`, () => {
    if (EXCEPTIONS[name]) return;
    const policy = directives(html);
    assert.ok(policy, `${name} has no Content-Security-Policy meta tag. Add one, or add a reason to EXCEPTIONS.`);
    for (const directive of ['script-src', 'connect-src']) {
      const sources = policy.get(directive) || policy.get('default-src');
      assert.ok(sources, `${name} sets neither ${directive} nor default-src`);
      for (const open of ['*', 'https:', 'http:']) {
        assert.ok(!sources.includes(open), `${name} ${directive} allows ${open}`);
      }
    }
    // A meta policy covers only what follows it.
    const before = html.slice(0, html.indexOf('http-equiv="Content-Security-Policy"'));
    assert.doesNotMatch(before, /<script\b(?![^>]*application\/ld\+json)|<link\b[^>]*rel="stylesheet"/i, `${name}: move the policy above the first script or stylesheet`);
  });
}

test('exceptions name a real page and give a reason', () => {
  for (const [name, reason] of Object.entries(EXCEPTIONS)) {
    assert.ok(pages.some((page) => page.name === name), `${name} is not a page`);
    assert.ok(reason.length > 20, `${name} needs a reason`);
  }
});
