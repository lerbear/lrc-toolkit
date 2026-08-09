import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');
const APP_JS = join(ROOT, 'src', 'sidepanel', 'app.js');

const stateVars = [
  'subtitlesData','chaptersData','currentLanguage','cachedCards','allCardElements',
  'renderedEndIndex','scrollSentinel','observer','lastActiveLineIndex','vocabPrototypeMap',
  'cards','allTypes','allLevels','isRubyVisible','isTranslationVisible','showSpeakerTags',
  'isSpeakerMaskMode','isMuteOnSpeakerMask','isMutedByMask','isRepeatMode','repeatStart',
  'repeatEnd','repeatCardIndex','lastVolume','autoScrollEnabled','userScrolling','scrollTimeout',
  'lastScrollTime','userScrollingSidebar','ignoreNextScroll','lastReRenderTime','ignoreSidebarScroll',
  'isChapterFilterMode','filteredChapterIndex','chapterStartTime','chapterEndTime',
  'studylistRenderedCount','studylistFilteredItems','isSearching','studylistObserver',
  'studylistSentinel','currentSearchQuery','currentCardIndex','keyboardControlActive',
  'keyboardIndicatorTimeout','controlsTimer',
];

let content = readFileSync(APP_JS).toString('latin1');
let lines = content.split('\n');

const deleteVars = new Set([...stateVars, 'DEBUG', '_log']);
let deletedDecls = 0;
for (let i = 26; i < 96 && i < lines.length; i++) {
  const line = lines[i];
  const m = line.match(/^\s*(?:let|const)\s+(\w+)\s*=/) || line.match(/^\s*function\s+(\w+)\s*\(/);
  if (m && deleteVars.has(m[1])) {
    lines[i] = null;
    deletedDecls++;
  }
}
lines = lines.filter(l => l !== null);

let insertIdx = 0;
for (let i = 0; i < lines.length; i++) {
  if (lines[i].startsWith('import ')) insertIdx = i + 1;
}
lines.splice(insertIdx, 0, "import { AppState, AppConstants, _log, _warn } from '../shared/state.js';");

content = lines.join('\n');

let totalReplaced = 0;
const detail = [];
for (const v of stateVars) {
  const re = new RegExp(`(?<![\\w.])${v}\\b`, 'g');
  const matches = content.match(re);
  const count = matches ? matches.length : 0;
  if (count > 0) {
    totalReplaced += count;
    content = content.replace(re, `AppState.${v}`);
  }
  if (count > 0) detail.push(`${v}: ${count}`);
}

writeFileSync(APP_JS, Buffer.from(content, 'latin1'));
console.log(`Deleted ${deletedDecls} inline state declarations`);
console.log(`Replaced ${totalReplaced} bare references to AppState.xxx`);
console.log(detail.join(', '));