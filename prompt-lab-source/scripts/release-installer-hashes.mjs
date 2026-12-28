#!/usr/bin/env node
/**
 * Generate or verify SHA-256 manifests for desktop release installers.
 *
 *   node scripts/release-installer-hashes.mjs generate --out SHA256SUMS
 *   node scripts/release-installer-hashes.mjs verify --root release-artifacts
 */
import { createHash } from 'node:crypto';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const defaultRepoDir = resolve(scriptDir, '..', '..');

export const INSTALLER_EXTENSIONS = ['.dmg', '.deb', '.AppImage', '.exe', '.msi', '.app.tar.gz'];
export const PLATFORM_ARTIFACTS = ['prompt-lab-macos', 'prompt-lab-linux', 'prompt-lab-windows'];
export const MANIFEST_NAME = 'SHA256SUMS';

const BUNDLE_ROOTS = [
  join('prompt-lab-source', 'prompt-lab-desktop', 'src-tauri', 'target', 'release', 'bundle'),
];

function toPosix(path) {
  return path.split(sep).join('/');
}

export function isInstallerFile(filePath) {
  const name = toPosix(filePath);
  return INSTALLER_EXTENSIONS.some((ext) => name.endsWith(ext));
}

async function pathExists(path) {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (error && error.code === 'ENOENT') return false;
    throw error;
  }
}

async function walkFiles(root) {
  const files = [];
  if (!(await pathExists(root))) return files;

  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(root, entry.name);
    if (entry.isDirectory()) {
      files.push(...await walkFiles(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

async function extraBundleRoots(repoDir) {
  const targetDir = join(repoDir, 'prompt-lab-source', 'prompt-lab-desktop', 'src-tauri', 'target');
  if (!(await pathExists(targetDir))) return [];
  const entries = await readdir(targetDir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && entry.name !== 'release')
    .map((entry) => join(targetDir, entry.name, 'release', 'bundle'));
}

export async function findInstallerFiles(repoDir = defaultRepoDir) {
  const roots = [
    ...BUNDLE_ROOTS.map((root) => join(repoDir, root)),
    ...await extraBundleRoots(repoDir),
  ];
  const files = [];
  for (const root of roots) {
    for (const file of await walkFiles(root)) {
      if (isInstallerFile(file)) files.push(file);
    }
  }
  return [...new Set(files)].sort((a, b) => toPosix(a).localeCompare(toPosix(b)));
}

export async function sha256File(filePath) {
  const bytes = await readFile(filePath);
  return createHash('sha256').update(bytes).digest('hex');
}

export function formatManifest(entries) {
  return `${entries.map(({ hash, path }) => `${hash}  ${path}`).join('\n')}\n`;
}

export function parseManifest(text) {
  const entries = [];
  for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^([0-9a-f]{64}) [ *](.+)$/);
    if (!match) {
      throw new Error(`Invalid SHA-256 manifest line ${index + 1}: ${rawLine}`);
    }
    entries.push({ hash: match[1], path: match[2] });
  }
  return entries;
}

export async function generateManifest({ repoDir = defaultRepoDir, outPath } = {}) {
  const files = await findInstallerFiles(repoDir);
  if (files.length === 0) {
    throw new Error('No desktop installers found to hash.');
  }
  const entries = [];
  for (const file of files) {
    entries.push({
      hash: await sha256File(file),
      path: toPosix(relative(repoDir, file)),
    });
  }
  const manifest = formatManifest(entries);
  if (outPath) {
    await writeFile(resolve(repoDir, outPath), manifest);
  }
  return { entries, manifest };
}

async function findManifest(artifactDir) {
  const direct = join(artifactDir, MANIFEST_NAME);
  if (await pathExists(direct)) return direct;

  const matches = (await walkFiles(artifactDir)).filter((file) => file.endsWith(`${sep}${MANIFEST_NAME}`) || file.endsWith(`/${MANIFEST_NAME}`));
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    throw new Error(`Multiple ${MANIFEST_NAME} files found in ${artifactDir}`);
  }
  return null;
}

async function findInstallersUnder(root) {
  return (await walkFiles(root)).filter((file) => isInstallerFile(file)).sort((a, b) => toPosix(a).localeCompare(toPosix(b)));
}

export async function verifyDownloadedArtifacts({ rootDir }) {
  const artifactsRoot = resolve(rootDir);
  if (!(await pathExists(artifactsRoot))) {
    throw new Error(`Artifact directory missing: ${artifactsRoot}`);
  }

  const failures = [];
  for (const artifact of PLATFORM_ARTIFACTS) {
    const artifactDir = join(artifactsRoot, artifact);
    if (!(await pathExists(artifactDir))) {
      failures.push(`Missing artifact directory ${artifact}`);
      continue;
    }

    const manifestPath = await findManifest(artifactDir);
    if (!manifestPath) {
      failures.push(`Missing ${MANIFEST_NAME} for ${artifact}`);
      continue;
    }

    let entries;
    try {
      entries = parseManifest(await readFile(manifestPath, 'utf8'));
    } catch (error) {
      failures.push(`${artifact}: ${error.message}`);
      continue;
    }
    if (entries.length === 0) {
      failures.push(`${artifact}: ${MANIFEST_NAME} is empty`);
      continue;
    }

    const listed = new Set();
    for (const entry of entries) {
      listed.add(entry.path);
      const filePath = join(artifactDir, entry.path);
      if (!(await pathExists(filePath))) {
        failures.push(`${artifact}: installer listed in manifest is missing: ${entry.path}`);
        continue;
      }
      const actual = await sha256File(filePath);
      if (actual !== entry.hash) {
        failures.push(`${artifact}: hash mismatch for ${entry.path}`);
      }
    }

    for (const installer of await findInstallersUnder(artifactDir)) {
      const relativePath = toPosix(relative(artifactDir, installer));
      if (!listed.has(relativePath)) {
        failures.push(`${artifact}: installer missing from manifest: ${relativePath}`);
      }
    }
  }

  if (failures.length > 0) {
    throw new Error(`SHA-256 verification failed:\n${failures.map((item) => `- ${item}`).join('\n')}`);
  }
}

function readFlag(args, name) {
  const index = args.indexOf(name);
  if (index === -1) return null;
  return args[index + 1] || null;
}

async function main(argv = process.argv.slice(2)) {
  const command = argv[0];
  if (command === 'generate') {
    const outPath = readFlag(argv, '--out') || MANIFEST_NAME;
    const repoDir = resolve(readFlag(argv, '--repo') || defaultRepoDir);
    const { entries } = await generateManifest({ repoDir, outPath });
    process.stdout.write(`Wrote ${entries.length} installer hashes to ${outPath}\n`);
    return;
  }
  if (command === 'verify') {
    const rootDir = resolve(readFlag(argv, '--root') || 'release-artifacts');
    await verifyDownloadedArtifacts({ rootDir });
    process.stdout.write('SHA-256 manifests verified for every platform artifact\n');
    return;
  }
  throw new Error('Usage: release-installer-hashes.mjs generate --out SHA256SUMS | verify --root release-artifacts');
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
