// ============================================================
// overlay-e2e-test.mjs — Overlay 端到端 Playwright 测试
// ============================================================
import { chromium } from 'playwright';
import { existsSync } from 'fs';
import { resolve } from 'path';
import { mkdirSync, rmSync } from 'fs';

const EXTENSION_PATH = resolve(process.cwd());
const TMP_DIR = resolve(process.cwd(), 'tmp-playwright-profile');
const PROXY = 'http://127.0.0.1:7890';

const TEST_URLS = [
    { name: 'YouTube', url: 'https://www.youtube.com/watch?v=eXn6jZhXHFM' },
    { name: 'Bilibili', url: 'https://www.bilibili.com/video/BV1bL8p6xEE4' },
];

async function runTest() {
    if (!existsSync(resolve(EXTENSION_PATH, 'dist/overlay-bundle.js'))) {
        console.error('❌ dist/overlay-bundle.js 不存在，请先运行 node build.js');
        process.exit(1);
    }

    console.log(`扩展路径: ${EXTENSION_PATH}`);
    console.log(`代理: ${PROXY}\n`);

    rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });

    const context = await chromium.launchPersistentContext(TMP_DIR, {
        headless: false,
        args: [
            `--disable-extensions-except=${EXTENSION_PATH}`,
            `--load-extension=${EXTENSION_PATH}`,
            '--no-first-run',
            '--no-default-browser-check',
            '--no-proxy-server',
            '--proxy-bypass-list=<-loopback>',
        ],
    });

    try {
        // 获取扩展 ID
        console.log('等待扩展就绪...');
        let extensionId = '';

        // MV3: service worker
        for (let i = 0; i < 15; i++) {
            const workers = context.serviceWorkers();
            for (const w of workers) {
                const url = w.url();
                const match = url.match(/chrome-extension:\/\/([^/]+)/);
                if (match) {
                    extensionId = match[1];
                    break;
                }
            }
            if (extensionId) break;
            await new Promise(r => setTimeout(r, 1000));
        }

        if (!extensionId) {
            console.error('❌ 未找到扩展 service worker');
            await context.close();
            return;
        }
        console.log(`扩展 ID: ${extensionId}`);

        // 通过 options 页面设置存储
        console.log('设置 learn_button_behavior = overlay...');
        const optPage = await context.newPage();
        await optPage.goto(`chrome-extension://${extensionId}/src/options.html`, { waitUntil: 'domcontentloaded', timeout: 10000 });
        await optPage.evaluate(() => {
            chrome.storage.local.set({ learn_button_behavior: 'overlay' });
        });
        await optPage.close();
        console.log('✅ 设置完成\n');

        for (const { name, url } of TEST_URLS) {
            console.log(`=== 测试 ${name}: ${url} ===`);
            const page = await context.newPage();

            const consoleLogs = [];
            page.on('console', msg => {
                const text = msg.text();
                if (text.includes('[content-overlay]') || text.includes('[OverlayController]') || text.includes('[OverlayContainer]')) {
                    consoleLogs.push(text);
                }
            });

            try {
                console.log(`  导航中...`);
                await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
                console.log(`  页面已加载: ${page.url()}`);

                console.log(`  等待 overlay 自动激活 (8s)...`);
                await page.waitForTimeout(8000);

                // 检查 Shadow DOM
                const overlayInfo = await page.evaluate(() => {
                    function findInShadowRoots(selector) {
                        const all = [];
                        function walk(node) {
                            if (node.shadowRoot) {
                                const el = node.shadowRoot.querySelector(selector);
                                if (el) all.push(el);
                                for (const child of node.shadowRoot.children || []) {
                                    walk(child);
                                }
                            }
                            for (const child of node.children || []) {
                                walk(child);
                            }
                        }
                        walk(document.body);
                        return all;
                    }

                    function findShadowHostWithPanel() {
                        function walk(node) {
                            if (node.shadowRoot) {
                                const panel = node.shadowRoot.querySelector('.overlay-panel');
                                if (panel) return { host: node, panel, root: node.shadowRoot };
                                for (const child of node.shadowRoot.children || []) {
                                    const result = walk(child);
                                    if (result) return result;
                                }
                            }
                            for (const child of node.children || []) {
                                const result = walk(child);
                                if (result) return result;
                            }
                            return null;
                        }
                        return walk(document.body);
                    }

                    const found = findShadowHostWithPanel();
                    if (!found) return { found: false };

                    const { panel, root } = found;
                    const rect = panel.getBoundingClientRect();
                    const title = root.querySelector('.overlay-title')?.textContent || '';
                    const loading = root.querySelector('.overlay-loading')?.textContent || '';
                    const cards = root.querySelectorAll('.subtitle-card');
                    const container = root.querySelector('.overlay-subtitle-container');

                    return {
                        found: true,
                        title,
                        loading,
                        cardCount: cards.length,
                        hasContainer: !!container,
                        visible: rect.width > 0 && rect.height > 0,
                        width: Math.round(rect.width),
                        height: Math.round(rect.height),
                    };
                });

                if (overlayInfo.found) {
                    console.log(`  ✅ overlay 面板已注入`);
                    console.log(`     标题: "${overlayInfo.title}"`);
                    console.log(`     可见: ${overlayInfo.visible} (${overlayInfo.width}x${overlayInfo.height})`);
                    if (overlayInfo.loading) console.log(`     状态: "${overlayInfo.loading}"`);
                    if (overlayInfo.cardCount > 0) console.log(`     字幕卡片: ${overlayInfo.cardCount} 张`);
                    if (overlayInfo.hasContainer) console.log(`     卡片容器: 已挂载`);
                } else {
                    console.log(`  ❌ overlay 面板未找到`);
                }

                if (consoleLogs.length > 0) {
                    console.log(`  --- console 日志 ---`);
                    for (const log of consoleLogs) {
                        console.log(`  ${log}`);
                    }
                }

            } catch (e) {
                console.log(`  ❌ 测试失败: ${e.message}`);
                if (consoleLogs.length > 0) {
                    console.log(`  --- console 日志 ---`);
                    for (const log of consoleLogs) {
                        console.log(`  ${log}`);
                    }
                }
            } finally {
                await page.close();
            }
            console.log('');
        }
    } finally {
        await context.close();
        rmSync(TMP_DIR, { recursive: true, force: true });
    }
}

runTest().catch(e => {
    console.error('测试异常:', e);
    process.exit(1);
});
