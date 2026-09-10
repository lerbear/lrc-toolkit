// media-engine-adapter.test.mjs — C3 适配器单元测试
import { createMediaEngineAdapter } from '../src/player/adapters/media-engine-adapter.js';
import { PLAYBACK_CONTROL_PORT } from '../src/modules/ports/port-token.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}

console.log('\n=== C3: media-engine-adapter 测试 ===\n');

function createMockMediaEngine(overrides = {}) {
    return {
        type: 'native',
        nativeEl: null,
        mediaTitle: 'test',
        currentUrl: 'blob:test',
        currentFile: null,
        currentBlobUrl: 'blob:test',
        loadMedia(url, title, file, autoplay) { this._calls.loadMedia = { url, title, file, autoplay }; },
        stop() { this._calls.stop = true; },
        hasMedia() { return true; },
        getCurrentTime() { return 12.5; },
        getDuration() { return 120; },
        setCurrentTime(t) { this._calls.setCurrentTime = t; },
        seekTo(t) { this._calls.seekTo = t; },
        play() { this._calls.play = true; },
        pause() { this._calls.pause = true; },
        togglePlay() { this._calls.togglePlay = true; },
        isPaused() { return false; },
        getVolume() { return 0.8; },
        setVolume(v) { this._calls.setVolume = v; },
        isMuted() { return false; },
        setMuted(m) { this._calls.setMuted = m; },
        setPlaybackRate(r) { this._calls.setPlaybackRate = r; },
        getPlaybackRate() { return 1.5; },
        getVideoElement() { return null; },
        _calls: {},
        ...overrides,
    };
}

console.log('--- 契约令牌 ---');
{
    const mock = createMockMediaEngine();
    const adapter = createMediaEngineAdapter(mock);
    assert(adapter[PLAYBACK_CONTROL_PORT] === true, '适配器带 PLAYBACK_CONTROL_PORT 令牌');
}

console.log('\n--- 方法委托 ---');
{
    const mock = createMockMediaEngine();
    const adapter = createMediaEngineAdapter(mock);

    adapter.play();
    assert(mock._calls.play === true, 'play 委托');
    adapter.pause();
    assert(mock._calls.pause === true, 'pause 委托');
    adapter.togglePlay();
    assert(mock._calls.togglePlay === true, 'togglePlay 委托');
    adapter.seekTo(50);
    assert(mock._calls.seekTo === 50, 'seekTo 委托');
    adapter.setCurrentTime(30);
    assert(mock._calls.setCurrentTime === 30, 'setCurrentTime 委托');
    adapter.setPlaybackRate(2);
    assert(mock._calls.setPlaybackRate === 2, 'setPlaybackRate 委托');
    adapter.setVolume(0.5);
    assert(mock._calls.setVolume === 0.5, 'setVolume 委托');
    adapter.setMuted(true);
    assert(mock._calls.setMuted === true, 'setMuted 委托');
    adapter.stop();
    assert(mock._calls.stop === true, 'stop 委托');
}

console.log('\n--- 返回值委托 ---');
{
    const mock = createMockMediaEngine();
    const adapter = createMediaEngineAdapter(mock);
    assert(adapter.getCurrentTime() === 12.5, 'getCurrentTime 返回值');
    assert(adapter.getDuration() === 120, 'getDuration 返回值');
    assert(adapter.isPaused() === false, 'isPaused 返回值');
    assert(adapter.hasMedia() === true, 'hasMedia 返回值');
    assert(adapter.getVolume() === 0.8, 'getVolume 返回值');
    assert(adapter.isMuted() === false, 'isMuted 返回值');
    assert(adapter.getPlaybackRate() === 1.5, 'getPlaybackRate 返回值');
}

console.log('\n--- getMediaMeta 聚合 ---');
{
    const mock = createMockMediaEngine();
    const adapter = createMediaEngineAdapter(mock);
    const meta = adapter.getMediaMeta();
    assert(meta.currentUrl === 'blob:test', 'meta.currentUrl');
    assert(meta.mediaTitle === 'test', 'meta.mediaTitle');
    assert(meta.type === 'native', 'meta.type');
    assert(meta.currentBlobUrl === 'blob:test', 'meta.currentBlobUrl');
}

console.log('\n--- 安全默认值（异常时）---');
{
    const brokenEngine = {
        getCurrentTime() { throw new Error('not init'); },
        getDuration() { throw new Error('not init'); },
        isPaused() { throw new Error('not init'); },
        hasMedia() { throw new Error('not init'); },
        getVolume() { throw new Error('not init'); },
        isMuted() { throw new Error('not init'); },
        getPlaybackRate() { throw new Error('not init'); },
        getVideoElement() { throw new Error('not init'); },
    };
    const adapter = createMediaEngineAdapter(brokenEngine);
    assert(adapter.getCurrentTime() === 0, '异常时 getCurrentTime→0');
    assert(adapter.getDuration() === 0, '异常时 getDuration→0');
    assert(adapter.isPaused() === true, '异常时 isPaused→true');
    assert(adapter.hasMedia() === false, '异常时 hasMedia→false');
    assert(adapter.getVolume() === 1, '异常时 getVolume→1');
    assert(adapter.isMuted() === false, '异常时 isMuted→false');
    assert(adapter.getPlaybackRate() === 1, '异常时 getPlaybackRate→1');
    assert(adapter.getVideoElement() === null, '异常时 getVideoElement→null');
}

console.log('\n--- subscribe / cancel ---');
{
    const mock = createMockMediaEngine();
    const adapter = createMediaEngineAdapter(mock);
    let received = null;
    const unsub = adapter.subscribe((state) => { received = state; });
    adapter._notifyStateChange();
    assert(received !== null, 'subscribe 收到状态');
    assert(received.paused === false, '状态 paused 正确');
    assert(received.currentTime === 12.5, '状态 currentTime 正确');
    unsub();
    received = null;
    adapter._notifyStateChange();
    assert(received === null, 'cancel 后不再收到');
}

console.log('\n--- loadMedia 委托 ---');
{
    const mock = createMockMediaEngine();
    const adapter = createMediaEngineAdapter(mock);
    adapter.loadMedia('url', 'title', null, false);
    assert(mock._calls.loadMedia.url === 'url', 'loadMedia url 委托');
    assert(mock._calls.loadMedia.autoplay === false, 'loadMedia autoplay 委托');
}

console.log(`\n=== 结果: ${pass} pass, ${fail} fail ===`);
if (fail > 0) process.exit(1);