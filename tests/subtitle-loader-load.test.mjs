// subtitle-loader-load.test.mjs — 加载流程集成测试（任务 5.4）
// mock chrome.runtime.sendMessage 模拟轨道获取 + 内容 fetch + 格式转换全链

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}

console.log('\n=== SubtitleLoader.load 集成测试 ===\n');

const TRACKS_RESP = {
    tracks: [{ languageCode: 'ja', name: '日语', url: 'https://aisubtitle.hdslb.com/test.json' }],
    bvid: 'BV1xx', aid: null, cid: 123,
};

function setupChrome(overrides = {}) {
    const handlers = {
        OVERLAY_GET_CAPTION_TRACKS: () => TRACKS_RESP,
        OVERLAY_FETCH_JSON3: () => ({ data: { body: [{ from: 1.5, to: 3.0, content: 'テスト' }] } }),
        BILIBILI_FETCH: () => ({ ok: true, text: JSON.stringify({ body: [{ from: 1.5, to: 3.0, content: 'テスト' }] }) }),
        ...overrides,
    };
    global.chrome = {
        runtime: {
            sendMessage: async (msg) => {
                const handler = handlers[msg.type];
                return handler ? handler(msg) : null;
            },
        },
    };
    return handlers;
}

// --- TC1: bilibili-json 经转换解析 ---
console.log('--- TC1: bilibili-json 经转换 ---');
{
    setupChrome();
    const { SubtitleLoader } = await import('../src/overlay/modules/subtitle-loader.js');
    const loader = new SubtitleLoader();
    const lines = await loader.load('BV1xx', { site: 'bilibili' });
    assert(lines.length > 0, `bilibili-json 解析得 ${lines.length} 行`);
    assert(lines[0].timestamp === 1500, `首行 timestamp=1500 (实际 ${lines[0].timestamp})`);
    assert(typeof lines[0].text === 'string' && lines[0].text.length > 0, '首行有文本');
    assert(Array.isArray(lines[0].words), '首行有 words 数组');
    const log = loader.logger.getLog();
    assert(log.some(e => e.stage === 'format-convert' && e.status === 'ok'), 'logger 记录格式转换成功');
}

// --- TC2: json3 直接解析 ---
console.log('\n--- TC2: json3 直接解析 ---');
{
    setupChrome({
        OVERLAY_FETCH_JSON3: () => ({ data: { events: [{ tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: 'hello' }] }] } }),
    });
    const { SubtitleLoader } = await import('../src/overlay/modules/subtitle-loader.js');
    const loader = new SubtitleLoader();
    const lines = await loader.load('BV1xx', { site: 'bilibili' });
    assert(lines.length > 0, `json3 解析得 ${lines.length} 行`);
    const log = loader.logger.getLog();
    assert(log.some(e => e.stage === 'format-convert' && e.extra?.from === 'json3'), 'logger 记录 json3 格式');
}

// --- TC3: 未知格式返回 OVERLAY_CONTENT_FORMAT_UNKNOWN ---
console.log('\n--- TC3: 未知格式 ---');
{
    setupChrome({
        OVERLAY_FETCH_JSON3: () => ({ data: { foo: 'bar' } }),
    });
    const { SubtitleLoader } = await import('../src/overlay/modules/subtitle-loader.js');
    const loader = new SubtitleLoader();
    const lines = await loader.load('BV1xx', { site: 'bilibili' });
    assert(lines.length === 0, `未知格式返回空 (实际 ${lines.length})`);
    const log = loader.logger.getLog();
    assert(log.some(e => e.errorCode === 'OVERLAY_CONTENT_FORMAT_UNKNOWN'), 'logger 记录 OVERLAY_CONTENT_FORMAT_UNKNOWN');
}

// --- TC4: MAIN world 成功不走降级 ---
console.log('\n--- TC4: MAIN world 成功 ---');
{
    let bgCalled = false;
    setupChrome({
        OVERLAY_FETCH_JSON3: () => ({ data: { body: [{ from: 0, to: 1, content: 'main-ok' }] } }),
        BILIBILI_FETCH: () => { bgCalled = true; return { ok: true, text: '{}' }; },
    });
    const { SubtitleLoader } = await import('../src/overlay/modules/subtitle-loader.js');
    const loader = new SubtitleLoader();
    const lines = await loader.load('BV1xx', { site: 'bilibili' });
    assert(lines.length > 0, 'MAIN world 成功解析');
    assert(!bgCalled, 'MAIN world 成功时不走 BG SW 降级');
    const log = loader.logger.getLog();
    assert(log.some(e => e.stage === 'content-fetch' && e.extra?.via === 'main-world'), 'logger 记录 main-world');
}

// --- TC5: MAIN world 失败走 BILIBILI_FETCH 降级 ---
console.log('\n--- TC5: MAIN world 失败 → BG SW 降级 ---');
{
    setupChrome({
        OVERLAY_FETCH_JSON3: () => ({ error: 'CORS' }),
        BILIBILI_FETCH: () => ({ ok: true, text: JSON.stringify({ body: [{ from: 2, to: 4, content: 'fallback' }] }) }),
    });
    const { SubtitleLoader } = await import('../src/overlay/modules/subtitle-loader.js');
    const loader = new SubtitleLoader();
    const lines = await loader.load('BV1xx', { site: 'bilibili' });
    assert(lines.length > 0, `BG SW 降级解析得 ${lines.length} 行`);
    const log = loader.logger.getLog();
    assert(log.some(e => e.stage === 'content-fetch' && e.extra?.via === 'bg-sw'), 'logger 记录 bg-sw 降级');
}

// --- TC6: 全链失败 ---
console.log('\n--- TC6: 全链失败 ---');
{
    setupChrome({
        OVERLAY_FETCH_JSON3: () => ({ error: 'CORS' }),
        BILIBILI_FETCH: () => ({ ok: false, error: 'network' }),
    });
    const { SubtitleLoader } = await import('../src/overlay/modules/subtitle-loader.js');
    const loader = new SubtitleLoader();
    const lines = await loader.load('BV1xx', { site: 'bilibili' });
    assert(lines.length === 0, `全链失败返回空 (实际 ${lines.length})`);
    const log = loader.logger.getLog();
    assert(log.some(e => e.errorCode === 'OVERLAY_CONTENT_FETCH_ALL_FAILED'), 'logger 记录 OVERLAY_CONTENT_FETCH_ALL_FAILED');
}

// --- TC7: 轨道为空经降级补全后成功 ---
console.log('\n--- TC7: 轨道补全 → 内容 fetch ---');
{
    setupChrome({
        OVERLAY_GET_CAPTION_TRACKS: () => ({ tracks: [], bvid: 'BV1xx', aid: null, cid: 0 }),
        BILIBILI_FETCH: (msg) => {
            if (msg.url.includes('/view')) {
                return { ok: true, text: JSON.stringify({ data: { cid: 999, subtitle: { list: [{ lan: 'ja', lan_doc: '日本語', subtitle_url: '//aisubtitle.hdslb.com/ja.json' }] } } }) };
            }
            if (msg.url.includes('aisubtitle.hdslb.com')) {
                return { ok: true, text: JSON.stringify({ body: [{ from: 0, to: 2, content: '補完後' }] }) };
            }
            return { ok: false };
        },
        OVERLAY_FETCH_JSON3: () => ({ error: 'CORS' }),
    });
    const { SubtitleLoader } = await import('../src/overlay/modules/subtitle-loader.js');
    const loader = new SubtitleLoader();
    const lines = await loader.load('BV1xx', { site: 'bilibili' });
    assert(lines.length > 0, `轨道补全后解析得 ${lines.length} 行`);
    const log = loader.logger.getLog();
    assert(log.some(e => e.stage === 'track-fetch-view' && e.status === 'ok'), 'logger 记录轨道补全成功');
}

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);