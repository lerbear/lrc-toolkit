import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const bundle = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');

const searchTerms = [
  'OPTIONS_STORAGE_KEY',
  'translationSettings',
  'dictManager',
  'performSidepanelMusicSearch',
  'isTranslating',
  'lrc_toolkit_settings',
];

for (const term of searchTerms) {
  const count = (bundle.match(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
  console.log(`"${term}": ${count} occurrences`);
  
  if (count > 0 && count < 10) {
    const lines = bundle.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(term)) {
        console.log(`  line ${i + 1}: ${lines[i].trim().substring(0, 120)}`);
      }
    }
  }
}