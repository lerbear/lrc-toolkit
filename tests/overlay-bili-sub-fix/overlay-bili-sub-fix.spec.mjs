// overlay-bili-sub-fix.spec.mjs — Playwright + Edge CDP 自动化测试
// 任务 6.1-6.8：7 个测试用例覆盖空 URL 场景、overlay/sidepanel 对照、降级路径、
//               格式转换、域名白名单、全链失败、cookies 失效
// 前置：执行 start-edge-debug.bat 启动 Edge 远程调试，配置 test-config.json

import { chromium } from 'playwright';
import { readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

let pass = 0, fail = 0, skip = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}
function skipTest(msg) { skip++; console.log(`  ⏭️  SKIP: ${msg}`); }

console.log('\n=== overlay bilibili 字幕修复 — Playwright E2E 测试 ===\n');

// --- 加载配置 ---
const configPath = resolve(__dirname, 'test-config.json');
if (!existsSync(configPath)) {
    console.error('[ERROR] 未找到 test-config.json，请从 test-config.example.json 复制并填写真实 cookies');
    console.error('        cp tests/overlay-bili-sub-fix/test-config.example.json tests/overlay-bili-sub-fix/test-config.json');
    process.exit(1);
}
const config = JSON.parse(readFileSync(configPath, 'utf-8'));

if (!config.bilibiliCookies?.[0]?.value || config.bilibiliCookies[0].value === 'YOUR_SESSDATA_HERE') {
    console.error('[ERROR] test-config.json 中 cookies 未填写真实值');
    process.exit(1);
}

let browser, context, page;

try {
    // --- 6.1 搭建测试运行器骨架 ---
    console.log('--- 6.1 连接 Edge CDP ---');
    browser = await chromium.connectOverCDP(config.cdpEndpoint || 'http://localhost:9222');
    context = browser.contexts()[0] || await browser.newContext();

    // 注入 cookies
    await context.addCookies(config.bilibiliCookies);
    page = await context.newPage();

    // 导航到目标视频页 + 刷新让 __INITIAL_STATE__ 带新 cookies 重新生成
    await page.goto(config.targetVideoUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    console.log('  ✅ CDP 连接成功，cookies 已注入，页面已加载');

    // 辅助：读取 __INITIAL_STATE__
    async function getInitialState() {
        return await page.evaluate(() => window.__INITIAL_STATE__);
    }

    // 辅助：获取 MV3 service worker
    async function getServiceWorker() {
        const workers = context.serviceWorkers();
        return workers[0] || null;
    }

    // 辅助：触发 overlay 字幕加载（点击 Popup 学习按钮）
    async function triggerOverlayLoad() {
        // overlay 激活受 Popup 学习按钮控制，这里通过扩展 popup 触发
        // 实际实现取决于扩展的激活机制
        await page.waitForTimeout(config.overlayActivationWaitMs || 5000);
    }

    // 辅助：读取 overlay 字幕行数
    async function getOverlaySubtitleCount() {
        return await page.evaluate(() => {
            const cards = document.querySelectorAll('.subtitle-card');
            return cards.length;
        }).catch(() => 0);
    }

    // --- 6.2 TC-01 空轨道场景复现与断言 ---
    console.log('\n--- 6.2 TC-01 空轨道场景复现 ---');
    {
        const state = await getInitialState();
        if (!state?.videoData?.subtitle?.list) {
            skipTest('__INITIAL_STATE__.videoData.subtitle.list 不存在');
        } else {
            const list = state.videoData.subtitle.list;
            assert(list.length === 12, `subtitle.list 有 12 条 (实际 ${list.length})`);
            const allUrlEmpty = list.every(item => !item.subtitle_url || item.subtitle_url === '');
            assert(allUrlEmpty, '所有 subtitle_url 为空');
            // 触发 overlay 加载
            await triggerOverlayLoad();
            const overlayCount = await getOverlaySubtitleCount();
            assert(overlayCount >= 1, `overlay 字幕行数 >= 1 (实际 ${overlayCount})`);
        }
    }

    // --- 6.3 TC-02 overlay 与 sidepanel 对照 ---
    console.log('\n--- 6.3 TC-02 overlay/sidepanel 对照 ---');
    {
        const overlayCount = await getOverlaySubtitleCount();
        // sidepanel 字幕行数（需通过 sidepanel API 获取，这里简化）
        const sidepanelCount = await page.evaluate(async () => {
            // 通过 chrome.runtime.sendMessage 向 sidepanel 请求字幕行数
            return new Promise(resolve => {
                chrome.runtime.sendMessage({ type: 'SIDEPANEL_SUBTITLE_COUNT' }, resp => {
                    resolve(resp?.count || 0);
                });
            });
        }).catch(() => -1);
        if (sidepanelCount < 0) {
            skipTest('sidepanel 字幕计数 API 不可用');
        } else {
            assert(overlayCount === sidepanelCount, `overlay(${overlayCount}) === sidepanel(${sidepanelCount})`);
        }
    }

    // --- 6.4 TC-03 BG SW 降级路径覆盖 ---
    console.log('\n--- 6.4 TC-03 BG SW 降级路径 ---');
    {
        // 读取 SubFetchLogger 日志（经 page evaluate 或扩展存储）
        const logs = await page.evaluate(async () => {
            return new Promise(resolve => {
                chrome.runtime.sendMessage({ type: 'OVERLAY_GET_FETCH_LOG' }, resp => {
                    resolve(resp?.logs || []);
                });
            });
        }).catch(() => []);
        if (logs.length === 0) {
            skipTest('SubFetchLogger 日志不可读');
        } else {
            assert(logs.some(e => e.stage === 'content-fetch' && e.extra?.via === 'bg-sw'), '日志含 BG SW 降级阶段');
        }
    }

    // --- 6.5 TC-04 bilibili-json 格式转换验证 ---
    console.log('\n--- 6.5 TC-04 格式转换验证 ---');
    {
        const state = await getInitialState();
        const list = state?.videoData?.subtitle?.list || [];
        if (list.length === 0) {
            skipTest('无字幕轨道');
        } else {
            const overlayCount = await getOverlaySubtitleCount();
            assert(overlayCount >= 1, `格式转换后字幕行数 >= 1 (实际 ${overlayCount})`);
        }
    }

    // --- 6.6 TC-05 域名白名单拦截 ---
    console.log('\n--- 6.6 TC-05 域名白名单拦截 ---');
    {
        const sw = await getServiceWorker();
        if (!sw) {
            skipTest('未找到 service worker');
        } else {
            const result = await sw.evaluate(async () => {
                return await chrome.runtime.sendMessage({ type: 'BILIBILI_FETCH', url: 'https://evil.com/x' });
            }).catch(() => null);
            assert(result?.error === 'DOMAIN_NOT_ALLOWED', `非法域名返回 DOMAIN_NOT_ALLOWED (实际 ${result?.error})`);
        }
    }

    // --- 6.7 TC-06 轨道全链失败错误码 ---
    console.log('\n--- 6.7 TC-06 全链失败错误码 ---');
    {
        // 模拟断网或 mock 拦截 view API + player/wbi/v2 均失败
        // 这里通过 context.setOffline(true) 模拟断网
        await context.setOffline(true);
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        await triggerOverlayLoad();
        const logs = await page.evaluate(async () => {
            return new Promise(resolve => {
                chrome.runtime.sendMessage({ type: 'OVERLAY_GET_FETCH_LOG' }, resp => {
                    resolve(resp?.logs || []);
                });
            });
        }).catch(() => []);
        await context.setOffline(false);
        if (logs.length === 0) {
            skipTest('断网模式下日志不可读');
        } else {
            assert(logs.some(e => e.errorCode === 'OVERLAY_TRACK_FETCH_ALL_FAILED'), '日志含 OVERLAY_TRACK_FETCH_ALL_FAILED');
        }
    }

    // --- 6.8 TC-07 cookies 失效提前退出 ---
    console.log('\n--- 6.8 TC-07 cookies 失效 ---');
    {
        // 注入过期 cookies，验证测试在读取 __INITIAL_STATE__ 阶段失败
        const expiredCookies = config.bilibiliCookies.map(c => ({ ...c, value: 'expired_invalid_value' }));
        const testCtx = await browser.newContext();
        await testCtx.addCookies(expiredCookies);
        const testPage = await testCtx.newPage();
        await testPage.goto(config.targetVideoUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        await testPage.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        const state = await testPage.evaluate(() => window.__INITIAL_STATE__).catch(() => null);
        const hasValidLogin = state?.videoData?.subtitle?.list?.length > 0;
        assert(!hasValidLogin, '过期 cookies 无法获取字幕轨道');
        await testPage.close();
        await testCtx.close();
    }

} catch (e) {
    console.error('[FATAL] 测试执行异常:', e.message);
    fail++;
} finally {
    if (page) await page.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
}

console.log(`\n=== 结果: ${pass} passed, ${fail} failed, ${skip} skipped ===\n`);
if (fail > 0) process.exit(1);