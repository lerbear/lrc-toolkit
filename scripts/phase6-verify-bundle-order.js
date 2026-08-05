import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const b = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');
const lines = b.split('\n');

const checks = [
  { name: 'var state = {', pattern: /var\s+state\s*=\s*\{/ },
  { name: 'window.LearningDB =', pattern: /window\.LearningDB\s*=/ },
  { name: 'window.NetEaseAPI =', pattern: /window\.NetEaseAPI\s*=/ },
  { name: 'window.OpenListClient =', pattern: /window\.OpenListClient\s*=/ },
  { name: 'window.parseJson3 =', pattern: /window\.parseJson3\s*=/ },
  { name: 'first sidepanel module', pattern: /\/\/ src\/modules\/sidepanel-/ },
  { name: 'Object.defineProperty _currentEngineType', pattern: /Object\.defineProperty\(window,\s*["_']_currentEngineType["_']/ },
];

for (const { name, pattern } of checks) {
  for (let i = 0; i < lines.length; i++) {
    if (pattern.test(lines[i])) {
      console.log(`Line ${i + 1}: ${name}`);
      break;
    }
  }
}

const stateLine = lines.findIndex(l => /var\s+state\s*=\s*\{/.test(l));
const sidepanelStart = lines.findIndex(l => l.includes('// src/modules/sidepanel-'));
const currentEngineMount = lines.findIndex(l => l.includes('Object.defineProperty') && l.includes('_currentEngineType'));

console.log(`\nstate init at line ${stateLine + 1}`);
console.log(`First sidepanel module at line ${sidepanelStart + 1}`);
console.log('_currentEngineType mount at line ' + (currentEngineMount + 1));
console.log(`state before sidepanel modules: ${stateLine < sidepanelStart ? '✓' : '✗'}`);