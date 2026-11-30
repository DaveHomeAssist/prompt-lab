import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatReleaseDownloads,
  resolveRepository,
  runReleaseDownloadReport,
  summarizeReleaseDownloads,
} from './github-release-downloads.mjs';

test('release download totals skip drafts and sum assets', () => {
  const summary = summarizeReleaseDownloads([
    {
      tag_name: 'v1.9.0',
      draft: false,
      assets: [{ name: 'PromptLab.zip', download_count: 4 }, { name: 'PromptLab.dmg', download_count: 6 }],
    },
    { tag_name: 'v1.8.0', draft: true, assets: [{ name: 'hidden.zip', download_count: 100 }] },
    { tag_name: 'v1.8.0-rc.1', prerelease: true, assets: [{ name: 'rc.zip', download_count: 1 }] },
  ]);
  assert.equal(summary.total, 11);
  assert.equal(summary.rows.length, 2);
  const text = formatReleaseDownloads('DaveHomeAssist/prompt-lab', summary);
  assert.match(text, /v1\.9\.0\s+10/);
  assert.match(text, /PromptLab\.zip\s+4/);
  assert.match(text, /prerelease/);
  assert.equal(text.includes('hidden.zip'), false);
  assert.match(text, /total\s+11/);
});

test('the repository argument stays owner/name', () => {
  assert.equal(resolveRepository({}, ['node', 'script']), 'DaveHomeAssist/prompt-lab');
  assert.equal(resolveRepository({}, ['node', 'script', '--repo=DaveHomeAssist/prompt-lab']), 'DaveHomeAssist/prompt-lab');
  assert.throws(() => resolveRepository({}, ['node', 'script', '--repo=https://github.com/a/b']), /owner\/name/);
});

test('the report uses the public releases API and does not echo a token', async () => {
  let seen = null;
  const fetchImpl = async (url, init) => {
    seen = { url: String(url), authorization: init.headers.Authorization };
    return new Response(JSON.stringify([
      { tag_name: 'v1.9.0', assets: [{ name: 'app.zip', download_count: 3 }] },
    ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const report = await runReleaseDownloadReport({
    env: { GITHUB_TOKEN: 'ghp_secret_value' },
    argv: ['node', 'script'],
    fetchImpl,
  });
  assert.match(seen.url, /^https:\/\/api\.github\.com\/repos\/DaveHomeAssist\/prompt-lab\/releases\?/);
  assert.equal(seen.authorization, 'Bearer ghp_secret_value');
  assert.match(report, /app\.zip\s+3/);
  assert.equal(report.includes('ghp_secret_value'), false);
});
