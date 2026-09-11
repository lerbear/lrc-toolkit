// same-frame-channel.test.mjs — same-frame-channel 单元测试（O1 任务 1.3）
import { createSameFrameChannel, OVERLAY_MESSAGE_PREFIX, COMMAND_TIMEOUT_MS } from '../../src/overlay/modules/same-frame-channel.js';

if (typeof window === 'undefined') {
    globalThis.window = { addEventListener: () => {}, postMessage: () => {} };
}

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}

console.log('\n=== same-frame-channel 单元测试 ===\n');

const originalAddEventListener = window.addEventListener;
const originalPostMessage = window.postMessage;
const originalSetTimeout = global.setTimeout;

let messageHandler = null;
let lastPosted = null;
let postCount = 0;

window.addEventListener = (type, handler) => {
    if (type === 'message') messageHandler = handler;
};
window.postMessage = (data, origin) => {
    lastPosted = { data, origin };
    postCount++;
};

function emitMessage(data) {
    if (messageHandler) messageHandler({ source: window, data });
}

await (async () => {
    // --- send 发消息格式 + 响应 ---
    console.log('--- send 发消息格式 + 响应 ---');
    {
        postCount = 0;
        const { send } = createSameFrameChannel();
        const sendPromise = send('GET_TRACKS', { videoId: 'abc' });

        assert(postCount === 1, `send 触发 1 次 postMessage (实际 ${postCount})`);
        assert(lastPosted.data.type === '__OVERLAY_REQUEST__GET_TRACKS', `type 前缀正确 (实际 ${lastPosted.data.type})`);
        assert(lastPosted.data.payload && lastPosted.data.payload.videoId === 'abc', 'payload 透传');
        assert(lastPosted.data.source === 'overlay', 'source=overlay');
        assert(typeof lastPosted.data.requestId === 'string' && lastPosted.data.requestId.length > 0, 'requestId 非空');
        assert(lastPosted.origin === '*', 'origin=*');

        emitMessage({ type: '__OVERLAY_RESPONSE__GET_TRACKS', requestId: lastPosted.data.requestId, result: { tracks: [] }, ok: true });
        const res = await sendPromise;
        assert(res.ok === true, 'send 返回 ok=true');
        assert(res.result && Array.isArray(res.result.tracks), 'result 透传');
    }

    // --- send 超时降级 ---
    console.log('\n--- send 超时降级 ---');
    {
        global.setTimeout = (fn) => { fn(); return 0; };
        const { send } = createSameFrameChannel();
        const res = await send('NEVER_RESPOND');
        assert(res.ok === false, '超时返回 ok=false');
        assert(res.error === 'timeout', `超时 error='timeout' (实际 ${res.error})`);
        global.setTimeout = originalSetTimeout;
    }

    // --- send 响应 ok:false 传播 ---
    console.log('\n--- send 响应 ok:false ---');
    {
        const { send } = createSameFrameChannel();
        const sendPromise = send('FAIL_OP');
        emitMessage({ type: '__OVERLAY_RESPONSE__FAIL_OP', requestId: lastPosted.data.requestId, ok: false, error: 'NOT_FOUND' });
        const res = await sendPromise;
        assert(res.ok === false, 'ok=false 传播');
        assert(res.error === 'NOT_FOUND', 'error 传播');
    }

    // --- on 订阅与取消 ---
    console.log('\n--- on 订阅与取消 ---');
    {
        const { on } = createSameFrameChannel();
        let received = null;
        const unsubscribe = on('PUSH_EVENT', (result) => { received = result; });

        emitMessage({ type: '__OVERLAY_RESPONSE__PUSH_EVENT', result: { msg: 'hello' } });
        assert(received && received.msg === 'hello', 'on 收到广播消息');

        unsubscribe();
        received = null;
        emitMessage({ type: '__OVERLAY_RESPONSE__PUSH_EVENT', result: { msg: 'world' } });
        assert(received === null, '取消订阅后不再收到');
    }

    // --- on 多 handler ---
    console.log('\n--- on 多 handler ---');
    {
        const { on } = createSameFrameChannel();
        let count = 0;
        const unsub1 = on('MULTI', () => { count++; });
        const unsub2 = on('MULTI', () => { count++; });
        emitMessage({ type: '__OVERLAY_RESPONSE__MULTI', result: 1 });
        assert(count === 2, `两个 handler 都触发 (实际 ${count})`);
        unsub1(); unsub2();
    }

    // --- 非 RESPONSE 消息被忽略 ---
    console.log('\n--- 非 RESPONSE 消息被忽略 ---');
    {
        const { on } = createSameFrameChannel();
        let hit = false;
        const unsub = on('IGNORED', () => { hit = true; });
        emitMessage({ type: '__OTHER_PREFIX__IGNORED', result: 1 });
        assert(hit === false, '非 RESPONSE 前缀消息被忽略');
        unsub();
    }

    // --- 非同 frame 消息被忽略 ---
    console.log('\n--- 非同 frame 消息被忽略 ---');
    {
        const { on } = createSameFrameChannel();
        let hit = false;
        const unsub = on('CROSS', () => { hit = true; });
        if (messageHandler) messageHandler({ source: {}, data: { type: '__OVERLAY_RESPONSE__CROSS', result: 1 } });
        assert(hit === false, 'source!==window 的消息被忽略');
        unsub();
    }

    // --- 常量导出 ---
    console.log('\n--- 常量导出 ---');
    {
        assert(OVERLAY_MESSAGE_PREFIX === '__OVERLAY_', `OVERLAY_MESSAGE_PREFIX 正确 (实际 ${OVERLAY_MESSAGE_PREFIX})`);
        assert(COMMAND_TIMEOUT_MS === 5000, `COMMAND_TIMEOUT_MS=5000 (实际 ${COMMAND_TIMEOUT_MS})`);
    }
})();

window.addEventListener = originalAddEventListener;
window.postMessage = originalPostMessage;

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);
