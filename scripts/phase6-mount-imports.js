import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const APP_JS = join(root, 'src', 'app.js');

let source = readFileSync(APP_JS, 'utf8');

const stateDecl = `var state = {
    videoTitle: '',
    videoId: '',
    ytTabId: null,
};`.replace(/\n/g, '\r\n');

const stateIdx = source.indexOf(stateDecl);
if (stateIdx === -1) {
  console.error('state declaration not found!');
  process.exit(1);
}

source = source.slice(0, stateIdx) + source.slice(stateIdx + stateDecl.length).replace(/^\n+/, '');

const preStateDecl = `var state = {
    videoTitle: '',
    videoId: '',
    ytTabId: null,
};\n`;

const marker = "const OPTIONS_STORAGE_KEY = 'lrc_toolkit_settings';";
const markerIdx = source.indexOf(marker);
if (markerIdx === -1) {
  console.error('Marker not found!');
  process.exit(1);
}

source = source.slice(0, markerIdx) + preStateDecl + source.slice(markerIdx);

const importMounts = `
// === Phase 6: import 挂载 window（供 sidepanel-*.js 裸引用）===
window.LearningDB = LearningDB;
window.NetEaseAPI = NetEaseAPI;
window.QQMusicAPI = QQMusicAPI;
window.KugouAPI = KugouAPI;
window.parseJson3 = parseJson3;
window.detectLanguage = detectLanguage;
window.segmentJapaneseSubtitles = segmentJapaneseSubtitles;
window.segmentJapaneseSubtitlesAsync = segmentJapaneseSubtitlesAsync;
window.segmentEnglishSubtitles = segmentEnglishSubtitles;
window.segmentSubtitlesUnified = segmentSubtitlesUnified;
window.subtitleSegmenter = subtitleSegmenter;
window.OpenListClient = OpenListClient;
`;

const lastImportRegex = /import\s+.*?;\s*\n/g;
let lastImportEnd = 0;
let match;
while ((match = lastImportRegex.exec(source)) !== null) {
  lastImportEnd = match.index + match[0].length;
}

source = source.slice(0, lastImportEnd) + importMounts + source.slice(lastImportEnd);

writeFileSync(APP_JS, source, 'utf8');
console.log(`Updated app.js: ${source.split('\n').length} lines`);
console.log('Added:');
console.log('  - state initialization moved before imports');
console.log('  - 12 import window mounts (LearningDB, NetEaseAPI, QQMusicAPI, KugouAPI, parseJson3, detectLanguage, segmentJapaneseSubtitles, segmentJapaneseSubtitlesAsync, segmentEnglishSubtitles, segmentSubtitlesUnified, subtitleSegmenter, OpenListClient)');