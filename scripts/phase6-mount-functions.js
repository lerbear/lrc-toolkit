import { readFileSync, readdirSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parse } from 'acorn';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const APP_JS = join(root, 'src', 'app.js');

const appJs = readFileSync(APP_JS, 'utf8');
const appAst = parse(appJs, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true });

const sidepanelFiles = readdirSync(join(root, 'src', 'modules'))
  .filter(f => f.startsWith('sidepanel-'))
  .map(f => ({ name: f, content: readFileSync(join(root, 'src', 'modules', f), 'utf8') }));

const phase5Modules = readdirSync(join(root, 'src', 'modules'))
  .filter(f => !f.startsWith('sidepanel-') && f.endsWith('.js'));
const phase5Mounts = new Set();
for (const f of phase5Modules) {
  const content = readFileSync(join(root, 'src', 'modules', f), 'utf8');
  for (const m of content.matchAll(/window\.(\w+)\s*=/g)) phase5Mounts.add(m[1]);
  for (const m of content.matchAll(/Object\.defineProperty\(window,\s*['"](\w+)['"]/g)) phase5Mounts.add(m[1]);
}

const alreadyMounted = new Set();
for (const node of appAst.body) {
  if (node.type === 'ExpressionStatement' && node.expression.type === 'AssignmentExpression') {
    const expr = node.expression;
    if (expr.left.type === 'MemberExpression' && expr.left.object?.name === 'window' && expr.left.property?.type === 'Identifier') {
      alreadyMounted.add(expr.left.property.name);
    }
  }
  if (node.type === 'ExpressionStatement' && node.expression.type === 'CallExpression') {
    const call = node.expression;
    if (call.callee?.type === 'MemberExpression' && call.callee.object?.name === 'Object' && call.callee.property?.name === 'defineProperty') {
      if (call.arguments?.[1]?.type === 'Literal') alreadyMounted.add(call.arguments[1].value);
    }
  }
}

const allDefined = new Set();
for (const node of appAst.body) {
  if (node.type === 'FunctionDeclaration' && node.id) {
    allDefined.add({ name: node.id.name, type: 'function', line: node.loc?.start?.line || 0 });
  }
  if (node.type === 'VariableDeclaration') {
    for (const decl of node.declarations) {
      if (decl.id.type === 'Identifier') {
        allDefined.add({ name: decl.id.name, type: node.kind, line: decl.loc?.start?.line || 0 });
      }
    }
  }
}

const importNames = new Set();
for (const node of appAst.body) {
  if (node.type === 'ImportDeclaration') {
    for (const spec of node.specifiers) {
      if (spec.local) importNames.add(spec.local.name);
    }
  }
}

const needsMounting = [];
for (const { name, type, line } of allDefined) {
  if (alreadyMounted.has(name)) continue;
  if (phase5Mounts.has(name)) continue;
  if (importNames.has(name)) continue;
  
  for (const { name: fileName, content } of sidepanelFiles) {
    const regex = new RegExp(`\\b${name}\\b`);
    if (regex.test(content)) {
      needsMounting.push({ name, type, line, usedIn: fileName });
      break;
    }
  }
}

console.log(`=== ${needsMounting.length} functions/variables need window mounting ===`);
for (const { name, type, line, usedIn } of needsMounting) {
  console.log(`  ${name} (${type}, app.js:${line}) → ${usedIn}`);
}

const mountLines = needsMounting.map(({ name }) => `window.${name} = ${name};`);
const mountBlock = '\n// === Phase 6: 函数/变量 window 挂载（补全）===\n' + mountLines.join('\n') + '\n';

const lastImportRegex = /import\s+.*?;\s*\n/g;
let lastImportEnd = 0;
let match;
while ((match = lastImportRegex.exec(appJs)) !== null) {
  lastImportEnd = match.index + match[0].length;
}

const modified = appJs.slice(0, lastImportEnd) + mountBlock + appJs.slice(lastImportEnd);
writeFileSync(APP_JS, modified, 'utf8');
console.log(`\nAdded ${needsMounting.length} window mounts after imports`);
console.log(`Updated app.js: ${modified.split('\n').length} lines`);