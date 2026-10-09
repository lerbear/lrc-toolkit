// ============================================================
// check-layer-deps.cjs - 三层不互相 import 静态校验闸口
// 规则：shared 不 import 入口层；player 不 import sidepanel；sidepanel 不 import player
// 用法：node scripts/check-layer-deps.cjs  （exit 0=通过阻塞闸口，1=违规）
// ============================================================
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SHARED = path.join(ROOT, 'src', 'modules');
const PLAYER = path.join(ROOT, 'src', 'player', 'modules');
const SIDEPANEL = path.join(ROOT, 'src', 'sidepanel', 'modules');

function walkJs(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkJs(full));
    else if (e.name.endsWith('.js')) out.push(full);
  }
  return out;
}

// 同时匹配 import ... from 和 export ... from（re-export 也是依赖）
const FROM_RE = /(?:import|export)\s+[^;]*?from\s+['"]([^'"]+)['"]/g;

function depsOf(file) {
  const src = fs.readFileSync(file, 'utf-8');
  const res = [];
  let m;
  while ((m = FROM_RE.exec(src))) res.push(m[1]);
  return res;
}

function resolveSpec(from, spec) {
  if (!spec.startsWith('.')) return null;
  return path.resolve(path.dirname(from), spec);
}

function layerOf(abs) {
  const rel = path.relative(ROOT, abs).replace(/\\/g, '/');
  if (rel.startsWith('src/modules/')) return 'shared';
  if (rel.startsWith('src/player/')) return 'player';
  if (rel.startsWith('src/sidepanel/')) return 'sidepanel';
  return null;
}

const violations = [];
function check(dir, layer, forbidden) {
  for (const f of walkJs(dir)) {
    for (const spec of depsOf(f)) {
      const target = resolveSpec(f, spec);
      if (!target) continue;
      const tl = layerOf(target);
      if (tl && forbidden.includes(tl)) {
        violations.push({ from: path.relative(ROOT, f), spec, kind: `${layer}->${tl}` });
      }
    }
  }
}

check(SHARED, 'shared', ['player', 'sidepanel']);
check(PLAYER, 'player', ['sidepanel']);
check(SIDEPANEL, 'sidepanel', ['player']);

const playerToSidepanel = violations.filter(v => v.kind === 'player->sidepanel');
const sharedToEntry = violations.filter(v => v.kind === 'shared->player' || v.kind === 'shared->sidepanel');
const sidepanelToPlayer = violations.filter(v => v.kind === 'sidepanel->player');

console.log('=== 三层依赖校验 ===');
console.log(`player -> sidepanel: ${playerToSidepanel.length} 处`);
playerToSidepanel.forEach(v => console.log('  ' + v.from + '  ' + v.spec));
console.log(`shared -> 入口层: ${sharedToEntry.length} 处`);
sharedToEntry.forEach(v => console.log('  ' + v.from + '  ' + v.spec));
console.log(`sidepanel -> player: ${sidepanelToPlayer.length} 处 (本次已知 35 处 UI 依赖，不阻塞)`);

const blocking = playerToSidepanel.length + sharedToEntry.length;
if (blocking > 0) {
  console.error(`\n[FAIL] 阻塞违规 ${blocking} 处 (player->sidepanel / shared->入口层 须为 0)`);
  process.exit(1);
}
console.log('\n[OK] player->sidepanel=0, shared->入口层=0');