import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkVersions, sourceRoot, versionFiles } from './check-version-consistency.mjs';
import { bumpVersion, planVersionBump } from './bump-version.mjs';

function fixture(run) {
  const workspace = mkdtempSync(join(tmpdir(), 'promptlab-version-'));
  const root = join(workspace, 'prompt-lab-source');
  try {
    for (const file of versionFiles) {
      const from = resolve(sourceRoot, file);
      const to = resolve(root, file);
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(from, to);
    }
    return run(root);
  } finally { rmSync(workspace, { recursive: true, force: true }); }
}
test('bumps every product version without changing locked dependencies', () => fixture(root => {
  const before = JSON.parse(readFileSync(join(root, 'prompt-lab-extension/package-lock.json')));
  const old = checkVersions(root).canonical;
  const next = `${Number(old.split('.')[0]) + 1}.0.0`;
  bumpVersion(next, root); assert.deepEqual(checkVersions(root), { canonical: next, errors: [] });
  const after = JSON.parse(readFileSync(join(root, 'prompt-lab-extension/package-lock.json')));
  before.version = next; before.packages[''].version = next;
  assert.deepEqual(after, before);
}));
test('detects a mismatch in every allowlisted file', () => fixture(root => {
  const version = checkVersions(root).canonical;
  for (const file of versionFiles.filter(file => file !== 'package.json')) {
    const path = join(root, file); const original = readFileSync(path, 'utf8');
    const changed = file.endsWith('Cargo.lock') ? original.replace(/(name = "prompt-lab-desktop"\nversion = ")[^"]+/, '$199.98.97') : original.replace(version, '99.98.97');
    writeFileSync(path, changed);
    assert.ok(checkVersions(root).errors.some(error => error.startsWith(file)), file);
    writeFileSync(path, original);
  }
}));
test('invalid unchanged or lower versions never write a partial bump', () => fixture(root => {
  const original = new Map(versionFiles.map(file => [file, readFileSync(join(root, file), 'utf8')]));
  for (const input of ['', 'v2.0.0', '2.0.0-dev', '01.0.0', '0.0.0', checkVersions(root).canonical]) {
    assert.throws(() => planVersionBump(input, root));
    for (const [file, value] of original) assert.equal(readFileSync(join(root, file), 'utf8'), value);
  }
}));
test('release guard accepts only a matching stable tag', () => {
  const tag = `v${checkVersions().canonical}`;
  for (const [input, expected] of [[tag, 0], ['v99.98.97', 1], ['v1.8.0;echo bad', 1]]) {
    const result = spawnSync(process.execPath, [join(sourceRoot, 'scripts/check-release-tag.mjs'), input]);
    assert.equal(result.status, expected);
  }
});

test('build identity marks only a matching tag as a release', () => {
  const version = checkVersions().canonical;
  for (const [tag, stable] of [[`v${version}`, true], ['v99.98.97', false], ['', false]]) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', "import { buildIdentity } from './scripts/build-identity.mjs'; console.log(JSON.stringify(buildIdentity()));"], {
      cwd: sourceRoot, encoding: 'utf8', env: { ...process.env, GITHUB_SHA: 'abcdef1234567890', GITHUB_REF_TYPE: 'branch', PROMPTLAB_RELEASE_TAG: tag, SOURCE_DATE_EPOCH: '1798243200' },
    });
    assert.equal(result.status, 0);
    const identity = JSON.parse(result.stdout);
    assert.equal(identity.__PL_BUILD_REVISION__, '"abcdef1"');
    assert.equal(identity.__PL_RELEASE_BUILD__, String(stable));
    assert.equal(identity.__PL_BUILD_DATE__, '"2026-12-26"');
  }
});

test('checks and bumps Windows CRLF checkouts', () => fixture(root => {
  for (const file of versionFiles) {
    const path = join(root, file);
    writeFileSync(path, readFileSync(path, 'utf8').replace(/\r?\n/g, '\r\n'));
  }
  const current = checkVersions(root);
  assert.deepEqual(current.errors, []);
  const next = `${Number(current.canonical.split('.')[0]) + 1}.0.0`;
  bumpVersion(next, root);
  assert.deepEqual(checkVersions(root), { canonical: next, errors: [] });
}));
