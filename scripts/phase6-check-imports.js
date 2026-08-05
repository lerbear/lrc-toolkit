import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parse } from 'acorn';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

const appJs = readFileSync(join(root, 'src', 'app.js'), 'utf8');
const appAst = parse(appJs, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true });

const imports = [];
for (const node of appAst.body) {
  if (node.type === 'ImportDeclaration') {
    const source = node.source.value;
    if (node.importKind === 'value' || !node.importKind) {
      for (const spec of node.specifiers) {
        if (spec.type === 'ImportNamespaceSpecifier') {
          imports.push({ name: spec.local.name, type: 'namespace', source });
        } else if (spec.type === 'ImportSpecifier') {
          imports.push({ name: spec.local.name, type: 'named', source });
        } else if (spec.type === 'ImportDefaultSpecifier') {
          imports.push({ name: spec.local.name, type: 'default', source });
        }
      }
    }
  }
}

const sidepanelFiles = readdirSync(join(root, 'src', 'modules'))
  .filter(f => f.startsWith('sidepanel-'));

const phase5WindowMounts = new Set();
const phase5Modules = readdirSync(join(root, 'src', 'modules'))
  .filter(f => !f.startsWith('sidepanel-') && f.endsWith('.js'));
for (const f of phase5Modules) {
  const content = readFileSync(join(root, 'src', 'modules', f), 'utf8');
  const matches = content.matchAll(/window\.(\w+)\s*=/g);
  for (const m of matches) phase5WindowMounts.add(m[1]);
}

console.log('=== Imports used in sidepanel-*.js but not on window ===');
for (const imp of imports) {
  if (phase5WindowMounts.has(imp.name)) continue;
  
  for (const f of sidepanelFiles) {
    const content = readFileSync(join(root, 'src', 'modules', f), 'utf8');
    const regex = new RegExp(`\\b${imp.name}\\b`);
    if (regex.test(content)) {
      console.log(`  ${imp.name} (${imp.type}, from ${imp.source}) → used in ${f}`);
      break;
    }
  }
}