/**
 * Phase 5 Comprehensive Extraction Script
 * 
 * Extracts all A-category functions from app.js into 6 sidepanel-*.js modules.
 * Handles cross-module imports, shared variables, and util function exports.
 * 
 * Usage: node scripts/phase5-extract-all.cjs
 */

const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const ROOT = path.join(__dirname, '..');
const APP_JS = path.join(ROOT, 'src', 'sidepanel', 'app.js');
const MODULES_DIR = path.join(ROOT, 'src', 'sidepanel', 'modules');
const FUNC_MAP = path.join(__dirname, 'phase6-function-map.json');

// Read function map
const funcMap = JSON.parse(fs.readFileSync(FUNC_MAP, 'utf8'));

// Build name → module mapping (without .js extension)
const nameToModule = {};
for (const f of funcMap.functions) {
    if (f.category === 'A' && f.targetModule) {
        nameToModule[f.name] = f.targetModule.replace('.js', '');
    }
}

// Read app.js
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

// Collect all top-level nodes with their positions
const topLevelNodes = [];
for (const node of ast.body) {
    if (node.type === 'FunctionDeclaration') {
        topLevelNodes.push({
            type: 'function',
            name: node.id.name,
            start: node.start,
            end: node.end,
            startLine: node.loc.start.line,
            endLine: node.loc.end.line,
            node: node,
        });
    } else if (node.type === 'ExpressionStatement' &&
        node.expression.type === 'AssignmentExpression' &&
        node.expression.left.type === 'MemberExpression' &&
        node.expression.left.object.name === 'window') {
        const right = node.expression.right;
        if (right.type === 'FunctionExpression' || right.type === 'ArrowFunctionExpression') {
            topLevelNodes.push({
                type: 'windowFunction',
                name: node.expression.left.property.name,
                start: node.start,
                end: node.end,
                startLine: node.loc.start.line,
                endLine: node.loc.end.line,
                node: node,
            });
        } else {
            // window.xxx = value (non-function)
            topLevelNodes.push({
                type: 'windowAssign',
                name: node.expression.left.property.name,
                start: node.start,
                end: node.end,
                startLine: node.loc.start.line,
                endLine: node.loc.end.line,
                node: node,
            });
        }
    } else if (node.type === 'VariableDeclaration') {
        for (const decl of node.declarations) {
            if (decl.id.type === 'Identifier') {
                topLevelNodes.push({
                    type: 'variable',
                    name: decl.id.name,
                    kind: node.kind,
                    start: node.start,
                    end: node.end,
                    startLine: node.loc.start.line,
                    endLine: node.loc.end.line,
                    node: node,
                    isObject: decl.init && (decl.init.type === 'ObjectExpression' || decl.init.type === 'CallExpression'),
                });
            }
        }
    } else if (node.type === 'ImportDeclaration') {
        topLevelNodes.push({
            type: 'import',
            start: node.start,
            end: node.end,
            startLine: node.loc.start.line,
            endLine: node.loc.end.line,
            node: node,
        });
    } else if (node.type === 'ExpressionStatement') {
        // Other top-level expressions (event listeners, etc.)
        topLevelNodes.push({
            type: 'expression',
            start: node.start,
            end: node.end,
            startLine: node.loc.start.line,
            endLine: node.loc.end.line,
            node: node,
        });
    } else if (node.type === 'IfStatement' || node.type === 'TryStatement') {
        topLevelNodes.push({
            type: 'other',
            start: node.start,
            end: node.end,
            startLine: node.loc.start.line,
            endLine: node.loc.end.line,
            node: node,
        });
    }
}

// Define module-specific variables that should move with the module
const moduleVars = {
    'sidepanel-media-engine': ['mediaEngine', 'localMediaEngine'],
    'sidepanel-translate': ['isTranslating', 'translationSettings'],
    'sidepanel-cc-inject': ['ccActive'],
    'sidepanel-chrome-bridge': ['dictManager', '_openListClient'],
};

// Define init function renames
const initRenames = {
    'sidepanel-translate': { '_initTranslation': 'initTranslate' },
    'sidepanel-media-engine': { 'setupTimePolling': 'initMediaEngine' },
    'sidepanel-chrome-bridge': { 
        'setupPopupManagement': 'setupPopupManagement',  // keep as-is, called explicitly
    },
};

// Functions that become init*() functions
const initFunctions = {
    'sidepanel-translate': ['_initTranslation'],
    'sidepanel-media-engine': ['setupTimePolling'],
};

// Get all function names per module
const moduleFunctions = {};
for (const node of topLevelNodes) {
    if ((node.type === 'function' || node.type === 'windowFunction') && nameToModule[node.name]) {
        const mod = nameToModule[node.name];
        if (!moduleFunctions[mod]) moduleFunctions[mod] = [];
        moduleFunctions[mod].push(node);
    }
}

// Get all variable nodes per module
const moduleVarNodes = {};
for (const [mod, varNames] of Object.entries(moduleVars)) {
    moduleVarNodes[mod] = topLevelNodes.filter(n => 
        n.type === 'variable' && varNames.includes(n.name)
    );
}

// All extracted function names
const allExtractedNames = new Set();
for (const nodes of Object.values(moduleFunctions)) {
    for (const n of nodes) allExtractedNames.add(n.name);
}

// All extracted variable names
const allExtractedVarNames = new Set();
for (const names of Object.values(moduleVars)) {
    for (const n of names) allExtractedVarNames.add(n);
}

// Print summary
console.log('=== Extraction Summary ===');
const moduleOrder = ['sidepanel-media-engine', 'sidepanel-subtitle-fetch', 'sidepanel-cc-inject',
    'sidepanel-tab-migration', 'sidepanel-translate', 'sidepanel-chrome-bridge'];

for (const mod of moduleOrder) {
    const funcs = moduleFunctions[mod] || [];
    const vars = moduleVarNodes[mod] || [];
    console.log('\n' + mod + ': ' + funcs.length + ' funcs, ' + vars.length + ' vars');
    for (const v of vars) {
        console.log('  [var] ' + v.kind + ' ' + v.name + ' (L' + v.startLine + ')');
    }
    for (const f of funcs.sort((a, b) => a.startLine - b.startLine)) {
        console.log('  [func] ' + f.name + ' (L' + f.startLine + '-' + f.endLine + ')');
    }
}

// Create modules directory if it doesn't exist
if (!fs.existsSync(MODULES_DIR)) {
    fs.mkdirSync(MODULES_DIR, { recursive: true });
}

// Common imports for all modules
const commonImports = `import { AppState, AppConstants, _log, _warn } from '../../shared/state.js';`;

// Specific imports per module (beyond common)
const moduleSpecificImports = {
    'sidepanel-media-engine': [
        "import { updateSubtitleHighlight } from '../../player/modules/subtitle-navigate.js';",
        "import { updateChapterStatus, mapGlobalToFilteredProgress } from '../../player/modules/search-outline.js';",
    ],
    'sidepanel-subtitle-fetch': [
        "import { parseJson3, detectLanguage, segmentJapaneseSubtitles, segmentJapaneseSubtitlesAsync, segmentEnglishSubtitles, segmentSubtitlesUnified } from '../../modules/subtitle-processor.js';",
        "import { createSubtitleCard, formatTime, downloadFile, POS_COLORS, JLPT_COLORS } from '../../modules/ui-utils.js';",
        "import { subtitleSegmenter } from '../../modules/subtitle-segmenter.js';",
        "import * as LearningDB from '../../modules/learning-db.js';",
        "import * as NetEaseAPI from '../../modules/netease-api.js';",
        "import * as QQMusicAPI from '../../modules/qqmusic-api.js';",
        "import * as KugouAPI from '../../modules/kugou-api.js';",
        "import { BATCH_SIZE, MAX_CARDS, COLOR_PALETTE, SCROLL_LOCK_TIME, SCROLL_THROTTLE, TIMING, RERENDER_COOLDOWN, filterState, posColors } from '../../shared/constants.js';",
        "import { renderMarkdown, insertMarkdownSyntax, simpleMarkdown, escapeRegExp, debounce } from '../../shared/utils.js';",
        "import { _renderSubtitleCards, toggleEditMode } from '../../player/modules/subtitle-render.js';",
        "import { initCards, initGlobalScrollListeners, initSubtitles, setRepeatInterval, toggleRepeatMode, updateCardDOM } from '../../player/modules/card-management.js';",
        "import { clearAllHighlights, scrollToCard, setRepeatFromToolbar, switchTab, toggleDrawer, updateSubtitleHighlight } from '../../player/modules/subtitle-navigate.js';",
        "import { generateOutline, isInFilteredChapter, mapFilteredToGlobalTime, mapFilteredToFilteredProgress, toggleChapterFilter, toggleChapterFilterMode, updateChapterStatus } from '../../player/modules/search-outline.js';",
        "import { hideTooltip, highlightSameWords, showTooltip, toggleTooltipBookmark } from '../../player/modules/tooltip-bookmark.js';",
        "import { initSpeakerFilter } from '../../player/modules/speaker-filter.js';",
    ],
    'sidepanel-cc-inject': [
        "import { updateSubtitleHighlight } from '../../player/modules/subtitle-navigate.js';",
    ],
    'sidepanel-tab-migration': [
        "import { _renderSubtitleCards } from '../../player/modules/subtitle-render.js';",
        "import * as LearningDB from '../../modules/learning-db.js';",
    ],
    'sidepanel-translate': [
        "import { _renderSubtitleCards } from '../../player/modules/subtitle-render.js';",
    ],
    'sidepanel-chrome-bridge': [
        "import { Wordbook } from '../../shared/wordbook.js';",
        "import { DictManager } from '../../modules/dict-manager.js';",
        "import { OpenListClient } from '../../modules/openlist-client.js';",
        "import * as LearningDB from '../../modules/learning-db.js';",
        "import { renderMarkdown, escapeRegExp, debounce } from '../../shared/utils.js';",
        "import { showTooltip, hideTooltip, toggleTooltipBookmark } from '../../player/modules/tooltip-bookmark.js';",
        "import { formatTime } from '../../modules/ui-utils.js';",
    ],
};

// Cross-module imports (sidepanel module → sidepanel module)
const crossModuleImports = {
    'sidepanel-media-engine': {
        'sidepanel-cc-inject': ['updateCCOverlayContent'],
    },
    'sidepanel-subtitle-fetch': {
        'sidepanel-media-engine': ['mediaEngine', 'executeInMainWorld', 'sendToTab', 'switchToYouTubeEngine'],
        'sidepanel-cc-inject': ['activateCC', 'bindGlobalCCSettings'],
        'sidepanel-tab-migration': ['findCompanionVideoTab'],
        'sidepanel-chrome-bridge': ['setStatus'],
        'sidepanel-translate': ['translateAllSubtitles', 'translationSettings'],
    },
    'sidepanel-cc-inject': {
        'sidepanel-media-engine': ['mediaEngine', 'executeInMainWorld'],
    },
    'sidepanel-tab-migration': {
        'sidepanel-media-engine': ['mediaEngine'],
        'sidepanel-subtitle-fetch': ['_initAfterDataLoaded'],
        'sidepanel-cc-inject': ['activateCC'],
    },
    'sidepanel-translate': {
        'sidepanel-media-engine': ['mediaEngine'],
        'sidepanel-subtitle-fetch': ['_initAfterDataLoaded'],
    },
    'sidepanel-chrome-bridge': {
        'sidepanel-subtitle-fetch': ['getFileExt', 'isMediaFile', 'isSubtitleFile', 'isVideoFile', 'loadSubtitleFromLrcText', 'parseSubtitleText'],
        'sidepanel-cc-inject': ['updateCCSettings'],
    },
};

// Util functions that need to be exported from app.js
const utilExports = ['initChapters', 'initDynamicTags', 'renderFilters', 'showPlayer', '_detectMediaTypeForTooltip', 'renderStudyList'];

// Generate cross-module import lines
function generateCrossImports(moduleName) {
    const deps = crossModuleImports[moduleName] || {};
    const lines = [];
    for (const [depMod, names] of Object.entries(deps)) {
        if (names.length > 0) {
            lines.push(`import { ${names.join(', ')} } from './${depMod}.js';`);
        }
    }
    return lines;
}

// Generate app.js import lines for each module
function generateAppImports() {
    const lines = [];
    for (const mod of moduleOrder) {
        const funcs = moduleFunctions[mod] || [];
        const exportedNames = [];
        for (const f of funcs) {
            if (initFunctions[mod] && initFunctions[mod].includes(f.name)) {
                const newName = (initRenames[mod] && initRenames[mod][f.name]) || f.name;
                exportedNames.push(`${f.name} as ${newName}`);
            } else {
                exportedNames.push(f.name);
            }
        }
        // Add exported variables
        const vars = moduleVars[mod] || [];
        for (const v of vars) {
            // Only import variables that app.js still needs
            // We'll check this later
        }
        if (exportedNames.length > 0) {
            lines.push(`import { ${exportedNames.join(', ')} } from './modules/${mod}.js';`);
        }
    }
    return lines;
}

// Create each module file
for (const mod of moduleOrder) {
    const funcs = moduleFunctions[mod] || [];
    const vars = moduleVarNodes[mod] || [];
    
    if (funcs.length === 0 && vars.length === 0) continue;
    
    const parts = [];
    
    // Header comment
    parts.push(`// ============================================================`);
    parts.push(`// ${mod}.js - Phase 6 extracted module`);
    parts.push(`// ============================================================`);
    parts.push('');
    
    // Common imports
    parts.push(commonImports);
    parts.push('');
    
    // Specific imports
    const specific = moduleSpecificImports[mod] || [];
    if (specific.length > 0) {
        parts.push(specific.join('\n'));
        parts.push('');
    }
    
    // Cross-module imports
    const crossImports = generateCrossImports(mod);
    if (crossImports.length > 0) {
        parts.push(crossImports.join('\n'));
        parts.push('');
    }
    
    // Module-level variables
    for (const v of vars) {
        const varCode = code.substring(v.start, v.end);
        // Add export for shared variables
        if (mod === 'sidepanel-translate' && v.name === 'translationSettings') {
            parts.push(`export ${varCode}`);
        } else if (mod === 'sidepanel-cc-inject' && v.name === 'ccActive') {
            parts.push(`export ${varCode}`);
        } else if (mod === 'sidepanel-chrome-bridge' && (v.name === 'dictManager' || v.name === '_openListClient')) {
            parts.push(`export ${varCode}`);
        } else {
            parts.push(varCode);
        }
    }
    if (vars.length > 0) parts.push('');
    
    // Function definitions with export
    for (const f of funcs.sort((a, b) => a.startLine - b.startLine)) {
        const funcCode = code.substring(f.start, f.end);
        
        // Add export keyword
        let exportCode;
        if (f.type === 'windowFunction') {
            // window.xxx = function() {} → export function xxx() {}
            const innerFunc = f.node.expression.right;
            const params = innerFunc.params.map(p => code.substring(p.start, p.end)).join(', ');
            const bodyText = code.substring(innerFunc.body.start, innerFunc.body.end);
            if (innerFunc.async) {
                exportCode = `export async function ${f.name}(${params}) ${bodyText}`;
            } else {
                exportCode = `export function ${f.name}(${params}) ${bodyText}`;
            }
        } else {
            // Regular function → add export prefix
            exportCode = 'export ' + funcCode;
        }
        
        parts.push(exportCode);
        parts.push('');
    }
    
    // Write module file
    const modulePath = path.join(MODULES_DIR, mod + '.js');
    const moduleContent = parts.join('\n');
    fs.writeFileSync(modulePath, moduleContent, 'latin1');
    console.log(`Created: ${modulePath} (${moduleContent.split('\n').length} lines)`);
}

// Now update app.js:
// 1. Remove extracted function and variable definitions
// 2. Add imports from all 6 modules
// 3. Export util functions

// Collect all ranges to remove (functions + variables)
const rangesToRemove = [];
for (const mod of moduleOrder) {
    const funcs = moduleFunctions[mod] || [];
    const vars = moduleVarNodes[mod] || [];
    for (const f of funcs) {
        rangesToRemove.push({ start: f.start, end: f.end, name: f.name, type: 'func' });
    }
    for (const v of vars) {
        rangesToRemove.push({ start: v.start, end: v.end, name: v.name, type: 'var' });
    }
}

// Sort ranges by start position (descending for removal)
rangesToRemove.sort((a, b) => b.start - a.start);

// Remove ranges from code
let newCode = code;
for (const range of rangesToRemove) {
    newCode = newCode.substring(0, range.start) + newCode.substring(range.end);
}

// Find the import section end (after the last import statement)
let lastImportEnd = 0;
for (const node of ast.body) {
    if (node.type === 'ImportDeclaration') {
        lastImportEnd = node.end;
    }
}

// Generate new import lines
const newImports = [];
for (const mod of moduleOrder) {
    const funcs = moduleFunctions[mod] || [];
    const exportedNames = [];
    for (const f of funcs) {
        if (initFunctions[mod] && initFunctions[mod].includes(f.name)) {
            const newName = (initRenames[mod] && initRenames[mod][f.name]) || f.name;
            exportedNames.push(`${f.name} as ${newName}`);
        } else {
            exportedNames.push(f.name);
        }
    }
    // Add shared variables that app.js needs
    const vars = moduleVars[mod] || [];
    for (const v of vars) {
        if (v.name === 'translationSettings' || v.name === 'ccActive' || v.name === 'dictManager') {
            exportedNames.push(v.name);
        }
    }
    if (exportedNames.length > 0) {
        newImports.push(`import { ${exportedNames.join(', ')} } from './modules/${mod}.js';`);
    }
}

// Insert new imports after existing imports
const importInsertPoint = newCode.indexOf('import', 0);
// Find the end of the last import line in newCode
let insertPos = 0;
const importLines = newCode.split('\n');
for (let i = 0; i < importLines.length; i++) {
    if (importLines[i].trimStart().startsWith('import ')) {
        insertPos = importLines.slice(0, i + 1).join('\n').length + 1; // +1 for the \n
    }
}

// Insert new imports
newCode = newCode.substring(0, insertPos) + 
    newImports.join('\n') + '\n' + 
    newCode.substring(insertPos);

// Export util functions from app.js
// Find util function declarations and add 'export' keyword
for (const funcName of utilExports) {
    // Find "function funcName(" and add export
    const pattern = new RegExp(`\\bfunction\\s+${funcName}\\s*\\(`, 'g');
    newCode = newCode.replace(pattern, `export function ${funcName}(`);
}

// Replace _initTranslation() call with initTranslate()
newCode = newCode.replace(/\b_initTranslation\(\)/g, 'initTranslate()');

// Write updated app.js
fs.writeFileSync(APP_JS, newCode, 'latin1');

// Count lines
const newLines = newCode.split('\n').length;
console.log(`\nUpdated app.js: ${newLines} lines`);
console.log(`Removed ${rangesToRemove.length} items (${rangesToRemove.filter(r => r.type === 'func').length} funcs, ${rangesToRemove.filter(r => r.type === 'var').length} vars)`);

// Verify no duplicate function definitions
const allFuncNames = new Set();
for (const mod of moduleOrder) {
    const funcs = moduleFunctions[mod] || [];
    for (const f of funcs) {
        if (allFuncNames.has(f.name)) {
            console.error(`DUPLICATE: ${f.name} in ${mod}`);
        }
        allFuncNames.add(f.name);
    }
}
console.log(`Total unique functions extracted: ${allFuncNames.size}`);