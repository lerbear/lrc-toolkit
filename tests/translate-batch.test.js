// translate-batch.test.js - T13.4 全量批量调度单元测试
import { setupChromeMock, createMockSubtitles, assert, printSummary } from './test-helper.js';
import { translateAllBatch, translateForExport } from '../src/modules/translate-batch.js';
import { createTranslateState } from '../src/modules/translate-state.js';

const chromeMock = setupChromeMock();

console.log('\n=== T13.4: 全量批量调度单元测试 ===');

// 1. 50 条全量翻译 → 单次批量 50 条
{
    chromeMock.resetCallCount();
    const subtitles = createMockSubtitles(50);
    const state = createTranslateState();

    const result = await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
    });

    assert(result.translated === 50, `50 条全量翻译 translated=50 (实际: ${result.translated})`);
    assert(chromeMock.getCallCount() === 1, `50 条单次批量 1 次请求 (实际: ${chromeMock.getCallCount()})`);
    assert(subtitles[0].translation === '[译]line-0', '第 1 条译文正确写入');
    assert(subtitles[49].translation === '[译]line-49', '第 50 条译文正确写入');
}

// 2. 100 条 → 分 2 批
{
    chromeMock.resetCallCount();
    const subtitles = createMockSubtitles(100);
    const state = createTranslateState();
    const progressCalls = [];

    const result = await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
        onProgress: (done, total) => progressCalls.push({ done, total }),
    });

    assert(result.translated === 100, `100 条全量翻译 translated=100 (实际: ${result.translated})`);
    assert(chromeMock.getCallCount() === 2, `100 条分 2 批 (实际: ${chromeMock.getCallCount()})`);
    assert(progressCalls.length === 2, `onProgress 回调 2 次 (实际: ${progressCalls.length})`);
}

// 3. 跳过已翻译条目（forceRetranslate=false）
{
    chromeMock.resetCallCount();
    const subtitles = createMockSubtitles(50);
    const state = createTranslateState();
    for (let i = 0; i < 30; i++) state.markTranslated(subtitles[i].timestamp);

    const result = await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
    });

    assert(result.translated === 20, `跳过 30 条已翻译，翻译剩余 20 条 (实际: ${result.translated})`);
}

// 4. forceRetranslate=true 全部重译
{
    chromeMock.resetCallCount();
    const subtitles = createMockSubtitles(50);
    const state = createTranslateState();
    for (let i = 0; i < 30; i++) {
        state.markTranslated(subtitles[i].timestamp);
        subtitles[i].translation = '旧译文';
    }

    const result = await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: true,
    });

    assert(result.translated === 50, `forceRetranslate=true 全部重译 50 条 (实际: ${result.translated})`);
    assert(subtitles[0].translation === '[译]line-0', '第 1 条译文被覆盖');
}

// 5. 起点固定为第 1 条字幕（index=0）
{
    chromeMock.resetCallCount();
    const subtitles = createMockSubtitles(50);
    const state = createTranslateState();

    await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
    });

    assert(subtitles[0].translation !== '', '起点为第 1 条 (index=0)');
    assert(subtitles[0].translation === '[译]line-0', '第 1 条译文正确');
}

// 6. signal.aborted 时立即终止
{
    chromeMock.resetCallCount();
    const subtitles = createMockSubtitles(200);
    const state = createTranslateState();
    const controller = new AbortController();

    const result = await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
        signal: controller.signal,
        onProgress: (done, total) => {
            if (done >= 50) controller.abort();
        },
    });

    assert(result.translated + result.failed < 200, `abort 后提前终止 (完成 ${result.translated + result.failed}/200)`);
    assert(result.translated > 0, `abort 前已翻译部分 (translated=${result.translated})`);
}

// 7. translateForExport 仅翻译未翻译条目
{
    chromeMock.resetCallCount();
    const subtitles = createMockSubtitles(50);
    const state = createTranslateState();
    for (let i = 0; i < 30; i++) {
        state.markTranslated(subtitles[i].timestamp);
        subtitles[i].translation = '已有译文';
    }

    const result = await translateForExport({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
    });

    assert(result.translated === 20, `导出翻译仅翻译未翻译 20 条 (实际: ${result.translated})`);
    assert(subtitles[0].translation === '已有译文', '已有译文未被覆盖');
    assert(subtitles[49].translation === '[译]line-49', '未翻译条目已翻译');
}

// 8. 并发去重：跳过 translating 中的条目
{
    chromeMock.resetCallCount();
    const subtitles = createMockSubtitles(50);
    const state = createTranslateState();
    for (let i = 0; i < 5; i++) state.markTranslating(subtitles[i].timestamp);

    const result = await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
    });

    assert(result.translated === 45, `跳过按需翻译中的 5 条，翻译 45 条 (实际: ${result.translated})`);
    assert(subtitles[0].translation === '', '被按需锁定的第 1 条未被全量翻译');
}

// 9. 空数组返回 {translated:0, failed:0}
{
    const result = await translateAllBatch({
        subtitlesData: [],
        state: createTranslateState(),
        settings: {},
        forceRetranslate: false,
    });

    assert(result.translated === 0 && result.failed === 0, '空数组返回 {translated:0, failed:0}');
}

// 10. 进度回调参数正确
{
    const subtitles = createMockSubtitles(100);
    const state = createTranslateState();
    const progressCalls = [];

    await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
        onProgress: (done, total) => progressCalls.push({ done, total }),
    });

    assert(progressCalls[0].total === 100, `首次进度回调 total=100 (实际: ${progressCalls[0].total})`);
    assert(progressCalls[progressCalls.length - 1].done === 100, `末次进度回调 done=100 (实际: ${progressCalls[progressCalls.length - 1].done})`);
}

// 11. translateForExport 等价于 forceRetranslate=false 的 translateAllBatch
{
    chromeMock.resetCallCount();
    const subtitles = createMockSubtitles(30);
    const state = createTranslateState();

    const result = await translateForExport({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
    });

    assert(result.translated === 30, `translateForExport 翻译全部 30 条 (实际: ${result.translated})`);
    assert(result.failed === 0, `translateForExport failed=0 (实际: ${result.failed})`);
}

const ok = printSummary('T13.4 全量批量调度');
process.exit(ok ? 0 : 1);