/**
 * Fix undefined variable references in extracted modules.
 * 
 * Strategy:
 * - const variables/objects: export from app.js, import in modules
 * - let variables that are read-only in modules: export from app.js, import in modules
 * - let variables that are written in modules: move to module, export, import in app.js
 */

const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const ROOT = path.join(__dirname, '..');
const APP_JS = path.join(ROOT, 'src', 'sidepanel', 'app.js');
const MODULES_DIR = path.join(ROOT, 'src', 'sidepanel', 'modules');

// Read app.js
const appBuf = fs.readFileSync(APP_JS);
const appCode = appBuf.toString('latin1');

// Variables to fix: { name, type, homeModule, appJsLine }
// type: 'const' = export from app.js, 'let' = needs special handling
const variables = [
    { name: 'state', kind: 'const', homeModule: null }, // stays in app.js, export
    { name: 'OPTIONS_STORAGE_KEY', kind: 'const', homeModule: null },
    { name: 'LANG_FLAGS', kind: 'const', homeModule: null },
    { name: 'MEDIA_EXTENSIONS', kind: 'const', homeModule: null },
    { name: 'SUBTITLE_EXTENSIONS', kind: 'const', homeModule: null },
    { name: 'FILE_STORE_DB', kind: 'const', homeModule: null },
    { name: 'FILE_STORE_OBJ', kind: 'const', homeModule: null },
    { name: '_currentEngineType', kind: 'let', homeModule: 'sidepanel-media-engine' },
    { name: '_sidepanelMusicSource', kind: 'let', homeModule: 'sidepanel-subtitle-fetch' },
    { name: 'subtitlesContainer', kind: 'let', homeModule: null }, // stays in app.js (assigned in DOMContentLoaded)
    { name: 'activeCardEl', kind: 'let', homeModule: null }, // stays in app.js
    { name: '_sidepanelOpenListClient', kind: 'let', homeModule: 'sidepanel-chrome-bridge' },
    { name: '_sidepanelOpenListPath', kind: 'let', homeModule: 'sidepanel-chrome-bridge' },
    { name: '_sidepanelOpenListSelectedFile', kind: 'let', homeModule: 'sidepanel-chrome-bridge' },
    { name: '_openListCurrentPath', kind: 'let', homeModule: 'sidepanel-chrome-bridge' },
    { name: '_openListSelectedFiles', kind: 'let', homeModule: 'sidepanel-chrome-bridge' },
];

// Check which modules use each variable and whether they write to it
const modules = ['sidepanel-media-engine', 'sidepanel-subtitle-fetch', 'sidepanel-cc-inject',
    'sidepanel-tab-migration', 'sidepanel-translate', 'sidepanel-chrome-bridge'];

const varUsage = {};
for (const v of variables) {
    varUsage[v.name] = {};
    for (const mod of modules) {
        const p = path.join(MODULES_DIR, mod + '.js');
        const buf = fs.readFileSync(p);
        const c = buf.toString('latin1');
        
        // Check if variable is referenced
        const hasRef = new RegExp('\\b' + v.name + '\\b').test(c);
        if (!hasRef) continue;
        
        // Check if variable is written (assigned)
        const writePattern = new RegExp('\\b' + v.name + '\\s*=[^=]', 'g');
        const writes = (c.match(writePattern) || []).length;
        
        varUsage[v.name][mod] = { reads: true, writes: writes > 0 };
    }
}

console.log('=== Variable Usage Analysis ===');
for (const v of variables) {
    const usage = varUsage[v.name];
    const usedIn = Object.keys(usage);
    if (usedIn.length === 0) continue;
    const writtenIn = usedIn.filter(m => usage[m].writes);
    console.log(v.name + ' (' + v.kind + '):');
    console.log('  used in: ' + usedIn.join(', '));
    if (writtenIn.length > 0) {
        console.log('  written in: ' + writtenIn.join(', '));
    }
}

// Strategy:
// 1. For const variables: add export in app.js, add import in modules
// 2. For let variables that stay in app.js: add export in app.js, add import in modules
//    (modules can read but not write - if they need to write, use a setter)
// 3. For let variables with a homeModule: move to module, add import in app.js and other modules

// Group variables by action
const exportFromApp = []; // variables to export from app.js
const moveToModule = []; // variables to move to a module

for (const v of variables) {
    const usage = varUsage[v.name];
    const usedIn = Object.keys(usage);
    if (usedIn.length === 0) continue;
    
    if (v.homeModule) {
        moveToModule.push(v);
    } else {
        exportFromApp.push(v);
    }
}

console.log('\n=== Action Plan ===');
console.log('Export from app.js:', exportFromApp.map(v => v.name).join(', '));
console.log('Move to module:', moveToModule.map(v => v.name + ' → ' + v.homeModule).join(', '));

// Execute: Add export to app.js for const/let variables that stay
let newAppCode = appCode;
for (const v of exportFromApp) {
    // Add export keyword to the declaration
    const pattern = new RegExp('^(const|let)\\s+' + v.name + '\\b', 'm');
    if (pattern.test(newAppCode)) {
        newAppCode = newAppCode.replace(pattern, (match, kind) => 'export ' + kind + ' ' + v.name);
        console.log('  Exported ' + v.name + ' from app.js');
    } else {
        // Check if already exported
        const exportPattern = new RegExp('^export\\s+(const|let)\\s+' + v.name + '\\b', 'm');
        if (!exportPattern.test(newAppCode)) {
            console.log('  WARNING: Could not find declaration for ' + v.name);
        }
    }
}

// Execute: Move let variables to their home modules
for (const v of moveToModule) {
    // Find the declaration in app.js
    const declPattern = new RegExp('^(let|const)\\s+' + v.name + '\\s*=[^;]*;?', 'm');
    const match = newAppCode.match(declPattern);
    if (match) {
        const declaration = match[0];
        const exportDecl = 'export ' + declaration;
        
        // Remove from app.js
        newAppCode = newAppCode.replace(declPattern, '');
        
        // Add to module
        const modPath = path.join(MODULES_DIR, v.homeModule + '.js');
        const modBuf = fs.readFileSync(modPath);
        let modCode = modBuf.toString('latin1');
        
        // Add declaration after imports
        const lastImportMatch = modCode.match(/^import\s.*$/gm);
        if (lastImportMatch) {
            const lastImport = lastImportMatch[lastImportMatch.length - 1];
            modCode = modCode.replace(lastImport, lastImport + '\n\n' + exportDecl);
        } else {
            modCode = exportDecl + '\n\n' + modCode;
        }
        
        fs.writeFileSync(modPath, modCode, 'latin1');
        console.log('  Moved ' + v.name + ' to ' + v.homeModule + '.js');
        
        // Add import in app.js
        // Find existing import from this module
        const importPattern = new RegExp("import\\s*\\{([^}]*)\\}\\s*from\\s*'./modules/" + v.homeModule + ".js'", 'm');
        if (importPattern.test(newAppCode)) {
            newAppCode = newAppCode.replace(importPattern, (match, names) => {
                return "import { " + names.trim() + ", " + v.name + " } from './modules/" + v.homeModule + ".js'";
            });
        } else {
            console.log('  WARNING: Could not find import for ' + v.homeModule);
        }
    } else {
        console.log('  WARNING: Could not find declaration for ' + v.name + ' in app.js');
    }
}

// Write updated app.js
fs.writeFileSync(APP_JS, newAppCode, 'latin1');

// Now add imports to modules for variables exported from app.js
for (const v of exportFromApp) {
    const usage = varUsage[v.name];
    for (const mod of Object.keys(usage)) {
        const modPath = path.join(MODULES_DIR, mod + '.js');
        const modBuf = fs.readFileSync(modPath);
        let modCode = modBuf.toString('latin1');
        
        // Check if already imported
        const alreadyImported = new RegExp("import\\s*\\{[^}]*\\b" + v.name + "\\b[^}]*\\}\\s*from\\s*'\\.\\.\\/app\\.js'").test(modCode);
        if (alreadyImported) {
            console.log('  ' + mod + ' already imports ' + v.name);
            continue;
        }
        
        // Check if there's already an import from app.js
        const appImportPattern = /import\s*\{([^}]*)\}\s*from\s*'\.\.\/app\.js'/m;
        if (appImportPattern.test(modCode)) {
            modCode = modCode.replace(appImportPattern, (match, names) => {
                return "import { " + names.trim() + ", " + v.name + " } from '../app.js'";
            });
        } else {
            // Add new import line after last import
            const lastImportMatch = modCode.match(/^import\s.*$/gm);
            if (lastImportMatch) {
                const lastImport = lastImportMatch[lastImportMatch.length - 1];
                modCode = modCode.replace(lastImport, lastImport + "\nimport { " + v.name + " } from '../app.js';");
            }
        }
        
        fs.writeFileSync(modPath, modCode, 'latin1');
        console.log('  Added import of ' + v.name + ' in ' + mod);
    }
}

// Add imports to modules for variables moved to other modules
for (const v of moveToModule) {
    const usage = varUsage[v.name];
    for (const mod of Object.keys(usage)) {
        if (mod === v.homeModule) continue; // Skip the home module
        
        const modPath = path.join(MODULES_DIR, mod + '.js');
        const modBuf = fs.readFileSync(modPath);
        let modCode = modBuf.toString('latin1');
        
        // Check if already imported
        const alreadyImported = new RegExp("import\\s*\\{[^}]*\\b" + v.name + "\\b[^}]*\\}\\s*from\\s*'\\.\\/" + v.homeModule + "\\.js'").test(modCode);
        if (alreadyImported) {
            console.log('  ' + mod + ' already imports ' + v.name + ' from ' + v.homeModule);
            continue;
        }
        
        // Check if there's already an import from the home module
        const homeImportPattern = new RegExp("import\\s*\\{([^}]*)\\}\\s*from\\s*'\\.\\/" + v.homeModule + "\\.js'", 'm');
        if (homeImportPattern.test(modCode)) {
            modCode = modCode.replace(homeImportPattern, (match, names) => {
                return "import { " + names.trim() + ", " + v.name + " } from './" + v.homeModule + ".js'";
            });
        } else {
            // Add new import line after last import
            const lastImportMatch = modCode.match(/^import\s.*$/gm);
            if (lastImportMatch) {
                const lastImport = lastImportMatch[lastImportMatch.length - 1];
                modCode = modCode.replace(lastImport, lastImport + "\nimport { " + v.name + " } from './" + v.homeModule + ".js';");
            }
        }
        
        fs.writeFileSync(modPath, modCode, 'latin1');
        console.log('  Added import of ' + v.name + ' in ' + mod + ' from ' + v.homeModule);
    }
}

console.log('\nDone! Run build to verify.');