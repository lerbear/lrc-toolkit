// integration-concurrent.test.js - T14.3 按需与全量并存集成测试
// 播放中点击"全文翻译" → 两者并发执行 → 共享状态机 → 无重复翻译同一条字幕
import { setupChromeMock, createMockVideo, createMockSubtitles, delay, assert, printSummary } from './test-helper.js';
import { createTranslateCoordinator } from '../src/modules/translate-coordinator.js';
import { translateAllBatch } from '../src/modules/translate-batch.js';

setupChromeMock();

console.log('\n=== T14.3: 按需与全量并存集成测试 ===');

// 1. 共享状态机：按需翻译锁定的条目全量翻译跳过
{
    const video = createMockVideo(10, 1);
    const subtitles = createMockSubtitles(50);
    const onDemandIndices = [];

    const coordinator = createTranslateCoordinator({
        getVideoElement: () => video,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' }),
        onTranslated: (indices) => onDemandIndices.push(...indices),
        onFailed: () => {},
        onStatsChange: () => {},
    });

    coordinator.start();
    video.emit('timeupdate');
    await delay(100);

    const onDemandSet = new Set(onDemandIndices);
    const sharedState = coordinator.getState();

    const result = await translateAllBatch({
        subtitlesData: subtitles,
        state: sharedState,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
    });

    const totalTranslated = onDemandIndices.length + result.translated;
    assert(totalTranslated === 50, `按需 + 全量 = 50 条全部翻译 (按需: ${onDemandIndices.length}, 全量: ${result.translated})`);

    for (const idx of onDemandIndices) {
        assert(subtitles[idx].translation !== '', `按需翻译的字幕 ${idx} 有译文`);
    }
    coordinator.stop();
}

// 2. 并发不重复翻译同一条字幕
{
    const video = createMockVideo(10, 1);
    const subtitles = createMockSubtitles(30);
    const allTranslatedIndices = [];

    const coordinator = createTranslateCoordinator({
        getVideoElement: () => video,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' }),
        onTranslated: (indices) => allTranslatedIndices.push(...indices),
        onFailed: () => {},
        onStatsChange: () => {},
    });

    coordinator.start();
    video.emit('timeupdate');

    const fullTranslatePromise = translateAllBatch({
        subtitlesData: subtitles,
        state: coordinator.getState(),
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
    });

    await delay(100);
    const result = await fullTranslatePromise;

    const allIndices = [...allTranslatedIndices];
    const uniqueIndices = new Set(allIndices);
    assert(allIndices.length === uniqueIndices.size, `无重复翻译 (总: ${allIndices.length}, 去重: ${uniqueIndices.size})`);

    coordinator.stop();
}

// 3. 全量翻译完成后按需翻译不重复
{
    const video = createMockVideo(10, 1);
    const subtitles = createMockSubtitles(30);
    const coordinator = createTranslateCoordinator({
        getVideoElement: () => video,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' }),
        onTranslated: () => {},
        onFailed: () => {},
        onStatsChange: () => {},
    });

    await translateAllBatch({
        subtitlesData: subtitles,
        state: coordinator.getState(),
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
        forceRetranslate: false,
    });

    const statsBefore = coordinator.getState().getStats(30);
    assert(statsBefore.translated === 30, `全量翻译后 30 条已翻译`);

    coordinator.start();
    video.emit('timeupdate');
    await delay(100);

    const statsAfter = coordinator.getState().getStats(30);
    assert(statsAfter.translated === 30, `按需翻译不重复已翻译条目 (前: ${statsBefore.translated}, 后: ${statsAfter.translated})`);
    coordinator.stop();
}

const ok = printSummary('T14.3 按需与全量并存');
process.exit(ok ? 0 : 1);