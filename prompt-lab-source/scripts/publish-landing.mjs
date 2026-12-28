import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { instrumentGoogleAnalytics } from '../prompt-lab-web/scripts/instrument-google-analytics.mjs';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const sourceDir = resolve(scriptDir, '..');
const repoDir = resolve(sourceDir, '..');
const legacyLandingFile = join(sourceDir, 'public', 'prompt-lab-landing.html');
const webDir = join(sourceDir, 'prompt-lab-web');
const webIndexHtml = join(webDir, 'index.html');
const webPublicDir = join(sourceDir, 'prompt-lab-web', 'public');
const webTemplatesDir = join(webPublicDir, 'templates');
const webMobileDir = join(webPublicDir, 'mobile');
const webCompanionDir = join(webPublicDir, 'companion');
const webPrototypesDir = join(webPublicDir, 'prototypes');
const docsDir = join(repoDir, 'docs');
const mobileRedirectMeta = `  <meta name="description" content="Redirect to the Prompt Lab mobile prototype for testing the touch-first prompt workspace, canvas flow, and compact editing surfaces.">
  <meta name="robots" content="index,follow">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Prompt Lab">
  <meta property="og:title" content="PromptLab Mobile Prototype">
  <meta property="og:description" content="Redirect to the Prompt Lab mobile prototype for testing the touch-first prompt workspace, canvas flow, and compact editing surfaces.">
  <meta property="og:url" content="https://promptlab.tools/mobile/prototype.html">
  <meta property="og:image" content="https://promptlab.tools/og-image.png">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="PromptLab Mobile Prototype">
  <meta name="twitter:description" content="Redirect to the Prompt Lab mobile prototype for testing touch-first prompt workflows and compact editing surfaces.">
  <meta name="twitter:image" content="https://promptlab.tools/og-image.png">`;
const privacyRedirectMeta = `  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'">
  <meta name="description" content="Redirect to the Prompt Lab privacy policy covering local prompt storage, extension behavior, account data, and contact details.">
  <meta name="robots" content="index,follow">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Prompt Lab">
  <meta property="og:title" content="Prompt Lab Privacy Policy">
  <meta property="og:description" content="Redirect to the Prompt Lab privacy policy covering local prompt storage, extension behavior, account data, and contact details.">
  <meta property="og:url" content="https://promptlab.tools/privacy.html">
  <meta property="og:image" content="https://promptlab.tools/og-image.png">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="Prompt Lab Privacy Policy">
  <meta name="twitter:description" content="Redirect to the Prompt Lab privacy policy for storage, extension behavior, account data, and contact details.">
  <meta name="twitter:image" content="https://promptlab.tools/og-image.png">`;

const copyTargets = [
  ['packs/image-generation.json', 'packs/image-generation.json'],
  ['packs/prompt-engineering.json', 'packs/prompt-engineering.json'],
  ['google-analytics.js', 'google-analytics.js'],
  ['vercel-analytics.js', 'vercel-analytics.js'],
  ['favicon.svg', 'favicon.svg'],
  ['favicon-32x32.png', 'favicon-32x32.png'],
  ['favicon-16x16.png', 'favicon-16x16.png'],
  ['apple-touch-icon.png', 'apple-touch-icon.png'],
  ['icon-192.png', 'icon-192.png'],
  ['icon-512.png', 'icon-512.png'],
  ['hero-logo.png', 'hero-logo.png'],
  ['landing-product-shot.png', 'landing-product-shot.png'],
  ['og-image.png', 'og-image.png'],
  ['robots.txt', 'robots.txt'],
  ['sitemap.xml', 'sitemap.xml'],
];

// Additional pages from prompt-lab-web/public/
const webPageTargets = [
  ['guide.html', 'guide.html'],
  ['setup.html', 'setup.html'],
  ['prompt-embed.html', 'prompt-embed.html'],
  ['privacy.html', 'privacy.html'],
  ['terms.html', 'terms.html'],
  ['tools.html', 'tools.html'],
];

async function resetDocsDir() {
  await mkdir(docsDir, { recursive: true });
  const generatedTargets = [
    ...copyTargets.map(([, toName]) => join(docsDir, toName)),
    ...webPageTargets.map(([, toName]) => join(docsDir, toName)),
    join(docsDir, 'templates'),
    join(docsDir, 'mobile'),
    join(docsDir, 'companion'),
    join(docsDir, 'prototypes'),
    join(docsDir, 'privatepolicy.html'),
    join(docsDir, 'privacy'),
    join(docsDir, 'fonts'),
    join(docsDir, '.nojekyll'),
    // promptlab.tools is served by Vercel; remove any stale Pages CNAME.
    join(docsDir, 'CNAME'),
  ];

  for (const target of generatedTargets) {
    await rm(target, { recursive: true, force: true });
  }
}

async function copyLandingIndex() {
  await cp(webIndexHtml, join(docsDir, 'index.html'));
}

async function copyTarget(fromName, toName) {
  await mkdir(dirname(join(docsDir, toName)), { recursive: true });
  await cp(join(webPublicDir, fromName), join(docsDir, toName));
}

async function copyFontsDir() {
  const sourceFontsDir = join(webPublicDir, 'fonts');
  const targetFontsDir = join(docsDir, 'fonts');
  const sourceStats = await stat(sourceFontsDir);

  if (!sourceStats.isDirectory()) {
    throw new Error(`Expected fonts directory at ${sourceFontsDir}`);
  }

  await cp(sourceFontsDir, targetFontsDir, { recursive: true });
}

async function copyTemplatesDir() {
  try {
    const templateStats = await stat(webTemplatesDir);
    if (!templateStats.isDirectory()) return;
    await cp(webTemplatesDir, join(docsDir, 'templates'), { recursive: true });
  } catch {
    // Templates remain optional; skip when the public directory does not exist.
  }
}

async function copyMobileDir() {
  try {
    const mobileStats = await stat(webMobileDir);
    if (!mobileStats.isDirectory()) return;

    const targetMobileDir = join(docsDir, 'mobile');
    await cp(webMobileDir, targetMobileDir, { recursive: true });
    await rm(join(targetMobileDir, 'standalone.html'), { force: true });
    await writeFile(
      join(targetMobileDir, 'index.html'),
      `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>PromptLab Mobile Prototype</title>
${mobileRedirectMeta}
  <meta http-equiv="refresh" content="0; url=./prototype.html">
  <link rel="canonical" href="https://promptlab.tools/mobile/prototype.html">
</head>
<body>
  <p><a href="./prototype.html">Open the PromptLab Mobile prototype</a></p>
</body>
</html>
`,
      'utf8',
    );
  } catch {
    // Mobile remains optional; skip when the static fallback directory does not exist.
  }
}

async function copyCompanionDir() {
  const companionStats = await stat(webCompanionDir);
  if (!companionStats.isDirectory()) {
    throw new Error(`Expected companion directory at ${webCompanionDir}`);
  }
  await cp(webCompanionDir, join(docsDir, 'companion'), { recursive: true });
}

// Personal prototypes: promptlab.tools serves them from public/prototypes/,
// and Pages keeps the same copy at /prompt-lab/prototypes/.
async function copyPrototypesDir() {
  const prototypesStats = await stat(webPrototypesDir);
  if (!prototypesStats.isDirectory()) {
    throw new Error(`Expected prototypes directory at ${webPrototypesDir}`);
  }
  await cp(webPrototypesDir, join(docsDir, 'prototypes'), { recursive: true });
}

async function writeNoJekyll() {
  await writeFile(join(docsDir, '.nojekyll'), '', 'utf8');
}


async function writeLegacyPrivacyRedirect() {
  await writeFile(
    join(docsDir, 'privatepolicy.html'),
    `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Prompt Lab Privacy Policy</title>
${privacyRedirectMeta}
  <meta http-equiv="refresh" content="0; url=./privacy.html">
  <link rel="canonical" href="https://promptlab.tools/privacy.html">
</head>
<body>
  <p><a href="./privacy.html">Open the Prompt Lab privacy policy</a></p>
</body>
</html>
`,
    'utf8',
  );
}

async function writePrivacyPrettyRoute() {
  // The landing footer and CWS listing link to /privacy (no .html); GitHub
  // Pages serves directories, so publish a redirecting index alongside the
  // canonical privacy.html. This docs/ copy is Pages-only. Do not add
  // prompt-lab-web/public/privacy/index.html: Vite copies public/ into the
  // Vercel output, and that index is the filesystem match for /privacy, which
  // runs before the rewrite to /privacy.html. The hosted /privacy/ stub is
  // public/privacy/refresh.html.
  const privacyDir = join(docsDir, 'privacy');
  await mkdir(privacyDir, { recursive: true });
  await writeFile(
    join(privacyDir, 'index.html'),
    `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Prompt Lab Privacy Policy</title>
${privacyRedirectMeta}
  <meta http-equiv="refresh" content="0; url=../privacy.html">
  <link rel="canonical" href="https://promptlab.tools/privacy.html">
</head>
<body>
  <p><a href="../privacy.html">Open the Prompt Lab privacy policy</a></p>
</body>
</html>
`,
    'utf8',
  );
}

async function validatePublicInputs() {
  await stat(webIndexHtml);

  for (const [fromName] of copyTargets) {
    await stat(join(webPublicDir, fromName));
  }

  const entries = await readdir(webPublicDir);
  if (!entries.includes('hero-logo.png')) {
    throw new Error('Expected landing public assets in prompt-lab-web/public/');
  }
}

async function warnOnLegacyLandingDrift() {
  try {
    await stat(legacyLandingFile);
  } catch {
    return;
  }

  const [legacyHtml, webHtml] = await Promise.all([
    readFile(legacyLandingFile, 'utf8'),
    readFile(webIndexHtml, 'utf8'),
  ]);

  if (legacyHtml !== webHtml) {
    console.warn(
      '[publish-landing] prompt-lab-web/index.html is canonical. public/prompt-lab-landing.html differs and is no longer published.',
    );
  }
}

async function main() {
  await validatePublicInputs();
  await warnOnLegacyLandingDrift();
  await resetDocsDir();

  await copyLandingIndex();

  for (const [fromName, toName] of copyTargets) {
    await copyTarget(fromName, toName);
  }

  await copyFontsDir();
  await copyTemplatesDir();
  await copyMobileDir();
  await copyCompanionDir();
  await copyPrototypesDir();

  // Copy web pages (guide, setup)
  for (const [fromName, toName] of webPageTargets) {
    const src = join(webPublicDir, fromName);
    try {
      await stat(src);
      await cp(src, join(docsDir, toName));
    } catch {
      console.warn(`  Optional page ${fromName} not found, skipping`);
    }
  }

  await writeNoJekyll();
  await writeLegacyPrivacyRedirect();
  await writePrivacyPrettyRoute();
  await instrumentGoogleAnalytics(docsDir);

  console.log(`Landing site published to ${docsDir}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
