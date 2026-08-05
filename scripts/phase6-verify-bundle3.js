import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const b = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');

const checks = [
  'window.showPlayer',
  'window.BATCH_SIZE',
  'window.MAX_C> window.MAX_CARDS',
  'window.COLOR_PALETTE',
  'window.filterState',
  'window.posColors',
  'window.renderStudyList',
  'window.initChapters',
  'window.initDynamicTags',
  'window.LearningDB',
  'window.NetEaseAPI',
];

for (const c of checks) {
  const clean = c.replace('> ', ' = ');
  console.log(`${b.includes(clean) ? '✓' : '✗'} ${clean}`);
}

console.log('\nBundle size:', b.length, 'bytes');
console.log('Bundle lines:', b.split('\n').length);