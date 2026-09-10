import { chromium } from 'playwright';
import { existsSync } from 'fs';
import { resolve } from 'path';
import { mkdirSync, rmSync } from 'fs';

const EXTENSION_PATH = resolve(process.cwd());
const TMP_DIR = resolve(process.cwd(), 'tmp-pw');

async function run() {
    rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });

    const context = await chromium.launchPersistentContext(TMP_DIR, {
        headless: false,
        args: [
            `--disable-extensions-except=${EXTENSION_PATH}`,
            `--load-extension=${EXTENSION_PATH}`,
            '--no-first-run', '--no-default-browser-check', '--no-proxy-server',
        ],
    });

    try {
        let extId = '';
        for (let i = 0; i < 15; i++) {
            for (const w of context.serviceWorkers()) {
                const m = w.url().match(/chrome-extension:\/\/([^/]+)/);
                if (m) { extId = m[1]; break; }
            }
            if (extId) break;
            await new Promise(r => setTimeout(r, 1000));
        }
        console.log('扩展ID:', extId);

        const opt = await context.newPage();
        await opt.goto(`chrome-extension://${extId}/src/options.html`, { waitUntil: 'domcontentloaded', timeout: 10000 });
        await opt.evaluate(() => chrome.storage.local.set({ learn_button_behavior: 'overlay' }));
        await opt.close();

        const page = await context.newPage();
        const logs = [];
        page.on('console', msg => {
            const t = msg.text();
            if (t.includes('[') && t.includes(']')) logs.push(t);
        });

        console.log('导航到 bilibili...');
        await page.goto('https://www.bilibili.com/video/BV1bL8p6xEE4', { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForTimeout(5000);

        // 检查 overlay
        const info = await page.evaluate(() => {
            function walk(n) {
                if (n.shadowRoot) {
                    const p = n.shadowRoot.querySelector('.overlay-panel');
                    if (p) return { found: true, w: p.getBoundingClientRect().width, h: p.getBoundingClientRect().height, title: n.shadowRoot.querySelector('.overlay-title')?.textContent };
                    for (const c of n.shadowRoot.children || []) { const r = walk(c); if (r) return r; }
                }
                for (const c of n.children || []) { const r = walk(c); if (r) return r; }
                return null;
            }
            const r = walk(document.body);
            if (!r) return { found: false };
            return r;
        });

        // 检查视频是否正常
        const videoOk = await page.evaluate(() => {
            const v = document.querySelector('video');
            return { exists: !!v, paused: v?.paused, readyState: v?.readyState, currentSrc: v?.currentSrc?.substring(0, 50) };
        });

        console.log('\n=== 结果 ===');
        console.log('Overlay:', info.found ? `✅ ${info.w}x${info.h} "${info.title}"` : '❌ 未找到');
        console.log('视频:', videoOk.exists ? `✅ exists paused=${videoOk.paused} readyState=${videoOk.readyState}` : '❌ 视频元素不存在');
        console.log('\n=== 日志 ===');
        for (const l of logs) console.log(l);

        await page.close();
    } finally {
        await context.close();
        rmSync(TMP_DIR, { recursive: true, force: true });
    }
}

run().catch(e => console.error(e));