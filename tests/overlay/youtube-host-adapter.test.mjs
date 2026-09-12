// youtube-host-adapter.test.mjs — youtube 宿主适配器单元测试（O2 任务 2.4）
import { createYouTubeHostAdapter } from '../../src/overlay/modules/youtube-host-adapter.js';
import { PLAYBACK_CONTROL_PORT_METHODS } from '../../src/modules/ports/playback-control-port.js';

if (typeof globalThis.location === 'undefined') globalThis.location = { href: 'https://www.youtube.com/watch?v=abc' };
if (typeof globalThis.document === 'undefined') globalThis.document = { title: 'YouTube Video' };

let pass = 0, fail = 0;
function assert(cond, msg) { if (cond) { pass++; console.log(`  ✅ ${msg}`); } else { fail++; console.error(`  ❌ ${msg}`); } }

console.log('\n=== youtube-host-adapter 单元测试 ===\n');

function makeVideoEl(overrides = {}) {
    return {
        currentTime: 15.3, duration: 200, paused: true, muted: true,
        volume: 0.5, playbackRate: 1, readyState: 4,
        addEventListener: () => {}, removeEventListener: () => {},
        ...overrides,
    };
}
function makeChannel() {
    const sent = [];
    return { sent, channel: { send: (t, p) => { sent.push({ type: t, payload: p }); return Promise.resolve({ ok: true }); }, on: () => () => {} } };
}

await (async () => {
    // --- 22 方法存在 ---
    console.log('--- 22 方法存在 ---');
    {
        const { channel } = makeChannel();
        const adapter = createYouTubeHostAdapter({ moviePlayer: null, videoEl: makeVideoEl(), channel });
        let count = 0;
        for (const m of PLAYBACK_CONTROL_PORT_METHODS) {
            if (typeof adapter[m] === 'function') count++;
            else console.error(`  ❌ ${m} 不存在`);
        }
        assert(count === PLAYBACK_CONTROL_PORT_METHODS.length, `22 方法全部存在 (${count}/${PLAYBACK_CONTROL_PORT_METHODS.length})`);
    }

    // --- 控制方法经 channel 调 #movie_player API ---
    console.log('\n--- 控制方法经 channel 调 #movie_player API ---');
    {
        const { sent, channel } = makeChannel();
        const adapter = createYouTubeHostAdapter({ moviePlayer: null, videoEl: makeVideoEl(), channel });
        await adapter.play();
        assert(sent[0]?.payload?.action === 'playVideo', 'play → playVideo');

        await adapter.pause();
        assert(sent[1]?.payload?.action === 'pauseVideo', 'pause → pauseVideo');

        await adapter.seekTo(60);
        assert(sent[2]?.payload?.action === 'seekTo' && sent[2]?.payload?.params?.time === 60, 'seekTo 带 time');

        await adapter.setCurrentTime(90);
        assert(sent[3]?.payload?.action === 'seekTo' && sent[3]?.payload?.params?.time === 90, 'setCurrentTime 等价 seekTo');
    }

    // --- togglePlay ---
    console.log('\n--- togglePlay ---');
    {
        const { sent, channel } = makeChannel();
        const adapter = createYouTubeHostAdapter({ moviePlayer: null, videoEl: makeVideoEl({ paused: true }), channel });
        await adapter.togglePlay();
        assert(sent[0]?.payload?.action === 'playVideo', 'paused=true → playVideo');
    }

    // --- setPlaybackRate/setVolume/setMuted 经 channel ---
    console.log('\n--- setPlaybackRate/setVolume/setMuted 经 channel ---');
    {
        const { sent, channel } = makeChannel();
        const adapter = createYouTubeHostAdapter({ moviePlayer: null, videoEl: makeVideoEl(), channel });
        adapter.setPlaybackRate(2);
        assert(sent[0]?.payload?.action === 'setPlaybackRate' && sent[0]?.payload?.params?.rate === 2, 'setPlaybackRate 经 channel');

        adapter.setVolume(0.7);
        assert(sent[1]?.payload?.action === 'setVolume' && sent[1]?.payload?.params?.volume === 0.7, 'setVolume 经 channel');

        adapter.setMuted(true);
        assert(sent[2]?.payload?.action === 'mute', 'setMuted(true) → mute');
        adapter.setMuted(false);
        assert(sent[3]?.payload?.action === 'unMute', 'setMuted(false) → unMute');
    }

    // --- getCurrentTime 优先读 videoEl.currentTime ---
    console.log('\n--- getCurrentTime 优先读 videoEl.currentTime ---');
    {
        const { channel } = makeChannel();
        const adapter = createYouTubeHostAdapter({ moviePlayer: null, videoEl: makeVideoEl({ currentTime: 42 }), channel });
        assert(adapter.getCurrentTime() === 42, `getCurrentTime 直接读 videoEl (实际 ${adapter.getCurrentTime()})`);
    }

    // --- 读取方法直接读 videoEl ---
    console.log('\n--- 读取方法直接读 videoEl ---');
    {
        const { channel } = makeChannel();
        const adapter = createYouTubeHostAdapter({ moviePlayer: null, videoEl: makeVideoEl(), channel });
        assert(adapter.getDuration() === 200, 'getDuration=200');
        assert(adapter.isPaused() === true, 'isPaused=true');
        assert(adapter.hasMedia() === true, 'hasMedia=true');
        assert(adapter.getVolume() === 0.5, 'getVolume=0.5');
        assert(adapter.isMuted() === true, 'isMuted=true');
    }

    // --- getMediaMeta type=youtube ---
    console.log('\n--- getMediaMeta type=youtube ---');
    {
        const { channel } = makeChannel();
        const adapter = createYouTubeHostAdapter({ moviePlayer: null, videoEl: makeVideoEl(), channel });
        const meta = adapter.getMediaMeta();
        assert(meta.type === 'youtube', 'type=youtube');
        assert(meta.currentUrl === 'https://www.youtube.com/watch?v=abc', 'currentUrl=location.href');
    }

    // --- 视频未就绪安全默认值 ---
    console.log('\n--- 视频未就绪安全默认值 ---');
    {
        const { channel } = makeChannel();
        const adapter = createYouTubeHostAdapter({ moviePlayer: null, videoEl: null, channel });
        assert(adapter.getCurrentTime() === 0, 'videoEl=null getCurrentTime=0');
        assert(adapter.isPaused() === true, 'videoEl=null isPaused=true');
        assert(adapter.hasMedia() === false, 'videoEl=null hasMedia=false');
    }
})();

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);