// translate-window.test.js - T13.2 滑动窗口纯函数单元测试
import { computeWindow, LOOKBACK_MS, BASE_LOOKAHEAD_MS, MAX_LOOKAHEAD_RATE, MAX_LOOKAHEAD_MS } from '../src/modules/translate-window.js';
import { assert, printSummary } from './test-helper.js';

console.log('\n=== T13.2: 滑动窗口纯函数单元测试 ===');

// 1. 1x 前瞻 30s
{
    const w = computeWindow(100000, 1);
    assert(w.startMs === 95000 && w.endMs === 130000, `1x: window=[95000,130000] (实际: [${w.startMs},${w.endMs}])`);
}

// 2. 2x 前瞻 60s
{
    const w = computeWindow(100000, 2);
    assert(w.startMs === 95000 && w.endMs === 160000, `2x: window=[95000,160000] (实际: [${w.startMs},${w.endMs}])`);
}

// 3. 3x 前瞻 90s
{
    const w = computeWindow(100000, 3);
    assert(w.startMs === 95000 && w.endMs === 190000, `3x: window=[95000,190000] (实际: [${w.startMs},${w.endMs}])`);
}

// 4. 4x 前瞻 120s（封顶）
{
    const w = computeWindow(100000, 4);
    assert(w.startMs === 95000 && w.endMs === 220000, `4x 封顶: window=[95000,220000] (实际: [${w.startMs},${w.endMs}])`);
}

// 5. 5x 前瞻 120s（封顶）
{
    const w = computeWindow(100000, 5);
    assert(w.startMs === 95000 && w.endMs === 220000, `5x 封顶: window=[95000,220000] (实际: [${w.startMs},${w.endMs}])`);
}

// 6. 0.5x 下限 1x
{
    const w = computeWindow(100000, 0.5);
    assert(w.startMs === 95000 && w.endMs === 130000, `0.5x 下限 1x: window=[95000,130000] (实际: [${w.startMs},${w.endMs}])`);
}

// 7. undefined 默认 1x
{
    const w = computeWindow(100000, undefined);
    assert(w.startMs === 95000 && w.endMs === 130000, `undefined 默认 1x: window=[95000,130000] (实际: [${w.startMs},${w.endMs}])`);
}

// 8. NaN 默认 1x
{
    const w = computeWindow(100000, NaN);
    assert(w.startMs === 95000 && w.endMs === 130000, `NaN 默认 1x: window=[95000,130000] (实际: [${w.startMs},${w.endMs}])`);
}

// 9. 0 默认 1x
{
    const w = computeWindow(100000, 0);
    assert(w.startMs === 95000 && w.endMs === 130000, `0 默认 1x: window=[95000,130000] (实际: [${w.startMs},${w.endMs}])`);
}

// 10. 负数默认 1x
{
    const w = computeWindow(100000, -2);
    assert(w.startMs === 95000 && w.endMs === 130000, `负数 默认 1x: window=[95000,130000] (实际: [${w.startMs},${w.endMs}])`);
}

// 11. 后瞻固定 5s
{
    const w = computeWindow(0, 1);
    assert(w.startMs === -5000, `后瞻固定 5s: startMs=-5000 (实际: ${w.startMs})`);
}

// 12. currentTime=0 边界
{
    const w = computeWindow(0, 1);
    assert(w.startMs === -5000 && w.endMs === 30000, `currentTime=0: window=[-5000,30000] (实际: [${w.startMs},${w.endMs}])`);
}

// 13. Infinity 处理（Number.isFinite(Infinity) === false，默认 1x）
{
    const w = computeWindow(100000, Infinity);
    assert(w.startMs === 95000 && w.endMs === 130000, `Infinity 非有限数默认 1x: window=[95000,130000] (实际: [${w.startMs},${w.endMs}])`);
}

// 14. 常量导出验证
{
    assert(LOOKBACK_MS === 5000, `LOOKBACK_MS=5000 (实际: ${LOOKBACK_MS})`);
    assert(BASE_LOOKAHEAD_MS === 30000, `BASE_LOOKAHEAD_MS=30000 (实际: ${BASE_LOOKAHEAD_MS})`);
    assert(MAX_LOOKAHEAD_RATE === 4, `MAX_LOOKAHEAD_RATE=4 (实际: ${MAX_LOOKAHEAD_RATE})`);
    assert(MAX_LOOKAHEAD_MS === 120000, `MAX_LOOKAHEAD_MS=120000 (实际: ${MAX_LOOKAHEAD_MS})`);
}

const ok = printSummary('T13.2 滑动窗口');
process.exit(ok ? 0 : 1);