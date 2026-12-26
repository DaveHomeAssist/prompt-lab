import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../prompt-lab-web/${path}`, import.meta.url), 'utf8');
const [landing, tools, templates, sitemap] = await Promise.all([
  read('index.html'),
  read('public/tools.html'),
  read('public/templates/index.html'),
  read('public/sitemap.xml'),
]);
const textOf = (html) => html
  .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/\s+/g, ' ');

// The extension has no public install path yet. Remove this test when it does.
test('public pages do not promote the browser extension before it is published', () => {
  for (const [name, html] of Object.entries({ landing, tools, templates })) {
    // The FAQ still says where a configured key is stored in each app.
    const text = textOf(html).replace('Configured keys stay in browser or extension storage.', '');
    assert.doesNotMatch(text, /\bextension\b/i, `${name} promotes the extension`);
  }
  assert.doesNotMatch(landing, /data-analytics-id="landing\.surface\.extension"/);
});

test('templates page states the real count, the account and the Pro limit', () => {
  const count = [...templates.matchAll(/<div class="template-card"/g)].length;
  const text = textOf(templates);
  assert.ok(text.includes(`${count} ready-to-use templates`));
  assert.match(templates, new RegExp(`<span class="stat-num">${count}</span>\\s*<span class="stat-label">templates</span>`));
  const descriptions = [...templates.matchAll(/<meta [^>]*description" content="([^"]*)"/g)].map((match) => match[1]);
  assert.equal(descriptions.length, 3);
  for (const description of descriptions) assert.match(description, new RegExp(`^Browse ${count} ready-to-use`));

  assert.ok(text.includes('No install. Sign in with a free account.'));
  assert.match(text, /Comparing models needs Pro\./);
  assert.doesNotMatch(templates, /40\+|50\+|no account|zero backend|backend required|in seconds/i);
});

test('the mobile prototype is out of the sitemap but still served', async () => {
  assert.doesNotMatch(sitemap, /promptlab\.tools\/mobile/);
  await access(new URL('../prompt-lab-web/mobile/index.html', import.meta.url));
});
