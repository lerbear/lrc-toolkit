import * as acorn from 'acorn';
import { readFileSync, existsSync, readdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');

const APP_JS = join(ROOT, 'src', 'sidepanel', 'app.js');
const MODULES_DIR = join(ROOT, 'src', 'player', 'modules');
const SIDEPANEL_MODULES_DIR = join(ROOT, 'src', 'sidepanel', 'modules');
const SHARED_DIR = join(ROOT, 'src', 'shared');
const SIDEPANEL_HTML = join(ROOT, 'src', 'sidepanel.html');
const FUNCTION_MAP = join(__dirname, 'phase6-function-map.json');

const FORMERLY_MISSED = ['performSidepanelMusicSearch','renderStudyListBatch','restoreOpenlistPairing','getCurrentSourceId'];
const EXPECTED_WINDOW_KEYS = new Set([
  'getCurrentSourceId','speakerFilterSkipTime','setRepeatFromToolbar',
  '_syncStudylistBookmarkState','__lrcCCSubtitleData','toggleTheme',
  'toggleFullscreen','toggleDrawer','switchTab','toggleSearchBox',
  'toggleFocusMode','toggleFilterSection','toggleChapterFilterMode',
  'restoreOpenlistPairing','_openListClient',
]);
const GLOBAL_BUILTIN = new Set([
  'console','document','window','globalThis','self','setTimeout','clearTimeout',
  'setInterval','clearInterval','requestAnimationFrame','cancelAnimationFrame',
  'fetch','XMLHttpRequest','Headers','Request','Response','URL','URLSearchParams',
  'JSON','Object','Array','Map','Set','WeakMap','WeakSet','Promise','Proxy','Reflect',
  'Math','Date','RegExp','Error','TypeError','RangeError','SyntaxError','ReferenceError',
  'Number','String','Boolean','Symbol','BigInt','parseInt','parseFloat','isNaN','isFinite',
  'encodeURIComponent','decodeURIComponent','encodeURI','decodeURI','btoa','atob',
  'NaN','Infinity','undefined','arguments','this','eval','queueMicrotask',
  'AbortController','AbortSignal','Event','CustomEvent','EventTarget',
  'HTMLElement','Element','Node','NodeList','HTMLCollection','Document',
  'localStorage','sessionStorage','crypto','navigator','location','history',
  'MutationObserver','IntersectionObserver','ResizeObserver','PerformanceObserver',
  'DOMParser','XMLSerializer','TextEncoder','TextDecoder',
  'File','Blob','FileReader','FormData','URL',
  'indexedDB','IDBDatabase','IDBTransaction','IDBObjectStore','IDBIndex','IDBCursor','IDBKeyRange',
  'audioCtx','AudioContext','webkitAudioContext',
  'PI','MAX_VALUE','MIN_VALUE','MAX_SAFE_INTEGER','MIN_SAFE_INTEGER',
  'E','LN2','LN10','LOG2E','LOG10E','SQRT2','SQRT1_2',
  'open','alert','confirm','prompt','print','focus','blur','close','postMessage',
  'getComputedStyle','getSelection','scrollTo','scrollIntoView','requestIdleCallback',
  'Image','Audio','Video','Worker','SharedWorker','MessageChannel','MessagePort',
  'WebSocket','EventSource','ReadableStream','WritableStream','TransformStream',
  'atob','btoa','structuredClone',
]);

function parseSafe(filePath) {
  if (!existsSync(filePath)) return null;
  const source = readFileSync(filePath, 'utf8');
  try {
    const ast = acorn.parse(source, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      locations: true,
      ranges: true,
      allowAwaitOutsideFunction: true,
      allowHashBang: true,
      allowReturnOutsideFunction: true,
    });
    return { source, ast, filePath };
  } catch (e) {
    return { source, ast: null, filePath, parseError: e.message };
  }
}

function collectDefinitions(ast, source, filePath) {
  const defs = new Set();
  const windowMounts = new Map();
  if (!ast) return { defs, windowMounts };
  for (const node of ast.body) {
    if (node.type === 'FunctionDeclaration' && node.id) {
      defs.add(node.id.name);
    } else if (node.type === 'VariableDeclaration') {
      for (const decl of node.declarations) {
        if (decl.id && decl.id.type === 'Identifier' && decl.init) {
          if (decl.init.type === 'ArrowFunctionExpression' || decl.init.type === 'FunctionExpression') {
            defs.add(decl.id.name);
          }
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
        const propName = left.property.name || left.property.value;
        const right = node.expression.right;
        if (right.type === 'ArrowFunctionExpression' || right.type === 'FunctionExpression') {
          defs.add(propName);
          windowMounts.set(propName, { line: node.loc.start.line, file: filePath, kind: 'func' });
        } else if (right.type === 'Identifier') {
          windowMounts.set(propName, { line: node.loc.start.line, file: filePath, kind: 'ref', refersTo: right.name });
        }
      }
    }
  }
  return { defs, windowMounts };
}

function collectAllDefinedIdentifiers(ast) {
  const defs = new Set();
  if (!ast) return defs;
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const c of node) visit(c); return; }
    if (node.type === 'FunctionDeclaration' && node.id) {
      defs.add(node.id.name);
    }
    if (node.type === 'VariableDeclaration') {
      for (const decl of node.declarations) {
        if (decl.id && decl.id.type === 'Identifier') defs.add(decl.id.name);
      }
    }
    if (node.type === 'ImportDeclaration') {
      for (const spec of node.specifiers) {
        if (spec.local && spec.local.type === 'Identifier') defs.add(spec.local.name);
      }
    }
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      for (const p of node.params) {
        if (p.type === 'Identifier') defs.add(p.name);
        if (p.type === 'AssignmentPattern' && p.left.type === 'Identifier') defs.add(p.left.name);
        if (p.type === 'RestElement' && p.argument.type === 'Identifier') defs.add(p.argument.name);
      }
    }
    if (node.type === 'CatchClause' && node.param && node.param.type === 'Identifier') {
      defs.add(node.param.name);
    }
    if (
      node.type === 'AssignmentExpression' &&
      node.left.type === 'MemberExpression'
    ) {
      let root = node.left.object;
      while (root && root.type === 'MemberExpression') root = root.object;
      if (root && root.type === 'Identifier' && root.name === 'window') {
        const propName = node.left.property.name || node.left.property.value;
        const right = node.right;
        if (right.type === 'ArrowFunctionExpression' || right.type === 'FunctionExpression') {
          defs.add(propName);
        }
      }
    }
    for (const k of Object.keys(node)) {
      if (k === 'type' || k === 'start' || k === 'end' || k === 'loc' || k === 'range') continue;
      visit(node[k]);
    }
  };
  visit(ast);
  return defs;
}

function collectReferences(ast, source, filePath) {
  const refs = new Map();
  if (!ast) return refs;
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const c of node) visit(c); return; }
    if (node.type === 'CallExpression') {
      const callee = node.callee;
      if (callee && callee.type === 'Identifier' && !GLOBAL_BUILTIN.has(callee.name)) {
        if (!refs.has(callee.name)) refs.set(callee.name, []);
        refs.get(callee.name).push({ file: filePath, line: node.loc ? node.loc.start.line : 0 });
      }
    }
    for (const k of Object.keys(node)) {
      if (k === 'type' || k === 'start' || k === 'end' || k === 'loc' || k === 'range') continue;
      visit(node[k]);
    }
  };
  visit(ast);
  return refs;
}

function collectChromeCalls(ast, filePath) {
  const found = [];
  if (!ast) return found;
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const c of node) visit(c); return; }
    if (node.type === 'CallExpression' && node.callee && node.callee.type === 'MemberExpression') {
      let root = node.callee.object;
      while (root && root.type === 'MemberExpression') root = root.object;
      if (root && root.type === 'Identifier' && root.name === 'chrome') {
        found.push({ file: filePath, line: node.loc ? node.loc.start.line : 0 });
      }
    }
    for (const k of Object.keys(node)) {
      if (k === 'type' || k === 'start' || k === 'end' || k === 'loc' || k === 'range') continue;
      visit(node[k]);
    }
  };
  visit(ast);
  return found;
}

function extractHtmlOnclick(htmlPath) {
  if (!existsSync(htmlPath)) return new Set();
  const html = readFileSync(htmlPath, 'utf8');
  const set = new Set();
  const re = /onclick="([^"]+)"/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const expr = m[1];
    const fnMatch = expr.match(/^(\w+)\s*\(/);
    if (fnMatch) set.add(fnMatch[1]);
  }
  return set;
}

function main() {
  const errors = [];
  const warnings = [];
  console.log('=== Phase 6 Static Verification ===\n');

  const moduleFiles = [];
  const collectDir = (dir) => {
    if (existsSync(dir)) {
      for (const f of readdirSync(dir)) {
        if (f.endsWith('.js')) moduleFiles.push(join(dir, f));
      }
    }
  };
  collectDir(MODULES_DIR);
  collectDir(SIDEPANEL_MODULES_DIR);
  collectDir(SHARED_DIR);
  collectDir(join(ROOT, 'src', 'modules'));

  const allFiles = [APP_JS, ...moduleFiles];
  const parsed = allFiles.map((f) => parseSafe(f)).filter(Boolean);

  const parseErrors = parsed.filter((p) => p.parseError);
  if (parseErrors.length > 0) {
    console.log('PARSE ERRORS:');
    for (const p of parseErrors) console.log(`  ${p.filePath}: ${p.parseError}`);
    errors.push(`${parseErrors.length} parse errors`);
  }

  const D = new Set();
  const allWindowMounts = new Map();
  for (const p of parsed) {
    const { defs, windowMounts } = collectDefinitions(p.ast, p.source, p.filePath);
    for (const d of defs) D.add(d);
    for (const [k, v] of windowMounts) allWindowMounts.set(k, v);
  }
  for (const p of parsed) {
    const allDefs = collectAllDefinedIdentifiers(p.ast);
    for (const d of allDefs) D.add(d);
  }
  console.log(`Defined set D: ${D.size} identifiers`);

  const R = new Map();
  for (const p of parsed) {
    const refs = collectReferences(p.ast, p.source, p.filePath);
    for (const [name, locs] of refs) {
      if (!R.has(name)) R.set(name, []);
      R.get(name).push(...locs);
    }
  }
  console.log(`Referenced set R: ${R.size} functions`);

  const htmlOnclick = extractHtmlOnclick(SIDEPANEL_HTML);
  console.log(`HTML onclick references: ${Array.from(htmlOnclick).join(', ')}`);
  for (const fn of htmlOnclick) {
    if (!D.has(fn) && !allWindowMounts.has(fn)) {
      errors.push(`HTML onclick "${fn}" not defined and not window-mounted`);
    }
  }

  const undefinedRefs = [];
  for (const [name, locs] of R) {
    if (!D.has(name)) {
      undefinedRefs.push({ name, locs });
    }
  }
  if (undefinedRefs.length > 0) {
    console.log(`\nUNDEFINED REFERENCES (R - D): ${undefinedRefs.length}`);
    for (const r of undefinedRefs.slice(0, 30)) {
      console.log(`  ${r.name} (${r.locs.length} refs, first: ${r.locs[0].file.split(/[\\/]/).pop()}:${r.locs[0].line})`);
    }
    if (undefinedRefs.length > 30) console.log(`  ... and ${undefinedRefs.length - 30} more`);
    errors.push(`${undefinedRefs.length} undefined references`);
  } else {
    console.log('Undefined references (R - D): 0');
  }

  console.log('\n--- Formerly missed functions check ---');
  for (const fn of FORMERLY_MISSED) {
    if (D.has(fn)) {
      console.log(`  OK: ${fn} is defined`);
    } else {
      errors.push(`Formerly missed function "${fn}" not defined`);
      console.log(`  FAIL: ${fn} not defined`);
    }
  }

  console.log('\n--- Window mount whitelist check ---');
  const newKeys = [];
  for (const [k, v] of allWindowMounts) {
    const norm = v.file.replace(/\\/g, '/');
    const isPhase6Controlled = norm.includes('src/sidepanel/app.js') || norm.includes('src/sidepanel/modules/');
    if (isPhase6Controlled && !EXPECTED_WINDOW_KEYS.has(k)) {
      newKeys.push({ key: k, file: v.file.split(/[\\/]/).pop(), line: v.line });
    }
  }
  if (newKeys.length > 0) {
    console.log(`NEW window keys (not in whitelist): ${newKeys.length}`);
    for (const k of newKeys.slice(0, 20)) console.log(`  ${k.key} (${k.file}:${k.line})`);
    if (newKeys.length > 20) console.log(`  ... and ${newKeys.length - 20} more`);
    warnings.push(`${newKeys.length} new window keys`);
  } else {
    console.log('No new window keys outside whitelist.');
  }

  console.log('\n--- Chrome.* leak check (Phase 5 modules) ---');
  const phase5Modules = ['media-engine.js','subtitle-render.js','card-management.js','subtitle-navigate.js','search-outline.js','cc-overlay.js','tooltip-bookmark.js','speaker-filter.js','theme-fullscreen.js','app-state.js'];
  let chromeLeaks = 0;
  for (const mod of phase5Modules) {
    const p = parseSafe(join(MODULES_DIR, mod));
    if (!p || !p.ast) continue;
    const leaks = collectChromeCalls(p.ast, p.filePath);
    if (leaks.length > 0) {
      chromeLeaks += leaks.length;
      console.log(`  ${mod}: ${leaks.length} chrome.* calls (first: line ${leaks[0].line})`);
    }
  }
  if (chromeLeaks > 0) {
    warnings.push(`${chromeLeaks} chrome.* calls in Phase 5 modules`);
    console.log(`Total chrome.* leaks in Phase 5: ${chromeLeaks}`);
  } else {
    console.log('No chrome.* leaks in Phase 5 modules.');
  }

  if (existsSync(FUNCTION_MAP)) {
    console.log('\n--- Function coverage check ---');
    const map = JSON.parse(readFileSync(FUNCTION_MAP, 'utf8'));
    const mapNames = new Set(map.functions.filter((f) => f.windowMountKind !== 'windowRef').map((f) => f.name));
    const missingFromD = [];
    for (const name of mapNames) {
      if (!D.has(name)) missingFromD.push(name);
    }
    if (missingFromD.length > 0) {
      console.log(`Functions in map but not defined: ${missingFromD.length}`);
      for (const n of missingFromD.slice(0, 20)) console.log(`  ${n}`);
      errors.push(`${missingFromD.length} functions in map but not defined`);
    } else {
      console.log(`All ${mapNames.size} mapped functions are defined.`);
    }
  }

  console.log('\n=== Summary ===');
  console.log(`Errors: ${errors.length}`);
  console.log(`Warnings: ${warnings.length}`);
  if (errors.length > 0) {
    console.log('ERRORS:');
    for (const e of errors) console.log(`  - ${e}`);
    process.exit(1);
  } else {
    console.log('VERIFICATION PASSED.');
    process.exit(0);
  }
}

main();