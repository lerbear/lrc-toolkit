import * as acorn from 'acorn';
import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');

const APP_JS_PATH = join(ROOT, 'src', 'sidepanel', 'app.js');
const OUTPUT_PATH = join(__dirname, 'phase6-function-map.json');

const FORMERLY_MISSED = new Set([
  'performSidepanelMusicSearch',
  'renderStudyListBatch',
  'restoreOpenlistPairing',
  'getCurrentSourceId',
]);

function parseFile(filePath) {
  const source = readFileSync(filePath, 'utf8');
  const ast = acorn.parse(source, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    locations: true,
    ranges: true,
    allowAwaitOutsideFunction: true,
    allowHashBang: true,
    allowReturnOutsideFunction: true,
  });
  return { source, ast };
}

function getParamNames(params) {
  return params.map((p) => {
    if (p.type === 'Identifier') return p.name;
    if (p.type === 'AssignmentPattern' && p.left.type === 'Identifier') return p.left.name;
    if (p.type === 'RestElement' && p.argument.type === 'Identifier') return '...' + p.argument.name;
    if (p.type === 'ArrayPattern') return '[]';
    if (p.type === 'ObjectPattern') return '{}';
    return '?';
  });
}

function walkChromeCalls(node, found) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const c of node) walkChromeCalls(c, found);
    return;
  }
  if (node.type === 'CallExpression') {
    const callee = node.callee;
    if (callee && callee.type === 'MemberExpression') {
      let root = callee.object;
      while (root && root.type === 'MemberExpression') root = root.object;
      if (root && root.type === 'Identifier' && root.name === 'chrome') {
        found.add(buildMemberPath(callee));
      }
    }
    for (const k of Object.keys(node)) {
      if (k === 'type' || k === 'start' || k === 'end' || k === 'loc' || k === 'range') continue;
      walkChromeCalls(node[k], found);
    }
    return;
  }
  for (const k of Object.keys(node)) {
    if (k === 'type' || k === 'start' || k === 'end' || k === 'loc' || k === 'range') continue;
    walkChromeCalls(node[k], found);
  }
}

function buildMemberPath(node) {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression') {
    return buildMemberPath(node.object) + '.' + (node.property.name || node.property.value);
  }
  return '?';
}

function offsetToLine(source, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < source.length; i++) {
    if (source[i] === '\n') line++;
  }
  return line;
}

function extractFunctions(ast, source) {
  const funcs = [];
  for (const node of ast.body) {
    if (node.type === 'FunctionDeclaration' && node.id) {
      const chromeDeps = new Set();
      walkChromeCalls(node.body, chromeDeps);
      funcs.push({
        name: node.id.name,
        startLine: node.loc.start.line,
        endLine: node.loc.end.line,
        startOffset: node.start,
        endOffset: node.end,
        params: getParamNames(node.params),
        isAsync: node.async || false,
        isWindowMounted: false,
        windowMountKind: null,
        dependsOnChrome: chromeDeps.size > 0,
        chromeApis: Array.from(chromeDeps).sort(),
        kind: 'FunctionDeclaration',
      });
    } else if (node.type === 'VariableDeclaration') {
      for (const decl of node.declarations) {
        if (!decl.id || decl.id.type !== 'Identifier') continue;
        const init = decl.init;
        if (!init) continue;
        if (
          init.type === 'ArrowFunctionExpression' ||
          init.type === 'FunctionExpression'
        ) {
          const chromeDeps = new Set();
          walkChromeCalls(init.body, chromeDeps);
          funcs.push({
            name: decl.id.name,
            startLine: node.loc.start.line,
            endLine: node.loc.end.line,
            startOffset: node.start,
            endOffset: node.end,
            params: getParamNames(init.params),
            isAsync: init.async || false,
            isWindowMounted: false,
            windowMountKind: null,
            dependsOnChrome: chromeDeps.size > 0,
            chromeApis: Array.from(chromeDeps).sort(),
            kind: init.type === 'ArrowFunctionExpression' ? 'ArrowAssign' : 'FuncExprAssign',
          });
        }
      }
    } else if (
      node.type === 'ExpressionStatement' &&
      node.expression.type === 'AssignmentExpression' &&
      node.expression.left.type === 'MemberExpression'
    ) {
      const left = node.expression.left;
      let root = left.object;
      while (root && root.type === 'MemberExpression') root = root.object;
      if (root && root.type === 'Identifier' && root.name === 'window') {
        const right = node.expression.right;
        if (
          right.type === 'ArrowFunctionExpression' ||
          right.type === 'FunctionExpression'
        ) {
          const propName = left.property.name || left.property.value;
          const chromeDeps = new Set();
          walkChromeCalls(right.body, chromeDeps);
          funcs.push({
            name: propName,
            startLine: node.loc.start.line,
            endLine: node.loc.end.line,
            startOffset: node.start,
            endOffset: node.end,
            params: getParamNames(right.params),
            isAsync: right.async || false,
            isWindowMounted: true,
            windowMountKind: 'windowAssign',
            dependsOnChrome: chromeDeps.size > 0,
            chromeApis: Array.from(chromeDeps).sort(),
            kind: 'WindowMount',
          });
        } else if (right.type === 'Identifier') {
          const propName = left.property.name || left.property.value;
          funcs.push({
            name: propName,
            startLine: node.loc.start.line,
            endLine: node.loc.end.line,
            startOffset: node.start,
            endOffset: node.end,
            params: [],
            isAsync: false,
            isWindowMounted: true,
            windowMountKind: 'windowRef',
            dependsOnChrome: false,
            chromeApis: [],
            kind: 'WindowRefMount',
            refersTo: right.name,
          });
        }
      }
    }
  }
  return funcs;
}

function main() {
  console.log('Parsing src/sidepanel/app.js with acorn...');
  const { source, ast } = parseFile(APP_JS_PATH);
  console.log(`AST parsed: ${ast.body.length} top-level nodes, source ${source.length} chars`);

  const funcs = extractFunctions(ast, source);
  console.log(`Extracted ${funcs.length} function entries`);

  const formerlyMissed = funcs.filter((f) => FORMERLY_MISSED.has(f.name));
  console.log(`Formerly missed functions found: ${formerlyMissed.map((f) => f.name).join(', ')}`);

  const windowMounted = funcs.filter((f) => f.isWindowMounted);
  console.log(`Window-mounted entries: ${windowMounted.length}`);

  const withChrome = funcs.filter((f) => f.dependsOnChrome);
  console.log(`Functions depending on chrome.*: ${withChrome.length}`);

  for (const f of funcs) {
    f.isFormerlyMissed = FORMERLY_MISSED.has(f.name);
    f.category = null;
    f.targetModule = null;
  }

  const output = {
    generatedAt: new Date().toISOString(),
    sourceFile: 'src/sidepanel/app.js',
    sourceLines: source.split('\n').length,
    totalFunctions: funcs.length,
    formerlyMissedFunctions: Array.from(FORMERLY_MISSED),
    functions: funcs,
  };

  writeFileSync(OUTPUT_PATH, JSON.stringify(output, null, 2), 'utf8');
  console.log(`Written: ${OUTPUT_PATH}`);

  const missing = Array.from(FORMERLY_MISSED).filter((name) => !funcs.some((f) => f.name === name));
  if (missing.length > 0) {
    console.error(`ERROR: Formerly missed functions not found: ${missing.join(', ')}`);
    process.exit(1);
  }
  console.log('All 4 formerly missed functions present.');
}

main();