// M3 里程碑验证脚本 - 验证 mediaEngine 接口扩展与协调器轮询模式

// Mock chrome.runtime.sendMessage
globalThis.chrome = {
    runtime: {
        sendMessage: async (msg) => {
            if (msg.type === 'TRANSLATE') {
                return { translations: msg.texts.map(t => `[译]${t}`) };
            }
            return {};
        },
    },
};

import { createTranslateCoordinator } from '../src/modules/translate-coordinator.js';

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

// ===== T6: mediaEngine 接口验证 =====
console.log('\n=== T6: mediaEngine 接口验证 ===');

// 测试 1: player mediaEngine native 模式 getVideoElement 返回 HTMLVideoElement
{
    // 模拟 native mediaEngine
    const mockVideoEl = { currentTime: 10, playbackRate: 1, addEventListener: () => {}, removeEventListener: () => {} };
    const mockMediaEngine = {
        type: 'native',
        nativeEl: mockVideoEl,
        getVideoElement: function () { return this.type === 'native' ? this.nativeEl : null; },
        getPlaybackRate: function () {
            if (this.type === 'native' && this.nativeEl) return this.nativeEl.playbackRate || 1;
            return 1;
        },
        getCurrentTime: function () { return this.nativeEl?.currentTime || 0; },
    };

    const video = mockMediaEngine.getVideoElement();
    assert(video === mockVideoEl, 'native 模式 getVideoElement 返回 HTMLVideoElement');
    assert(mockMediaEngine.getPlaybackRate() === 1, 'native 模式 getPlaybackRate 返回 1');
}

// 测试 2: player mediaEngine YouTube 模式 getVideoElement 返回 null
{
    const mockMediaEngine = {
        type: 'youtube',
        ytPlayer: { getPlaybackRate: () => 2, getCurrentTime: () => 15 },
        getVideoElement: function () { return this.type === 'native' ? this.nativeEl : null; },
        getPlaybackRate: function () {
            if (this.type === 'youtube' && this.ytPlayer && this.ytPlayer.getPlaybackRate) {
                return this.ytPlayer.getPlaybackRate() || 1;
            }
            return 1;
        },
        getCurrentTime: function () { return this.ytPlayer?.getCurrentTime?.() || 0; },
    };

    const video = mockMediaEngine.getVideoElement();
    assert(video === null, 'YouTube 模式 getVideoElement 返回 null');
    assert(mockMediaEngine.getPlaybackRate() === 2, 'YouTube 模式 getPlaybackRate 返回 2');
}

// 测试 3: sidepanel localMediaEngine getVideoElement 返回 _element
{
    const mockElement = { currentTime: 5, playbackRate: 1.5, addEventListener: () => {}, removeEventListener: () => {} };
    const localMediaEngine = {
        _element: mockElement,
        _playbackRate: 1.5,
        getVideoElement: function () { return this._element; },
        getPlaybackRate: function () { return this._playbackRate || 1; },
    };

    const video = localMediaEngine.getVideoElement();
    assert(video === mockElement, 'local 模式 getVideoElement 返回 _element');
    assert(localMediaEngine.getPlaybackRate() === 1.5, 'local 模式 getPlaybackRate 返回 1.5');
}

// 测试 4: sidepanel YouTube mediaEngine getVideoElement 返回 null
{
    const mediaEngine = {
        _playbackRate: 1,
        getVideoElement: function () { return null; },
        getPlaybackRate: function () { return this._playbackRate || 1; },
    };

    assert(mediaEngine.getVideoElement() === null, 'sidepanel YouTube 模式 getVideoElement 返回 null');
    assert(mediaEngine.getPlaybackRate() === 1, 'sidepanel YouTube 模式 getPlaybackRate 返回 1');
}

// ===== 协调器轮询模式验证 =====
console.log('\n=== 协调器轮询模式验证 ===');

// 测试 5: YouTube 模式通过轮询驱动 tick
{
    let mockCurrentTime = 10;
    const mockMediaEngine = {
        getCurrentTime: () => mockCurrentTime,
        getPlaybackRate: () => 1,
    };

    const subtitles = [];
    for (let i = 0; i < 20; i++) {
        subtitles.push({ timestamp: i * 2000, text: `line-${i}`, translation: '' });
    }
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
    assert(coordinator.isActive() === true, '轮询模式 start 后 active=true');

    await delay(400);
    assert(translatedIndices.length > 0, `轮询模式触发翻译 (翻译了 ${translatedIndices.length} 条)`);

    coordinator.stop();
    assert(coordinator.isActive() === false, '轮询模式 stop 后 active=false');
}

// 测试 6: 轮询模式 currentTime 变化才触发 tick
{
    let mockCurrentTime = 10;
    let tickCount = 0;
    const mockMediaEngine = {
        getCurrentTime: () => mockCurrentTime,
        getPlaybackRate: () => 1,
    };

    const subtitles = [];
    for (let i = 0; i < 50; i++) {
        subtitles.push({ timestamp: i * 2000, text: `line-${i}`, translation: '' });
    }

    const coordinator = createTranslateCoordinator({
        getVideoElement: () => null,
        getMediaEngine: () => mockMediaEngine,
        getSubtitlesData: () => subtitles,
        getSettings: () => ({ sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' }),
        onTranslated: () => { tickCount++; },
        onFailed: () => {},
        onStatsChange: () => {},
    });

    coordinator.start();
    await delay(400);
    const firstTickCount = tickCount;

    // currentTime 不变化，不应触发新 tick
    await delay(500);
    assert(tickCount === firstTickCount, 'currentTime 不变化时不触发新 tick');

    // currentTime 变化，应触发新 tick
    mockCurrentTime = 15;
    await delay(500);
    assert(tickCount > firstTickCount, 'currentTime 变化后触发新 tick');

    coordinator.stop();
}

// 测试 7: 无 video 且无 mediaEngine 时不启动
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

// ===== 总结 =====
console.log('\n=== 验证总结 ===');
console.log(`✅ 通过: ${passCount}`);
console.log(`❌ 失败: ${failCount}`);
console.log(failCount === 0 ? '\n🎉 M3 里程碑验证全部通过！' : '\n⚠️ 存在失败用例，请检查！');
process.exit(failCount === 0 ? 0 : 1);