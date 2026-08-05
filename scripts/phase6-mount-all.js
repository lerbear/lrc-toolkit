import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parse } from 'acorn';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const APP_JS = join(root, 'src', 'app.js');

const source = readFileSync(APP_JS, 'utf8');
const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true });

const alreadyMounted = new Set([
  'dictManager', 'isTranslating', 'translationSettings',
  'activeCardEl', 'subtitlesContainer', 'OPTIONS_STORAGE_KEY'
]);

const targetVars = new Set([
  'FILE_STORE_DB', 'FILE_STORE_OBJ', 'LANG_FLAGS', 'MEDIA_EXTENSIONS',
  'SKIP_POS_JA', 'SKIP_WORDS_JA', 'SUBTITLE_EXTENSIONS',
  '_currentEngineType', '_openListClient', '_openListCurrentPath',
  '_openListSelectedFiles', '_sidepanelMusicSource', '_sidepanelOpenListClient',
  '_sidepanelOpenListPath', '_sidepanelOpenListSelectedFile',
  '_youtubeEngineMethods', 'ccActive', 'ccFontSize',
  'currentTimeEl', 'playBtn', 'seekBar', 'state', 'volumeIcon'
]);

const declarations = [];
for (const node of ast.body) {
  if (node.type === 'VariableDeclaration') {
    for (const decl of node.declarations) {
      if (decl.id.type === 'Identifier' && targetVars.has(decl.id.name)) {
        const keyword = node.kind;
        const start = decl.start;
        const end = decl.end;
        const initText = decl.init ? source.slice(decl.init.start, decl.init.end) : 'undefined';
        declarations.push({
          name: decl.id.name,
          keyword,
          initText,
          declStart: node.start,
          declEnd: node.end,
          varStart: start,
          varEnd: end,
        });
      }
    }
  }
}

console.log(`Found ${declarations.length} declarations to process:`);
for (const d of declarations) {
  console.log(`  ${d.keyword} ${d.name} (line ${source.slice(0, d.declStart).split('\n').length})`);
}

let modified = source;
const offsets = [];

for (const d of declarations) {
  const oldText = modified.slice(d.declStart + offsets.reduce((s, o) => s + o, 0), d.declEnd + offsets.reduce((s, o) => s + o, 0));
  
  let newText;
  if (d.keyword === 'const') {
    newText = `var ${d.name} = ${d.initText};`;
  } else {
    newText = `${d.name} = ${d.initText};`;
  }
  
  if (oldText.includes(d.keyword) && oldText.includes(d.name)) {
    const pos = d.declStart + offsets.reduce((s, o) => s + o, 0);
    modified = modified.slice(0, pos) + newText + modified.slice(d.declEnd + offsets.reduce((s, o) => s + o, 0));
    offsets.push(newText.length - (d.declEnd - d.declStart));
  }
}

const preDecls = [];
const mounts = [];

preDecls.push('// === Phase 6: 跨模块变量 pre-declaration + window 挂载（供 sidepanel-*.js 裸引用）===');

for (const d of declarations) {
  preDecls.push(`var ${d.name};`);
}

preDecls.push('');

for (const d of declarations) {
  if (d.keyword === 'const') {
    mounts.push(`window.${d.name} = ${d.name};`);
  } else {
    mounts.push(`Object.defineProperty(window, '${d.name}', { get: () => ${d.name}, set: v => { ${d.name} = v; }, configurable: true });`);
  }
}

const mountBlock = '\n' + preDecls.join('\n') + '\n' + mounts.join('\n') + '\n';

const marker = "Object.defineProperty(window, 'dictManager', { get: () => dictManager, set: v => { dictManager = v; }, configurable: true });";
const markerIdx = modified.indexOf(marker);
if (markerIdx === -1) {
  console.error('Marker not found!');
  process.exit(1);
}

modified = modified.slice(0, markerIdx + marker.length) + mountBlock + modified.slice(markerIdx + marker.length);

writeFileSync(APP_JS, modified, 'utf8');
console.log(`\nUpdated app.js: ${modified.split('\n').length} lines`);
console.log(`Added ${declarations.length} pre-declarations and ${mounts.length} window mounts`);