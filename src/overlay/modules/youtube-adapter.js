// ============================================================
// youtube-adapter.js — YouTube 平台适配器（overlay 专用）
// ============================================================
// design.md §2.2.2 C 节 + §3.3 SPA 导航
// 职责：YouTube 挂载点/视频元素/全屏容器选择器、
//       yt-navigate-finish 事件订阅、videoId 提取。
// ============================================================

import { PlatformAdapter } from './platform-adapter.js';

export class YouTubeAdapter extends PlatformAdapter {
    constructor() {
        super();
        this._lastVideoId = null;
    }

    getSite() {
        return 'youtube';
    }

    /**
     * 获取挂载点（#movie_player 父容器，降级 body）。
     * @returns {HTMLElement | null}
     */
    getMountPoint() {
        const player = document.querySelector('#movie_player');
        if (player?.parentElement) {
            return player.parentElement;
        }
        const shorts = document.querySelector('#shorts-player');
        if (shorts?.parentElement) {
            return shorts.parentElement;
        }
        console.warn('[YouTubeAdapter] #movie_player 未找到，降级至 body');
        return document.body;
    }

    /**
     * 获取视频元素。
     * @returns {HTMLVideoElement | null}
     */
    getVideoElement() {
        return document.querySelector('video');
    }

    /**
     * 获取全屏容器。
     * @returns {HTMLElement | null}
     */
    getFullscreenContainer() {
        return document.querySelector('#movie_player') || document.body;
    }

    /**
     * 从 URL 提取 videoId。
     * @returns {string}
     */
    getVideoId() {
        const url = new URL(location.href);
        const v = url.searchParams.get('v');
        if (v) return v;

        const shortsMatch = url.pathname.match(/\/shorts\/([^/]+)/);
        if (shortsMatch) return shortsMatch[1];

        const watchMatch = url.pathname.match(/\/watch\/([^/]+)/);
        if (watchMatch) return watchMatch[1];

        return '';
    }

    /**
     * 订阅 SPA 导航事件。
     * @param {(videoId: string) => void} callback
     * @returns {() => void} 取消订阅函数
     */
    subscribeNavigation(callback) {
        const handler = () => {
            const videoId = this.getVideoId();
            if (videoId && videoId !== this._lastVideoId) {
                this._lastVideoId = videoId;
                callback(videoId);
            }
        };

        window.addEventListener('yt-navigate-finish', handler);
        this._lastVideoId = this.getVideoId();

        return () => {
            window.removeEventListener('yt-navigate-finish', handler);
        };
    }

    /**
     * 页面级样式：隐藏右侧推荐/评论区，给播放器腾出空间。
     * @returns {string}
     */
    getPageStyles() {
        return `
            #secondary { display: none !important; }
            #comments { display: none !important; }
            ytd-comments { display: none !important; }
            #related { display: none !important; }
            ytd-watch-flexy #columns { max-width: 100% !important; padding-right: 500px !important; }
            ytd-watch-flexy #primary { max-width: 100% !important; }
        `;
    }
}