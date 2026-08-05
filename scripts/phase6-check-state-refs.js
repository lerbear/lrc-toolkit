import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const b = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');
const lines = b.split('\n');

const sidepanelStart = 11570;
const appStart = lines.findIndex(l => l.includes('// src/app.js'));

console.log(`Sidepanel modules: lines ${sidepanelStart} - ${appStart}`);
console.log(`App.js: lines ${appStart + 1} - ${lines.length}`);

console.log('\n--- state references in sidepanel module section ---');
for (let i = sidepanelStart; i < appStart; i++) {
  if (lines[i].match(/\bstate\b/) && !lines[i].includes('state2') && !lines[i].includes('state3')) {
    console.log(`  Line ${i + 1}: ${lines[i].trim().substring(0, 140)}`);
  }
}

console.log('\n--- var/let/const state in IIFE (not state2) ---');
for (let i = 0; i < lines.length; i++) {
  if (lines[i].match(/\b(var|let|const)\s+state\s*[=;]/)) {
    console.log(`  Line ${i + 1}: ${lines[i].trim().substring(0, 140)}`);
  }
}