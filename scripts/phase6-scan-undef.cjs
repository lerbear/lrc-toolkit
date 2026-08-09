// phase6-scan-undef.cjs - Scan modules for undefined variable references
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const MODULES_DIR = path.join(__dirname, '..', 'src', 'sidepanel', 'modules');

const GLOBALS = new Set([
    'undefined','null','true','false','NaN','Infinity',
    'console','document','window','globalThis','self',
    'chrome','browser','navigator','location','history',
    'setTimeout','clearTimeout','setInterval','clearInterval',
    'requestAnimationFrame','cancelAnimationFrame','queueMicrotask',
    'Promise','Array','Object','String','Number','Boolean','BigInt',
    'Math','Date','JSON','RegExp','Error','TypeError','RangeError','SyntaxError','ReferenceError',
    'Map','Set','WeakMap','WeakSet','Symbol','Proxy','Reflect',
    'parseInt','parseFloat','isNaN','isFinite','encodeURI','decodeURI',
    'encodeURIComponent','decodeURIComponent','escape','unescape',
    'Blob','File','FileReader','FormData','URL','URLSearchParams',
    'XMLHttpRequest','fetch','Headers','Request','Response',
    'indexedDB','IDBKeyRange','IDBTransaction','IDBDatabase','IDBObjectStore','IDBRequest',
    'localStorage','sessionStorage','Storage',
    'CustomEvent','Event','EventTarget','MessageEvent','ProgressEvent',
    'MutationObserver','IntersectionObserver','ResizeObserver','PerformanceObserver',
    'Element','Node','NodeList','HTMLCollection','DocumentFragment',
    'Text','Comment','Document','Attr','ShadowRoot',
    'structuredClone','crypto','atob','btoa',
    'arguments','this','super','new','typeof','instanceof','in','of',
    'void','delete','yield','await','let','const','var','function','class',
    'if','else','for','while','do','switch','case','default','break','continue',
    'return','throw','try','catch','finally','with','debugger',
    'import','export','from','as','static','get','set','extends',
    'async','module','declare','type','interface','enum',
    'AbortController','AbortSignal','ReadableStream','WritableStream',
    'DOMParser','XMLSerializer',
    'performance','caches','Cache',
    'Notification',
    'WebSocket',
    'Intl','Iterator','Generator',
    'DataView','Int8Array','Uint8Array','Uint8ClampedArray','Int16Array','Uint16Array',
    'Int32Array','Uint32Array','Float32Array','Float64Array','BigInt64Array','BigUint64Array',
    'ArrayBuffer','SharedArrayBuffer','Atomics',
    'TextEncoder','TextDecoder',
    'HTMLVideoElement','HTMLAudioElement','HTMLInputElement',
    'WheelEvent','MouseEvent','KeyboardEvent','TouchEvent','PointerEvent',
    'Image','Option','alert','confirm','prompt',
    'scroll','scrollTo','scrollBy','scrollIntoView','getComputedStyle',
    'matchMedia','postMessage',
    'createObjectURL','revokeObjectURL',
    'screen','visualViewport',
    'Range','Selection','TreeWalker','NodeIterator','NodeFilter',
    'OffscreenCanvas','ImageData',
    'finalizationRegistry','WeakRef',
]);

function getAllNodes(ast) {
    const nodes = [];
    const stack = [ast];
    while (stack.length > 0) {
        const node = stack.pop();
        if (!node || typeof node !== 'object') continue;
        if (Array.isArray(node)) { for (const n of node) stack.push(n); continue; }
        nodes.push(node);
        for (const key of Object.keys(node)) {
            if (key === 'type' || key === 'start' || key === 'end' || key === 'parent') continue;
            const child = node[key];
            if (Array.isArray(child)) { for (const c of child) stack.push(c); }
            else if (child && typeof child === 'object') stack.push(child);
        }
    }
    return nodes;
}

function extractImports(ast) {
    const imports = new Set();
    for (const node of ast.body) {
        if (node.type === 'ImportDeclaration') {
            for (const spec of node.specifiers) {
                imports.add(spec.local.name);
            }
        }
    }
    return imports;
}

function extractDefinedNames(ast) {
    const defined = new Set();
    const nodes = getAllNodes(ast);
    for (const node of nodes) {
        if (node.type === 'FunctionDeclaration' && node.id) defined.add(node.id.name);
        if (node.type === 'ClassDeclaration' && node.id) defined.add(node.id.name);
        if (node.type === 'VariableDeclarator' && node.id) {
            if (node.id.type === 'Identifier') defined.add(node.id.name);
            if (node.id.type === 'ObjectPattern') {
                for (const prop of node.id.properties) {
                    if (prop.type === 'Property' && prop.value && prop.value.type === 'Identifier') defined.add(prop.value.name);
                    if (prop.type === 'Property' && prop.key && prop.key.type === 'Identifier' && prop.shorthand) defined.add(prop.key.name);
                }
            }
            if (node.id.type === 'ArrayPattern') {
                for (const el of node.id.elements) {
                    if (el && el.type === 'Identifier') defined.add(el.name);
                }
            }
        }
        if ((node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') && node.params) {
            for (const p of node.params) {
                if (p.type === 'Identifier') defined.add(p.name);
                if (p.type === 'AssignmentPattern' && p.left && p.left.type === 'Identifier') defined.add(p.left.name);
                if (p.type === 'RestElement' && p.argument && p.argument.type === 'Identifier') defined.add(p.argument.name);
                if (p.type === 'ObjectPattern') {
                    for (const prop of p.properties) {
                        if (prop.type === 'Property' && prop.value && prop.value.type === 'Identifier') defined.add(prop.value.name);
                    }
                }
            }
        }
        if (node.type === 'CatchClause' && node.param && node.param.type === 'Identifier') {
            defined.add(node.param.name);
        }
        if (node.type === 'LabeledStatement' && node.label) defined.add(node.label.name);
    }
    return defined;
}

function extractReferences(ast) {
    const refs = new Map();
    const nodes = getAllNodes(ast);
    for (const node of nodes) {
        if (node.type !== 'Identifier') continue;
        const name = node.name;

        let isDefinition = false;
        let isPropertyKey = false;
        let isMemberProp = false;

        if (node.parent) {
            const p = node.parent;
            if (p.type === 'VariableDeclarator' && p.id === node) isDefinition = true;
            if (p.type === 'FunctionDeclaration' && p.id === node) isDefinition = true;
            if (p.type === 'ClassDeclaration' && p.id === node) isDefinition = true;
            if (p.type === 'ImportSpecifier' && p.local === node) isDefinition = true;
            if (p.type === 'ImportDefaultSpecifier' && p.local === node) isDefinition = true;
            if (p.type === 'ImportNamespaceSpecifier' && p.local === node) isDefinition = true;
            if (p.type === 'Property' && p.key === node && !p.computed) isPropertyKey = true;
            if (p.type === 'MemberExpression' && p.property === node && !p.computed) isMemberProp = true;
            if (p.type === 'MethodDefinition' && p.key === node && !p.computed) isPropertyKey = true;
            if (p.type === 'LabeledStatement' && p.label === node) isDefinition = true;
            if (p.type === 'BreakStatement' && p.label === node) isDefinition = true;
            if (p.type === 'ContinueStatement' && p.label === node) isDefinition = true;
            if (p.type === 'ExportSpecifier' && p.local === node) isDefinition = true;
        }

        if (isDefinition || isPropertyKey || isMemberProp) continue;

        const count = refs.get(name) || 0;
        refs.set(name, count + 1);
    }
    return refs;
}

function setParents(ast) {
    const stack = [ast];
    while (stack.length > 0) {
        const node = stack.pop();
        if (!node || typeof node !== 'object') continue;
        if (Array.isArray(node)) { for (const n of node) stack.push(n); continue; }
        for (const key of Object.keys(node)) {
            if (key === 'type' || key === 'start' || key === 'end' || key === 'parent') continue;
            const child = node[key];
            if (Array.isArray(child)) { for (const c of child) { if (c && typeof c === 'object') c.parent = node; stack.push(c); } }
            else if (child && typeof child === 'object') { child.parent = node; stack.push(child); }
        }
    }
}

function scanFile(filePath) {
    const code = fs.readFileSync(filePath, 'latin1');
    const ast = acorn.parse(code, { ecmaVersion: 2022, sourceType: 'module', allowReturnOutsideFunction: true, allowImportExportEverywhere: true, allowAwaitOutsideFunction: true });
    setParents(ast);

    const imports = extractImports(ast);
    const locals = extractDefinedNames(ast);
    const defined = new Set([...imports, ...locals, ...GLOBALS]);

    const refs = extractReferences(ast);
    const undefined = [];
    for (const [name, count] of refs) {
        if (!defined.has(name)) undefined.push({ name, count });
    }
    return { imports, locals, undefined };
}

const moduleFiles = fs.readdirSync(MODULES_DIR).filter(f => f.endsWith('.js'));
console.log('=== Phase 6 Undefined Variable Scan ===\n');

let totalErrors = 0;
for (const file of moduleFiles) {
    const filePath = path.join(MODULES_DIR, file);
    try {
        const result = scanFile(filePath);
        if (result.undefined.length > 0) {
            console.log(`--- ${file} ---`);
            for (const { name, count } of result.undefined) console.log(`  UNDEFINED: ${name} (used ${count}x)`);
            totalErrors += result.undefined.length;
            console.log();
        } else {
            console.log(`OK: ${file}`);
        }
    } catch (e) {
        console.log(`PARSE ERROR in ${file}: ${e.message}`);
    }
}

console.log(`\n=== Summary ===`);
console.log(`Total undefined references: ${totalErrors}`);
