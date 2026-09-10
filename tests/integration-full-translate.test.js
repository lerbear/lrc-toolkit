// integration-full-translate.test.js - T14.2 全量翻译完整流程集成测试
// 按钮点击 → 从第 1 条遍历 → 分批 50 条 → 进度回调 → 完成
import { setupChromeMock, createMockSubtitles, assert, printSummary } from './test-helper.js';
import { translateAllBatch } from '../src/modules/translate-batch.js';
import { createTranslateState } from '../src/modules/translate-state.js';

const chromeMock = setupChromeMock();

console.log('\n=== T14.2: 全量翻译完整流程集成测试 ===');

// 1. 从第 1 条开始遍历，分批翻译
{
    chromeMock.resetCallCount();
    const subtitles = createMockSubtitles(120);
    const state = createTranslateState();
    const progressHistory = [];

    const result = await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
        onProgress: (done, total) => progressHistory.push({ done, total }),
    });

    assert(result.translated === 120, `120 条全部翻译 (实际: ${result.translated})`);
    assert(subtitles[0].translation === '[译]line-0', '从第 1 条开始翻译');
    assert(subtitles[119].translation === '[译]line-119', '到最后 1 条结束');
    assert(chromeMock.getCallCount() === 3, `120 条分 3 批 (实际: ${chromeMock.getCallCount()})`);
    assert(progressHistory.length === 3, `进度回调 3 次 (实际: ${progressHistory.length})`);
    assert(progressHistory[0].done === 50, `首批进度 50 (实际: ${progressHistory[0].done})`);
    assert(progressHistory[2].done === 120, `末批进度 120 (实际: ${progressHistory[2].done})`);
}

// 2. 跳过已翻译条目，仅翻译未翻译部分
{
    chromeMock.resetCallCount();
    const subtitles = createMockSubtitles(100);
    const state = createTranslateState();
    for (let i = 0; i < 60; i++) {
        state.markTranslated(subtitles[i].timestamp);
        subtitles[i].translation = '已有译文';
    }

    const result = await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
    });

    assert(result.translated === 40, `跳过 60 条已翻译，翻译 40 条 (实际: ${result.translated})`);
    assert(subtitles[0].translation === '已有译文', '已有译文未被覆盖');
    assert(subtitles[99].translation === '[译]line-99', '未翻译条目已翻译');
}

// 3. forceRetranslate=true 清空已有翻译并全部重译
{
    chromeMock.resetCallCount();
    const subtitles = createMockSubtitles(50);
    const state = createTranslateState();
    for (let i = 0; i < 50; i++) {
        subtitles[i].translation = '旧译文';
        state.markTranslated(subtitles[i].timestamp);
    }

    const result = await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: true,
    });

    assert(result.translated === 50, `forceRetranslate 全部重译 50 条 (实际: ${result.translated})`);
    assert(subtitles[0].translation === '[译]line-0', '旧译文被覆盖');
}

// 4. 状态机正确记录翻译结果
{
    const subtitles = createMockSubtitles(50);
    const state = createTranslateState();

    await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
    });

    const stats = state.getStats(50);
    assert(stats.translated === 50, `状态机 translated=50 (实际: ${stats.translated})`);
    assert(stats.translating === 0, `状态机 translating=0 (实际: ${stats.translating})`);
    assert(stats.pending === 0, `状态机 pending=0 (实际: ${stats.pending})`);
}

const ok = printSummary('T14.2 全量翻译完整流程');
process.exit(ok ? 0 : 1);