import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const b = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');
const lines = b.split('\n');

for (const term of ['LearningDB', 'NetEaseAPI', 'QQMusicAPI', 'KugouAPI']) {
  console.log(`\n=== ${term} ===`);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes(term) && (lines[i].includes('var ') || lines[i].includes('const ') || lines[i].includes('let ') || lines[i].includes('import '))) {
      console.log(`  line ${i+1}: ${lines[i].trim().substring(0, 140)}`);
    }
  }
}