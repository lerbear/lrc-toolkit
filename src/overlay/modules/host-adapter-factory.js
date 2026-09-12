// ============================================================
// host-adapter-factory.js — 宿主适配器工厂（按平台创建适配器）
// ============================================================
// design.md §2.4.4：按 platform.getSite() 创建对应宿主适配器
// 绑定平台视频元素 + 注入通信通道，不支持平台返回 null
// ============================================================

import { createBilibiliHostAdapter } from './bilibili-host-adapter.js';
import { createYouTubeHostAdapter } from './youtube-host-adapter.js';

/**
 * 按平台创建宿主适配器，实现 PlaybackControlPort 契约。
 * @param {PlatformAdapter} platform - 平台适配器（含 getSite/getVideoElement）
 * @param {{ send: Function, on: Function }|null} channel - 同 frame 通信通道
 * @returns {PlaybackControlPort|null} 不支持平台返回 null
 */
export function createHostAdapter(platform, channel) {
    const site = platform?.getSite?.();
    const videoEl = platform?.getVideoElement?.() ?? null;

    if (site === 'bilibili') {
        return createBilibiliHostAdapter({ videoEl, channel });
    }
    if (site === 'youtube') {
        const moviePlayer = (typeof document !== 'undefined' && document.getElementById)
            ? document.getElementById('movie_player')
            : null;
        return createYouTubeHostAdapter({ moviePlayer, videoEl, channel });
    }
    return null;
}