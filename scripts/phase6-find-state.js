import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const b = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');
const lines = b.split('\n');

for (let i = 0; i < lines.length; i++) {
  if (lines[i].match(/\bstate\w*\s*=\s*\{\s*videoTitle/) || 
      lines[i].match(/\bstate\w*\s*=\s*\{/) && lines[i+1] && lines[i+1].includes('videoTitle')) {
    console.log(`Line ${i + 1}: ${lines[i].trim()}`);
    if (lines[i+1]) console.log(`Line ${i + 2}: ${lines[i+1].trim()}`);
    if (lines[i+2]) console.log(`Line ${i + 3}: ${lines[i+2].trim()}`);
    if (lines[i+3]) console.log(`Line ${i + 4}: ${lines[i+3].trim()}`);
    break;
  }
}

console.log('\n--- window.state mount ---');
for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes('window.state') || (lines[i].includes('Object.defineProperty') && lines[i].includes('"state"'))) {
    console.log(`Line ${i + 1}: ${lines[i].trim().substring(0, 140)}`);
  }
}