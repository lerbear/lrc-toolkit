import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const bundle = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');
const lines = bundle.split('\n');

for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes('updateValue') && (lines[i].includes('updateValue =') || lines[i].includes('const updateValue'))) {
    console.log(`Line ${i + 1}: ${lines[i].trim().substring(0, 120)}`);
  }
}