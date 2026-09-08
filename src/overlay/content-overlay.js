// ============================================================
// content-overlay.js — Overlay 入口 content script
// ============================================================
// design.md §4.1/§4.2
// 职责：监听 OVERLAY_ACTIVATE 消息、判定平台、实例化 OverlayController。
// 经 esbuild 打包为单文件 IIFE（dist/overlay-bundle.js）。
// ============================================================

import { OverlayController } from './modules/overlay-controller.js';
import { YouTubeAdapter } from './modules/youtube-adapter.js';
import { BilibiliAdapter } from './modules/bilibili-adapter.js';

const ctrl = new OverlayController();
let initialized = false;

function createAdapter() {
    const hostname = location.hostname;
    if (hostname.includes('youtube.com')) {
        return new YouTubeAdapter();
    }
    if (hostname.includes('bilibili.com')) {
        return new BilibiliAdapter();
    }
    return null;
}

async function ensureInitialized() {
    if (initialized) return;
    const adapter = createAdapter();
    if (!adapter) {
        console.warn('[content-overlay] 非目标平台，不注入');
        return;
    }
    await ctrl.init(adapter, document.body);
    initialized = true;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'OVERLAY_ACTIVATE') {
        ensureInitialized().then(() => {
            if (message.activate) {
                ctrl.activate().then((ok) => {
                    sendResponse({ success: ok });
                });
            } else {
                ctrl.deactivate().then(() => {
                    sendResponse({ success: true });
                });
            }
        });
        return true;
    }
});

console.log('[content-overlay] overlay content script 已加载');

(async () => {
    try {
        const { learn_button_behavior } = await chrome.storage.local.get('learn_button_behavior');
        if (learn_button_behavior === 'overlay') {
            await ensureInitialized();
            await ctrl.activate();
            console.log('[content-overlay] 自动激活完成');
        }
    } catch (e) {
        console.warn('[content-overlay] 自动激活失败:', e);
    }
})();