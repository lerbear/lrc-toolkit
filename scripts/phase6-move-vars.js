import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const APP_JS = join(__dirname, '..', 'src', 'app.js');

const source = readFileSync(APP_JS, 'utf8');
const lines = source.split('\n');

const varsToMove = [
  { regex: /^let\s+isTranslating\s*=/, line: "let isTranslating = false;" },
  { regex: /^let\s+translationSettings\s*=/, line: "let translationSettings = { provider: 'google', targetLang: 'zh-CN', autoTranslateYouTube: true };" },
  { regex: /^let\s+activeCardEl\s*=/, line: "let activeCardEl = null;" },
  { regex: /^let\s+subtitlesContainer\s*[;=]/, line: "let subtitlesContainer;" },
  { regex: /^const\s+OPTIONS_STORAGE_KEY\s*=/, line: "const OPTIONS_STORAGE_KEY = 'lrc_toolkit_settings';" },
];

const dictManagerRegex = /^const\s+dictManager\s*=\s*new\s+DictManager/;

const linesToDelete = new Set();
const movedDeclarations = [];
let dictManagerLine = null;

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  for (const v of varsToMove) {
    if (v.regex.test(line.trim())) {
      linesToDelete.add(i + 1);
      movedDeclarations.push(v.line);
      console.log(`Move: line ${i + 1}: ${line.trim().substring(0, 60)}`);
      break;
    }
  }
  if (dictManagerRegex.test(line.trim())) {
    linesToDelete.add(i + 1);
    dictManagerLine = "dictManager = new DictManager();";
    console.log(`Move dictManager: line ${i + 1}: ${line.trim()}`);
  }
}

let firstImportIdx = -1;
for (let i = 0; i < lines.length; i++) {
  if (lines[i].startsWith('import ')) {
    firstImportIdx = i;
    break;
  }
}

const newLines = [];
newLines.push("// === Phase 6: 提前声明的跨模块引用变量（必须在 sidepanel-*.js import 之前定义，避免 TDZ）===");
newLines.push("var dictManager;");
for (const decl of movedDeclarations) {
  newLines.push(decl);
}
newLines.push("");

for (let i = 0; i < lines.length; i++) {
  if (linesToDelete.has(i + 1)) continue;
  newLines.push(lines[i]);
}

let insertIdx = -1;
for (let i = 0; i < newLines.length; i++) {
  if (newLines[i].includes("import './modules/sidepanel-chrome-bridge.js';")) {
    insertIdx = i + 1;
    break;
  }
}
if (insertIdx > 0 && dictManagerLine) {
  newLines.splice(insertIdx, 0, "", "// dictManager 赋值（声明已在文件开头，依赖 DictManager import）", dictManagerLine);
}

writeFileSync(APP_JS, newLines.join('\n'), 'utf8');
console.log(`Updated app.js: ${newLines.length} lines`);