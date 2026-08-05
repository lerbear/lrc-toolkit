import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parse } from 'acorn';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

const appJs = readFileSync(join(root, 'src', 'app.js'), 'utf8');
const appAst = parse(appJs, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true });

const topLevelDecls = new Set();
for (const node of appAst.body) {
  if (node.type === 'VariableDeclaration') {
    for (const decl of node.declarations) {
      if (decl.id.type === 'Identifier') {
        topLevelDecls.add(decl.id.name);
      }
    }
  }
  if (node.type === 'ExpressionStatement' && node.expression.type === 'AssignmentExpression') {
    const expr = node.expression;
    if (expr.left.type === 'Identifier') {
      topLevelDecls.add(expr.left.name);
    }
  }
}

const sidepanelFiles = readdirSync(join(root, 'src', 'modules'))
  .filter(f => f.startsWith('sidepanel-'));

const windowMountedInApp = new Set();
for (const node of appAst.body) {
  if (node.type === 'ExpressionStatement' && 
      node.expression.type === 'AssignmentExpression' &&
      node.expression.left.type === 'MemberExpression' &&
      node.expression.left.object.type === 'Identifier' &&
      node.expression.left.object.name === 'window') {
    if (node.expression.left.property.type === 'Identifier') {
      windowMountedInApp.add(node.expression.left.property.name);
    }
  }
  if (node.type === 'ExpressionStatement' &&
      node.expression.type === 'CallExpression' &&
      node.expression.callee.type === 'MemberExpression' &&
      node.expression.callee.object.type === 'Identifier' &&
      node.expression.callee.object.name === 'Object' &&
      node.expression.callee.property.type === 'Identifier' &&
      node.expression.callee.property.name === 'defineProperty') {
    const args = node.expression.arguments;
    if (args.length >= 2 && args[0].type === 'Identifier' && args[0].name === 'window' && args[1].type === 'Literal') {
      windowMountedInApp.add(args[1].value);
    }
  }
}

const phase5Modules = readdirSync(join(root, 'src', 'modules'))
  .filter(f => !f.startsWith('sidepanel-') && f.endsWith('.js'));

const phase5WindowMounts = new Set();
for (const f of phase5Modules) {
  const content = readFileSync(join(root, 'src', 'modules', f), 'utf8');
  const matches = content.matchAll(/window\.(\w+)\s*=/g);
  for (const m of matches) {
    phase5WindowMounts.add(m[1]);
  }
  const dpMatches = content.matchAll(/Object\.defineProperty\(window,\s*['"](\w+)['"]/g);
  for (const m of dpMatches) {
    phase5WindowMounts.add(m[1]);
  }
}

const allMounted = new Set([...windowMountedInApp, ...phase5WindowMounts]);

console.log('=== Cross-module variables needing window mounting ===');
const needsMounting = [];

for (const f of sidepanelFiles) {
  const content = readFileSync(join(root, 'src', 'modules', f), 'utf8');
  const ast = parse(content, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true });
  
  const localDecls = new Set();
  function collectDecls(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'VariableDeclaration') {
      for (const decl of node.declarations) {
        if (decl.id.type === 'Identifier') localDecls.add(decl.id.name);
      }
    }
    if (node.type === 'FunctionDeclaration' && node.id) {
      localDecls.add(node.id.name);
    }
    for (const key of Object.keys(node)) {
      const val = node[key];
      if (Array.isArray(val)) val.forEach(collectDecls);
      else if (val && typeof val === 'object') collectDecls(val);
    }
  }
  collectDecls(ast);
  
  const referenced = new Set();
  function collectRefs(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'Identifier' && !node.key) {
      referenced.add(node.name);
    }
    for (const key of Object.keys(node)) {
      const val = node[key];
      if (Array.isArray(val)) val.forEach(collectRefs);
      else if (val && typeof val === 'object') collectRefs(val);
    }
  }
  collectRefs(ast);
  
  for (const ref of referenced) {
    if (localDecls.has(ref)) continue;
    if (allMounted.has(ref)) continue;
    if (topLevelDecls.has(ref)) {
      needsMounting.push({ name: ref, file: f });
    }
  }
}

if (needsMounting.length === 0) {
  console.log('  None - all cross-module variables are mounted!');
} else {
  const unique = [...new Set(needsMounting.map(n => n.name))].sort();
  for (const name of unique) {
    const files = [...new Set(needsMounting.filter(n => n.name === name).map(n => n.file))];
    console.log(`  ${name} → ${files.join(', ')}`);
  }
  console.log(`\nTotal: ${unique.length} variables still need window mounting`);
}