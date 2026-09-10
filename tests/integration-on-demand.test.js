// integration-on-demand.test.js - T14.1 按需翻译完整流程集成测试
// timeupdate → tick → 窗口计算 → 翻译 → 状态更新 → UI 更新
import { setupChromeMock, createMockVideo, createMockSubtitles, delay, assert, printSummary } from './test-helper.js';
import { createTranslateCoordinator } from '../src/modules/translate-coordinator.js';

setupChromeMock();

console.log('\n=== T14.1: 按需翻译完整流程集成测试 ===');

// 1. 完整流程：timeupdate → tick → 窗口 → 翻译 → 状态 → UI
{
    const video = createMockVideo(20, 1);
    const subtitles = createMockSubtitles(50);
    const uiUpdates = [];

    const coordinator = createTranslateCoordinator({
        getVideoElement: () => video,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' }),
        onTranslated: (indices, translations) => uiUpdates.push({ indices, translations }),
        onFailed: () => {},
        onStatsChange: () => {},
    });

    coordinator.start();
    video.emit('timeupdate');
    await delay(100);

    const stats = coordinator.getState().getStats(50);
    assert(stats.translated > 0, `状态机记录翻译 ${stats.translated} 条`);
    assert(uiUpdates.length > 0, `UI 更新回调触发 ${uiUpdates.length} 次`);
    assert(uiUpdates[0].indices.length > 0, `UI 更新包含翻译索引`);
    assert(uiUpdates[0].translations.length > 0, `UI 更新包含译文内容`);

    for (const update of uiUpdates) {
        for (const idx of update.indices) {
            assert(subtitles[idx].translation !== '', `字幕 ${idx} 译文已写入`);
        }
    }
    coordinator.stop();
}

// 2. 窗口外字幕不被翻译
{
    const video = createMockVideo(10, 1);
    const subtitles = createMockSubtitles(100, 1000);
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

    for (const idx of translatedIndices) {
        const ts = subtitles[idx].timestamp;
        assert(ts >= 5000 && ts <= 40000, `字幕 ${idx} ts=${ts} 在窗口 [5000,40000] 内`);
    }
    coordinator.stop();
}

// 3. 已翻译字幕不被重复翻译
{
    const video = createMockVideo(10, 1);
    const subtitles = createMockSubtitles(20);
    let translateCount = 0;

    const coordinator = createTranslateCoordinator({
        getVideoElement: () => video,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' }),
        onTranslated: (indices) => { translateCount += indices.length; },
        onFailed: () => {},
        onStatsChange: () => {},
    });

    coordinator.start();
    video.emit('timeupdate');
    await delay(100);
    const firstCount = translateCount;

    video.emit('timeupdate');
    await delay(100);
    const secondCount = translateCount;

    assert(secondCount === firstCount, `同窗口内已翻译字幕不重复翻译 (前: ${firstCount}, 后: ${secondCount})`);
    coordinator.stop();
}

const ok = printSummary('T14.1 按需翻译完整流程');
process.exit(ok ? 0 : 1);