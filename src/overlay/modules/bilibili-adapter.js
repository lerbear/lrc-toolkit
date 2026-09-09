// ============================================================
// bilibili-adapter.js — 哔哩哔哩平台适配器（overlay 专用）
// ============================================================
// design.md §2.2.2 C 节 + §3.3 SPA 导航
// 职责：哔哩哔哩挂载点/视频元素/全屏容器选择器、
//       History API hook + popstate 导航监听、BV/av 号提取。
// ============================================================

import { PlatformAdapter } from './platform-adapter.js';

const POLL_INTERVAL_MS = 2000;

export class BilibiliAdapter extends PlatformAdapter {
    constructor() {
        super();
        this._lastVideoId = null;
        this._originalPushState = null;
        this._originalReplaceState = null;
        this._pollTimer = null;
    }

    getSite() {
        return 'bilibili';
    }

    /**
     * 获取挂载点（.bpx-player-container 父容器，降级 body）。
     * @returns {HTMLElement | null}
     */
    getMountPoint() {
        const player = document.querySelector('.bpx-player-container');
        if (player?.parentElement) {
            return player.parentElement;
        }
        console.warn('[BilibiliAdapter] .bpx-player-container 未找到，降级至 body');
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
        return document.querySelector('.bpx-player-container') || document.body;
    }

    /**
     * 从 URL 提取 videoId（BV 号或 av 号）。
     * @returns {string}
     */
    getVideoId() {
        const url = new URL(location.href);
        const bvMatch = url.pathname.match(/\/video\/(BV[\w]+)/);
        if (bvMatch) return bvMatch[1];
        const avMatch = url.pathname.match(/\/video\/(av\d+)/);
        if (avMatch) return avMatch[1];
        return '';
    }

    /**
     * 订阅 SPA 导航事件。
     * @param {(videoId: string) => void} callback
     * @returns {() => void} 取消订阅函数
     */
    subscribeNavigation(callback) {
        const checkNav = () => {
            const videoId = this.getVideoId();
            if (videoId && videoId !== this._lastVideoId) {
                this._lastVideoId = videoId;
                callback(videoId);
            }
        };

        this._originalPushState = history.pushState;
        this._originalReplaceState = history.replaceState;

        history.pushState = (...args) => {
            this._originalPushState.apply(history, args);
            setTimeout(checkNav, 100);
        };
        history.replaceState = (...args) => {
            this._originalReplaceState.apply(history, args);
            setTimeout(checkNav, 100);
        };

        const popstateHandler = () => setTimeout(checkNav, 100);
        window.addEventListener('popstate', popstateHandler);

        this._pollTimer = setInterval(checkNav, POLL_INTERVAL_MS);
        this._lastVideoId = this.getVideoId();

        return () => {
            if (this._originalPushState) {
                history.pushState = this._originalPushState;
                this._originalPushState = null;
            }
            if (this._originalReplaceState) {
                history.replaceState = this._originalReplaceState;
                this._originalReplaceState = null;
            }
            window.removeEventListener('popstate', popstateHandler);
            if (this._pollTimer) {
                clearInterval(this._pollTimer);
                this._pollTimer = null;
            }
        };
    }

    /**
     * 页面级样式：隐藏视频信息/简介/评论/右侧推荐。
     * @returns {string}
     */
    getPageStyles() {
        return `
            .video-info-container { display: none !important; }
            .video-desc-container { display: none !important; }
            .video-toolbar { display: none !important; }
            .video-page-special { display: none !important; }
            #commentapp, .bili-comment-container, .reply-warp { display: none !important; }
            .right-container { display: none !important; }
            .left-container { padding-right: 500px !important; box-sizing: border-box !important; }
        `;
    }
}