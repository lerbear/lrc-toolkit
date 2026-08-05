import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const ROOT = join(process.cwd(), 'src', 'modules');
const PHASE5_MODULES = ['subtitle-navigate.js','card-management.js','search-outline.js','subtitle-render.js','cc-overlay.js','tooltip-bookmark.js','speaker-filter.js','theme-fullscreen.js'];
const NOT_IMPORTED_BY_SIDEPANEL = ['media-engine.js','app-state.js'];

const defsInNotImported = new Set();
for (const mod of NOT_IMPORTED_BY_SIDEPANEL) {
  const content = readFileSync(join(ROOT, mod), 'utf8');
  const re1 = /(?:^|\n)\s*(?:async\s+)?function\s+(\w+)\s*\(/g;
  const re2 = /(?:^|\n)\s*(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?(?:function|\([^)]*\)\s*=>)/g;
  const re3 = /(?:^|\n)\s*window\.(\w+)\s*=\s*(?:async\s+)?(?:function|\([^)]*\)\s*=>)/g;
  let m;
  while ((m = re1.exec(content)) !== null) defsInNotImported.add(m[1]);
  while ((m = re2.exec(content)) !== null) defsInNotImported.add(m[1]);
  while ((m = re3.exec(content)) !== null) defsInNotImported.add(m[1]);
}

console.log(`Functions defined in ${NOT_IMPORTED_BY_SIDEPANEL.join('/')}: ${defsInNotImported.size}`);

for (const mod of PHASE5_MODULES) {
  const content = readFileSync(join(ROOT, mod), 'utf8');
  const lines = content.split('\n');
  const re = /(?<![\w.])((?:\w+))\s*\(/g;
  const found = new Map();
  for (let i = 0; i < lines.length; i++) {
    let m;
    while ((m = re.exec(lines[i])) !== null) {
      const name = m[1];
      if (defsInNotImported.has(name)) {
        if (!found.has(name)) found.set(name, []);
        found.get(name).push(i + 1);
      }
    }
  }
  if (found.size > 0) {
    console.log(`\n${mod}:`);
    for (const [name, locs] of found) {
      console.log(`  ${name} (lines: ${locs.join(', ')})`);
    }
  }
}