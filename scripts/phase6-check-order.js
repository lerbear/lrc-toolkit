import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const bundle = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');
const lines = bundle.split('\n');

const patterns = [
  { name: 'var dictManager', regex: /var\s+dictManager\s*;/ },
  { name: 'let isTranslating', regex: /let\s+isTranslating\s*=\s*false/ },
  { name: 'let translationSettings', regex: /let\s+translationSettings\s*=\s*\{/ },
  { name: 'let activeCardEl', regex: /let\s+activeCardEl\s*=\s*null/ },
  { name: 'let subtitlesContainer', regex: /let\s+subtitlesContainer\s*;/ },
  { name: 'OPTIONS_STORAGE_KEY', regex: /const\s+OPTIONS_STORAGE_KEY\s*=/ },
  { name: 'dictManager = new DictManager', regex: /dictManager\s*=\s*new\s+DictManager/ },
];

for (const { name, regex } of patterns) {
  for (let i = 0; i < lines.length; i++) {
    if (regex.test(lines[i])) {
      console.log(`${name}: line ${i + 1}`);
      console.log(`  ${lines[i].trim().substring(0, 100)}`);
      break;
    }
  }
}

console.log('\n--- First use of each variable ---');
const usePatterns = [
  { name: 'isTranslating used', regex: /\bisTranslating\b/ },
  { name: 'translationSettings used', regex: /\btranslationSettings\b/ },
  { name: 'dictManager used', regex: /\bdictManager\b/ },
  { name: 'subtitlesContainer used', regex: /\bsubtitlesContainer\b/ },
];

for (const { name, regex } of usePatterns) {
  for (let i = 0; i < lines.length; i++) {
    if (regex.test(lines[i]) && !lines[i].includes('let ') && !lines[i].includes('var ') && !lines[i].includes('const ')) {
      console.log(`${name}: line ${i + 1}`);
      console.log(`  ${lines[i].trim().substring(0, 100)}`);
      break;
    }
  }
}