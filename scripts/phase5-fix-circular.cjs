/**
 * Fix circular dependency by moving shared variables to sidepanel-shared.js
 * and updating all imports.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const APP_JS = path.join(ROOT, 'src', 'sidepanel', 'app.js');
const MODULES_DIR = path.join(ROOT, 'src', 'sidepanel', 'modules');

// Variables moved to sidepanel-shared.js
const sharedVars = [
    'OPTIONS_STORAGE_KEY', 'state', 'LANG_FLAGS', 'MEDIA_EXTENSIONS',
    'SUBTITLE_EXTENSIONS', 'FILE_STORE_DB', 'FILE_STORE_OBJ',
    'SKIP_POS_JA', 'SKIP_WORDS_JA', 'subtitlesContainer', 'setSubtitlesContainer'
];

// Read app.js
let appBuf = fs.readFileSync(APP_JS);
let appCode = appBuf.toString('latin1');

// Step 1: Remove variable definitions from app.js
// These are export const/export let declarations that are now in sidepanel-shared.js
const varsToRemove = [
    'SKIP_POS_JA', 'SKIP_WORDS_JA', 'OPTIONS_STORAGE_KEY', 'state',
    'LANG_FLAGS', 'MEDIA_EXTENSIONS', 'SUBTITLE_EXTENSIONS',
    'FILE_STORE_DB', 'FILE_STORE_OBJ', 'subtitlesContainer'
];

for (const v of varsToRemove) {
    // Match: export const/let VARNAME = ... ;
    // Need to handle multi-line declarations (like SKIP_WORDS_JA which is a multi-line Set)
    const pattern = new RegExp('export\\s+(const|let)\\s+' + v + '\\s*=[\\s\\S]*?;\\s*\\n', 'g');
    const match = appCode.match(pattern);
    if (match) {
        appCode = appCode.replace(pattern, '');
        console.log('Removed definition of ' + v + ' from app.js (' + match[0].split('\n').length + ' lines)');
    } else {
        console.log('WARNING: Could not find definition of ' + v + ' in app.js');
    }
}

// Step 2: Add import from sidepanel-shared.js in app.js
// Find the last import line
const importLines = appCode.match(/^import\s.*$/gm);
if (importLines) {
    const lastImport = importLines[importLines.length - 1];
    const sharedImport = "import { OPTIONS_STORAGE_KEY, state, LANG_FLAGS, MEDIA_EXTENSIONS, SUBTITLE_EXTENSIONS, FILE_STORE_DB, FILE_STORE_OBJ, SKIP_POS_JA, SKIP_WORDS_JA, subtitlesContainer, setSubtitlesContainer } from './modules/sidepanel-shared.js';";
    appCode = appCode.replace(lastImport, lastImport + '\n' + sharedImport);
    console.log('Added import from sidepanel-shared.js in app.js');
}

// Step 3: Replace subtitlesContainer assignment with setSubtitlesContainer
appCode = appCode.replace(
    /subtitlesContainer\s*=\s*document\.getElementById\(['"]subtitles-container['"]\)/,
    'setSubtitlesContainer(document.getElementById(\'subtitles-container\'))'
);
console.log('Updated subtitlesContainer assignment');

// Write app.js
fs.writeFileSync(APP_JS, appCode, 'latin1');

// Step 4: Update module imports
// For each module, replace import of shared vars from '../app.js' with import from './sidepanel-shared.js'
const modules = ['sidepanel-media-engine', 'sidepanel-subtitle-fetch', 'sidepanel-cc-inject',
    'sidepanel-tab-migration', 'sidepanel-translate', 'sidepanel-chrome-bridge'];

for (const mod of modules) {
    const modPath = path.join(MODULES_DIR, mod + '.js');
    let modCode = fs.readFileSync(modPath).toString('latin1');
    
    // Find import from '../app.js'
    const appImportPattern = /import\s*\{([^}]*)\}\s*from\s*'\.\.\/app\.js'/g;
    const appImportMatch = modCode.match(appImportPattern);
    
    if (appImportMatch) {
        for (const fullMatch of appImportMatch) {
            // Extract imported names
            const namesMatch = fullMatch.match(/\{([^}]*)\}/);
            const allNames = namesMatch[1].split(',').map(s => s.trim()).filter(s => s);
            
            // Split into shared vars (go to sidepanel-shared.js) and util funcs (stay from app.js)
            const sharedNames = allNames.filter(n => sharedVars.includes(n));
            const utilNames = allNames.filter(n => !sharedVars.includes(n));
            
            // Replace the import
            let replacement = '';
            if (utilNames.length > 0) {
                replacement += `import { ${utilNames.join(', ')} } from '../app.js';`;
            }
            if (sharedNames.length > 0) {
                if (replacement) replacement += '\n';
                replacement += `import { ${sharedNames.join(', ')} } from './sidepanel-shared.js';`;
            }
            
            modCode = modCode.replace(fullMatch, replacement);
            console.log('Updated ' + mod + ': shared=' + sharedNames.join(',') + ', util=' + utilNames.join(','));
        }
        
        fs.writeFileSync(modPath, modCode, 'latin1');
    }
}

console.log('\nDone! Run build to verify.');