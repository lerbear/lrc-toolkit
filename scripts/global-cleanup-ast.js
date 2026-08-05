#!/usr/bin/env node
/**
 * global-cleanup-ast.js — 全局污染清除 AST 替换脚本
 *
 * 基于 acorn + eslint-scope + magic-string 实现作用域分析驱动的代码变换：
 *   - 债务1：AppState 属性裸引用 → AppState.xxx 显式访问
 *   - 债务4：window.xxx = yyy 实例通信挂载 → export + import
 *
 * CLI:
 *   node scripts/global-cleanup-ast.js
 *     --target-dir <dir>
 *     --appstate-keys <json>
 *     --whitelist <json>
 *     --output-report <json>
 *     [--dry-run]
 *     [--debt-types debt1,debt4]
 *     [--exclude a.js,b.js]
 *     [--help]
 */

import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'fs';
import { join, relative, dirname, basename, extname } from 'path';
import { fileURLToPath } from 'url';
import * as acorn from 'acorn';
import { analyze } from 'eslint-scope';
import MagicString from 'magic-string';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, '..');

// ---------- CLI ----------
function parseArgs(argv) {
  const args = { dryRun: false, debtTypes: 'debt1,debt4', exclude: '' };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { args.help = true; continue; }
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) { args[key] = next; i++; }
      else args[key] = true;
    }
  }
  return args;
}

function showHelp() {
  console.log(`global-cleanup-ast.js — 全局污染清除 AST 替换脚本

用法:
  node scripts/global-cleanup-ast.js --target-dir <dir> --appstate-keys <json> \\
    --whitelist <json> --output-report <json> [--dry-run] [--debt-types debt1,debt4] [--exclude a.js,b.js]

参数:
  --target-dir      目标目录（相对项目根）
  --appstate-keys   AppState 属性名清单 JSON 路径
  --whitelist       player onclick 白名单 JSON 路径
  --output-report   替换映射报告输出 JSON 路径
  --dry-run         仅生成报告，不写回源码
  --debt-types      处理的债务类型（debt1,debt4 或 debt1）
  --exclude         排除的文件名列表（逗号分隔）
  --help            显示帮助`);
}

// ---------- 工具 ----------
function loadJson(p) {
  return JSON.parse(readFileSync(p, 'utf-8'));
}

function listJsFiles(dir, excludeSet) {
  const out = [];
  function walk(d) {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (name.endsWith('.js') && !excludeSet.has(name)) out.push(full);
    }
  }
  walk(dir);
  return out;
}

function walkScopes(scope, cb) {
  cb(scope);
  for (const child of scope.childScopes) walkScopes(child, cb);
}

/** 判断 Identifier 是否是 MemberExpression 的 property（obj.foo 的 foo） */
function isMemberProperty(node, parent) {
  if (!parent) return false;
  if (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) return true;
  return false;
}

/** 判断 Identifier 是否是 Property 的非简写 key（{ foo: 1 } 的 foo） */
function isPropertyKeyNonShorthand(node, parent) {
  if (!parent) return false;
  if (parent.type === 'Property' && parent.key === node && !parent.shorthand) return true;
  if (parent.type === 'MethodDefinition' && parent.key === node && !parent.computed) return true;
  if (parent.type === 'PropertyDefinition' && parent.key === node && !parent.computed) return true;
  return false;
}

/** 判断是否是简写属性 { foo } */
function isShorthandProperty(node, parent) {
  if (!parent) return false;
  if (parent.type === 'Property' && parent.shorthand && (parent.key === node || parent.value === node)) return true;
  return false;
}

/** 判断是否是 import/export 说明符（不应替换） */
function isImportExportSpecifier(node, ancestors) {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i];
    if (a.type === 'ImportSpecifier' || a.type === 'ImportDefaultSpecifier' || a.type === 'ImportNamespaceSpecifier') return true;
    if (a.type === 'ExportSpecifier') return true;
    if (a.type === 'ImportDeclaration' || a.type === 'ExportNamedDeclaration' || a.type === 'ExportDefaultDeclaration') return true;
    if (a.type === 'LabeledStatement') return true;
  }
  return false;
}

/** 收集祖先节点（通过附加 parent 引用） */
function attachParents(ast) {
  const stack = [];
  function walk(node) {
    if (!node || typeof node.type !== 'string') return;
    for (const k of Object.keys(node)) {
      if (k.startsWith('__')) continue;
      const v = node[k];
      if (Array.isArray(v)) {
        for (const c of v) {
          if (c && typeof c.type === 'string') { c.__parent = node; walk(c); }
        }
      } else if (v && typeof v.type === 'string') {
        v.__parent = node; walk(v);
      }
    }
  }
  walk(ast);
}

// ---------- 债务1：裸引用 → AppState.xxx ----------
function replaceDebt1(source, ast, scopeManager, appStateKeys, ms, records, filePath) {
  let count = 0;
  walkScopes(scopeManager.globalScope, (scope) => {
    for (const ref of scope.references) {
      if (ref.resolved !== null) continue;
      const node = ref.identifier;
      if (!node || !node.name) continue;
      const name = node.name;
      if (!appStateKeys.has(name)) continue;

      const parent = node.__parent;
      if (!parent) continue;
      if (isMemberProperty(node, parent)) continue;
      if (isPropertyKeyNonShorthand(node, parent)) continue;
      if (isImportExportSpecifier(node, [parent, parent.__parent])) continue;

      const start = node.start;
      const end = node.end;
      const original = source.slice(start, end);
      if (original !== name) continue;

      if (isShorthandProperty(node, parent)) {
        ms.overwrite(start, end, `${name}: AppState.${name}`);
      } else {
        ms.overwrite(start, end, `AppState.${name}`);
      }
      count++;
      records.push({
        file: relative(projectRoot, filePath),
        line: node.loc.start.line,
        column: node.loc.start.column,
        type: 'debt1',
        name,
        original,
        replaced: isShorthandProperty(node, parent) ? `${name}: AppState.${name}` : `AppState.${name}`,
        context: source.split('\n')[node.loc.start.line - 1].trim(),
      });
    }
  });
  return count;
}

// ---------- 债务4：window.xxx = 挂载 → export ----------
function replaceDebt4(source, ast, ms, records, filePath, whitelistKeys) {
  let count = 0;
  function walk(node) {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'ExpressionStatement' &&
        node.expression.type === 'AssignmentExpression' &&
        node.expression.left.type === 'MemberExpression' &&
        node.expression.left.object.type === 'Identifier' &&
        node.expression.left.object.name === 'window' &&
        node.expression.left.property.type === 'Identifier') {
      const key = node.expression.left.property.name;
      if (!whitelistKeys.has(key)) {
        const start = node.start;
        const end = node.end;
        const line = node.loc.start.line;
        const original = source.slice(start, end).trim();
        ms.remove(start, end);
        count++;
        records.push({
          file: relative(projectRoot, filePath),
          line,
          column: node.loc.start.column,
          type: 'debt4',
          key,
          original,
          replaced: '<deleted — 改为 export/import>',
          context: source.split('\n')[line - 1].trim(),
        });
      }
    }
    for (const k of Object.keys(node)) {
      if (k.startsWith('__')) continue;
      const v = node[k];
      if (Array.isArray(v)) { for (const c of v) walk(c); }
      else if (v && typeof v.type === 'string') walk(v);
    }
  }
  walk(ast);
  return count;
}

// ---------- 债务4 消费方：window.xxx 访问 → xxx ----------
function replaceDebt4Consumers(source, ast, scopeManager, mountKeys, ms, records, filePath, whitelistKeys) {
  let count = 0;
  walkScopes(scopeManager.globalScope, (scope) => {
    for (const ref of scope.references) {
      const node = ref.identifier;
      if (!node || !node.name) continue;
      const parent = node.__parent;
      if (!parent) continue;
      if (parent.type === 'MemberExpression' &&
          parent.object === node &&
          node.name === 'window' &&
          parent.property.type === 'Identifier' &&
          mountKeys.has(parent.property.name) &&
          !whitelistKeys.has(parent.property.name)) {
        const key = parent.property.name;
        const start = parent.start;
        const end = parent.end;
        const original = source.slice(start, end);
        ms.overwrite(start, end, key);
        count++;
        records.push({
          file: relative(projectRoot, filePath),
          line: node.loc.start.line,
          column: node.loc.start.column,
          type: 'debt4-consumer',
          key,
          original,
          replaced: key,
          context: source.split('\n')[node.loc.start.line - 1].trim(),
        });
      }
    }
  });
  return count;
}

// ---------- import 注入 ----------
function injectImport(source, ms, importPath, importNames) {
  const importStmt = `import { ${importNames.join(', ')} } from '${importPath}';`;
  const firstLine = source.indexOf('\n');
  const hasUseStrict = source.startsWith("'use strict'") || source.startsWith('"use strict"');
  let insertPos = 0;
  if (hasUseStrict) {
    insertPos = source.indexOf('\n') + 1;
  }
  ms.appendRight(insertPos, importStmt + '\n');
}

function hasImport(source, name) {
  return new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}`).test(source);
}

// ---------- 主流程 ----------
function main() {
  const args = parseArgs(process.argv);
  if (args.help) { showHelp(); return; }

  const targetDir = args['target-dir'];
  const appstateKeysPath = args['appstate-keys'];
  const whitelistPath = args['whitelist'];
  const reportPath = args['output-report'];
  const dryRun = !!args['dry-run'];
  const debtTypes = (args['debt-types'] || 'debt1,debt4').split(',').map(s => s.trim());
  const excludeSet = new Set((args['exclude'] || '').split(',').map(s => s.trim()).filter(Boolean));

  if (!targetDir || !appstateKeysPath || !reportPath) {
    console.error('缺少必填参数。使用 --help 查看。');
    process.exit(1);
  }

  const appStateKeysData = loadJson(appstateKeysPath);
  const appStateKeys = new Set(appStateKeysData.keys);

  let whitelistKeys = new Set();
  if (whitelistPath && existsSync(whitelistPath)) {
    const wl = loadJson(whitelistPath);
    whitelistKeys = new Set(wl.keys || []);
  }

  const fullTargetDir = join(projectRoot, targetDir);
  const files = listJsFiles(fullTargetDir, excludeSet);

  console.log(`目标目录: ${targetDir}`);
  console.log(`文件数: ${files.length}`);
  console.log(`AppState keys: ${appStateKeys.size}`);
  console.log(`白名单 keys: ${whitelistKeys.size}`);
  console.log(`债务类型: ${debtTypes.join(', ')}`);
  console.log(`dry-run: ${dryRun}`);
  console.log('---');

  const debt1Records = [];
  const debt4Records = [];
  const debt4ConsumerRecords = [];
  const fileStats = [];
  let totalDebt1 = 0, totalDebt4 = 0, totalDebt4Consumer = 0;

  for (const filePath of files) {
    const source = readFileSync(filePath, 'utf-8');
    const ms = new MagicString(source);

    let ast;
    try {
      ast = acorn.parse(source, {
        ecmaVersion: 2022,
        sourceType: 'module',
        locations: true,
        ranges: true,
      });
    } catch (e) {
      console.error(`AST 解析失败: ${relative(projectRoot, filePath)} — ${e.message}`);
      fileStats.push({ file: relative(projectRoot, filePath), error: e.message });
      continue;
    }

    attachParents(ast);

    let scopeManager;
    try {
      scopeManager = analyze(ast, {
        ecmaVersion: 2022,
        sourceType: 'module',
        nodejsScope: false,
      });
    } catch (e) {
      console.error(`作用域分析失败: ${relative(projectRoot, filePath)} — ${e.message}`);
      fileStats.push({ file: relative(projectRoot, filePath), error: e.message });
      continue;
    }

    let d1 = 0, d4 = 0, d4c = 0;

    if (debtTypes.includes('debt1')) {
      d1 = replaceDebt1(source, ast, scopeManager, appStateKeys, ms, debt1Records, filePath);
    }

    if (debtTypes.includes('debt4')) {
      const mountKeys = collectMountKeys(files, appStateKeys, whitelistKeys);
      d4 = replaceDebt4(source, ast, ms, debt4Records, filePath, whitelistKeys);
      d4c = replaceDebt4Consumers(source, ast, scopeManager, mountKeys, ms, debt4ConsumerRecords, filePath, whitelistKeys);
    }

    totalDebt1 += d1;
    totalDebt4 += d4;
    totalDebt4Consumer += d4c;

    const out = ms.toString();
    let finalOut = out;
    let importInjected = false;

    if (d1 > 0 && !hasImport(out, 'AppState')) {
      const importPath = computeImportPath(filePath, 'src/shared/state.js');
      const ms2 = new MagicString(out);
      injectImport(out, ms2, importPath, ['AppState']);
      finalOut = ms2.toString();
      importInjected = true;
    }

    if (!dryRun && finalOut !== source) {
      writeFileSync(filePath, finalOut, 'utf-8');
    }

    fileStats.push({
      file: relative(projectRoot, filePath),
      debt1: d1,
      debt4: d4,
      debt4Consumer: d4c,
      importInjected,
      changed: finalOut !== source,
    });

    console.log(`${relative(projectRoot, filePath)}: debt1=${d1} debt4=${d4} debt4c=${d4c}${importInjected ? ' +import(AppState)' : ''}`);
  }

  const report = {
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    targetDir,
    dryRun,
    debtTypes,
    statistics: {
      files: files.length,
      totalDebt1,
      totalDebt4,
      totalDebt4Consumer,
      total: totalDebt1 + totalDebt4 + totalDebt4Consumer,
    },
    fileStats,
    debt1Records,
    debt4Records,
    debt4ConsumerRecords,
  };

  writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf-8');
  console.log('---');
  console.log(`总计: debt1=${totalDebt1} debt4=${totalDebt4} debt4Consumer=${totalDebt4Consumer} 总替换=${totalDebt1 + totalDebt4 + totalDebt4Consumer}`);
  console.log(`报告: ${relative(projectRoot, reportPath)}`);
}

function collectMountKeys(files, appStateKeys, whitelistKeys) {
  const keys = new Set();
  for (const f of files) {
    const src = readFileSync(f, 'utf-8');
    const re = /window\.([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=/g;
    let m;
    while ((m = re.exec(src)) !== null) {
      if (!whitelistKeys.has(m[1])) keys.add(m[1]);
    }
  }
  return keys;
}

function computeImportPath(fromFile, toFile) {
  const fromDir = dirname(fromFile);
  let rel = relative(fromDir, join(projectRoot, toFile));
  rel = rel.replace(/\\/g, '/');
  if (!rel.startsWith('.')) rel = './' + rel;
  return rel;
}

main();