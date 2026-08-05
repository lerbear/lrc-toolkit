import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const APP_JS = join(__dirname, '..', 'src', 'app.js');

const source = readFileSync(APP_JS, 'utf8');
const lines = source.split('\n');

const varsToDedupe = ['isTranslating', 'translationSettings', 'activeCardEl', 'subtitlesContainer', 'dictManager'];
const seen = new Set();
const linesToDelete = new Set();

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  for (const v of varsToDedupe) {
    const re = new RegExp(`^(let|const|var)\\s+${v}\\s*[=;]`);
    if (re.test(line)) {
      if (seen.has(v)) {
        linesToDelete.add(i + 1);
        console.log(`Delete duplicate: line ${i + 1}: ${line.trim()}`);
      } else {
        seen.add(v);
      }
    }
  }
}

const newLines = [];
for (let i = 1; i <= lines.length; i++) {
  if (!linesToDelete.has(i)) {
    newLines.push(lines[i - 1]);
  }
}

writeFileSync(APP_JS, newLines.join('\n'), 'utf8');
console.log(`Deleted ${linesToDelete.size} duplicate lines. New app.js: ${newLines.length} lines`);