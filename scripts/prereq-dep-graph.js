import fs from 'fs';
import path from 'path';
import * as acorn from 'acorn';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const FUNCTION_MAP = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/phase6-function-map.json'), 'utf8'));
const APP_JS = fs.readFileSync(path.join(ROOT, 'src/sidepanel/app.js'), 'utf8');
const PLAYER_JS = fs.readFileSync(path.join(ROOT, 'src/player/player.js'), 'utf8');

function parseImports(src) {
  const ast = acorn.parse(src, { ecmaVersion: 2022, sourceType: 'module', locations: true });
  const imports = [];
  for (const n of ast.body) {
    if (n.type === 'ImportDeclaration') imports.push(n.source.value);
  }
  return imports;
}

function parseExportedNames(src) {
  const ast = acorn.parse(src, { ecmaVersion: 2022, sourceType: 'module', locations: true });
  const exports = new Set();
  for (const n of ast.body) {
    if (n.type === 'ExportNamedDeclaration') {
      if (n.declaration) {
        if (n.declaration.type === 'FunctionDeclaration' && n.declaration.id) exports.add(n.declaration.id.name);
        if (n.declaration.type === 'VariableDeclaration') {
          for (const d of n.declaration.declarations) exports.add(d.id.name);
        }
      }
      if (n.specifiers) for (const s of n.specifiers) exports.add(s.exported.name);
    }
    if (n.type === 'ExportDefaultDeclaration') exports.add('default');
  }
  return exports;
}

function extractCallsInFunction(ast, startOffset, endOffset) {
  const calls = new Set();
  const identifiers = new Set();
  function walk(node) {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'CallExpression') {
      if (node.callee.type === 'Identifier') calls.add(node.callee.name);
      else if (node.callee.type === 'MemberExpression' && node.callee.object.type === 'Identifier' && node.callee.object.name === 'window' && node.callee.property.type === 'Identifier') {
        calls.add(node.callee.property.name);
      }
    }
    if (node.type === 'Identifier' && node.name !== 'undefined' && node.name !== 'window' && node.name !== 'document' && node.name !== 'console') {
      identifiers.add(node.name);
    }
    for (const key of Object.keys(node)) {
      const val = node[key];
      if (Array.isArray(val)) for (const v of val) walk(v);
      else if (val && typeof val.type === 'string') walk(val);
    }
  }
  walk(ast);
  return { calls, identifiers };
}

function getFunctionBodyAst(src, startOffset, endOffset) {
  const body = src.slice(startOffset, endOffset);
  try {
    return acorn.parse(body, { ecmaVersion: 2022, sourceType: 'module' });
  } catch (e) {
    return null;
  }
}

const PLAYER_IMPORTS = parseImports(PLAYER_JS);
const APP_IMPORTS = parseImports(APP_JS);

const PLAYER_MODULES = PLAYER_IMPORTS.filter(i => i.startsWith('./modules/')).map(i => i.replace('./modules/', ''));
const APP_MODULES = APP_IMPORTS.filter(i => i.startsWith('./modules/')).map(i => i.replace('./modules/', ''));

const playerModuleExports = {};
for (const mod of PLAYER_MODULES) {
  const modPath = path.join(ROOT, 'src/modules', mod);
  if (fs.existsSync(modPath)) {
    playerModuleExports[mod] = parseExportedNames(fs.readFileSync(modPath, 'utf8'));
  }
}

const appModuleExports = {};
for (const mod of APP_MODULES) {
  const modPath = path.join(ROOT, 'src/modules', mod);
  if (fs.existsSync(modPath)) {
    appModuleExports[mod] = parseExportedNames(fs.readFileSync(modPath, 'utf8'));
  }
}

const appAst = acorn.parse(APP_JS, { ecmaVersion: 2022, sourceType: 'module', locations: true });

const funcCallGraph = {};
const funcByIdentifier = {};
for (const f of FUNCTION_MAP.functions) {
  const bodyAst = getFunctionBodyAst(APP_JS, f.startOffset, f.endOffset);
  if (bodyAst) {
    const { calls } = extractCallsInFunction(bodyAst);
    funcCallGraph[f.name] = Array.from(calls);
  } else {
    funcCallGraph[f.name] = [];
  }
  funcByIdentifier[f.name] = f;
}

const playerReachable = new Set();
for (const mod of PLAYER_MODULES) {
  if (playerModuleExports[mod]) {
    for (const exp of playerModuleExports[mod]) playerReachable.add(exp);
  }
}

const sidepanelReachable = new Set();
for (const f of FUNCTION_MAP.functions) sidepanelReachable.add(f.name);
for (const mod of APP_MODULES) {
  if (appModuleExports[mod]) {
    for (const exp of appModuleExports[mod]) sidepanelReachable.add(exp);
  }
}

const playerOnlyShared = new Set(PLAYER_IMPORTS.filter(i => i.startsWith('./modules/')).map(i => i.replace('./modules/', '')));
const sharedModules = ['state.js', 'wordbook.js', 'subtitle-export.js', 'study-list.js'];
for (const m of sharedModules) {
  const modPath = path.join(ROOT, 'src/modules', m);
  if (fs.existsSync(modPath)) {
    for (const exp of parseExportedNames(fs.readFileSync(modPath, 'utf8'))) playerReachable.add(exp);
  }
}

const queue = Array.from(sidepanelReachable);
const visited = new Set();
while (queue.length) {
  const fn = queue.shift();
  if (visited.has(fn)) continue;
  visited.add(fn);
  const calls = funcCallGraph[fn] || [];
  for (const c of calls) {
    if (funcByIdentifier[c] && !sidepanelReachable.has(c)) sidepanelReachable.add(c);
    if (funcCallGraph[c] && !visited.has(c)) queue.push(c);
  }
}

const playerReachableFromApp = new Set();
for (const fn of Object.keys(funcCallGraph)) {
  const calls = funcCallGraph[fn] || [];
  for (const c of calls) {
    if (playerReachable.has(c)) playerReachableFromApp.add(fn);
  }
}

const results = [];
const unknownFunctions = [];
let sharedCount = 0, playerOnlyCount = 0, sidepanelOnlyCount = 0, unknownCount = 0;

for (const f of FUNCTION_MAP.functions) {
  let attribution;
  let reason;
  const isPlayerReachable = playerReachableFromApp.has(f.name) || playerReachable.has(f.name);
  const isSidepanelReachable = sidepanelReachable.has(f.name);
  const dependsOnChrome = f.dependsOnChrome;
  const targetModule = f.targetModule || '';
  const isSidepanelTarget = targetModule.startsWith('sidepanel-');
  const isPlayerTarget = !isSidepanelTarget && targetModule !== 'app.js' && targetModule !== 'state.js' && targetModule !== 'subtitle-export.js' && targetModule !== 'study-list.js' && targetModule !== '';

  if (isPlayerReachable && isSidepanelReachable && !dependsOnChrome && !isSidepanelTarget) {
    attribution = 'shared';
    reason = 'player 和 sidepanel 均可达，不依赖 chrome.*';
    sharedCount++;
  } else if (isSidepanelTarget || (dependsOnChrome && !isPlayerReachable)) {
    attribution = 'sidepanel-only';
    reason = isSidepanelTarget ? `targetModule=${targetModule}` : '依赖 chrome.* 且 player 不可达';
    sidepanelOnlyCount++;
  } else if (isPlayerTarget || (isPlayerReachable && !isSidepanelReachable)) {
    attribution = 'player-only';
    reason = isPlayerTarget ? `targetModule=${targetModule}` : 'player 可达且 sidepanel 不可达';
    playerOnlyCount++;
  } else if (isPlayerReachable && isSidepanelReachable && dependsOnChrome) {
    attribution = 'sidepanel-only';
    reason = '依赖 chrome.*（sidepanel 专用 API）';
    sidepanelOnlyCount++;
  } else {
    attribution = 'unknown';
    reason = `player=${isPlayerReachable}, sidepanel=${isSidepanelReachable}, chrome=${dependsOnChrome}, target=${targetModule}`;
    unknownCount++;
    unknownFunctions.push(f.name);
  }

  results.push({
    name: f.name,
    startLine: f.startLine,
    endLine: f.endLine,
    category: f.category,
    targetModule: f.targetModule,
    dependsOnChrome: f.dependsOnChrome,
    isWindowMounted: f.isWindowMounted,
    attribution,
    reason,
    calls: funcCallGraph[f.name] || []
  });
}

const moduleFunctions = {};
for (const mod of Object.keys(playerModuleExports)) {
  const isPlayerOnly = !APP_IMPORTS.includes(`./modules/${mod}`);
  moduleFunctions[`modules/${mod}`] = {
    exportCount: playerModuleExports[mod].size,
    exports: Array.from(playerModuleExports[mod]),
    attribution: isPlayerOnly ? 'player-only' : 'shared',
    importedByPlayer: PLAYER_IMPORTS.includes(`./modules/${mod}`),
    importedByApp: APP_IMPORTS.includes(`./modules/${mod}`)
  };
}

const output = {
  generatedAt: new Date().toISOString(),
  sourceFiles: ['src/sidepanel/app.js', 'src/player/player.js', 'src/modules/*.js'],
  totalFunctions: FUNCTION_MAP.totalFunctions,
  classificationSummary: {
    shared: sharedCount,
    'player-only': playerOnlyCount,
    'sidepanel-only': sidepanelOnlyCount,
    unknown: unknownCount
  },
  playerReachableFromApp: Array.from(playerReachableFromApp).sort(),
  functions: results,
  moduleFunctions,
  unknownFunctions
};

fs.writeFileSync(
  path.join(ROOT, 'scripts/prereq-dep-graph-result.json'),
  JSON.stringify(output, null, 2),
  'utf8'
);

console.log('=== 依赖图梳理完成 ===');
console.log(`总函数数: ${FUNCTION_MAP.totalFunctions}`);
console.log(`shared: ${sharedCount}`);
console.log(`player-only: ${playerOnlyCount}`);
console.log(`sidepanel-only: ${sidepanelOnlyCount}`);
console.log(`unknown: ${unknownCount}`);
if (unknownFunctions.length > 0) {
  console.log(`\nunknown 函数（需人工裁决）:`);
  for (const f of unknownFunctions) console.log(`  - ${f}`);
}
console.log(`\nplayer 从 app.js 可达的函数（跨入口依赖）: ${playerReachableFromApp.size}`);
console.log(`player 可达的模块函数: ${playerReachable.size}`);
console.log(`sidepanel 可达的函数: ${sidepanelReachable.size}`);
console.log(`\n结果已写入: scripts/prereq-dep-graph-result.json`);