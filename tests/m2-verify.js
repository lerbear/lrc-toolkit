// M2 里程碑验证脚本 - 验证翻译协调器与全量批量调度
// Mock chrome.runtime.sendMessage 和 video 元素

// Mock chrome.runtime.sendMessage
const mockTranslations = new Map();
let mockCallCount = 0;
globalThis.chrome = {
    runtime: {
        sendMessage: async (msg) => {
            mockCallCount++;
            if (msg.type === 'TRANSLATE') {
                const translations = msg.texts.map(t => `[译]${t}`);
                return { translations };
            }
            return {};
        },
    },
};

import { createTranslateCoordinator } from '../src/modules/translate-coordinator.js';
import { translateAllBatch, translateForExport } from '../src/modules/translate-batch.js';
import { createTranslateState } from '../src/modules/translate-state.js';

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

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// 创建 mock video 元素
function createMockVideo(currentTime = 0, playbackRate = 1) {
    const listeners = {};
    const video = {
        currentTime,
        playbackRate,
        addEventListener: (event, cb) => {
            if (!listeners[event]) listeners[event] = [];
            listeners[event].push(cb);
        },
        removeEventListener: (event, cb) => {
            if (listeners[event]) {
                listeners[event] = listeners[event].filter(l => l !== cb);
            }
        },
        emit: (event) => {
            if (listeners[event]) {
                listeners[event].forEach(cb => cb());
            }
        },
    };
    return video;
}

// 创建 mock 字幕数据
function createMockSubtitles(count, intervalMs = 2000) {
    const data = [];
    for (let i = 0; i < count; i++) {
        data.push({
            timestamp: i * intervalMs,
            text: `line-${i}`,
            translation: '',
        });
    }
    return data;
}

// ===== T4: 翻译协调器验证 =====
console.log('\n=== T4: 翻译协调器验证 ===');

// 测试 1: start 后 timeupdate 触发 tick，窗口内未翻译字幕被翻译
{
    const video = createMockVideo(10, 1);
    const subtitles = createMockSubtitles(20);
    const translatedIndices = [];

    const coordinator = createTranslateCoordinator({
        getVideoElement: () => video,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' }),
        onTranslated: (indices, translations) => translatedIndices.push(...indices),
        onFailed: () => {},
        onStatsChange: () => {},
    });

    coordinator.start();
    video.emit('timeupdate');
    await delay(100);

    assert(translatedIndices.length > 0, `start 后 timeupdate 触发翻译 (翻译了 ${translatedIndices.length} 条)`);
    assert(translatedIndices.length <= 5, `单次 tick 最多 5 条 (实际: ${translatedIndices.length})`);

    coordinator.stop();
}

// 测试 2: 节流 250ms 内多次 timeupdate 仅触发一次调度
{
    mockCallCount = 0;
    const video = createMockVideo(10, 1);
    const subtitles = createMockSubtitles(50);

    const coordinator = createTranslateCoordinator({
        getVideoElement: () => video,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' }),
        onTranslated: () => {},
        onFailed: () => {},
        onStatsChange: () => {},
    });

    coordinator.start();
    // 重置 mockCallCount 以排除 start 触发的首次 tick
    await delay(50);
    mockCallCount = 0;

    video.emit('timeupdate');
    video.emit('timeupdate');
    video.emit('timeupdate');
    video.emit('timeupdate');
    await delay(50);

    assert(mockCallCount <= 1, `250ms 内多次 timeupdate 仅触发 1 次调度 (实际: ${mockCallCount})`);

    coordinator.stop();
}

// 测试 3: stop 后事件监听解绑，进行中的翻译结果不污染状态机
{
    const video = createMockVideo(10, 1);
    const subtitles = createMockSubtitles(20);

    const coordinator = createTranslateCoordinator({
        getVideoElement: () => video,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' }),
        onTranslated: () => {},
        onFailed: () => {},
        onStatsChange: () => {},
    });

    coordinator.start();
    coordinator.stop();

    const statsBefore = coordinator.getState().getStats(20);
    video.emit('timeupdate');
    await delay(100);
    const statsAfter = coordinator.getState().getStats(20);

    assert(statsAfter.translated === statsBefore.translated, 'stop 后 timeupdate 不触发翻译');
    assert(coordinator.isActive() === false, 'stop 后 isActive === false');
}

// 测试 4: requestTick 不受节流限制
{
    mockCallCount = 0;
    const video = createMockVideo(10, 1);
    const subtitles = createMockSubtitles(20);
    const translatedIndices = [];

    const coordinator = createTranslateCoordinator({
        getVideoElement: () => video,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' }),
        onTranslated: (indices) => translatedIndices.push(...indices),
        onFailed: () => {},
        onStatsChange: () => {},
    });

    coordinator.start();
    await delay(50);
    const firstCount = translatedIndices.length;

    coordinator.requestTick();
    await delay(100);
    const secondCount = translatedIndices.length;

    assert(secondCount > firstCount, `requestTick 立即触发翻译 (${firstCount} → ${secondCount})`);

    coordinator.stop();
}

// 测试 5: 空字幕轨道时 tick 不报错
{
    const video = createMockVideo(10, 1);
    const coordinator = createTranslateCoordinator({
        getVideoElement: () => video,
        getSubtitlesData: () => [],
        getSettings: () => ({}),
        onTranslated: () => {},
        onFailed: () => {},
        onStatsChange: () => {},
    });

    let noError = true;
    try {
        coordinator.start();
        video.emit('timeupdate');
        await delay(50);
    } catch (e) {
        noError = false;
    }
    assert(noError, '空字幕轨道时 tick 不报错');
    coordinator.stop();
}

// 测试 6: 视频元素未就绪时 start 不抛异常
{
    const coordinator = createTranslateCoordinator({
        getVideoElement: () => null,
        getSubtitlesData: () => [],
        getSettings: () => ({}),
        onTranslated: () => {},
        onFailed: () => {},
        onStatsChange: () => {},
    });

    let noError = true;
    try {
        coordinator.start();
    } catch (e) {
        noError = false;
    }
    assert(noError, '视频元素未就绪时 start 不抛异常');
    assert(coordinator.isActive() === false, '视频未就绪时 active 保持 false');
}

// 测试 7: reset 清空状态机
{
    const video = createMockVideo(10, 1);
    const subtitles = createMockSubtitles(20);

    const coordinator = createTranslateCoordinator({
        getVideoElement: () => video,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' }),
        onTranslated: () => {},
        onFailed: () => {},
        onStatsChange: () => {},
    });

    coordinator.start();
    video.emit('timeupdate');
    await delay(100);
    const statsBefore = coordinator.getState().getStats(20);
    assert(statsBefore.translated > 0, `reset 前有翻译 (translated=${statsBefore.translated})`);

    coordinator.reset();
    const statsAfter = coordinator.getState().getStats(20);
    assert(statsAfter.translated === 0, `reset 后状态机清空 (translated=${statsAfter.translated})`);
    assert(statsAfter.translating === 0, `reset 后 translating=0`);
    assert(coordinator.isActive() === false, 'reset 后 active=false');
}

// ===== T5: 全量批量调度验证 =====
console.log('\n=== T5: 全量批量调度验证 ===');

// 测试 8: 50 条字幕全量翻译 → 单次批量 50 条
{
    mockCallCount = 0;
    const subtitles = createMockSubtitles(50);
    const state = createTranslateState();
    const progressCalls = [];

    const result = await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
        onProgress: (done, total) => progressCalls.push({ done, total }),
    });

    assert(result.translated === 50, `50 条全量翻译 translated=50 (实际: ${result.translated})`);
    assert(mockCallCount === 1, `50 条单次批量 1 次请求 (实际: ${mockCallCount})`);
    assert(subtitles[0].translation === '[译]line-0', '第 1 条译文正确写入');
    assert(subtitles[49].translation === '[译]line-49', '第 50 条译文正确写入');
}

// 测试 9: 100 条字幕 → 分 2 批
{
    mockCallCount = 0;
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
    assert(mockCallCount === 2, `100 条分 2 批 (实际: ${mockCallCount})`);
    assert(progressCalls.length === 2, `onProgress 回调 2 次 (实际: ${progressCalls.length})`);
}

// 测试 10: forceRetranslate=false 时跳过已翻译条目
{
    mockCallCount = 0;
    const subtitles = createMockSubtitles(50);
    const state = createTranslateState();
    // 预标记前 30 条已翻译
    for (let i = 0; i < 30; i++) state.markTranslated(subtitles[i].timestamp);

    const result = await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
    });

    assert(result.translated === 20, `跳过 30 条已翻译，翻译剩余 20 条 (实际: ${result.translated})`);
}

// 测试 11: forceRetranslate=true 时全部重译
{
    mockCallCount = 0;
    const subtitles = createMockSubtitles(50);
    const state = createTranslateState();
    // 预标记前 30 条已翻译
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

// 测试 12: 起点固定为第 1 条字幕
{
    mockCallCount = 0;
    const subtitles = createMockSubtitles(50);
    const state = createTranslateState();

    const result = await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
    });

    assert(subtitles[0].translation !== '', '起点为第 1 条 (index=0)');
    assert(subtitles[0].translation === '[译]line-0', '第 1 条译文正确');
}

// 测试 13: signal.aborted 时立即终止
{
    mockCallCount = 0;
    const subtitles = createMockSubtitles(200);
    const state = createTranslateState();
    const controller = new AbortController();

    // 在第 1 批翻译后取消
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

// 测试 14: translateForExport 仅翻译未翻译条目
{
    mockCallCount = 0;
    const subtitles = createMockSubtitles(50);
    const state = createTranslateState();
    // 预标记前 30 条已翻译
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

// 测试 15: 与按需翻译并发时通过 markTranslating 原子操作去重
{
    mockCallCount = 0;
    const subtitles = createMockSubtitles(50);
    const state = createTranslateState();
    // 模拟按需翻译已锁定前 5 条
    for (let i = 0; i < 5; i++) state.markTranslating(subtitles[i].timestamp);

    const result = await translateAllBatch({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
    });

    // 前 5 条被跳过（正在翻译中），翻译剩余 45 条
    assert(result.translated === 45, `跳过按需翻译中的 5 条，翻译 45 条 (实际: ${result.translated})`);
    assert(subtitles[0].translation === '', '被按需锁定的第 1 条未被全量翻译');
}

// ===== 总结 =====
console.log('\n=== 验证总结 ===');
console.log(`✅ 通过: ${passCount}`);
console.log(`❌ 失败: ${failCount}`);
console.log(failCount === 0 ? '\n🎉 M2 里程碑验证全部通过！' : '\n⚠️ 存在失败用例，请检查！');
process.exit(failCount === 0 ? 0 : 1);