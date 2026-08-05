import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const b = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');
const lines = b.split('\n');

const mounts = {};
for (let i = 0; i < lines.length; i++) {
  for (const name of ['showPlayer', 'BATCH_SIZE', 'MAX_CARDS', 'renderStudyList', 'LearningDB']) {
    if (lines[i].includes(`window.${name} = ${name}`) || lines[i].includes(`window.${name}=${name}`)) {
      mounts[name] = i + 1;
    }
  }
}

console.log('=== Mount positions ===');
for (const [name, line] of Object.entries(mounts)) {
  console.log(`  window.${name} at line ${line}`);
}

console.log('\n=== First use positions (inside functions) ===');
for (const name of ['showPlayer', 'BATCH_SIZE', 'renderStudyList', 'LearningDB']) {
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes(name) && !lines[i].includes(`window.${name}`) && !lines[i].includes('//')) {
      console.log(`  ${name} first referenced at line ${i + 1}`);
      break;
    }
  }
}