// integration-seek.test.js - T14.6 跳转后窗口覆盖集成测试
// seeked 事件 → 新窗口覆盖 → 翻译新位置字幕
import { setupChromeMock, createMockVideo, createMockSubtitles, delay, assert, printSummary } from './test-helper.js';
import { createTranslateCoordinator } from '../src/modules/translate-coordinator.js';

setupChromeMock();

console.log('\n=== T14.6: 跳转后窗口覆盖集成测试 ===');

// 1. seeked 事件触发新窗口翻译
{
    const video = createMockVideo(10, 1);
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
    video.emit('timeupdate');
    await delay(350);
    const firstBatch = new Set(translatedIndices);

    video.currentTime = 60;
    video.emit('seeked');
    await delay(350);
    const secondBatch = translatedIndices.filter(idx => !firstBatch.has(idx));

    assert(secondBatch.length > 0, `seek 后翻译新位置字幕 ${secondBatch.length} 条`);
    for (const idx of secondBatch) {
        const ts = subtitles[idx].timestamp;
        assert(ts >= 55000 && ts <= 90000, `seek 后字幕 ${idx} ts=${ts} 在新窗口 [55000,90000] 内`);
    }
    coordinator.stop();
}

// 2. 跳转到已翻译区域不重复翻译
{
    const video = createMockVideo(10, 1);
    const subtitles = createMockSubtitles(50);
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

    video.emit('seeked');
    await delay(350);
    const secondCount = translatedIndices.length;

    assert(secondCount === firstCount, `跳转到已翻译区域不重复翻译 (前: ${firstCount}, 后: ${secondCount})`);
    coordinator.stop();
}

// 3. 跳转到远处位置翻译新窗口字幕
{
    const video = createMockVideo(0, 1);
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
    const firstBatch = new Set(translatedIndices);

    video.currentTime = 100;
    video.emit('seeked');
    await delay(350);
    const newTranslations = translatedIndices.filter(idx => !firstBatch.has(idx));

    assert(newTranslations.length > 0, `跳转到 100s 翻译新窗口字幕 ${newTranslations.length} 条`);
    for (const idx of newTranslations) {
        const ts = subtitles[idx].timestamp;
        assert(ts >= 95000 && ts <= 130000, `新窗口字幕 ${idx} ts=${ts} 在 [95000,130000] 内`);
    }
    coordinator.stop();
}

const ok = printSummary('T14.6 跳转后窗口覆盖');
process.exit(ok ? 0 : 1);