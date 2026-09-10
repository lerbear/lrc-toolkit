// translate-state.test.js - T13.1 翻译状态机单元测试
import { createTranslateState } from '../src/modules/translate-state.js';
import { assert, printSummary } from './test-helper.js';

console.log('\n=== T13.1: 翻译状态机单元测试 ===');

// 1. markTranslating 首次返回 true
{
    const state = createTranslateState();
    assert(state.markTranslating(1000) === true, 'markTranslating 首次调用返回 true');
}

// 2. markTranslating 重复返回 false（原子性）
{
    const state = createTranslateState();
    state.markTranslating(1000);
    assert(state.markTranslating(1000) === false, 'markTranslating 重复调用返回 false');
}

// 3. markTranslated 后 markTranslating 返回 false（不可回退）
{
    const state = createTranslateState();
    state.markTranslating(1000);
    state.markTranslated(1000);
    assert(state.markTranslating(1000) === false, 'markTranslated 后 markTranslating 返回 false');
    assert(state.isTranslated(1000) === true, 'isTranslated === true');
    assert(state.isTranslating(1000) === false, 'isTranslating === false');
}

// 4. markFailed 后 markTranslating 返回 false
{
    const state = createTranslateState();
    state.markTranslating(2000);
    state.markFailed(2000);
    assert(state.markTranslating(2000) === false, 'markFailed 后 markTranslating 返回 false');
    assert(state.isFailed(2000) === true, 'isFailed === true');
}

// 5. 三态互斥：translating → translated
{
    const state = createTranslateState();
    state.markTranslating(3000);
    state.markTranslated(3000);
    assert(state.isTranslating(3000) === false, 'translated 后 isTranslating === false（互斥）');
    assert(state.isTranslated(3000) === true, 'translated 后 isTranslated === true');
    assert(state.isFailed(3000) === false, 'translated 后 isFailed === false');
}

// 6. 三态互斥：failed → translated（markTranslated 从 failed 恢复）
{
    const state = createTranslateState();
    state.markTranslating(4000);
    state.markFailed(4000);
    state.markTranslated(4000);
    assert(state.isFailed(4000) === false, 'markTranslated 从 failed 恢复后 isFailed === false');
    assert(state.isTranslated(4000) === true, 'markTranslated 从 failed 恢复后 isTranslated === true');
}

// 7. isProcessed 查询
{
    const state = createTranslateState();
    assert(state.isProcessed(5000) === false, '未处理时 isProcessed === false');
    state.markTranslating(5000);
    assert(state.isProcessed(5000) === true, 'translating 时 isProcessed === true');
    state.markTranslated(5000);
    assert(state.isProcessed(5000) === true, 'translated 时 isProcessed === true');
}

// 8. resetAll 清空所有
{
    const state = createTranslateState();
    state.markTranslating(1000);
    state.markTranslated(2000);
    state.markFailed(3000);
    state.resetAll();
    assert(state.isTranslating(1000) === false, 'resetAll 后 isTranslating === false');
    assert(state.isTranslated(2000) === false, 'resetAll 后 isTranslated === false');
    assert(state.isFailed(3000) === false, 'resetAll 后 isFailed === false');
}

// 9. clearTranslated 仅清空 translated
{
    const state = createTranslateState();
    state.markTranslating(1000);
    state.markTranslated(2000);
    state.clearTranslated();
    assert(state.isTranslated(2000) === false, 'clearTranslated 后 isTranslated === false');
    assert(state.isTranslating(1000) === true, 'clearTranslated 不影响 translating');
}

// 10. clearFailed 仅清空 failed
{
    const state = createTranslateState();
    state.markTranslating(1000);
    state.markFailed(1000);
    state.markTranslated(2000);
    state.clearFailed();
    assert(state.isFailed(1000) === false, 'clearFailed 后 isFailed === false');
    assert(state.isTranslated(2000) === true, 'clearFailed 不影响 translated');
}

// 11. getStats 统计正确
{
    const state = createTranslateState();
    for (let i = 0; i < 30; i++) state.markTranslated(i * 1000);
    for (let i = 30; i < 32; i++) state.markTranslating(i * 1000);
    state.markFailed(32000);
    const stats = state.getStats(50);
    assert(stats.total === 50, `getStats total=50 (实际: ${stats.total})`);
    assert(stats.translated === 30, `getStats translated=30 (实际: ${stats.translated})`);
    assert(stats.translating === 2, `getStats translating=2 (实际: ${stats.translating})`);
    assert(stats.failed === 1, `getStats failed=1 (实际: ${stats.failed})`);
    assert(stats.pending === 17, `getStats pending=17 (实际: ${stats.pending})`);
}

// 12. 并发模拟：两次 markTranslating 同一 startTime 仅一次成功
{
    const state = createTranslateState();
    const results = [state.markTranslating(5000), state.markTranslating(5000)];
    assert(results[0] === true && results[1] === false, '并发模拟：两次 markTranslating 仅一次成功');
}

// 13. 不同 startTime 互不影响
{
    const state = createTranslateState();
    assert(state.markTranslating(1000) === true, 'markTranslating(1000) 成功');
    assert(state.markTranslating(2000) === true, 'markTranslating(2000) 不受 1000 影响');
}

const ok = printSummary('T13.1 翻译状态机');
process.exit(ok ? 0 : 1);