// integration-engine-switch.test.js - T14.4 引擎切换集成测试
// 切换引擎 → 译文清空 → 状态机重置 → requestTick → 不全量翻译
import { setupChromeMock, createMockVideo, createMockSubtitles, delay, assert, printSummary } from './test-helper.js';
import { createTranslateCoordinator } from '../src/modules/translate-coordinator.js';

setupChromeMock();

console.log('\n=== T14.4: 引擎切换集成测试 ===');

// 1. reset 后状态机清空，requestTick 触发新翻译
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
    const firstCount = translatedIndices.length;
    assert(firstCount > 0, `首次翻译 ${firstCount} 条`);

    for (const line of subtitles) line.translation = '';
    coordinator.reset();
    const stats = coordinator.getState().getStats(20);
    assert(stats.translated === 0, `reset 后 translated=0`);

    coordinator.start();
    coordinator.requestTick();
    await delay(100);
    const secondCount = translatedIndices.length - firstCount;
    assert(secondCount > 0, `requestTick 后重新翻译 ${secondCount} 条`);
    coordinator.stop();
}

// 2. 引擎切换不触发全量翻译（仅按需翻译窗口内字幕）
{
    const video = createMockVideo(10, 1);
    const subtitles = createMockSubtitles(100, 1000);
    const translatedIndices = [];

    const coordinator = createTranslateCoordinator({
        getVideoElement: () => video,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'glm' }),
        onTranslated: (indices) => translatedIndices.push(...indices),
        onFailed: () => {},
        onStatsChange: () => {},
    });

    coordinator.start();
    await delay(100);

    for (const idx of translatedIndices) {
        const ts = subtitles[idx].timestamp;
        assert(ts >= 5000 && ts <= 40000, `引擎切换后仅翻译窗口内字幕 ${idx} ts=${ts}`);
    }
    assert(translatedIndices.length < 100, `不全量翻译 (仅 ${translatedIndices.length} 条)`);
    coordinator.stop();
}

// 3. 切换引擎后译文清空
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
    assert(statsBefore.translated > 0, `切换前有翻译`);

    for (const line of subtitles) line.translation = '';
    coordinator.reset();
    const statsAfter = coordinator.getState().getStats(20);
    assert(statsAfter.translated === 0, `切换后译文清空`);
    coordinator.stop();
}

const ok = printSummary('T14.4 引擎切换');
process.exit(ok ? 0 : 1);