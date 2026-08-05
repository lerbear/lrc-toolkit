import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const b = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');

console.log('_currentEngineType defineProperty:', b.includes("Object.defineProperty(window, \"_currentEngineType\""));
console.log('NetEaseAPI count:', (b.match(/\bNetEaseAPI\b/g)||[]).length);
console.log('LearningDB count:', (b.match(/\bLearningDB\b/g)||[]).length);
console.log('QQMusicAPI count:', (b.match(/\bQQMusicAPI\b/g)||[]).length);
console.log('KugouAPI count:', (b.match(/\bKugouAPI\b/g)||[]).length);
console.log('ytTabId count:', (b.match(/\bytTabId\b/g)||[]).length);

const lines = b.split('\n');
const dpLines = [];
for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes('Object.defineProperty') && lines[i].includes('window')) {
    dpLines.push(`${i+1}: ${lines[i].trim().substring(0, 120)}`);
  }
}
console.log('\nObject.defineProperty lines:');
dpLines.forEach(l => console.log(l));