// ============================================================
// overlay-e2e-edge.mjs — 用用户真实 Edge profile 测试 overlay
// ============================================================
// 使用用户 Edge profile（含 bilibili 登录 cookies）
// 前置：关闭所有 Edge 窗口
// ============================================================

import { chromium } from 'playwright';
import { existsSync, mkdirSync, rmSync, copyFileSync, existsSync as fsExists } from 'fs';
import { resolve } from 'path';

const EXTENSION_PATH = resolve(process.cwd());
const TMP_DIR = resolve(process.cwd(), 'tmp-edge-profile');
const EDGE_PROFILE = resolve(process.env.LOCALAPPDATA, 'Microsoft', 'Edge', 'User Data', 'Default');

const TEST_URLS = [
    { name: 'Bilibili', url: 'https://www.bilibili.com/video/BV1bL8p6xEE4' },
    { name: 'YouTube', url: 'https://www.youtube.com/watch?v=eXn6jZhXHFM' },
];

async function runTest() {
    console.log(`扩展路径: ${EXTENSION_PATH}`);
    console.log(`Edge profile: ${EDGE_PROFILE}`);

    // 创建临时 profile 并复制 cookies
    rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });
    mkdirSync(resolve(TMP_DIR, 'Default'), { recursive: true });

    const cookieFiles = ['Cookies', 'Login Data', 'Local State', 'Preferences'];
    console.log('复制登录数据...');
    for (const f of cookieFiles) {
        const src = resolve(EDGE_PROFILE, '..', f) === resolve(EDGE_PROFILE, '..', 'Local State')
            ? resolve(EDGE_PROFILE, '..', f)
            : resolve(EDGE_PROFILE, f);
        const dst = f === 'Local State'
            ? resolve(TMP_DIR, f)
            : resolve(TMP_DIR, 'Default', f);
        try {
            if (existsSync(src)) {
                copyFileSync(src, dst);
                console.log(`  ✅ ${f}`);
            }
        } catch (e) {
            console.log(`  ⚠️ ${f}: ${e.message}`);
        }
    }

    console.log('\n启动 Edge（含登录 cookies + 扩展）...\n');

    const context = await chromium.launchPersistentContext(TMP_DIR, {
        headless: false,
        channel: 'msedge',
        args: [
            `--disable-extensions-except=${EXTENSION_PATH}`,
            `--load-extension=${EXTENSION_PATH}`,
            '--no-first-run',
            '--no-default-browser-check',
            '--no-proxy-server',
        ],
    });

    try {
        // 获取扩展 ID
        let extensionId = '';
        for (let i = 0; i < 15; i++) {
            const workers = context.serviceWorkers();
            for (const w of workers) {
                const match = w.url().match(/chrome-extension:\/\/([^/]+)/);
                if (match) { extensionId = match[1]; break; }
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

        // 设置 learn_button_behavior = overlay
        const optPage = await context.newPage();
        await optPage.goto(`chrome-extension://${extensionId}/src/options.html`, { waitUntil: 'domcontentloaded', timeout: 10000 });
        await optPage.evaluate(() => chrome.storage.local.set({ learn_button_behavior: 'overlay' }));
        await optPage.close();
        console.log('✅ 已设置 learn_button_behavior = overlay\n');

        for (const { name, url } of TEST_URLS) {
            console.log(`=== ${name}: ${url} ===`);
            const page = await context.newPage();

            const logs = [];
            page.on('console', msg => {
                const text = msg.text();
                if (text.includes('[content-overlay]') || text.includes('[OverlayController]') || text.includes('[OverlayContainer]') || text.includes('[PlayerBridge]') || text.includes('[SubtitleLoader]')) {
                    logs.push(text);
                }
            });

            try {
                await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
                console.log(`  页面已加载`);
                await page.waitForTimeout(8000);

                const overlayInfo = await page.evaluate(() => {
                    function findShadowHostWithPanel() {
                        function walk(node) {
                            if (node.shadowRoot) {
                                const panel = node.shadowRoot.querySelector('.overlay-panel');
                                if (panel) return { panel, root: node.shadowRoot };
                                for (const child of node.shadowRoot.children || []) {
                                    const r = walk(child);
                                    if (r) return r;
                                }
                            }
                            for (const child of node.children || []) {
                                const r = walk(child);
                                if (r) return r;
                            }
                            return null;
                        }
                        return walk(document.body);
                    }
                    const found = findShadowHostWithPanel();
                    if (!found) return { found: false };
                    const { panel, root } = found;
                    const rect = panel.getBoundingClientRect();
                    return {
                        found: true,
                        title: root.querySelector('.overlay-title')?.textContent || '',
                        loading: root.querySelector('.overlay-loading')?.textContent || '',
                        cardCount: root.querySelectorAll('.subtitle-card').length,
                        visible: rect.width > 0 && rect.height > 0,
                        width: Math.round(rect.width),
                        height: Math.round(rect.height),
                    };
                });

                if (overlayInfo.found) {
                    console.log(`  ✅ overlay 可见: ${overlayInfo.width}x${overlayInfo.height}`);
                    console.log(`     标题: "${overlayInfo.title}"`);
                    if (overlayInfo.loading) console.log(`     状态: "${overlayInfo.loading}"`);
                    if (overlayInfo.cardCount > 0) console.log(`     卡片: ${overlayInfo.cardCount} 张`);
                } else {
                    console.log(`  ❌ overlay 面板未找到`);
                }

                if (logs.length > 0) {
                    console.log(`  --- 日志 ---`);
                    for (const l of logs) console.log(`  ${l}`);
                } else {
                    console.log(`  （无 overlay 相关日志）`);
                }
            } catch (e) {
                console.log(`  ❌ 失败: ${e.message}`);
                if (logs.length > 0) {
                    console.log(`  --- 日志 ---`);
                    for (const l of logs) console.log(`  ${l}`);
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

runTest().catch(e => console.error('异常:', e));