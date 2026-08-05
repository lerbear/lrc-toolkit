import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const b = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');
const lines = b.split('\n');

console.log('=== All activeCardEl occurrences ===');
for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes('activeCardEl')) {
    console.log(`  Line ${i+1}: ${lines[i].trim().substring(0, 140)}`);
  }
}