import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const sourceDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = resolve(sourceDir, '..');
const workflowDir = join(repoDir, '.github', 'workflows');

const PINNED_SHA = /^[0-9a-f]{40}$/;
const SECRET_NAMES = ['CLERK_SECRET_KEY', 'PROMPTLAB_QA_FREE_USER_ID', 'STRIPE_TEST_SECRET_KEY'];

async function readWorkflow(name) {
  return readFile(join(workflowDir, name), 'utf8');
}

function indentOf(line) {
  const match = line.match(/^ */);
  return match ? match[0].length : 0;
}

function stripComment(line) {
  const hash = line.indexOf(' #');
  return hash === -1 ? line : line.slice(0, hash);
}

function topLevelBlock(text, key) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `${key}:` || line.startsWith(`${key}: `));
  if (start === -1) return '';
  const collected = [lines[start]];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '') {
      collected.push(line);
      continue;
    }
    if (indentOf(line) === 0) break;
    collected.push(line);
  }
  return collected.join('\n');
}

function jobBlocks(text) {
  const jobs = topLevelBlock(text, 'jobs');
  const lines = jobs.split(/\r?\n/).slice(1);
  const blocks = {};
  let current = null;
  let collected = [];

  const flush = () => {
    if (current) blocks[current] = collected.join('\n');
  };

  for (const line of lines) {
    if (/^ {2}[A-Za-z0-9_-]+:\s*$/.test(line)) {
      flush();
      current = line.trim().slice(0, -1);
      collected = [line];
      continue;
    }
    if (current) collected.push(line);
  }
  flush();
  return blocks;
}

function jobField(jobText, key) {
  const lines = jobText.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `    ${key}:` || line.startsWith(`    ${key}: `));
  if (start === -1) return '';
  const collected = [lines[start]];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '') {
      collected.push(line);
      continue;
    }
    if (indentOf(line) <= 4) break;
    collected.push(line);
  }
  return collected.join('\n');
}

function permissionMap(block) {
  const permissions = {};
  for (const line of block.split(/\r?\n/)) {
    const match = stripComment(line).match(/^\s+([A-Za-z0-9_-]+):\s*(\S+)\s*$/);
    if (match) permissions[match[1]] = match[2];
  }
  return permissions;
}

function usesLines(text) {
  return text.split(/\r?\n/).filter((line) => /^\s*(?:-\s+)?uses:\s+\S+/.test(line));
}

function checkoutSteps(text) {
  const lines = text.split(/\r?\n/);
  const steps = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!/uses:\s+actions\/checkout@/.test(lines[i])) continue;
    const startIndent = indentOf(lines[i]);
    const collected = [lines[i]];
    for (let j = i + 1; j < lines.length; j += 1) {
      const line = lines[j];
      if (line.trim() === '') {
        collected.push(line);
        continue;
      }
      if (indentOf(line) < startIndent) break;
      if (indentOf(line) === startIndent && /^\s*-\s+/.test(line)) break;
      collected.push(line);
    }
    steps.push(collected.join('\n'));
  }
  return steps;
}

function namedStep(text, name) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.includes(`name: ${name}`));
  if (start === -1) return '';
  const startIndent = indentOf(lines[start]);
  const collected = [lines[start]];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '') {
      collected.push(line);
      continue;
    }
    if (indentOf(line) < startIndent) break;
    if (indentOf(line) === startIndent && /^\s*-\s+/.test(line)) break;
    collected.push(line);
  }
  return collected.join('\n');
}

function envKeys(block) {
  return [...block.matchAll(/^\s+([A-Z0-9_]+):/gm)].map((match) => match[1]);
}

test('release.yml pins every action to a 40-character commit SHA', async () => {
  const workflow = await readWorkflow('release.yml');
  const lines = usesLines(workflow);
  assert.ok(lines.length > 0, 'release.yml must declare uses: actions');
  for (const line of lines) {
    const match = stripComment(line).match(/uses:\s+([^@\s]+)@(\S+)/);
    assert.ok(match, `unparsed uses line: ${line}`);
    assert.match(match[2], PINNED_SHA, `${match[1]} must be pinned to a 40-char commit SHA`);
    assert.match(line, /#\s+\S+/, `${match[1]} pin must keep the reviewed version tag in a trailing comment`);
  }
});

test('release.yml keeps workflow contents read and grants write only to publish-release', async () => {
  const workflow = await readWorkflow('release.yml');
  const workflowPermissions = permissionMap(topLevelBlock(workflow, 'permissions'));
  assert.deepEqual(workflowPermissions, { contents: 'read' });

  const jobs = jobBlocks(workflow);
  assert.deepEqual(Object.keys(jobs), ['release-version', 'extension-tests', 'desktop-build', 'publish-release']);

  for (const jobName of ['release-version', 'extension-tests', 'desktop-build']) {
    assert.deepEqual(
      permissionMap(jobField(jobs[jobName], 'permissions')),
      { contents: 'read' },
      `${jobName} must set contents: read`,
    );
  }

  assert.deepEqual(permissionMap(jobField(jobs['publish-release'], 'permissions')), { contents: 'write' });

  const writeJobs = Object.entries(jobs)
    .filter(([, body]) => /contents:\s*write/.test(body))
    .map(([name]) => name);
  assert.deepEqual(writeJobs, ['publish-release']);
});

test('release.yml does not pass GITHUB_TOKEN to tauri-action and disables checkout credentials', async () => {
  const workflow = await readWorkflow('release.yml');
  const jobs = jobBlocks(workflow);
  const buildStep = namedStep(jobs['desktop-build'], 'Build desktop app');
  assert.match(buildStep, /tauri-apps\/tauri-action@/);
  assert.doesNotMatch(buildStep, /GITHUB_TOKEN/);

  const checkouts = checkoutSteps(workflow);
  assert.equal(checkouts.length, 4);
  for (const step of checkouts) {
    assert.match(step, /persist-credentials:\s*false/);
  }
});

test('release.yml generates and verifies SHA-256 installer manifests before publishing', async () => {
  const workflow = await readWorkflow('release.yml');
  const jobs = jobBlocks(workflow);
  const desktop = jobs['desktop-build'];
  const publish = jobs['publish-release'];

  const generateAt = desktop.indexOf('Generate SHA-256 manifest');
  const uploadAt = desktop.indexOf('Upload build artifacts');
  assert.ok(generateAt !== -1, 'desktop-build must generate a SHA-256 manifest');
  assert.ok(uploadAt !== -1, 'desktop-build must upload build artifacts');
  assert.ok(generateAt < uploadAt, 'manifest generation must happen before artifact upload');
  assert.match(desktop, /release-installer-hashes\.mjs generate/);
  assert.match(desktop, /SHA256SUMS/);

  const verifyAt = publish.indexOf('Verify SHA-256 manifests');
  const releaseAt = publish.indexOf('Create GitHub Release');
  assert.ok(verifyAt !== -1, 'publish-release must verify SHA-256 manifests');
  assert.ok(releaseAt !== -1, 'publish-release must create the GitHub release');
  assert.ok(verifyAt < releaseAt, 'hash verification must run before publishing');
  assert.match(publish, /release-installer-hashes\.mjs verify/);
});

test('production smoke runs only on main, pins checkout credentials, and verifies origin/main', async () => {
  const workflow = await readWorkflow('production-free-account-smoke.yml');
  const jobs = jobBlocks(workflow);
  assert.ok(jobs.smoke, 'smoke job must exist');
  assert.match(jobs.smoke, /^\s+if:\s+github\.ref == 'refs\/heads\/main'\s*$/m);

  const checkouts = checkoutSteps(workflow);
  assert.equal(checkouts.length, 1);
  assert.match(checkouts[0], /persist-credentials:\s*false/);

  const verify = namedStep(jobs.smoke, 'Verify HEAD matches origin/main');
  assert.ok(verify, 'smoke must verify HEAD matches origin/main');
  assert.match(verify, /origin\/main/);
  assert.match(verify, /git rev-parse HEAD/);
});

test('production smoke secrets stay off workflow and job env and appear only on later test steps', async () => {
  const workflow = await readWorkflow('production-free-account-smoke.yml');
  const workflowEnv = envKeys(topLevelBlock(workflow, 'env'));
  for (const secret of SECRET_NAMES) {
    assert.equal(workflowEnv.includes(secret), false, `${secret} must not be set at workflow level`);
  }

  const smoke = jobBlocks(workflow).smoke;
  const jobEnv = envKeys(jobField(smoke, 'env'));
  for (const secret of SECRET_NAMES) {
    assert.equal(jobEnv.includes(secret), false, `${secret} must not be set at job level`);
  }

  const installDepsAt = smoke.indexOf('Install pinned dependencies');
  const installPlaywrightAt = smoke.indexOf('Install Playwright Chromium');
  const billingAt = smoke.indexOf('Run isolated billing lifecycle');
  const acceptanceAt = smoke.indexOf('Run signed-in production acceptance');
  assert.ok(installDepsAt !== -1 && installPlaywrightAt !== -1);
  assert.ok(billingAt > installPlaywrightAt, 'billing secrets must be introduced after Playwright install');
  assert.ok(acceptanceAt > installPlaywrightAt, 'acceptance secrets must be introduced after Playwright install');
  assert.ok(installPlaywrightAt > installDepsAt);

  const beforeSecrets = smoke.slice(0, billingAt);
  for (const secret of SECRET_NAMES) {
    assert.doesNotMatch(beforeSecrets, new RegExp(`${secret}:`));
  }

  const billing = namedStep(smoke, 'Run isolated billing lifecycle');
  const acceptance = namedStep(smoke, 'Run signed-in production acceptance');
  assert.match(billing, /CLERK_SECRET_KEY:\s*\$\{\{\s*secrets\.CLERK_SECRET_KEY\s*\}\}/);
  assert.match(billing, /PROMPTLAB_QA_FREE_USER_ID:\s*\$\{\{\s*secrets\.PROMPTLAB_QA_FREE_USER_ID\s*\}\}/);
  assert.match(billing, /STRIPE_TEST_SECRET_KEY:\s*\$\{\{\s*secrets\.STRIPE_TEST_SECRET_KEY\s*\}\}/);
  assert.match(acceptance, /CLERK_SECRET_KEY:\s*\$\{\{\s*secrets\.CLERK_SECRET_KEY\s*\}\}/);
  assert.match(acceptance, /PROMPTLAB_QA_FREE_USER_ID:\s*\$\{\{\s*secrets\.PROMPTLAB_QA_FREE_USER_ID\s*\}\}/);
  assert.doesNotMatch(acceptance, /STRIPE_TEST_SECRET_KEY/);

  const remainder = smoke
    .replace(billing, '')
    .replace(acceptance, '');
  assert.doesNotMatch(remainder, /STRIPE_TEST_SECRET_KEY:/);
  assert.doesNotMatch(remainder, /CLERK_SECRET_KEY:/);
  assert.doesNotMatch(remainder, /PROMPTLAB_QA_FREE_USER_ID:/);
});

test('every workflow uses the same major version of checkout and setup-node', async () => {
  const names = (await readdir(workflowDir)).filter((name) => /\.ya?ml$/.test(name));
  for (const action of ['actions/checkout', 'actions/setup-node']) {
    const majors = new Map();
    for (const name of names) {
      const uses = (await readWorkflow(name)).matchAll(new RegExp(`uses: ${action}@(\\S+)(?: # (v\\d+)\\S*)?`, 'g'));
      for (const [, ref, pinnedMajor] of uses) {
        majors.set(name, PINNED_SHA.test(ref) ? pinnedMajor : ref);
      }
    }
    assert.ok(majors.size > 1, `${action} was not found`);
    assert.equal(new Set(majors.values()).size, 1, `${action}: ${JSON.stringify([...majors])}`);
  }
});
