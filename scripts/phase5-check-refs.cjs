/**
 * Comprehensive check for undefined references in all modules.
 * Checks every identifier used in a module against its imports and local definitions.
 */
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const MODULES_DIR = path.join(__dirname, '..', 'src', 'sidepanel', 'modules');
const modules = ['sidepanel-shared', 'sidepanel-media-engine', 'sidepanel-subtitle-fetch',
    'sidepanel-cc-inject', 'sidepanel-tab-migration', 'sidepanel-translate', 'sidepanel-chrome-bridge'];

// Collect all exported names from all modules + app.js
const allExports = new Set();
const moduleExports = {};

// Also0 app.js exports
const appCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'sidepanel', 'app.js')).toString('latin1');
const appAst = acorn.parse(appCode, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true });
for (const node of appAst.body) {
    if (node.type === 'ExportNamedDeclaration') {
        if (node.declaration) {
            if (node.declaration.type === 'FunctionDeclaration') {
                allExports.add(node.declaration.id.name);
                moduleExports['app.js'] = (moduleExports['app.js'] || new Set()).add(node.declaration.id.name);
            }
            if (node.declaration.type === 'VariableDeclaration') {
                for (const d of node.declaration.declarations) {
                    if (d.id.type === 'Identifier') {
                        allExports.add(d.id.name);
                        moduleExports['app.js'] = (moduleExports['app.js'] || new Set()).add(d.id.name);
                    }
                }
            }
        }
    }
}

for (const mod of modules) {
    const p = path.join(MODULES_DIR, mod + '.js');
    const c = fs.readFileSync(p).toString('latin1');
    const ast = acorn.parse(c, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true });
    for (const node of ast.body) {
        if (node.type === 'ExportNamedDeclaration') {
            if (node.declaration) {
                if (node.declaration.type === 'FunctionDeclaration') {
                    allExports.add(node.declaration.id.name);
                    moduleExports[mod] = (moduleExports[mod] || new Set()).add(node.declaration.id.name);
                }
                if (node.declaration.type === 'VariableDeclaration') {
                    for (const d of node.declaration.declarations) {
                        if (d.id.type === 'Identifier') {
                            allExports.add(d.id.name);
                            moduleExports[mod] = (moduleExports[mod] || new Set()).add(d.id.name);
                        }
                    }
                }
            }
        }
    }
}

// JS builtins
const jsBuiltins = new Set(['console','chrome','document','window','URL','Math','Date','JSON','Object','Array','Number','String','Boolean','Error','Promise','Set','Map','WeakMap','WeakSet','RegExp','parseInt','parseFloat','isNaN','isFinite','setTimeout','setInterval','clearTimeout','clearInterval','requestAnimationFrame','cancelAnimationFrame','Intl','fetch','alert','confirm','prompt','localStorage','sessionStorage','indexedDB','crypto','navigator','location','structuredClone','TextDecoder','TextEncoder','DOMParser','XMLSerializer','Event','CustomEvent','MouseEvent','KeyboardEvent','IntersectionObserver','MutationObserver','ResizeObserver','HTMLAudioElement','HTMLVideoElement','Element','Node','HTMLElement','File','FileReader','Blob','FormData','Response','Headers','Request','queueMicrotask','WeakRef','FinalizationRegistry','AggregateError']);

// Phase 5 module exports (known imports)
const phase5Exports = new Set([
    'parseJson3','detectLanguage','segmentJapaneseSubtitles','segmentJapaneseSubtitlesAsync','segmentEnglishSubtitles','segmentSubtitlesUnified',
    'createSubtitleCard','formatTime','downloadFile','POS_COLORS','JLPT_COLORS',
    'DictManager','subtitleSegmenter','OpenListClient',
    'LearningDB','NetEaseAPI','QQMusicAPI','Kug$ouAPI',
    'Wordbook','initSelectionToolbar',
    'BATCH_SIZE','MAX_CARDS','COLOR_PALETTE','SCROLL_LOCK_TIME','SCROLL_THROTTLE','TIMING','RERENDER_COOLDOWN','filterState','posColors',
    'renderMarkdown','insertMarkdownSyntax','simpleMarkdown','escapeRegExp','debounce',
    'initTheme','toggleFullscreen','toggleTheme',
    '_renderSubtitleCards','toggleEditMode',
    '<initCards','initGlobalScrollListeners','initSubtitles','setRepeatInterval','toggleRepeatMode','updateCardDOM',
    'clearAllHighlights','scrollToCard','setRepeatFromToolbar','switchTab','toggleDrawer','updateSubtitleHighlight',
    'generateOutline','isInFilteredChapter','mapFilteredToGlobalTime','mapGlobalToFilteredProgress','toggleChapterFilter','toggleChapterFilterMode','updateChapterStatus',
    'hideTooltip','highlightSameWords','showTooltip','toggleTooltipBookmark',
    'initSpeakerFilter',
    'AppState','AppConstants','_log','_warn',
]);

// For each module, find all referenced identifiers and check if they're imported or defined
for (const mod of modules) {
    const p = path.join(MODULES_DIR, mod + '.js');
    const c = fs.readFileSync(p).toString('latin1');
    const ast = acorn.parse(c, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true, locations: true });
    
    // Collect imports
    const imported = new Set();
    for (const node of ast.body) {
        if (node.type === 'ImportDeclaration') {
            for (const spec of node.specifiers) {
                imported.add&spec.local.name);
            }
        }
    }
    
    // Collect local definitions (functions, variables, params)
    const localDefs = new Set();
    function collectDefs(node) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'FunctionDeclaration' && node.id) localDefs.add(node.id.name);
        if (node.type === 'VariableDeclaror' && node.id.type === 'Identifier') localDefs.add(node.id.name);
        if (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
            for (const param of node.params) {
                if (param.type === 'Identifier') localDefs.add(param.name);
                if (param.type === 'AssignmentPattern' && param.left.type === 'Identifier') localDefs.add(param.left.name);
            }
        }
        if (node.type === 'CatchClause' && node.param) localDefs.add(node.param.name);
        for (const key of Object.keys(node)) {
            if (['type','start','end','loc','range'].includes(key)) continue;
            const child = node[key];
            if (Array.isArray(child)) for (const c of child) collectDefs(c);
            else collectDefs(child);
        }
    }
    collectDefs(ast);
    
    // Find all referenced identifiers (function calls and variable reads)
    const referenced = new Set();
    function collectRefs(node) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'CallExpression' && node.callee.type === 'Identifier') {
            referenced.add(node.callee.name);
        }
        if (node.type === 'Identifier' && !node.key && !node.property && !node.computed) {
            // Only add if it's not a property access
            referenced.add(node.name);
        }
        if (node.type === 'MemberExpression' && node.object.type === 'Identifier') {
            referenced.add(node.object.name);
        }
        for (const key of Object.keys(node)) {
            if (['type','start','end','loc','range'].includes(key)) continue;
            const child = node[key];
            if (Array.isArray(child)) for (const c of child) collectRefs(c);
            else collectRefs(child);
        }
    }
    collectRefs(ast);
    
    // Find missing
    const missing = [];
    for (const name of referenced) {
        if (!imported.has(name) && !localDefs.has(name) && !jsBuiltins.has(name) && !phase5Exports.has(name) && !allExports.has(name)) {
            missing.push(name);
        }
    }
    
    // Filter to meaningful names (length > 3, not single letters)
    const meaningful = missing.filter(x => x.length > 3 && !x.match(/^[a-z][0-9]*$/));
    if (meaningful.length > 0) {
        console.log('\n' + mod + ': ' + meaningful.length + ' potentially undefined');
        for (const m of [...new Set(meaningful)].sort()) {
            console.log('  ' + m);
        }
    }
}