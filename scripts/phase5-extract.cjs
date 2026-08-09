/**
 * Phase 5 Module Extraction Script
 * 
 * Re-parses current app.js with acorn to get accurate function locations,
 * then extracts functions to sidepanel-*.js modules.
 * 
 * Usage: node scripts/phase5-extract.js <module-name>
 * Example: node scripts/phase5-extract.js sidepanel-translate
 */

const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const APP_JS = path.join(__dirname, '..', 'src', 'sidepanel', 'app.js');
const MODULES_DIR = path.join(__dirname, '..', 'src', 'sidepanel', 'modules');
const FUNC_MAP = path.join(__dirname, 'phase6-function-map.json');

// Read function map for name → targetModule mapping
const funcMap = JSON.parse(fs.readFileSync(FUNC_MAP, 'utf8'));

// Build name → module lookup (only A-category functions)
const nameToModule = {};
for (const f of funcMap.functions) {
    if (f.category === 'A' && f.targetModule) {
        nameToModule[f.name] = f.targetModule.replace('.js', '');
    }
}

// Read app.js as buffer to handle encoding
const buf = fs.readFileSync(APP_JS);
const code = buf.toString('latin1');

// Parse with acorn
const ast = acorn.parse(code, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    allowReturnOutsideFunction: true,
    locations: true,
    ranges: true,
});

// Collect all top-level function declarations and window mounts
const functions = [];
for (const node of ast.body) {
    if (node.type === 'FunctionDeclaration') {
        functions.push({
            name: node.id.name,
            startLine: node.loc.start.line,
            endLine: node.loc.end.line,
            startOffset: node.start,
            endOffset: node.end,
            params: node.params.map(p => p.name || '...'),
            isAsync: node.async,
        });
    }
    // Handle window.xxx = function() {} or window.xxx = async function() {}
    if (node.type === 'ExpressionStatement' &&
        node.expression.type === 'AssignmentExpression' &&
        node.expression.left.type === 'MemberExpression' &&
        node.expression.left.object.name === 'window') {
        const right = node.expression.right;
        if (right.type === 'FunctionExpression' || right.type === 'ArrowFunctionExpression') {
            const name = node.expression.left.property.name;
            functions.push({
                name: name,
                startLine: node.loc.start.line,
                endLine: node.loc.end.line,
                startOffset: node.start,
                endOffset: node.end,
                params: right.params.map(p => p.name || '...'),
                isAsync: right.async,
                isWindowMount: true,
            });
        }
    }
}

// Also collect top-level const/let declarations (mediaEngine, localMediaEngine)
const topLevelVars = [];
for (const node of ast.body) {
    if ((node.type === 'VariableDeclaration') &&
        (node.kind === 'const' || node.kind === 'let')) {
        for (const decl of node.declarations) {
            if (decl.id.type === 'Identifier') {
                topLevelVars.push({
                    name: decl.id.name,
                    startLine: node.loc.start.line,
                    endLine: node.loc.end.line,
                    startOffset: node.start,
                    endOffset: node.end,
                    kind: node.kind,
                });
            }
        }
    }
}

// Map functions to modules
const moduleFuncs = {};
for (const f of functions) {
    const mod = nameToModule[f.name];
    if (mod) {
        if (!moduleFuncs[mod]) moduleFuncs[mod] = [];
        moduleFuncs[mod].push(f);
    }
}

// Map top-level vars to modules (mediaEngine, localMediaEngine → sidepanel-media-engine)
const moduleVars = {};
for (const v of topLevelVars) {
    if (v.name === 'mediaEngine' || v.name === 'localMediaEngine') {
        if (!moduleVars['sidepanel-media-engine']) moduleVars['sidepanel-media-engine'] = [];
        moduleVars['sidepanel-media-engine'].push(v);
    }
}

// Get module name from args
const targetModule = process.argv[2];
if (!targetModule) {
    console.log('Usage: node scripts/phase5-extract.js <module-name>');
    console.log('Available modules:');
    for (const m of Object.keys(moduleFuncs).sort()) {
        console.log('  ' + m + ' (' + moduleFuncs[m].length + ' funcs)');
    }
    process.exit(0);
}

const funcs = moduleFuncs[targetModule] || [];
const vars = moduleVars[targetModule] || [];

if (funcs.length === 0 && vars.length === 0) {
    console.error('No functions found for module: ' + targetModule);
    process.exit(1);
}

console.log('=== Extracting module: ' + targetModule + ' ===');
console.log('Functions (' + funcs.length + '):');
for (const f of funcs.sort((a, b) => a.startLine - b.startLine)) {
    console.log('  ' + f.name + ': L' + f.startLine + '-' + f.endLine +
        (f.isAsync ? ' [async]' : '') + (f.isWindowMount ? ' [window]' : ''));
}
if (vars.length > 0) {
    console.log('Top-level vars (' + vars.length + '):');
    for (const v of vars.sort((a, b) => a.startLine - b.startLine)) {
        console.log('  ' + v.kind + ' ' + v.name + ': L' + v.startLine + '-' + v.endLine);
    }
}

// Extract function bodies
console.log('\n=== Function bodies ===');
const allItems = [...funcs, ...vars].sort((a, b) => a.startLine - b.startLine);
for (const item of allItems) {
    const body = code.substring(item.startOffset, item.endOffset);
    console.log('\n--- ' + item.name + ' (L' + item.startLine + '-' + item.endLine + ') ---');
    console.log(body.substring(0, 200) + (body.length > 200 ? '...' : ''));
}

// Output full extraction info as JSON for further processing
const outputPath = path.join(__dirname, 'phase5-extract-' + targetModule + '.json');
const output = {
    module: targetModule,
    functions: funcs.map(f => ({
        name: f.name,
        startLine: f.startLine,
        endLine: f.endLine,
        startOffset: f.startOffset,
        endOffset: f.endOffset,
        isAsync: f.isAsync,
        isWindowMount: f.isWindowMount || false,
        params: f.params,
    })),
    vars: vars.map(v => ({
        name: v.name,
        startLine: v.startLine,
        endLine: v.endLine,
        startOffset: v.startOffset,
        endOffset: v.endOffset,
        kind: v.kind,
    })),
};
fs.writeFileSync(outputPath, JSON.stringify(output, null, 2));
console.log('\nExtraction info written to: ' + outputPath);