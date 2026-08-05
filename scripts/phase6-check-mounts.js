import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const s = readFileSync(join(__dirname, '..', 'src', 'app.js'), 'utf8');

const vars = ['_currentEngineType', '_openListClient', 'ccActive', 'ccFontSize', '_sidepanelMusicSource', 'state', 'playBtn', 'seekBar'];
for (const v of vars) {
  const hasDefineProp = s.includes(`window, '${v}'`);
  const hasWindowAssign = s.includes(`window.${v} = ${v}`);
  console.log(`${v}: defineProperty=${hasDefineProp}, window.${v}=${hasWindowAssign}`);
}