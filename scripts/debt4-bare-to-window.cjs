#!/usr/bin/env node
/**
 * debt4-bare-to-window.cjs — 债务4 裸引用 → window.xxx 显式访问
 *
 * 将 player/modules/ 和 shared/study-list.js 中的债务4 裸引用（window 挂载的实例）
 * 改为 window.xxx 显式访问，保留 window 挂载但消除裸引用。
 * 在 ESM format 下，window.xxx 可正常工作（window 是全局对象）。
 */
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');
const { analyze } = require('eslint-scope');
const MagicString = require('magic-string');

const mountKeys = new Set(JSON.parse(fs.readFileSync('scripts/window-mount-keys.json', 'utf-8')).keys);
const appStateKeys = new Set(JSON.parse(fs.readFileSync('scripts/appstate-keys.json', 'utf-8')).keys);
const whitelistKeys = new Set(); // player onclick 白名单为空

// 债务4 裸引用 = 在 mountKeys 中但不在 appStateKeys 中
const debt4Keys = new Set();
for (const k of mountKeys) {
  if (!appStateKeys.has(k) && !whitelistKeys.has(k)) debt4Keys.add(k);
}
console.log('债务4 裸引用 key 数:', debt4Keys.size);

const files = [
  ...fs.readdirSync('src/player/modules').filter(f => f.endsWith('.js')).map(f => 'src/player/modules/' + f),
  'src/shared/study-list.js',
];

function attachParents(node, parent) {
  node.__parent = parent;
  for (const k of Object.keys(node)) {
    if (k.startsWith('__')) continue;
    const v = node[k];
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') attachParents(c, node); }
    else if (v && typeof v.type === 'string') attachParents(v, node);
  }
}

function isMemberProperty(node, parent) {
  if (!parent) return false;
  if (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) return true;
  return false;
}
function isPropertyKeyNonShorthand(node, parent) {
  if (!parent) return false;
  if (parent.type === 'Property' && parent.key === node && !parent.shorthand) return true;
  if (parent.type === 'MethodDefinition' && parent.key === node && !parent.computed) return true;
  return false;
}
function isImportExportSpecifier(node, parent) {
  if (!parent) return false;
  if (parent.type === 'ImportSpecifier' || parent.type === 'ImportDefaultSpecifier' || parent.type === 'ImportNamespaceSpecifier') return true;
  if (parent.type === 'ExportSpecifier') return true;
  if (parent.type === 'ImportDeclaration' || parent.type === 'ExportNamedDeclaration') return true;
  if (parent.type === 'LabeledStatement') return true;
  return false;
}

function walkScopes(scope, cb) { cb(scope); for (const c of scope.childScopes) walkScopes(c, cb); }

let totalReplaced = 0;
const report = { records: [] };

for (const f of files) {
  const src = fs.readFileSync(f, 'utf-8');
  const ms = new MagicString(src);
  const ast = acorn.parse(src, { ecmaVersion: 2022, sourceType: 'module', locations: true, ranges: true });
  attachParents(ast, null);
  const sm = analyze(ast, { ecmaVersion: 2022, sourceType: 'module', nodejsScope: false });

  let count = 0;
  walkScopes(sm.globalScope, (scope) => {
    for (const ref of scope.references) {
      if (ref.resolved !== null) continue;
      const node = ref.identifier;
      if (!node || !node.name) continue;
      const name = node.name;
      if (!debt4Keys.has(name)) continue;

      const parent = node.__parent;
      if (!parent) continue;
      if (isMemberProperty(node, parent)) continue;
      if (isPropertyKeyNonShorthand(node, parent)) continue;
      if (isImportExportSpecifier(node, parent)) continue;

      // 跳过 window.xxx = xxx 的右侧（赋值表达式的右侧）
      if (parent.type === 'AssignmentExpression' && parent.right === node && parent.left.type === 'MemberExpression' && parent.left.object.name === 'window') continue;

      const start = node.start;
      const end = node.end;
      const original = src.slice(start, end);
      if (original !== name) continue;

      ms.overwrite(start, end, `window.${name}`);
      count++;
      report.records.push({
        file: f,
        line: node.loc.start.line,
        name,
        original,
        replaced: `window.${name}`,
      });
    }
  });

  if (count > 0) {
    const out = ms.toString();
    fs.writeFileSync(f, out, 'utf-8');
    totalReplaced += count;
    console.log(`${f}: ${count} 处裸引用 → window.xxx`);
  }
}

fs.writeFileSync('scripts/debt4-bare-to-window-report.json', JSON.stringify(report, null, 2), 'utf-8');
console.log(`总计: ${totalReplaced} 处债务4 裸引用改为 window.xxx`);