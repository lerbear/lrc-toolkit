import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const bundle = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');
const lines = bundle.split('\n');

const exactPatterns = [
  { name: 'var dictManager;', pattern: /var\s+dictManager\s*;/ },
  { name: 'let isTranslating = false', pattern: /let\s+isTranslating\s*=\s*false/ },
  { name: 'let translationSettings = {', pattern: /let\s+translationSettings\s*=\s*\{/ },
  { name: 'let activeCardEl = null', pattern: /let\s+activeCardEl\s*=\s*null/ },
  { name: 'let subtitlesContainer;', pattern: /let\s+subtitlesContainer\s*;/ },
  { name: 'const OPTIONS_STORAGE_KEY =', pattern: /const\s+OPTIONS_STORAGE_KEY\s*=/ },
  { name: 'dictManager = new DictManager()', pattern: /dictManager\s*=\s*new\s+DictManager/ },
  { name: 'Object.defineProperty(window, "isTranslating"', pattern: /Object\.defineProperty\(window,\s*["']isTranslating["']/ },
  { name: 'Object.defineProperty(window, "translationSettings"', pattern: /Object\.defineProperty\(window,\s*["']translationSettings["']/ },
  { name: 'Object.defineProperty(window, "subtitlesContainer"', pattern: /Object\.defineProperty\(window,\s*["']subtitlesContainer["']/ },
  { name: 'window.OPTIONS_STORAGE_KEY =', pattern: /window\.OPTIONS_STORAGE_KEY\s*=/ },
];

for (const { name, pattern } of exactPatterns) {
  for (let i = 0; i < lines.length; i++) {
    if (pattern.test(lines[i])) {
      console.log(`Line ${i + 1}: ${name}`);
      console.log(`  ${lines[i].trim().substring(0, 120)}`);
      break;
    }
  }
}

console.log('\n--- Check if sidepanel module code runs before variable declarations ---');
const sidepanelModuleStart = lines.findIndex(l => l.includes('// src/modules/sidepanel-'));
const varDeclLine = lines.findIndex(l => /let\s+isTranslating\s*=\s*false/.test(l));
console.log(`First sidepanel module comment at line ${sidepanelModuleStart + 1}`);
console.log(`let isTranslating = false at line ${varDeclLine + 1}`);
console.log(`Order: ${varDeclLine < sidepanelModuleStart ? 'OK (vars before modules)' : 'PROBLEM (modules before vars)'}`);