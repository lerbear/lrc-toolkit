// host-adapter-factory.test.mjs — 宿主适配器工厂单元测试（O2 任务 2.4）
import { createHostAdapter } from '../../src/overlay/modules/host-adapter-factory.js';
import { PLAYBACK_CONTROL_PORT_METHODS } from '../../src/modules/ports/playback-control-port.js';

if (typeof globalThis.location === 'undefined') globalThis.location = { href: 'about:blank' };
if (typeof globalThis.document === 'undefined') globalThis.document = { title: '', getElementById: () => null };

let pass = 0, fail = 0;
function assert(cond, msg) { if (cond) { pass++; console.log(`  ✅ ${msg}`); } else { fail++; console.error(`  ❌ ${msg}`); } }

console.log('\n=== host-adapter-factory 单元测试 ===\n');

function makeVideoEl() {
    return { currentTime: 0, duration: 0, paused: true, muted: false, volume: 1, playbackRate: 1, readyState: 0, addEventListener: () => {}, removeEventListener: () => {} };
}
function makePlatform(site, videoEl = null) {
    return { getSite: () => site, getVideoElement: () => videoEl };
}
function makeChannel() {
    return { send: () => Promise.resolve({ ok: true }), on: () => () => {} };
}

// --- bilibili 平台创建 bilibili 适配器 ---
console.log('--- bilibili 平台 ---');
{
    const videoEl = makeVideoEl();
    const platform = makePlatform('bilibili', videoEl);
    const channel = makeChannel();
    const adapter = createHostAdapter(platform, channel);
    assert(adapter !== null, 'bilibili 平台返回非 null');
    assert(typeof adapter.play === 'function', '返回适配器含 play 方法');
    assert(adapter.getVideoElement() === videoEl, '适配器绑定 videoEl');
    const meta = adapter.getMediaMeta();
    assert(meta.type === 'native', 'bilibili 适配器 type=native');
}

// --- youtube 平台创建 youtube 适配器 ---
console.log('\n--- youtube 平台 ---');
{
    const videoEl = makeVideoEl();
    const platform = makePlatform('youtube', videoEl);
    const channel = makeChannel();
    const adapter = createHostAdapter(platform, channel);
    assert(adapter !== null, 'youtube 平台返回非 null');
    assert(typeof adapter.play === 'function', '返回适配器含 play 方法');
    const meta = adapter.getMediaMeta();
    assert(meta.type === 'youtube', 'youtube 适配器 type=youtube');
}

// --- 不支持平台返回 null ---
console.log('\n--- 不支持平台 ---');
{
    const platform = makePlatform('unknown', makeVideoEl());
    const channel = makeChannel();
    const adapter = createHostAdapter(platform, channel);
    assert(adapter === null, 'unknown 平台返回 null');
}

// --- null platform 返回 null ---
console.log('\n--- null platform ---');
{
    const adapter = createHostAdapter(null, makeChannel());
    assert(adapter === null, 'null platform 返回 null');
}

// --- 22 方法契约完整 ---
console.log('\n--- 22 方法契约完整 ---');
{
    const platform = makePlatform('bilibili', makeVideoEl());
    const adapter = createHostAdapter(platform, makeChannel());
    let count = 0;
    for (const m of PLAYBACK_CONTROL_PORT_METHODS) {
        if (typeof adapter[m] === 'function') count++;
    }
    assert(count === 22, `工厂创建的适配器 22 方法完整 (${count}/22)`);
}

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);