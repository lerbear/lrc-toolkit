import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const b = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');
const lines = b.split('\n');

console.log('=== Check for recursive getters ===');
for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes('Object.defineProperty') && lines[i].includes('window')) {
    const match = lines[i].match(/Object\.defineProperty\(window,\s*["'](\w+)["']/);
    if (match) {
      const varName = match[1];
      const nextLines = lines.slice(i, i + 5).join(' ');
      const getterMatch = nextLines.match(/get:\s*\(\)\s*=>\s*(\w+)/);
      if (getterMatch) {
        const getterVar = getterMatch[1];
        const isRecursive = getterVar === varName;
        console.log(`  Line ${i+1}: window.${varName} → get: () => ${getterVar} ${isRecursive ? '⚠️ RECURSIVE!' : '✓'}`);
      }
    }
  }
}