import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const s = readFileSync(join(__dirname, '..', 'src', 'app.js'), 'utf8');

const imports = ['LearningDB', 'NetEaseAPI', 'QQMusicAPI', 'KugouAPI', 'parseJson3', 'detectLanguage', 
  'segmentJapaneseSubtitles', 'segmentJapaneseSubtitlesAsync', 'segmentEnglishSubtitles', 
  'segmentSubtitlesUnified', 'subtitleSegmenter', 'OpenListClient'];

console.log('=== Import window mounts in app.js ===');
for (const name of imports) {
  console.log(`  ${name}: ${s.includes(`window.${name} = ${name}`) ? '✓' : '✗'}`);
}

console.log(`\nstate before imports: ${s.indexOf('var state =') < s.indexOf("const OPTIONS_STORAGE_KEY") ? '✓' : '✗'}`);