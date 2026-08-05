import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');
const APP_JS = join(ROOT, 'src', 'app.js');
const MAP_PATH = join(__dirname, 'phase6-function-map.json');

const map = JSON.parse(readFileSync(MAP_PATH, 'utf8'));
let source = readFileSync(APP_JS, 'utf8');

const KEEP_INLINE_VARS = new Set([
  'isTranslating', 'translationSettings', 'activeCardEl', 'dictManager', 'subtitlesContainer',
]);

const INLINE_VAR_LINES = new Set([
  16,17,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,
  42,43,44,45,46,48,49,50,51,52,53,54,55,56,58,59,60,61,62,63,64,65,
  67,68,69,71,72,73,75,76,77,78,79,81,82,83,84,85,86,87,88,
  90,91,92,93,95,96,97,98,99,100,102,103,104,106,108,110,
]);

const lines = source.split('\n');
console.log(`Original app.js: ${lines.length} lines`);

const linesToDelete = new Set();

for (const line of INLINE_VAR_LINES) {
  const lineContent = lines[line - 1];
  if (!lineContent) continue;
  const varMatch = lineContent.match(/^\s*(?:const|let|var)\s+(\w+)/);
  if (varMatch && KEEP_INLINE_VARS.has(varMatch[1])) {
    console.log(`  KEEP inline var: ${varMatch[1]} (line ${line})`);
  } else {
    linesToDelete.add(line);
  }
}

const commentLines = new Set([13,14,15,38,39,40]);
for (const cl of commentLines) {
  if (lines[cl - 1] && lines[cl - 1].includes('===')) linesToDelete.add(cl);
  if (lines[cl - 1] && lines[cl - 1].includes('Constants')) linesToDelete.add(cl);
  if (lines[cl - 1] && lines[cl - 1].includes('State')) linesToDelete.add(cl);
}
linesToDelete.add(12);

const bcFunctions = map.functions.filter(
  (f) => (f.category === 'B' || f.category === 'C') && f.windowMountKind !== 'windowRef'
);
console.log(`B/C class functions to delete: ${bcFunctions.length}`);

for (const f of bcFunctions) {
  for (let l = f.startLine; l <= f.endLine; l++) {
    linesToDelete.add(l);
  }
}

const windowRefMounts = map.functions.filter((f) => f.windowMountKind === 'windowRef');
console.log(`Window ref mounts to delete: ${windowRefMounts.length}`);
for (const f of windowRefMounts) {
  for (let l = f.startLine; l <= f.endLine; l++) {
    linesToDelete.add(l);
  }
}

const deleteFunc = map.functions.find((f) => f.name === '_log' && f.category === 'delete');
if (deleteFunc) {
  for (let l = deleteFunc.startLine; l <= deleteFunc.endLine; l++) {
    linesToDelete.add(l);
  }
  console.log(`Delete _log function (lines ${deleteFunc.startLine}-${deleteFunc.endLine})`);
}

const setRepeatMount = map.functions.find((f) => f.name === 'setRepeatFromToolbar' && f.isWindowMounted);
if (setRepeatMount) {
  for (let l = setRepeatMount.startLine; l <= setRepeatMount.endLine; l++) {
    linesToDelete.add(l);
  }
  console.log(`Delete window.setRepeatFromToolbar (lines ${setRepeatMount.startLine}-${setRepeatMount.endLine})`);
}

console.log(`Total lines to delete: ${linesToDelete.size}`);

const newLines = [];
for (let i = 1; i <= lines.length; i++) {
  if (!linesToDelete.has(i)) {
    newLines.push(lines[i - 1]);
  }
}

let insertIdx = 0;
for (let i = 0; i < newLines.length; i++) {
  if (newLines[i].includes("import { initSelectionToolbar } from './modules/selection-toolbar.js';")) {
    insertIdx = i + 1;
    break;
  }
}

const newImports = [
  "import './modules/state.js';",
  "import './modules/subtitle-export.js';",
  "import './modules/study-list.js';",
  "import './modules/theme-fullscreen.js';",
  "import './modules/speaker-filter.js';",
  "import './modules/subtitle-render.js';",
  "import './modules/card-management.js';",
  "import './modules/subtitle-navigate.js';",
  "import './modules/search-outline.js';",
  "import './modules/cc-overlay.js';",
  "import './modules/tooltip-bookmark.js';",
];

newLines.splice(insertIdx, 0, '', '// === Phase 1-5 module side-effect imports ===', ...newImports);

const result = newLines.join('\n');
writeFileSync(APP_JS, result, 'utf8');

const resultLines = result.split('\n').length;
console.log(`New app.js: ${resultLines} lines (deleted ${lines.length - resultLines} lines)`);