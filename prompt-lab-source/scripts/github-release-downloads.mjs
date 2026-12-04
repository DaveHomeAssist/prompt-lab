import { pathToFileURL } from 'node:url';

export const DEFAULT_REPOSITORY = 'DaveHomeAssist/prompt-lab';

export function resolveRepository(env = process.env, argv = process.argv) {
  const fromArg = argv.find((arg) => arg.startsWith('--repo='));
  const value = (fromArg ? fromArg.slice('--repo='.length) : '') || env.GITHUB_REPOSITORY || DEFAULT_REPOSITORY;
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value)) {
    throw new Error('Repository must look like owner/name.');
  }
  return value;
}

export function summarizeReleaseDownloads(releases) {
  const rows = (Array.isArray(releases) ? releases : [])
    .filter((release) => release && release.draft !== true)
    .map((release) => {
      const assets = Array.isArray(release.assets) ? release.assets : [];
      const downloads = assets.reduce((sum, asset) => sum + (Number(asset?.download_count) || 0), 0);
      return {
        tag: String(release.tag_name || release.name || '(untagged)'),
        name: String(release.name || release.tag_name || ''),
        prerelease: release.prerelease === true,
        downloads,
        assets: assets.map((asset) => ({
          name: String(asset?.name || ''),
          downloads: Number(asset?.download_count) || 0,
        })),
      };
    });
  const total = rows.reduce((sum, row) => sum + row.downloads, 0);
  return { rows, total };
}

export function formatReleaseDownloads(repository, summary) {
  const lines = [
    `GitHub release downloads for ${repository}`,
    '',
  ];
  if (summary.rows.length === 0) {
    lines.push('No published releases.');
  }
  summary.rows.forEach((row) => {
    const label = row.prerelease ? `${row.tag} (prerelease)` : row.tag;
    lines.push(`${label.padEnd(28)} ${String(row.downloads).padStart(8)}`);
    row.assets.forEach((asset) => {
      lines.push(`  ${asset.name.padEnd(26)} ${String(asset.downloads).padStart(8)}`);
    });
  });
  lines.push('');
  lines.push(`${'total'.padEnd(28)} ${String(summary.total).padStart(8)}`);
  return `${lines.join('\n')}\n`;
}

export async function fetchReleaseDownloads(repository, { fetchImpl = fetch, token = '' } = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'prompt-lab-usage-report',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const releases = [];
  for (let page = 1; page <= 10; page += 1) {
    const url = `https://api.github.com/repos/${repository}/releases?per_page=100&page=${page}`;
    const response = await fetchImpl(url, { headers });
    if (response.status === 403 || response.status === 429) {
      throw new Error(`GitHub rate limit reached (HTTP ${response.status}). A GITHUB_TOKEN raises the limit; the token is not printed.`);
    }
    if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}.`);
    const body = await response.json();
    if (!Array.isArray(body)) throw new Error('GitHub returned an unexpected payload.');
    releases.push(...body);
    if (body.length < 100) break;
  }
  return releases;
}

export async function runReleaseDownloadReport({
  env = process.env,
  argv = process.argv,
  fetchImpl = fetch,
} = {}) {
  const repository = resolveRepository(env, argv);
  const token = readToken(env);
  const releases = await fetchReleaseDownloads(repository, { fetchImpl, token });
  return formatReleaseDownloads(repository, summarizeReleaseDownloads(releases));
}

function readToken(env) {
  const value = env?.GITHUB_TOKEN || env?.GH_TOKEN || '';
  return typeof value === 'string' ? value.trim() : '';
}

function printHelp() {
  process.stdout.write([
    'Usage: node scripts/github-release-downloads.mjs [--repo=owner/name]',
    '',
    'Prints asset download counts for published GitHub releases.',
    'Uses the public API. GITHUB_TOKEN or GH_TOKEN is optional and is not printed.',
    '',
  ].join('\n'));
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    printHelp();
  } else {
    runReleaseDownloadReport()
      .then((report) => process.stdout.write(report))
      .catch((error) => {
        process.stderr.write(`GitHub download report failed: ${error.message}\n`);
        process.exitCode = 1;
      });
  }
}
