import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const bundle = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');
const lines = bundle.split('\n');

const searchTerms = [
  'OPTIONS_STORAGE_KEY',
  'translationSettings', 
  'dictManager',
  'isTranslating',
  'activeCardEl',
  'subtitlesContainer',
  'performSidepanelMusicSearch',
];

for (const term of searchTerms) {
  console.log(`\n=== "${term}" ===`);
  const defLines = [];
  const useLines = [];
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.includes(term)) continue;
    
    const trimmed = line.trim();
    const isDef = /^(var|let|const)\s+/.test(trimmed) || 
                  trimmed.startsWith(`${term} =`) ||
                  trimmed.startsWith(`${term};`) ||
                  /function\s+/.test(trimmed) && trimmed.includes(term);
    
    if (isDef) defLines.push(i + 1);
    else useLines.push(i + 1);
  }
  
  console.log(`  Definition lines: ${defLines.length > 0 ? defLines.join(', ') : 'NONE'}`);
  console.log(`  First use line: ${useLines.length > 0 ? useLines[0] : 'none'}`);
  if (defLines.length > 0 && useLines.length > 0) {
    console.log(`  Order: ${defLines[0] < useLines[0] ? 'OK (def before use)' : 'PROBLEM (use before def)'}`);
  }
}

console.log('\n=== Check var dictManager pre-declaration ===');
for (let i = 0; i < 50; i++) {
  if (lines[i] && lines[i].includes('dictManager')) {
    console.log(`  line ${i + 1}: ${lines[i].trim()}`);
  }
}