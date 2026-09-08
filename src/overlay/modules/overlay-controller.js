// ============================================================
// overlay-controller.js — 总控制器骨架（overlay 专用）
// ============================================================
// design.md §2.2.2 A 节 + §2.1.3 A 节状态机
// 职责：协调 OverlayContainer / PlatformAdapter 生命周期、
//       激活态状态机、SPA 导航事件路由。
// M3/M4 接入字幕与子模块。
// ============================================================

import { OverlayContainer } from './overlay-container.js';

const STATES = {
    INACTIVE: 'inactive',
    ACTIVATING: 'activating',
    ACTIVE: 'active',
    REBINDING: 'rebinding',
    DEACTIVATING: 'deactivating',
    FAILED: 'failed',
};

export class OverlayController {
    constructor() {
        this._state = STATES.INACTIVE;
        this._platform = null;
        this._host = null;
        this._container = null;
        this._unsubscribeNav = null;
        this._currentVideoId = null;
    }

    /**
     * 初始化控制器。
     * @param {PlatformAdapter} platform - 平台适配器实例
     * @param {HTMLElement} host - 宿主元素
     * @returns {Promise<void>}
     */
    async init(platform, host) {
        this._platform = platform;
        this._host = host;
        this._container = new OverlayContainer();
        console.log('[OverlayController] init 完成');
    }

    /**
     * 激活 overlay。
     * @returns {Promise<boolean>} 成功返回 true
     */
    async activate() {
        if (this._state === STATES.ACTIVE || this._state === STATES.ACTIVATING) {
            console.warn('[OverlayController] 已激活或正在激活');
            return false;
        }

        this._state = STATES.ACTIVATING;
        const startTime = performance.now();

        try {
            if (!this._platform || !this._host) {
                throw new Error('未初始化，请先调用 init()');
            }

            const mountPoint = this._platform.getMountPoint();
            const selector = mountPoint ? null : null;
            const host = mountPoint || this._host;

            const root = this._container.mount(host, selector);
            if (!root) {
                throw new Error('Shadow DOM 挂载失败');
            }

            this._currentVideoId = this._platform.getVideoId();

            this._unsubscribeNav = this._platform.subscribeNavigation((videoId) => {
                this.onSpaNavigate(videoId);
            });

            this._state = STATES.ACTIVE;
            const elapsed = Math.round(performance.now() - startTime);
            console.log(`[OverlayController] 激活成功 | platform=${this._platform.getSite()} | videoId=${this._currentVideoId} | 耗时=${elapsed}ms`);
            return true;
        } catch (e) {
            this._state = STATES.FAILED;
            console.error('[OverlayController] 激活失败:', e);
            return false;
        }
    }

    /**
     * 停用 overlay。
     * @returns {Promise<void>}
     */
    async deactivate() {
        if (this._state === STATES.INACTIVE) {
            console.warn('[OverlayController] 已处于停用状态');
            return;
        }

        this._state = STATES.DEACTIVATING;

        try {
            if (this._unsubscribeNav) {
                this._unsubscribeNav();
                this._unsubscribeNav = null;
            }

            if (this._container) {
                this._container.destroy();
            }

            this._currentVideoId = null;
            this._state = STATES.INACTIVE;
            console.log('[OverlayController] 停用完成');
        } catch (e) {
            console.error('[OverlayController] 停用异常:', e);
            this._state = STATES.INACTIVE;
        }
    }

    /**
     * SPA 导航事件处理。
     * @param {string} videoId - 新视频 ID
     * @returns {Promise<void>}
     */
    async onSpaNavigate(videoId) {
        if (this._state !== STATES.ACTIVE) {
            console.warn('[OverlayController] 非 Active 状态，忽略 SPA 导航');
            return;
        }

        if (videoId === this._currentVideoId) {
            console.log('[OverlayController] videoId 未变更，忽略');
            return;
        }

        console.log(`[OverlayController] SPA 导航: ${this._currentVideoId} → ${videoId}`);
        this._state = STATES.REBINDING;

        try {
            this._currentVideoId = videoId;
            this._state = STATES.ACTIVE;
            console.log('[OverlayController] 重绑定完成');
        } catch (e) {
            console.error('[OverlayController] 重绑定失败:', e);
            this._state = STATES.FAILED;
        }
    }

    /**
     * 获取当前状态。
     * @returns {string}
     */
    getState() {
        return this._state;
    }

    /**
     * 获取当前 videoId。
     * @returns {string | null}
     */
    getVideoId() {
        return this._currentVideoId;
    }
}