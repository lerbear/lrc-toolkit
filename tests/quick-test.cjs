const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const TMP = path.resolve('tmp-pw4');
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
(async () => {
    const ctx = await chromium.launchPersistentContext(TMP, {
        headless: false,
        args: ['--disable-extensions-except=' + path.resolve('.'), '--load-extension=' + path.resolve('.'), '--no-first-run', '--no-proxy-server'],
    });
    let extId = '';
    for (let i = 0; i < 10; i++) {
        for (const w of ctx.serviceWorkers()) {
            const m = w.url().match(/chrome-extension:\/\/([^\/]+)/);
            if (m) { extId = m[1]; break; }
        }
        if (extId) break;
        await new Promise(r => setTimeout(r, 1000));
    }
    const opt = await ctx.newPage();
    await opt.goto('chrome-extension://' + extId + '/src/options.html', { waitUntil: 'domcontentloaded', timeout: 10000 });
    await opt.evaluate(() => chrome.storage.local.set({ learn_button_behavior: 'overlay' }));
    await opt.close();

    const page = await ctx.newPage();
    const logs = [];
    page.on('console', msg => { const t = msg.text(); if (t.includes('[')) logs.push(t); });

    try {
        await page.goto('https://www.bilibili.com/video/BV1bL8p6xEE4', { waitUntil: 'domcontentloaded', timeout: 25000 });
        await page.waitForTimeout(8000);

        const r = await page.evaluate(() => {
            const w = document.getElementById('lrc-overlay-wrapper');
            const panel = w && w.shadowRoot ? w.shadowRoot.querySelector('.overlay-panel') : null;
            const video = document.querySelector('video');
            const pageStyle = document.getElementById('lrc-overlay-page-style');
            const sel = ['.video-info-container', '.video-page-special', '.right-container', '.video-desc-container'];
            const hidden = {};
            for (const s of sel) {
                const el = document.querySelector(s);
                hidden[s] = el ? getComputedStyle(el).display : '不存在';
            }
            return {
                panel: panel ? Math.round(panel.getBoundingClientRect().width) + 'x' + Math.round(panel.getBoundingClientRect().height) : 'none',
                video: !!video,
                pageStyle: pageStyle ? '已注入' : '未注入',
                hidden,
            };
        });
        console.log('== bilibili 整页重建结果 ==');
        console.log('面板:', r.panel);
        console.log('视频保留:', r.video);
        console.log('页面样式:', r.pageStyle);
        console.log('隐藏元素:');
        for (const [k, v] of Object.entries(r.hidden)) console.log('  ' + k + ': ' + v);
    } catch (e) { console.log('Error:', e.message); }

    console.log('\n== 关键日志 ==');
    for (const l of logs) if (l.includes('OverlayController') || l.includes('content-overlay')) console.log(l);

    await page.close();
    await ctx.close();
    fs.rmSync(TMP, { recursive: true, force: true });
})();