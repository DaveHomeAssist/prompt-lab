// Restores the purple flask extension icons (16, 48, 128) from the checked-in
// copies in public/icons. The flask is the Prompt Lab mark; this script no
// longer draws any other symbol, so rerunning it cannot replace the flask.
import { copyFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const srcDir = join(__dirname, '..', 'public', 'icons');
const outDir = join(__dirname, '..', 'extension', 'icons');
mkdirSync(outDir, { recursive: true });

console.log('Restoring purple flask icons...');
for (const size of [16, 48, 128]) {
  const src = join(srcDir, `${size}.png`);
  if (!existsSync(src)) {
    console.error(`Missing ${src}`);
    process.exit(1);
  }
  copyFileSync(src, join(outDir, `${size}.png`));
  console.log(`  ✓ ${size}x${size}`);
}
console.log('Done.');
