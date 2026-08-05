import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const appJs = readFileSync(join(__dirname, '..', 'src', 'app.js'), 'utf8');

const checks = [
  ['Has window.setupSidebarScrollListeners mount', /window\.setupSidebarScrollListeners\s*=/.test(appJs)],
  ['Has OPTIONS_STORAGE_KEY def', /const\s+OPTIONS_STORAGE_KEY\s*=/.test(appJs)],
  ['Has let isTranslating', /let\s+isTranslating\s*=/.test(appJs)],
  ['Has let translationSettings', /let\s+translationSettings\s*=/.test(appJs)],
  ['Has let activeCardEl', /let\s+activeCardEl\s*=/.test(appJs)],
  ['Has let subtitlesContainer', /let\s+subtitlesContainer\s*[;=]/.test(appJs)],
  ['Has const dictManager', /const\s+dictManager\s*=/.test(appJs)],
  ['Has import sidepanel-chrome-bridge', /import\s+'\.\/modules\/sidepanel-chrome-bridge\.js'/.test(appJs)],
  ['Has var dictManager (pre-declared)', /var\s+dictManager\s*;/.test(appJs)],
];

for (const [name, result] of checks) {
  console.log(`${result ? '✓' : '✗'} ${name}`);
}

const lines = appJs.split('\n');
console.log(`\nTotal lines: ${lines.length}`);

const firstImportIdx = lines.findIndex(l => l.startsWith('import '));
const firstVarIdx = lines.findIndex(l => /^let\s+(isTranslating|translationSettings|activeCardEl|subtitlesContainer)/.test(l.trim()) || /^const\s+(OPTIONS_STORAGE_KEY|dictManager)/.test(l.trim()));
console.log(`First import at line ${firstImportIdx + 1}`);
console.log(`First var/let/const at line ${firstVarIdx + 1}`);
console.log(`Variables are ${firstVarIdx > firstImportIdx ? 'AFTER' : 'BEFORE'} imports (${firstVarIdx > firstImportIdx ? 'TDZ PROBLEM' : 'OK'})`);