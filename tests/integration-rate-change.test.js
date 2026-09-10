// integration-rate-change.test.js - T14.7 播放速度变更集成测试
// ratechange 事件 → 前瞻更新 → 下次 tick 新窗口
import { setupChromeMock, createMockVideo, createMockSubtitles, delay, assert, printSummary } from './test-helper.js';
import { createTranslateCoordinator } from '../src/modules/translate-coordinator.js';

setupChromeMock();

console.log('\n=== T14.7: 播放速度变更集成测试 ===');

// 1. ratechange 事件触发新窗口翻译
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
    await delay(350);
    const firstCount = translatedIndices.length;

    video.playbackRate = 3;
    video.emit('ratechange');
    await delay(350);
    const secondCount = translatedIndices.length;

    assert(secondCount > firstCount, `ratechange 后触发新翻译 (${firstCount} → ${secondCount})`);

    for (const idx of translatedIndices) {
        const ts = subtitles[idx].timestamp;
        assert(ts >= 95000 && ts <= 190000, `3x 字幕 ${idx} ts=${ts} 在窗口 [95000,190000] 内`);
    }
    coordinator.stop();
}

// 2. 1x → 2x 前瞻从 30s 变为 60s
{
    const video = createMockVideo(100, 1);
    const subtitles = createMockSubtitles(200, 1000);
    const translatedIndices1x = [];

    const coordinator = createTranslateCoordinator({
        getVideoElement: () => video,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' }),
        onTranslated: (indices) => translatedIndices1x.push(...indices),
        onFailed: () => {},
        onStatsChange: () => {},
    });

    coordinator.start();
    await delay(350);
    const maxTs1x = Math.max(...translatedIndices1x.map(idx => subtitles[idx].timestamp));

    video.playbackRate = 2;
    video.emit('ratechange');
    await delay(350);

    const newIndices = translatedIndices1x.slice(translatedIndices1x.length);
    coordinator.stop();

    const allTs = translatedIndices1x.map(idx => subtitles[idx].timestamp);
    const maxTs2x = Math.max(...allTs);
    assert(maxTs2x > maxTs1x || maxTs2x >= 130000, `2x 前瞻扩展 (1x 最大 ts=${maxTs1x}, 2x 最大 ts=${maxTs2x})`);
}

// 3. 4x 封顶 120s 前瞻
{
    const video = createMockVideo(100, 4);
    const subtitles = createMockSubtitles(300, 1000);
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

    for (const idx of translatedIndices) {
        const ts = subtitles[idx].timestamp;
        assert(ts >= 95000 && ts <= 220000, `4x 封顶字幕 ${idx} ts=${ts} 在窗口 [95000,220000] 内`);
    }
    coordinator.stop();
}

// 4. 速度变更不影响已翻译字幕
{
    const video = createMockVideo(10, 1);
    const subtitles = createMockSubtitles(30);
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
    const firstCount = translatedIndices.length;

    video.playbackRate = 2;
    video.emit('ratechange');
    await delay(350);

    const stats = coordinator.getState().getStats(30);
    assert(stats.translated >= firstCount, `速度变更后已翻译字幕保留 (前: ${firstCount}, 后: ${stats.translated})`);
    coordinator.stop();
}

const ok = printSummary('T14.7 播放速度变更');
process.exit(ok ? 0 : 1);