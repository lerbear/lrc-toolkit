import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_JS = join(__dirname, '..', 'src', 'app.js');

let source = readFileSync(APP_JS, 'utf8');

const mountCode = `
// === Phase 6: 跨模块变量 window 挂载（供 sidepanel-*.js 裸引用）===
Object.defineProperty(window, 'isTranslating', { get: () => isTranslating, set: v => { isTranslating = v; }, configurable: true });
Object.defineProperty(window, 'translationSettings', { get: () => translationSettings, set: v => { translationSettings = v; }, configurable: true });
Object.defineProperty(window, 'activeCardEl', { get: () => activeCardEl, set: v => { activeCardEl = v; }, configurable: true });
Object.defineProperty(window, 'subtitlesContainer', { get: () => subtitlesContainer, set: v => { subtitlesContainer = v; }, configurable: true });
window.OPTIONS_STORAGE_KEY = OPTIONS_STORAGE_KEY;
Object.defineProperty(window, 'dictManager', { get: () => dictManager, set: v => { dictManager = v; }, configurable: true });
`;

const marker = "const OPTIONS_STORAGE_KEY = 'lrc_toolkit_settings';";
const idx = source.indexOf(marker);
if (idx === -1) {
  console.error('Marker not found!');
  process.exit(1);
}

const insertPos = idx + marker.length;
source = source.slice(0, insertPos) + mountCode + source.slice(insertPos);

writeFileSync(APP_JS, source, 'utf8');
console.log('Added window mounting code after OPTIONS_STORAGE_KEY declaration');
console.log(`Updated app.js: ${source.split('\n').length} lines`);