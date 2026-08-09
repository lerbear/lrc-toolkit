import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');
const APP_JS = join(ROOT, 'src', 'sidepanel', 'app.js');

const sharedFns = [
  'renderStudyListBatch','millisecondsToASS','millisecondsToSRT','millisecondsToLRC',
  'showSubtitleExportMenu','closeSubtitleMenu','showQuickExportMenu','closeQuickExportMenu',
  'showCSVExportMenu','closeCSVExportMenu','exportGenericSubtitles','exportCSV','exportRubyTxt',
];

let content = readFileSync(APP_JS).toString('latin1');
let totalReplaced = 0;
const detail = [];
for (const fn of sharedFns) {
  const re = new RegExp(`(?<![\\w.])${fn}\\s*\\(`, 'g');
  const matches = content.match(re);
  const count = matches ? matches.length : 0;
  if (count > 0) {
    totalReplaced += count;
    content = content.replace(re, `window.${fn}(`);
  }
  detail.push(`${fn}: ${count}`);
}
writeFileSync(APP_JS, Buffer.from(content, 'latin1'));
console.log(`Replaced ${totalReplaced} shared function calls to window.xxx`);
console.log(detail.join('\n'));