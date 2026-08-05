import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parse } from 'acorn';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

const sidepanelFiles = readdirSync(join(root, 'src', 'modules'))
  .filter(f => f.startsWith('sidepanel-'));

const targetVars = ['state', 'NetEaseAPI', 'LearningDB', 'QQMusicAPI', 'KugouAPI', '_currentEngineType', 'parseJson3', 'detectLanguage', 'OpenListClient', 'subtitleSegmenter'];

for (const f of sidepanelFiles) {
  const content = readFileSync(join(root, 'src', 'modules', f), 'utf8');
  const ast = parse(content, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true });
  
  for (const node of ast.body) {
    if (node.type === 'ExpressionStatement') {
      const code = content.slice(node.start, node.end);
      for (const v of targetVars) {
        if (new RegExp(`\\b${v}\\b`).test(code)) {
          console.log(`${f}: top-level expression uses ${v}:`);
          console.log(`  ${code.substring(0, 150).replace(/\n/g, ' ')}`);
        }
      }
    }
    if (node.type === 'IfStatement') {
      const code = content.slice(node.start, node.end);
      for (const v of targetVars) {
        if (new RegExp(`\\b${v}\\b`).test(code)) {
          console.log(`${f}: top-level if-statement uses ${v}:`);
          console.log(`  ${code.substring(0, 150).replace(/\n/g, ' ')}`);
        }
      }
    }
  }
}
console.log('\nDone checking.');