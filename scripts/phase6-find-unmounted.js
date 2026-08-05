import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

const appJs = readFileSync(join(root, 'src', 'app.js'), 'utf8');
const appLines = appJs.split('\n');

const sidepanelFiles = readdirSync(join(root, 'src', 'modules'))
  .filter(f => f.startsWith('sidepanel-'))
  .map(f => ({ name: f, content: readFileSync(join(root, 'src', 'modules', f), 'utf8') }));

const declRegex = /^\s*(let|var|const)\s+(\w+)\s*=/;
const declarations = [];
for (let i = 0; i < appLines.length; i++) {
  const m = appLines[i].match(declRegex);
  if (m) {
    declarations.push({ name: m[2], line: i + 1, type: m[1] });
  }
}

console.log(`Found ${declarations.length} top-level declarations in app.js`);
console.log('\n--- Variables referenced in sidepanel-*.js but potentially not mounted ---');

const alreadyMounted = ['dictManager', 'isTranslating', 'translationSettings', 'activeCardEl', 'subtitlesContainer', 'OPTIONS_STORAGE_KEY'];

for (const decl of declarations) {
  if (alreadyMounted.includes(decl.name)) continue;
  
  for (const { name, content } of sidepanelFiles) {
    const regex = new RegExp(`\\b${decl.name}\\b`);
    if (regex.test(content)) {
      console.log(`  ${decl.name} (app.js:${decl.line}, ${decl.type}) → used in ${name}`);
    }
  }
}