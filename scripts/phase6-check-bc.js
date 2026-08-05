import { readFileSync, readdirSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');
const MODULES_DIR = join(ROOT, 'src', 'modules');
const MAP_PATH = join(__dirname, 'phase6-function-map.json');

const map = JSON.parse(readFileSync(MAP_PATH, 'utf8'));

const moduleDefs = new Map();
for (const f of readdirSync(MODULES_DIR)) {
  if (!f.endsWith('.js')) continue;
  const content = readFileSync(join(MODULES_DIR, f), 'utf8');
  const defs = new Set();
  const re1 = /(?:^|\n)\s*(?:async\s+)?function\s+(\w+)\s*\(/g;
  const re2 = /(?:^|\n)\s*(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?(?:function|\([^)]*\)\s*=>)/g;
  const re3 = /(?:^|\n)\s*window\.(\w+)\s*=\s*(?:async\s+)?(?:function|\([^)]*\)\s*=>)/g;
  let m;
  while ((m = re1.exec(content)) !== null) defs.add(m[1]);
  while ((m = re2.exec(content)) !== null) defs.add(m[1]);
  while ((m = re3.exec(content)) !== null) defs.add(m[1]);
  moduleDefs.set(f, defs);
}

const cFunctions = map.functions.filter((f) => f.category === 'C' && f.windowMountKind !== 'windowRef');
console.log(`Checking ${cFunctions.length} C-class functions...`);

const missing = [];
const found = [];
for (const f of cFunctions) {
  const target = f.targetModule;
  if (!target) { missing.push({ ...f, reason: 'no targetModule' }); continue; }
  const defs = moduleDefs.get(target);
  if (!defs) { missing.push({ ...f, reason: `target ${target} not found` }); continue; }
  if (defs.has(f.name)) {
    found.push(f.name);
  } else {
    missing.push({ name: f.name, targetModule: target, reason: `not defined in ${target}` });
  }
}

console.log(`\nFound in Phase 5 target: ${found.length}`);
console.log(`Missing from Phase 5 target: ${missing.length}`);
if (missing.length > 0) {
  console.log('\nMissing C-class functions (should be reclassified):');
  for (const m of missing) {
    console.log(`  ${m.name} -> ${m.targetModule} (${m.reason})`);
  }
}

const bFunctions = map.functions.filter((f) => f.category === 'B' && f.windowMountKind !== 'windowRef');
console.log(`\nChecking ${bFunctions.length} B-class functions...`);
const bMissing = [];
for (const f of bFunctions) {
  const target = f.targetModule;
  if (!target) { bMissing.push({ ...f, reason: 'no targetModule' }); continue; }
  const defs = moduleDefs.get(target);
  if (!defs) { bMissing.push({ ...f, reason: `target ${target} not found` }); continue; }
  if (!defs.has(f.name)) {
    bMissing.push({ name: f.name, targetModule: target, reason: `not defined in ${target}` });
  }
}
if (bMissing.length > 0) {
  console.log(`\nMissing B-class functions: ${bMissing.length}`);
  for (const m of bMissing) {
    console.log(`  ${m.name} -> ${m.targetModule} (${m.reason})`);
  }
} else {
  console.log('All B-class functions found in Phase 5 target.');
}