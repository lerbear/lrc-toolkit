// subtitle-loader-track-fallback.test.mjs — 轨道补全降级单元测试（任务 4.3）
// mock chrome.runtime.sendMessage 模拟 BG SW 代理响应

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}

console.log('\n=== _fetchTracksViaBgSw 降级单元测试 ===\n');

// --- TC1: view API 成功返回轨道 ---
console.log('--- TC1: view API 成功 ---');
{
    let sentMessages = [];
    global.chrome = {
        runtime: {
            sendMessage: async (msg) => {
                sentMessages.push(msg);
                if (msg.type === 'BILIBILI_FETCH' && msg.url.includes('/view')) {
                    return {
                        ok: true, status: 200,
                        text: JSON.stringify({
                            data: {
                                cid: 12345,
                                subtitle: { list: [{ lan: 'ja', lan_doc: '日语', subtitle_url: '//aisubtitle.hdslb.com/test.json' }] },
                            },
                        }),
                    };
                }
                return { ok: false, error: 'unexpected' };
            },
        },
    };
    const { SubtitleLoader } = await import('../src/overlay/modules/subtitle-loader.js');
    const loader = new SubtitleLoader();
    const tracks = await loader._fetchTracksViaBgSw({ bvid: 'BV1xx', aid: null, cid: 0 });
    assert(tracks.length === 1, `view API 返回 1 轨道 (实际 ${tracks.length})`);
    assert(tracks[0].url === 'https://aisubtitle.hdslb.com/test.json', `URL 归一化正确`);
    assert(tracks[0].languageCode === 'ja', `languageCode=ja`);
    const log = loader.logger.getLog();
    assert(log.some(e => e.stage === 'track-fetch-view' && e.status === 'ok'), 'logger 记录 view 成功');
}

// --- TC2: view API 返回 cid 但无字幕，player/wbi/v2 成功 ---
console.log('\n--- TC2: view 无字幕 → wbi 成功 ---');
{
    global.chrome = {
        runtime: {
            sendMessage: async (msg) => {
                if (msg.url.includes('/view')) {
                    return { ok: true, text: JSON.stringify({ data: { cid: 12345, subtitle: { list: [] } } }) };
                }
                if (msg.url.includes('/player/wbi/v2')) {
                    return {
                        ok: true, status: 200,
                        text: JSON.stringify({
                            data: { subtitle: { subtitles: [{ lan: 'zh', lan_doc: '中文', subtitle_url: '//aisubtitle.hdslb.com/zh.json' }] } },
                        }),
                    };
                }
                return { ok: false };
            },
        },
    };
    const { SubtitleLoader } = await import('../src/overlay/modules/subtitle-loader.js');
    const loader = new SubtitleLoader();
    const tracks = await loader._fetchTracksViaBgSw({ bvid: 'BV1xx', aid: null, cid: 0 });
    assert(tracks.length === 1, `wbi 返回 1 轨道 (实际 ${tracks.length})`);
    assert(tracks[0].languageCode === 'zh', `languageCode=zh`);
    const log = loader.logger.getLog();
    assert(log.some(e => e.stage === 'track-fetch-view' && e.status === 'fail'), 'logger 记录 view 无字幕失败');
    assert(log.some(e => e.stage === 'track-fetch-wbi' && e.status === 'ok'), 'logger 记录 wbi 成功');
}

// --- TC3: 已有 cid，直接走 player/wbi/v2 成功 ---
console.log('\n--- TC3: 有 cid 直接走 wbi ---');
{
    let sentMessages = [];
    global.chrome = {
        runtime: {
            sendMessage: async (msg) => {
                sentMessages.push(msg);
                if (msg.url.includes('/player/wbi/v2')) {
                    return {
                        ok: true, status: 200,
                        text: JSON.stringify({
                            data: { subtitle: { subtitles: [{ lan: 'ja', lan_doc: '日本語', subtitle_url: 'https://aisubtitle.hdslb.com/ja.json' }] } },
                        }),
                    };
                }
                return { ok: false };
            },
        },
    };
    const { SubtitleLoader } = await import('../src/overlay/modules/subtitle-loader.js');
    const loader = new SubtitleLoader();
    const tracks = await loader._fetchTracksViaBgSw({ bvid: 'BV1xx', aid: null, cid: 999 });
    assert(tracks.length === 1, `直接 wbi 返回 1 轨道 (实际 ${tracks.length})`);
    assert(!sentMessages.some(m => m.url?.includes('/view')), '有 cid 时跳过 view API');
}

// --- TC4: 两级均失败 ---
console.log('\n--- TC4: 两级均失败 ---');
{
    global.chrome = {
        runtime: {
            sendMessage: async () => ({ ok: false, error: 'network' }),
        },
    };
    const { SubtitleLoader } = await import('../src/overlay/modules/subtitle-loader.js');
    const loader = new SubtitleLoader();
    const tracks = await loader._fetchTracksViaBgSw({ bvid: 'BV1xx', aid: null, cid: 0 });
    assert(tracks.length === 0, `全失败返回空数组 (实际 ${tracks.length})`);
    const log = loader.logger.getLog();
    assert(log.some(e => e.errorCode === 'OVERLAY_TRACK_FETCH_ALL_FAILED'), 'logger 记录 OVERLAY_TRACK_FETCH_ALL_FAILED');
}

// --- TC5: BG SW 返回非 JSON ---
console.log('\n--- TC5: BG SW 返回非 JSON ---');
{
    global.chrome = {
        runtime: {
            sendMessage: async (msg) => {
                if (msg.url.includes('/view')) return { ok: true, text: 'not-json{{{' };
                if (msg.url.includes('/player/wbi/v2')) return { ok: true, text: 'also-not-json' };
                return { ok: false };
            },
        },
    };
    const { SubtitleLoader } = await import('../src/overlay/modules/subtitle-loader.js');
    const loader = new SubtitleLoader();
    const tracks = await loader._fetchTracksViaBgSw({ bvid: 'BV1xx', aid: null, cid: 0 });
    assert(tracks.length === 0, `非 JSON 返回空数组 (实际 ${tracks.length})`);
    const log = loader.logger.getLog();
    assert(log.some(e => e.errorCode === 'OVERLAY_TRACK_PARSE_FAILED'), 'logger 记录 OVERLAY_TRACK_PARSE_FAILED');
}

// --- TC6: 无 bvid/aid 直接返回空 ---
console.log('\n--- TC6: 无 bvid/aid ---');
{
    global.chrome = { runtime: { sendMessage: async () => { throw new Error('should not be called'); } } };
    const { SubtitleLoader } = await import('../src/overlay/modules/subtitle-loader.js');
    const loader = new SubtitleLoader();
    const tracks = await loader._fetchTracksViaBgSw({ bvid: null, aid: null, cid: 0 });
    assert(tracks.length === 0, `无 bvid/aid 返回空数组`);
}

// --- TC7: URL 全空的轨道被过滤 ---
console.log('\n--- TC7: URL 全空过滤 ---');
{
    global.chrome = {
        runtime: {
            sendMessage: async (msg) => {
                if (msg.url.includes('/view')) {
                    return {
                        ok: true, text: JSON.stringify({
                            data: {
                                cid: 123,
                                subtitle: { list: [
                                    { lan: 'ja', subtitle_url: '' },
                                    { lan: 'zh', subtitle_url: '//aisubtitle.hdslb.com/valid.json' },
                                ] },
                            },
                        }),
                    };
                }
                return { ok: false };
            },
        },
    };
    const { SubtitleLoader } = await import('../src/overlay/modules/subtitle-loader.js');
    const loader = new SubtitleLoader();
    const tracks = await loader._fetchTracksViaBgSw({ bvid: 'BV1xx', aid: null, cid: 0 });
    assert(tracks.length === 1, `URL 空轨道被过滤，保留 1 条 (实际 ${tracks.length})`);
    assert(tracks[0].languageCode === 'zh', '保留的是有 URL 的 zh 轨道');
}

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);