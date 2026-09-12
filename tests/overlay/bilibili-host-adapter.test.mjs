// bilibili-host-adapter.test.mjs — bilibili 宿主适配器单元测试（O2 任务 2.4）
import { createBilibiliHostAdapter } from '../../src/overlay/modules/bilibili-host-adapter.js';
import { PLAYBACK_CONTROL_PORT_METHODS } from '../../src/modules/ports/playback-control-port.js';

if (typeof globalThis.location === 'undefined') globalThis.location = { href: 'https://www.bilibili.com/video/BV1xx' };
if (typeof globalThis.document === 'undefined') globalThis.document = { title: '测试视频' };

let pass = 0, fail = 0;
function assert(cond, msg) { if (cond) { pass++; console.log(`  ✅ ${msg}`); } else { fail++; console.error(`  ❌ ${msg}`); } }

console.log('\n=== bilibili-host-adapter 单元测试 ===\n');

function makeVideoEl(overrides = {}) {
    return {
        currentTime: 10.5, duration: 120, paused: false, muted: false,
        volume: 0.8, playbackRate: 1.5, readyState: 4,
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
        const adapter = createBilibiliHostAdapter({ videoEl: makeVideoEl(), channel });
        let count = 0;
        for (const m of PLAYBACK_CONTROL_PORT_METHODS) {
            if (typeof adapter[m] === 'function') count++;
            else console.error(`  ❌ ${m} 不存在`);
        }
        assert(count === PLAYBACK_CONTROL_PORT_METHODS.length, `22 方法全部存在 (${count}/${PLAYBACK_CONTROL_PORT_METHODS.length})`);
    }

    // --- 控制方法经 channel ---
    console.log('\n--- 控制方法经 channel ---');
    {
        const { sent, channel } = makeChannel();
        const adapter = createBilibiliHostAdapter({ videoEl: makeVideoEl(), channel });
        await adapter.play();
        assert(sent[0]?.type === 'PLAYER_COMMAND' && sent[0]?.payload?.action === 'play', 'play 经 channel 发 PLAYER_COMMAND');

        await adapter.pause();
        assert(sent[1]?.payload?.action === 'pause', 'pause 经 channel');

        await adapter.seekTo(30);
        assert(sent[2]?.payload?.action === 'seekTo' && sent[2]?.payload?.params?.time === 30, 'seekTo 经 channel 带时间');

        await adapter.setCurrentTime(50);
        assert(sent[3]?.payload?.action === 'seekTo' && sent[3]?.payload?.params?.time === 50, 'setCurrentTime 等价 seekTo');
    }

    // --- togglePlay ---
    console.log('\n--- togglePlay ---');
    {
        const { sent, channel } = makeChannel();
        const adapter = createBilibiliHostAdapter({ videoEl: makeVideoEl({ paused: true }), channel });
        await adapter.togglePlay();
        assert(sent[0]?.payload?.action === 'play', 'paused=true → togglePlay 发 play');
    }
    {
        const { sent, channel } = makeChannel();
        const adapter = createBilibiliHostAdapter({ videoEl: makeVideoEl({ paused: false }), channel });
        await adapter.togglePlay();
        assert(sent[0]?.payload?.action === 'pause', 'paused=false → togglePlay 发 pause');
    }

    // --- 读取方法直接读 videoEl ---
    console.log('\n--- 读取方法直接读 videoEl ---');
    {
        const { channel } = makeChannel();
        const adapter = createBilibiliHostAdapter({ videoEl: makeVideoEl(), channel });
        assert(adapter.getCurrentTime() === 10.5, `getCurrentTime=10.5 (实际 ${adapter.getCurrentTime()})`);
        assert(adapter.getDuration() === 120, `getDuration=120 (实际 ${adapter.getDuration()})`);
        assert(adapter.isPaused() === false, 'isPaused=false');
        assert(adapter.hasMedia() === true, 'hasMedia=true (readyState=4)');
        assert(adapter.getPlaybackRate() === 1.5, 'getPlaybackRate=1.5');
        assert(adapter.getVolume() === 0.8, 'getVolume=0.8');
        assert(adapter.isMuted() === false, 'isMuted=false');
        assert(adapter.getVideoElement() !== null, 'getVideoElement 返回 videoEl');
    }

    // --- 写入方法直接写 videoEl ---
    console.log('\n--- 写入方法直接写 videoEl ---');
    {
        const { channel } = makeChannel();
        const videoEl = makeVideoEl();
        const adapter = createBilibiliHostAdapter({ videoEl, channel });
        adapter.setPlaybackRate(2);
        assert(videoEl.playbackRate === 2, 'setPlaybackRate 写入 videoEl');
        adapter.setVolume(0.3);
        assert(videoEl.volume === 0.3, 'setVolume 写入 videoEl');
        adapter.setMuted(true);
        assert(videoEl.muted === true, 'setMuted 写入 videoEl');
    }

    // --- getMediaMeta ---
    console.log('\n--- getMediaMeta ---');
    {
        const { channel } = makeChannel();
        const adapter = createBilibiliHostAdapter({ videoEl: makeVideoEl(), channel });
        const meta = adapter.getMediaMeta();
        assert(meta.currentUrl === 'https://www.bilibili.com/video/BV1xx', 'currentUrl=location.href');
        assert(meta.mediaTitle === '测试视频', 'mediaTitle=document.title');
        assert(meta.type === 'native', 'type=native');
        assert(meta.currentFile === null && meta.currentBlobUrl === null, 'currentFile/currentBlobUrl=null');
    }

    // --- noop 方法 ---
    console.log('\n--- noop 方法 ---');
    {
        const { channel } = makeChannel();
        const adapter = createBilibiliHostAdapter({ videoEl: makeVideoEl(), channel });
        assert(adapter.getBlobUrl() === null, 'getBlobUrl=null');
        adapter.loadMedia(); adapter.setBlobUrl('x'); adapter.stop();
        assert(true, 'loadMedia/setBlobUrl/stop 不抛异常');
    }

    // --- subscribe ---
    console.log('\n--- subscribe ---');
    {
        const { channel } = makeChannel();
        const events = [];
        const videoEl = makeVideoEl({ addEventListener: (t, h) => events.push(t), removeEventListener: () => {} });
        const adapter = createBilibiliHostAdapter({ videoEl, channel });
        const unsub = adapter.subscribe(() => {});
        assert(events.includes('timeupdate') && events.includes('play') && events.includes('pause') && events.includes('ended'), 'subscribe 绑定 4 事件');
        unsub();
        assert(typeof unsub === 'function', 'subscribe 返回取消函数');
    }

    // --- 视频未就绪安全默认值 ---
    console.log('\n--- 视频未就绪安全默认值 ---');
    {
        const { channel } = makeChannel();
        const adapter = createBilibiliHostAdapter({ videoEl: null, channel });
        assert(adapter.getCurrentTime() === 0, 'videoEl=null getCurrentTime=0');
        assert(adapter.getDuration() === 0, 'videoEl=null getDuration=0');
        assert(adapter.isPaused() === true, 'videoEl=null isPaused=true');
        assert(adapter.hasMedia() === false, 'videoEl=null hasMedia=false');
        assert(adapter.getPlaybackRate() === 1, 'videoEl=null getPlaybackRate=1');
        assert(adapter.getVolume() === 0, 'videoEl=null getVolume=0');
        assert(adapter.isMuted() === false, 'videoEl=null isMuted=false');
        assert(adapter.getVideoElement() === null, 'videoEl=null getVideoElement=null');
        const unsub = adapter.subscribe(() => {});
        assert(typeof unsub === 'function', 'videoEl=null subscribe 返回 noop 取消函数');
    }

    // --- channel=null 安全 ---
    console.log('\n--- channel=null 安全 ---');
    {
        const adapter = createBilibiliHostAdapter({ videoEl: makeVideoEl(), channel: null });
        await adapter.play();
        await adapter.seekTo(10);
        assert(true, 'channel=null 控制方法不抛异常');
    }
})();

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);