/**
 * Phase 5 Cross-Module Dependency Analysis
 * 
 * Analyzes which functions each module calls from other modules.
 */

const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const APP_JS = path.join(__dirname, '..', 'src', 'sidepanel', 'app.js');
const FUNC_MAP = path.join(__dirname, 'phase6-function-map.json');

const funcMap = JSON.parse(fs.readFileSync(FUNC_MAP, 'utf8'));

// Build name → module lookup
const nameToModule = {};
const allFuncNames = new Set();
for (const f of funcMap.functions) {
    if (f.targetModule) {
        nameToModule[f.name] = f.targetModule.replace('.js', '');
        allFuncNames.add(f.name);
    }
}

// Also add Phase 5 imported functions (they're not in app.js)
const phase5Imports = new Set([
    'parseJson3', 'detectLanguage', 'segmentJapaneseSubtitles', 'segmentJapaneseSubtitlesAsync',
    'segmentEnglishSubtitles', 'segmentSubtitlesUnified',
    'createSubtitleCard', 'formatTime', 'downloadFile', 'POS_COLORS', 'JLPT_COLORS',
    'DictManager', 'subtitleSegmenter', 'OpenListClient',
    'LearningDB', 'NetEaseAPI', 'QQMusicAPI', 'KugouAPI',
    'Wordbook', 'initSelectionToolbar',
    'BATCH_SIZE', 'MAX_CARDS', 'COLOR_PALETTE', 'SCROLL_LOCK_TIME', 'SCROLL_THROTTLE',
    'TIMING', 'RERENDER_COOLDOWN', 'filterState', 'posColors',
    'renderMarkdown', 'insertMarkdownSyntax', 'simpleMarkdown', 'escapeRegExp', 'debounce',
    'initTheme', 'toggleFullscreen', 'toggleTheme',
    '_renderSubtitleCards', 'toggleEditMode',
    'initCards', 'initGlobalScrollListeners', 'initSubtitles', 'setRepeatInterval', 'toggleRepeatMode', 'updateCardDOM',
    'clearAllHighlights', 'scrollToCard', 'setRepeatFromToolbar', 'switchTab', 'toggleDrawer', 'updateSubtitleHighlight',
    'generateOutline', 'isInFilteredChapter', 'mapFilteredToGlobalTime', 'mapGlobalToFilteredProgress',
    'toggleChapterFilter', 'toggleChapterFilterMode', 'updateChapterStatus',
    'hideTooltip', 'highlightSameWords', 'showTooltip', 'toggleTooltipBookmark',
    'initSpeakerFilter',
    'AppState', 'AppConstants', '_log', '_warn',
]);

const buf = fs.readFileSync(APP_JS);
const code = buf.toString('latin1');

const ast = acorn.parse(code, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    allowReturnOutsideFunction: true,
    locations: true,
    ranges: true,
});

// Collect all top-level functions with their bodies
const functions = {};
for (const node of ast.body) {
    if (node.type === 'FunctionDeclaration') {
        functions[node.id.name] = {
            name: node.id.name,
            start: node.start,
            end: node.end,
            body: code.substring(node.start, node.end),
        };
    }
    if (node.type === 'ExpressionStatement' &&
        node.expression.type === 'AssignmentExpression' &&
        node.expression.left.type === 'MemberExpression' &&
        node.expression.left.object.name === 'window') {
        const right = node.expression.right;
        if (right.type === 'FunctionExpression' || right.type === 'ArrowFunctionExpression') {
            const name = node.expression.left.property.name;
            functions[name] = {
                name: name,
                start: node.start,
                end: node.end,
                body: code.substring(node.start, node.end),
            };
        }
    }
}

// Also collect top-level const objects (mediaEngine, localMediaEngine)
for (const node of ast.body) {
    if (node.type === 'VariableDeclaration' && node.declarations) {
        for (const decl of node.declarations) {
            if (decl.id.type === 'Identifier' && (decl.id.name === 'mediaEngine' || decl.id.name === 'localMediaEngine')) {
                functions[decl.id.name] = {
                    name: decl.id.name,
                    start: node.start,
                    node: node.end,
                    body: code.substring(node.start, node.end),
                };
            }
        }
    }
}

// For each module, find all function calls to functions in OTHER modules
const modules = ['sidepanel-media-engine', 'sidepanel-subtitle-fetch', 'sidepanel-cc-inject',
    'sidepanel-tab-migration', 'sidepanel-translate', 'sidepanel-chrome-bridge'];

const crossDeps = {};

for (const mod of modules) {
    crossDeps[mod] = new Set();
    // Get all functions in this module
    const modFuncs = Object.values(functions).filter(f => nameToModule[f.name] === mod);
    
    for (const func of modFuncs) {
        // Parse the function body to find all Identifier references
        try {
            const funcAst = acorn.parse(func.body, {
                ecmaVersion: 'latest',
                sourceType: 'module',
                allowReturnOutsideFunction: true,
                locations: true,
            });
            
            // Walk the AST to find all Identifier nodes that are called
            const calledNames = new Set();
            function walk(node) {
                if (!node || typeof node !== 'object') return;
                if (node.type === 'CallExpression') {
                    if (node.callee.type === 'Identifier') {
                        calledNames.add(node.callee.name);
                    } else if (node.callee.type === 'MemberExpression' && node.callee.object.type === 'Identifier') {
                        // e.g., mediaEngine.play() - we care about mediaEngine
                        calledNames.add(node.callee.object.name);
                    }
                }
                for (const key of Object.keys(node)) {
                    if (key === 'type' || key === 'start' || key === 'end' || key === 'loc' || key === 'range') continue;
                    const child = node[key];
                    if (Array.isArray(child)) {
                        for (const c of child) walk(c);
                    } else {
                        walk(child);
                    }
                }
            }
            walk(funcAst);
            
            // For each called name, check if it belongs to another module
            for (const name of calledNames) {
                if (allFuncNames.has(name) && nameToModule[name] && nameToModule[name] !== mod) {
                    crossDeps[mod].add(name + ' → ' + nameToModule[name]);
                }
                // Check for mediaEngine/localMediaEngine references
                if ((name === 'mediaEngine' || name === 'localMediaEngine') && mod !== 'sidepanel-media-engine') {
                    crossDeps[mod].add(name + ' → sidepanel-media-engine');
                }
            }
        } catch (e) {
            // Skip parse errors
        }
    }
}

// Print dependency graph
console.log('=== Cross-Module Dependencies ===\n');
for (const mod of modules) {
    console.log(mod + ':');
    if (crossDeps[mod].size === 0) {
        console.log('  (no cross-module deps)');
    } else {
        const deps = [...crossDeps[mod]].sort();
        for (const d of deps) {
            console.log('  → ' + d);
        }
    }
    console.log();
}

// Determine extraction order (topological sort)
const depGraph = {};
for (const mod of modules) {
    depGraph[mod] = new Set();
    for (const dep of crossDeps[mod]) {
        const targetMod = dep.split(' → ')[1];
        depGraph[mod].add(targetMod);
    }
}

console.log('=== Extraction Order (topological sort) ===');
const visited = new Set();
const order = [];
function visit(mod) {
    if (visited.has(mod)) return;
    visited.add(mod);
    for (const dep of depGraph[mod]) {
        visit(dep);
    }
    order.push(mod);
}
for (const mod of modules) visit(mod);
for (let i = 0; i < order.length; i++) {
    console.log('  Step ' + (i + 1) + ': ' + order[i]);
}