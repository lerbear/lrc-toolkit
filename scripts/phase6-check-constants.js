import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const b = readFileSync(join(__dirname, '..', 'dist', 'sidepanel-bundle.js'), 'utf8');

const constants = ['BATCH_SIZE', 'MAX_CARDS', 'COLOR_PALETTE', 'SCROLL_LOCK_TIME', 'SCROLL_THROTTLE', 'TIMING', 'RERENDER_COOLDOWN'];

for (const c of constants) {
  const count = (b.match(new RegExp(`\\b${c}\\b`, 'g')) || []).length;
  console.log(`${c}: ${count} occurrences in sidepanel bundle`);
}

const appState = readFileSync(join(__dirname, '..', 'src', 'modules', 'app-state.js'), 'utf8');
console.log('\n=== All window mounts in app-state.js ===');
for (const m of appState.matchAll(/window\.(\w+)\s*=/g)) {
  console.log(`  window.${m[1]}`);
}