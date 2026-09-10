// M1 里程碑验证脚本 - 验证状态机、滑动窗口、共享常量
import { createTranslateState } from '../src/modules/translate-state.js';
import { computeWindow, LOOKBACK_MS, BASE_LOOKAHEAD_MS, MAX_LOOKAHEAD_RATE, MAX_LOOKAHEAD_MS } from '../src/modules/translate-window.js';
import { TICK_THROTTLE_MS, TRANSLATION_BATCH_SIZE, TRANSLATE_LOOK_AHEAD_MS, LOOKBACK_MS as CORE_LOOKBACK, MAX_LOOKAHEAD_RATE as CORE_MAX_RATE, MAX_LOOKAHEAD_MS as CORE_MAX_LOOKAHEAD, LLM_PROVIDERS, TRANSLATE_CHAR_LIMIT, BATCH_SIZE } from '../src/modules/translate-core.js';

let passCount = 0;
let failCount = 0;

function assert(condition, message) {
    if (condition) {
        passCount++;
        console.log(`  ✅ ${message}`);
    } else {
        failCount++;
        console.error(`  ❌ ${message}`);
    }
}

function approxEqual(a, b, tolerance = 1) {
    return Math.abs(a - b) <= tolerance;
}

// ===== T1: 状态机验证 =====
console.log('\n=== T1: 翻译状态机验证 ===');

const state = createTranslateState();

// T1.2 markTranslating 原子性
assert(state.markTranslating(1000) === true, 'markTranslating 首次调用返回 true');
assert(state.markTranslating(1000) === false, 'markTranslating 第二次调用返回 false（已在翻译中）');

// T1.3 markTranslated 后不可回退
state.markTranslated(1000);
assert(state.markTranslating(1000) === false, 'markTranslated 后 markTranslating 返回 false（不可回退）');
assert(state.isTranslated(1000) === true, 'isTranslated(1000) === true');
assert(state.isTranslating(1000) === false, 'isTranslating(1000) === false');

// 三态互斥
state.markTranslating(2000);
assert(state.isTranslating(2000) === true, 'isTranslating(2000) === true');
state.markFailed(2000);
assert(state.isFailed(2000) === true, 'isFailed(2000) === true');
assert(state.isTranslating(2000) === false, 'markFailed 后 isTranslating === false（互斥）');

// T1.5 resetAll / clearTranslated
state.markTranslating(3000);
state.markTranslated(4000);
state.clearTranslated();
assert(state.isTranslated(4000) === false, 'clearTranslated 后 isTranslated === false');
assert(state.isTranslating(3000) === true, 'clearTranslated 不影响 translatingStarts');
state.resetAll();
assert(state.isTranslating(3000) === false, 'resetAll 后 isTranslating === false');
assert(state.isTranslated(1000) === false, 'resetAll 后 isTranslated === false');
assert(state.isFailed(2000) === false, 'resetAll 后 isFailed === false');

// T1.6 getStats
const state2 = createTranslateState();
for (let i = 0; i < 30; i++) state2.markTranslated(i * 1000);
for (let i = 30; i < 32; i++) state2.markTranslating(i * 1000);
state2.markFailed(32000);
const stats = state2.getStats(50);
assert(stats.total === 50, `getStats total=50 (实际: ${stats.total})`);
assert(stats.translated === 30, `getStats translated=30 (实际: ${stats.translated})`);
assert(stats.translating === 2, `getStats translating=2 (实际: ${stats.translating})`);
assert(stats.failed === 1, `getStats failed=1 (实际: ${stats.failed})`);
assert(stats.pending === 17, `getStats pending=17 (实际: ${stats.pending})`);

// 并发模拟（JavaScript 单线程保证）
const state3 = createTranslateState();
const results = [state3.markTranslating(5000), state3.markTranslating(5000)];
assert(results[0] === true && results[1] === false, '并发模拟：两次 markTranslating 仅一次成功');

// ===== T2: 滑动窗口验证 =====
console.log('\n=== T2: 滑动窗口验证 ===');

// 1x
let w = computeWindow(100000, 1);
assert(w.startMs === 95000 && w.endMs === 130000, `1x: window=[95000,130000] (实际: [${w.startMs},${w.endMs}])`);

// 2x
w = computeWindow(100000, 2);
assert(w.startMs === 95000 && w.endMs === 160000, `2x: window=[95000,160000] (实际: [${w.startMs},${w.endMs}])`);

// 3x
w = computeWindow(100000, 3);
assert(w.startMs === 95000 && w.endMs === 190000, `3x: window=[95000,190000] (实际: [${w.startMs},${w.endMs}])`);

// 4x（封顶 120s 前瞻）
w = computeWindow(100000, 4);
assert(w.startMs === 95000 && w.endMs === 220000, `4x: window=[95000,220000] (实际: [${w.startMs},${w.endMs}])`);

// 5x（封顶）
w = computeWindow(100000, 5);
assert(w.startMs === 95000 && w.endMs === 220000, `5x 封顶: window=[95000,220000] (实际: [${w.startMs},${w.endMs}])`);

// 0.5x（下限 1x）
w = computeWindow(100000, 0.5);
assert(w.startMs === 95000 && w.endMs === 130000, `0.5x 下限: window=[95000,130000] (实际: [${w.startMs},${w.endMs}])`);

// undefined（默认 1x）
w = computeWindow(100000, undefined);
assert(w.startMs === 95000 && w.endMs === 130000, `undefined 默认 1x: window=[95000,130000] (实际: [${w.startMs},${w.endMs}])`);

// NaN
w = computeWindow(100000, NaN);
assert(w.startMs === 95000 && w.endMs === 130000, `NaN 默认 1x: window=[95000,130000] (实际: [${w.startMs},${w.endMs}])`);

// 0
w = computeWindow(100000, 0);
assert(w.startMs === 95000 && w.endMs === 130000, `0 默认 1x: window=[95000,130000] (实际: [${w.startMs},${w.endMs}])`);

// 负数
w = computeWindow(100000, -2);
assert(w.startMs === 95000 && w.endMs === 130000, `负数 默认 1x: window=[95000,130000] (实际: [${w.startMs},${w.endMs}])`);

// ===== T3: 共享常量验证 =====
console.log('\n=== T3: 共享常量验证 ===');

assert(TICK_THROTTLE_MS === 250, `TICK_THROTTLE_MS=250 (实际: ${TICK_THROTTLE_MS})`);
assert(TRANSLATION_BATCH_SIZE === 5, `TRANSLATION_BATCH_SIZE=5 (实际: ${TRANSLATION_BATCH_SIZE})`);
assert(TRANSLATE_LOOK_AHEAD_MS === 30000, `TRANSLATE_LOOK_AHEAD_MS=30000 (实际: ${TRANSLATE_LOOK_AHEAD_MS})`);
assert(CORE_LOOKBACK === 5000, `LOOKBACK_MS=5000 (实际: ${CORE_LOOKBACK})`);
assert(CORE_MAX_RATE === 4, `MAX_LOOKAHEAD_RATE=4 (实际: ${CORE_MAX_RATE})`);
assert(CORE_MAX_LOOKAHEAD === 120000, `MAX_LOOKAHEAD_MS=120000 (实际: ${CORE_MAX_LOOKAHEAD})`);
assert(Array.isArray(LLM_PROVIDERS) && LLM_PROVIDERS.includes('glm'), `LLM_PROVIDERS=['glm'] (实际: ${JSON.stringify(LLM_PROVIDERS)})`);
assert(TRANSLATE_CHAR_LIMIT === 5000, `TRANSLATE_CHAR_LIMIT=5000 (实际: ${TRANSLATE_CHAR_LIMIT})`);
assert(BATCH_SIZE === 50, `BATCH_SIZE=50 保持不变 (实际: ${BATCH_SIZE})`);

// 模块间常量一致性
assert(LOOKBACK_MS === CORE_LOOKBACK, 'translate-window 与 translate-core 的 LOOKBACK_MS 一致');
assert(BASE_LOOKAHEAD_MS === TRANSLATE_LOOK_AHEAD_MS, 'translate-window 与 translate-core 的 BASE_LOOKAHEAD_MS 一致');
assert(MAX_LOOKAHEAD_RATE === CORE_MAX_RATE, 'translate-window 与 translate-core 的 MAX_LOOKAHEAD_RATE 一致');
assert(MAX_LOOKAHEAD_MS === CORE_MAX_LOOKAHEAD, 'translate-window 与 translate-core 的 MAX_LOOKAHEAD_MS 一致');

// ===== 总结 =====
console.log('\n=== 验证总结 ===');
console.log(`✅ 通过: ${passCount}`);
console.log(`❌ 失败: ${failCount}`);
console.log(failCount === 0 ? '\n🎉 M1 里程碑验证全部通过！' : '\n⚠️ 存在失败用例，请检查！');
process.exit(failCount === 0 ? 0 : 1);