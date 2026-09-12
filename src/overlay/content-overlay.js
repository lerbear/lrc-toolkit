// ============================================================
// content-overlay.js — Overlay 入口 content script
// ============================================================
// design.md §4.1/§4.2
// 职责：监听 OVERLAY_ACTIVATE 消息、判定平台、实例化 OverlayController。
// O8：读 activation-store 偏好决定是否自动激活（首次 inactive，硬约束）。
// 经 esbuild 打包为单文件 IIFE（dist/overlay-bundle.js）。
// ============================================================

import { OverlayController } from './modules/overlay-controller.js';
import { YouTubeAdapter } from './modules/youtube-adapter.js';
import { BilibiliAdapter } from './modules/bilibili-adapter.js';
import { shouldAutoActivate } from './modules/activation-store.js';

const ctrl = new OverlayController();
let initialized = false;
let currentPlatform = null;

function createAdapter() {
    const hostname = location.hostname;
    if (hostname.includes('youtube.com')) {
        currentPlatform = 'youtube';
        return new YouTubeAdapter();
    }
    if (hostname.includes('bilibili.com')) {
        currentPlatform = 'bilibili';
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

async function checkAutoActivate() {
    if (!currentPlatform) return;
    try {
        const auto = await shouldAutoActivate(currentPlatform);
        if (auto) {
            console.log('[content-overlay] 偏好为已激活，自动激活 overlay');
            await ensureInitialized();
            await ctrl.activate();
        } else {
            console.log('[content-overlay] 首次或偏好为未激活，不自动出现');
        }
    } catch (e) {
        console.warn('[content-overlay] 自动激活检查失败:', e);
    }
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

checkAutoActivate();
console.log('[content-overlay] overlay content script 已加载');