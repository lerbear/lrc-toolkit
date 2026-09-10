// translate-coordinator.test.js - T13.3 翻译协调器单元测试
import { setupChromeMock, createMockVideo, createMockSubtitles, delay, assert, printSummary } from './test-helper.js';
import { createTranslateCoordinator } from '../src/modules/translate-coordinator.js';

const chromeMock = setupChromeMock();

console.log('\n=== T13.3: 翻译协调器单元测试 ===');

// 1. start 后 timeupdate 触发翻译
{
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
    video.emit('timeupdate');
    await delay(100);

    assert(translatedIndices.length > 0, `start 后 timeupdate 触发翻译 (翻译了 ${translatedIndices.length} 条)`);
    assert(translatedIndices.length <= 5, `单次 tick 最多 5 条 (实际: ${translatedIndices.length})`);
    coordinator.stop();
}

// 2. 250ms 节流：多次 timeupdate 仅触发一次调度
{
    chromeMock.resetCallCount();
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
    await delay(50);
    chromeMock.resetCallCount();

    video.emit('timeupdate');
    video.emit('timeupdate');
    video.emit('timeupdate');
    video.emit('timeupdate');
    await delay(50);

    assert(chromeMock.getCallCount() <= 1, `250ms 内多次 timeupdate 仅触发 1 次调度 (实际: ${chromeMock.getCallCount()})`);
    coordinator.stop();
}

// 3. stop 后 timeupdate 不触发翻译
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

// 4. requestTick 不受节流限制
{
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

// 5. 空字幕轨道不报错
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

// 6. 视频元素未就绪时 start 不抛异常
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

// 7. reset 清空状态机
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
    assert(statsAfter.translating === 0, 'reset 后 translating=0');
    assert(coordinator.isActive() === false, 'reset 后 active=false');
}

// 8. 链式触发：多次 timeupdate（间隔 > 250ms）翻译超过 5 条
{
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
    video.emit('timeupdate');
    await delay(350);
    video.emit('timeupdate');
    await delay(350);

    assert(translatedIndices.length > 5, `多次 tick 翻译超过 5 条 (实际: ${translatedIndices.length})`);
    coordinator.stop();
}

// 9. runId 校验：stop 后旧异步结果不污染状态机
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
    await delay(100);
    const statsBefore = coordinator.getState().getStats(20);
    coordinator.stop();
    await delay(200);

    const statsAfter = coordinator.getState().getStats(20);
    assert(coordinator.isActive() === false, 'stop 后 active=false');
    assert(statsAfter.translated === statsBefore.translated, `stop 后 translated 不变 (前: ${statsBefore.translated}, 后: ${statsAfter.translated})`);
}

// 10. 窗口计算正确（1x 速度）
{
    const video = createMockVideo(100, 1);
    const subtitles = createMockSubtitles(200, 1000);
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
    await delay(100);

    assert(translatedIndices.length > 0, `窗口内字幕被翻译 (实际: ${translatedIndices.length})`);
    for (const idx of translatedIndices) {
        const ts = subtitles[idx].timestamp;
        assert(ts >= 95000 && ts <= 130000, `字幕 ${idx} timestamp=${ts} 在窗口 [95000,130000] 内`);
    }
    coordinator.stop();
}

// 11. 轮询模式：getVideoElement 返回 null，通过 getMediaEngine 驱动
{
    let currentTime = 10;
    const mockMediaEngine = {
        getCurrentTime: () => currentTime,
        getPlaybackRate: () => 1,
    };
    const subtitles = createMockSubtitles(20);
    const translatedIndices = [];

    const coordinator = createTranslateCoordinator({
        getVideoElement: () => null,
        getMediaEngine: () => mockMediaEngine,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' }),
        onTranslated: (indices) => translatedIndices.push(...indices),
        onFailed: () => {},
        onStatsChange: () => {},
    });

    coordinator.start();
    await delay(400);

    assert(coordinator.isActive() === true, '轮询模式 start 后 active=true');
    assert(translatedIndices.length > 0, `轮询模式触发翻译 (翻译了 ${translatedIndices.length} 条)`);
    coordinator.stop();
    assert(coordinator.isActive() === false, '轮询模式 stop 后 active=false');
}

// 12. 轮询模式：currentTime 不变化且窗口已翻译完时不触发新 tick
{
    chromeMock.resetCallCount();
    const mockMediaEngine = {
        getCurrentTime: () => 0,
        getPlaybackRate: () => 1,
    };
    const subtitles = createMockSubtitles(5);

    const coordinator = createTranslateCoordinator({
        getVideoElement: () => null,
        getMediaEngine: () => mockMediaEngine,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' }),
        onTranslated: () => {},
        onFailed: () => {},
        onStatsChange: () => {},
    });

    coordinator.start();
    await delay(500);
    const stats = coordinator.getState().getStats(5);
    assert(stats.translated === 5, `窗口内 5 条全部翻译 (实际: ${stats.translated})`);

    chromeMock.resetCallCount();
    await delay(600);
    assert(chromeMock.getCallCount() === 0, `全量翻译后 currentTime 不变化时不触发新 tick (实际调用: ${chromeMock.getCallCount()})`);
    coordinator.stop();
}

// 13. 轮询模式：currentTime 变化后触发新 tick
{
    let currentTime = 10;
    const mockMediaEngine = {
        getCurrentTime: () => currentTime,
        getPlaybackRate: () => 1,
    };
    const subtitles = createMockSubtitles(50);
    const translatedIndices = [];

    const coordinator = createTranslateCoordinator({
        getVideoElement: () => null,
        getMediaEngine: () => mockMediaEngine,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' }),
        onTranslated: (indices) => translatedIndices.push(...indices),
        onFailed: () => {},
        onStatsChange: () => {},
    });

    coordinator.start();
    await delay(400);
    const firstCount = translatedIndices.length;

    currentTime = 15;
    await delay(400);
    const secondCount = translatedIndices.length;

    assert(secondCount > firstCount, `currentTime 变化后触发新 tick (${firstCount} → ${secondCount})`);
    coordinator.stop();
}

// 14. 无 video 且无 mediaEngine 时 start 不抛异常
{
    const coordinator = createTranslateCoordinator({
        getVideoElement: () => null,
        getMediaEngine: () => null,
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
    assert(noError, '无 video 且无 mediaEngine 时 start 不抛异常');
    assert(coordinator.isActive() === false, '无 video 且无 mediaEngine 时 active 保持 false');
}

// 15. 2x 速度前瞻 60s
{
    const video = createMockVideo(100, 2);
    const subtitles = createMockSubtitles(200, 1000);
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
    await delay(200);

    assert(translatedIndices.length > 0, `2x 速度窗口内字幕被翻译 (实际: ${translatedIndices.length})`);
    for (const idx of translatedIndices) {
        const ts = subtitles[idx].timestamp;
        assert(ts >= 95000 && ts <= 160000, `2x 字幕 ${idx} timestamp=${ts} 在窗口 [95000,160000] 内`);
    }
    coordinator.stop();
}

// 16. getState 返回状态机实例
{
    const video = createMockVideo(10, 1);
    const coordinator = createTranslateCoordinator({
        getVideoElement: () => video,
        getSubtitlesData: () => createMockSubtitles(10),
        getSettings: () => ({}),
        onTranslated: () => {},
        onFailed: () => {},
        onStatsChange: () => {},
    });

    const state = coordinator.getState();
    assert(typeof state.getStats === 'function', 'getState 返回状态机实例（有 getStats 方法）');
    assert(typeof state.markTranslating === 'function', 'getState 返回状态机实例（有 markTranslating 方法）');
    coordinator.stop();
}

const ok = printSummary('T13.3 翻译协调器');
process.exit(ok ? 0 : 1);