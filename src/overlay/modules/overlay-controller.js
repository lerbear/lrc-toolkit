// ============================================================
// overlay-controller.js — 总控制器（overlay 专用）
// ============================================================
// design.md §2.2.2 A 节 + §2.1.3 A 节状态机
// 职责：协调 OverlayContainer / PlatformAdapter 生命周期、
//       激活态状态机、SPA 导航事件路由、M3/M4 模块接线。
// ============================================================

import { OverlayContainer } from './overlay-container.js';
import { PlayerBridge } from './player-bridge.js';
import { SubtitleLoader } from './subtitle-loader.js';
import { SubtitleCardPanel } from './subtitle-card-panel.js';

const STATES = {
    INACTIVE: 'inactive',
    ACTIVATING: 'activating',
    ACTIVE: 'active',
    REBINDING: 'rebinding',
    DEACTIVATING: 'deactivating',
    FAILED: 'failed',
};

const VIDEO_POLL_INTERVAL_MS = 500;
const VIDEO_POLL_TIMEOUT_MS = 10000;

export class OverlayController {
    constructor() {
        this._state = STATES.INACTIVE;
        this._platform = null;
        this._host = null;
        this._container = null;
        this._unsubscribeNav = null;
        this._currentVideoId = null;
        this._playerBridge = null;
        this._subtitleLoader = null;
        this._cardPanel = null;
        this._panelEl = null;
        this._contentEl = null;
        this._videoPollTimer = null;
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
            const host = mountPoint || this._host;

            const root = this._container.mount(host, null);
            if (!root) {
                throw new Error('Shadow DOM 挂载失败');
            }

            this._container.injectPageStyles(this._platform.getPageStyles());
            await this._injectStyles(root);
            this._createPanelStructure(root);

            this._currentVideoId = this._platform.getVideoId();

            this._playerBridge = new PlayerBridge();
            this._subtitleLoader = new SubtitleLoader();
            this._cardPanel = new SubtitleCardPanel();

            this._cardPanel.onCardClick((time) => {
                this._playerBridge?.seekTo(time);
            });

            this._unsubscribeNav = this._platform.subscribeNavigation((videoId) => {
                this.onSpaNavigate(videoId);
            });

            this._state = STATES.ACTIVE;
            const elapsed = Math.round(performance.now() - startTime);
            console.log(`[OverlayController] 激活成功 | platform=${this._platform.getSite()} | videoId=${this._currentVideoId} | 耗时=${elapsed}ms`);

            this._waitForVideoAndLoad();
            return true;
        } catch (e) {
            this._state = STATES.FAILED;
            console.error('[OverlayController] 激活失败:', e);
            return false;
        }
    }

    /**
     * 注入样式到 Shadow Root。
     * @param {ShadowRoot} root
     */
    async _injectStyles(root) {
        const cssUrls = [
            chrome.runtime.getURL('src/overlay/overlay.css'),
            chrome.runtime.getURL('dist/shared-styles.css'),
        ];
        for (const url of cssUrls) {
            try {
                const resp = await fetch(url);
                if (resp.ok) {
                    const css = await resp.text();
                    this._container.injectStyles(css);
                    console.log(`[OverlayController] 样式注入成功: ${url.split('/').pop()}`);
                } else {
                    console.warn(`[OverlayController] 样式 HTTP ${resp.status}: ${url}`);
                }
            } catch (e) {
                console.warn(`[OverlayController] 样式注入失败: ${url}`, e);
            }
        }
    }

    /**
     * 创建可见面板结构。
     * @param {ShadowRoot} root
     */
    _createPanelStructure(root) {
        this._panelEl = document.createElement('div');
        this._panelEl.className = 'overlay-panel';
        this._panelEl.style.cssText = `
            position: fixed; top: 0; right: 0; width: 480px; height: 100vh;
            background: #ffffff; border-left: 2px solid #FF6B35;
            box-shadow: -4px 0 12px rgba(0,0,0,0.15); z-index: 2147483646;
            display: flex; flex-direction: column; overflow: hidden;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 14px; color: #1f2937;
        `;

        const header = document.createElement('div');
        header.className = 'overlay-header';
        header.style.cssText = `
            display: flex; align-items: center; justify-content: space-between;
            padding: 10px 14px; border-bottom: 1px solid #f3f4f6;
            background: #f9fafb; flex-shrink: 0;
        `;

        const title = document.createElement('span');
        title.className = 'overlay-title';
        title.textContent = `LRC Toolkit — ${this._platform.getSite()}`;
        title.style.cssText = 'font-size: 13px; font-weight: 600; color: #6b7280;';

        const closeBtn = document.createElement('button');
        closeBtn.className = 'overlay-close-btn';
        closeBtn.textContent = '×';
        closeBtn.style.cssText = 'background: none; border: none; cursor: pointer; font-size: 20px; color: #9ca3af; padding: 0 6px;';
        closeBtn.addEventListener('click', () => {
            this.deactivate();
        });

        header.appendChild(title);
        header.appendChild(closeBtn);

        this._contentEl = document.createElement('div');
        this._contentEl.className = 'overlay-content';
        this._contentEl.style.cssText = 'flex: 1; overflow-y: auto; padding: 8px;';
        this._contentEl.innerHTML = '<div class="overlay-loading" style="display:flex;align-items:center;justify-content:center;height:100%;color:#9ca3af;font-size:13px;">等待视频元素就绪…</div>';

        this._panelEl.appendChild(header);
        this._panelEl.appendChild(this._contentEl);
        root.appendChild(this._panelEl);

        const rect = this._panelEl.getBoundingClientRect();
        console.log(`[OverlayController] 面板已创建 | ${rect.width}x${rect.height} | visible=${rect.width > 0 && rect.height > 0}`);
    }

    /**
     * 轮询等待 video 元素就绪，然后加载字幕。
     */
    _waitForVideoAndLoad() {
        const startTime = Date.now();
        const poll = () => {
            if (this._state !== STATES.ACTIVE) return;
            if (this._playerBridge.autoBind()) {
                console.log('[OverlayController] video 元素已就绪');
                this._loadSubtitles();
                return;
            }
            if (Date.now() - startTime > VIDEO_POLL_TIMEOUT_MS) {
                console.warn('[OverlayController] video 元素等待超时');
                if (this._contentEl) {
                    this._contentEl.innerHTML = '<div class="overlay-loading">未找到视频元素（超时 10s）</div>';
                }
                return;
            }
            this._videoPollTimer = setTimeout(poll, VIDEO_POLL_INTERVAL_MS);
        };
        poll();
    }

    /**
     * 加载字幕并渲染卡片面板。
     */
    async _loadSubtitles() {
        if (!this._contentEl || !this._cardPanel) return;

        this._contentEl.innerHTML = '<div class="overlay-loading">加载字幕中…</div>';

        try {
            const lines = await this._subtitleLoader.load(this._currentVideoId, {
                site: this._platform.getSite(),
            });

            if (lines.length === 0) {
                this._contentEl.innerHTML = '<div class="overlay-loading">无可用字幕</div>';
                return;
            }

            this._contentEl.innerHTML = '';
            this._cardPanel.mount(this._contentEl);
            this._cardPanel.render(lines);
            this._cardPanel.startRAF(() => this._playerBridge.getCurrentTime());
            console.log(`[OverlayController] 字幕加载完成: ${lines.length} 行`);
        } catch (e) {
            console.error('[OverlayController] 字幕加载失败:', e);
            this._contentEl.innerHTML = '<div class="overlay-loading">字幕加载失败</div>';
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
            if (this._videoPollTimer) {
                clearTimeout(this._videoPollTimer);
                this._videoPollTimer = null;
            }

            if (this._cardPanel) {
                this._cardPanel.destroy();
                this._cardPanel = null;
            }

            if (this._unsubscribeNav) {
                this._unsubscribeNav();
                this._unsubscribeNav = null;
            }

            if (this._container) {
                this._container.destroy();
            }

            this._playerBridge = null;
            this._subtitleLoader = null;
            this._panelEl = null;
            this._contentEl = null;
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

            if (this._cardPanel) {
                this._cardPanel.stopRAF();
                this._cardPanel.destroy();
                this._cardPanel = new SubtitleCardPanel();

                this._cardPanel.onCardClick((time) => {
                    this._playerBridge?.seekTo(time);
                });
            }

            if (this._contentEl) {
                this._contentEl.innerHTML = '<div class="overlay-loading">加载中…</div>';
            }

            this._waitForVideoAndLoad();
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
