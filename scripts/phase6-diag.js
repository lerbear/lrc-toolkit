import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const b = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');

const checks = [
  ['window.mediaEngine mount', /window\.mediaEngine\s*=/],
  ['window.localMediaEngine mount', /window\.localMediaEngine\s*=/],
  ['window.updateUI mount', /window\.updateUI\s*=/],
  ['window.updatePlayState', /window\.updatePlayState\s*=/],
  ['updatePlayState defined', /\bfunction\s+updatePlayState\b/],
  ['updatePlayState2 defined', /\bfunction\s+updatePlayState2\b/],
  ['window.subtitlesContainer mount', /window\.subtitlesContainer\s*=/],
  ['Object.defineProperty subtitlesContainer', /Object\.defineProperty\(window,\s*["']subtitlesContainer["']/],
  ['window.renderStudyList', /window\.renderStudyList\s*=/],
  ['window.initSubtitles', /window\.initSubtitles\s*=/],
  ['window._initAfterDataLoaded', /window\._initAfterDataLoaded\s*=/],
  ['window.setPlaybackRate', /window\.setPlaybackRate\s*=/],
  ['window.handleMediaEnded', /window\.handleMediaEnded\s*=/],
  ['mediaEngine defined (var/let/const)', /\b(var|let|const)\s+mediaEngine\w*\s*=/],
  ['localMediaEngine defined', /\b(var|let|const)\s+localMediaEngine\w*\s*=/],
];

for (const [name, regex] of checks) {
  const m = b.match(regex);
  console.log(`${m ? '✓' : '✗'} ${name}`);
}

const lines = b.split('\n');
console.log('\n=== mediaEngine assignment positions ===');
for (let i = 0; i < lines.length; i++) {
  if (lines[i].match(/window\.mediaEngine\s*=/) || lines[i].match(/window\.localMediaEngine\s*=/)) {
    console.log(`  Line ${i+1}: ${lines[i].trim().substring(0, 100)}`);
  }
}

console.log('\n=== updateUI positions ===');
for (let i = 0; i < lines.length; i++) {
  if (lines[i].match(/window\.updateUI\s*=/)) {
    console.log(`  Line ${i+1}: ${lines[i].trim().substring(0, 100)}`);
  }
}