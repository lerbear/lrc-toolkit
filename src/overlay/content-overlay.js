// ============================================================
// content-overlay.js — Overlay 入口 content script
// ============================================================
// design.md §4.1/§4.2
// 职责：监听 OVERLAY_ACTIVATE 消息、判定平台、实例化 OverlayController。
// 经 esbuild 打包为单文件 IIFE（dist/overlay-bundle.js）。
// ============================================================

import { OverlayController } from './modules/overlay-controller.js';

const ctrl = new OverlayController();
let initialized = false;

function detectPlatform() {
    const hostname = location.hostname;
    if (hostname.includes('youtube.com')) {
        return 'youtube';
    }
    if (hostname.includes('bilibili.com')) {
        return 'bilibili';
    }
    return null;
}

async function ensureInitialized() {
    if (initialized) return;
    const platform = detectPlatform();
    if (!platform) {
        console.warn('[content-overlay] 非目标平台，不注入');
        return;
    }
    await ctrl.init(null, document.body);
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