import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  generateManifest,
  parseManifest,
  verifyDownloadedArtifacts,
} from './release-installer-hashes.mjs';

async function writeInstaller(root, relativePath, contents) {
  const filePath = join(root, relativePath);
  await mkdir(join(filePath, '..'), { recursive: true });
  await writeFile(filePath, contents);
  return filePath;
}

test('generate writes hashes for built installers and skips app bundles', async () => {
  const repoDir = await mkdtemp(join(tmpdir(), 'promptlab-hash-src-'));
  await writeInstaller(
    repoDir,
    'prompt-lab-source/prompt-lab-desktop/src-tauri/target/release/bundle/deb/PromptLab.deb',
    'deb-bytes',
  );
  await writeInstaller(
    repoDir,
    'prompt-lab-source/prompt-lab-desktop/src-tauri/target/universal-apple-darwin/release/bundle/dmg/PromptLab.dmg',
    'dmg-bytes',
  );
  await mkdir(join(repoDir, 'prompt-lab-source/prompt-lab-desktop/src-tauri/target/release/bundle/macos/Prompt Lab.app'), { recursive: true });

  const { entries, manifest } = await generateManifest({ repoDir, outPath: 'SHA256SUMS' });
  assert.equal(entries.length, 2);
  assert.match(manifest, /PromptLab\.deb/);
  assert.match(manifest, /PromptLab\.dmg/);
  assert.doesNotMatch(manifest, /\.app$/);
  assert.deepEqual(parseManifest(manifest).map((entry) => entry.path).sort(), entries.map((entry) => entry.path).sort());
});

test('generate fails when no installers exist', async () => {
  const repoDir = await mkdtemp(join(tmpdir(), 'promptlab-hash-empty-'));
  await assert.rejects(generateManifest({ repoDir }), /No desktop installers found/);
});

test('verify accepts matching manifests and fails on a missing manifest or hash mismatch', async () => {
  const repoDir = await mkdtemp(join(tmpdir(), 'promptlab-hash-verify-src-'));
  const installerRel = 'prompt-lab-source/prompt-lab-desktop/src-tauri/target/release/bundle/nsis/PromptLab.exe';
  await writeInstaller(repoDir, installerRel, 'exe-bytes');
  const { manifest } = await generateManifest({ repoDir });

  const artifacts = await mkdtemp(join(tmpdir(), 'promptlab-hash-artifacts-'));
  for (const artifact of ['prompt-lab-macos', 'prompt-lab-linux', 'prompt-lab-windows']) {
    await writeInstaller(artifacts, `${artifact}/${installerRel}`, 'exe-bytes');
    await writeFile(join(artifacts, artifact, 'SHA256SUMS'), manifest);
  }

  await verifyDownloadedArtifacts({ rootDir: artifacts });

  await writeFile(join(artifacts, 'prompt-lab-linux', installerRel), 'tampered');
  await assert.rejects(verifyDownloadedArtifacts({ rootDir: artifacts }), /hash mismatch/);

  await writeFile(join(artifacts, 'prompt-lab-linux', installerRel), 'exe-bytes');
  await writeFile(join(artifacts, 'prompt-lab-windows', 'SHA256SUMS'), '');
  await assert.rejects(verifyDownloadedArtifacts({ rootDir: artifacts }), /SHA256SUMS is empty|Missing SHA256SUMS/);
});
