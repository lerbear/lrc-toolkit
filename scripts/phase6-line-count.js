import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

const files = [
  'src/app.js',
  'src/modules/sidepanel-chrome-bridge.js',
  'src/modules/sidepanel-media-engine.js',
  'src/modules/sidepanel-subtitle-fetch.js',
  'src/modules/sidepanel-tab-migration.js',
  'src/modules/sidepanel-cc-inject.js',
  'src/modules/sidepanel-translate.js',
];

for (const f of files) {
  const s = readFileSync(join(root, f), 'utf8');
  console.log(`${f}: ${s.split('\n').length} lines`);
}