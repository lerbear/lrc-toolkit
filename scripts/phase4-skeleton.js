import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');
const APP_JS = join(ROOT, 'src', 'sidepanel', 'app.js');
const MAP = join(__dirname, 'phase6-function-map.json');

const data = JSON.parse(readFileSync(MAP, 'utf8'));
const content = readFileSync(APP_JS).toString('latin1');
let lines = content.split('\n');
const origLines = lines.length;

const bcFuncs = data.functions.filter(f =>
  (f.category === 'B' || f.category === 'C') && f.windowMountKind !== 'windowRef'
);

const sorted = [...bcFuncs].sort((a, b) => b.endLine - a.endLine);
for (const f of sorted) {
  let end = f.endLine;
  while (end < lines.length && lines[end].trim() === '') end++;
  lines.splice(f.startLine - 1, end - f.startLine + 1);
}

const phase5Modules = {};
const sharedTargets = new Set(['subtitle-export.js', 'study-list.js']);
const sharedFuncNames = new Set();
for (const f of bcFuncs) {
  if (f.targetModule && !sharedTargets.has(f.targetModule)) {
    if (!phase5Modules[f.targetModule]) phase5Modules[f.targetModule] = [];
    phase5Modules[f.targetModule].push(f.name);
  } else if (f.targetModule && sharedTargets.has(f.targetModule)) {
    sharedFuncNames.add(f.name);
  }
}

const importLines = [];
for (const [mod, names] of Object.entries(phase5Modules)) {
  names.sort();
  importLines.push(`import { ${names.join(', ')} } from '../player/modules/${mod}';`);
}
importLines.push("import '../shared/subtitle-export.js';");
importLines.push("import '../shared/study-list.js';");

const insertIdx = 13;
lines.splice(insertIdx, 0, ...importLines);

writeFileSync(APP_JS, Buffer.from(lines.join('\n'), 'latin1'));
console.log(`Original: ${origLines} lines, after: ${lines.length} lines (deleted ${origLines - lines.length})`);
console.log(`Deleted ${bcFuncs.length} B/C function implementations`);
console.log(`Phase 5 import modules: ${Object.keys(phase5Modules).length}`);
console.log(`Shared functions needing window.xxx: ${Array.from(sharedFuncNames).join(', ')}`);
