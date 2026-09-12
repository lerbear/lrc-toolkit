// ============================================================
// overlay-controller.js — 总控制器（overlay 专用）
// ============================================================
// design.md §2.2.2 A 节 + §2.1.3 A 节状态机
// 职责：协调 OverlayContainer / PlatformAdapter 生命周期、
//       激活态状态机、SPA 导航事件路由、M3/M4 模块接线。
// O6 改造：消费阶段1 产出（component-style-loader / ui-orchestrator /
//   宿主适配器 / activation-store），不 import player。
// ============================================================

import { OverlayContainer } from './overlay-container.js';
import { SubtitleLoader } from './subtitle-loader.js';
import { ABRepeat } from './ab-repeat.js';
import { loadStyleIntoRoot } from '../../modules/ui-components/component-style-loader.js';
import { createUIOrchestrator } from './ui-orchestrator.js';
import { createSameFrameChannel } from './same-frame-channel.js';
import { createHostAdapter } from './host-adapter-factory.js';
import { setActivationPreference } from './activation-store.js';
import { findActiveLineIndex } from '../../modules/cc-render-core.js';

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
        this._channel = null;
        this._hostAdapter = null;
        this._subtitleLoader = null;
        this._orchestrator = null;
        this._abRepeat = null;
        this._panelEl = null;
        this._contentEl = null;
        this._videoPollTimer = null;
        this._rafHandle = null;
        this._subtitlesData = [];
        this._fullscreenHandler = null;
        this._originalMountPoint = null;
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
            this._createPanelShell(root);
            this._setupFullscreenHandling();

            this._currentVideoId = this._platform.getVideoId();
            this._channel = createSameFrameChannel();
            this._subtitleLoader = new SubtitleLoader();

            this._unsubscribeNav = this._platform.subscribeNavigation((videoId) => {
                this.onSpaNavigate(videoId);
            });

            this._state = STATES.ACTIVE;
            const elapsed = Math.round(performance.now() - startTime);
            console.log(`[OverlayController] 激活成功 | platform=${this._platform.getSite()} | videoId=${this._currentVideoId} | 耗时=${elapsed}ms`);

            try {
                await setActivationPreference(this._platform.getSite(), true);
            } catch (e) {
                console.warn('[OverlayController] 激活偏好持久化失败:', e);
            }

            this._waitForVideoAndLoad();
            return true;
        } catch (e) {
            this._state = STATES.FAILED;
            console.error('[OverlayController] 激活失败:', e);
            return false;
        }
    }

    /**
     * 三路并行 CSS 注入（经 component-style-loader）。
     * (1) player-tokens.css → document（主题变量穿透 shadow boundary）
     * (2) player-components.css → Shadow Root（组件样式）
     * (3) overlay.css → Shadow Root（overlay 外壳样式）
     * @param {ShadowRoot} root
     */
    async _injectStyles(root) {
        const getURL = (p) => chrome.runtime.getURL(p);
        await Promise.all([
            loadStyleIntoRoot(getURL('src/player/styles/player-tokens.css'), document),
            loadStyleIntoRoot(getURL('src/player/styles/player-components.css'), root),
            loadStyleIntoRoot(getURL('src/overlay/overlay.css'), root),
        ]);
        console.log('[OverlayController] CSS 三路并行注入完成');
    }

    /**
     * 创建 overlay 面板外壳（定位 + 工具栏 + 内容区）。
     * 内容区由 ui-orchestrator 承载分区容器 DOM。
     * @param {ShadowRoot} root
     */
    _createPanelShell(root) {
        this._panelEl = document.createElement('div');
        this._panelEl.className = 'overlay-panel';

        const toolbar = document.createElement('div');
        toolbar.className = 'overlay-toolbar';

        const title = document.createElement('span');
        title.className = 'overlay-title';
        title.textContent = `LRC — ${this._platform.getSite()}`;

        const refreshBtn = document.createElement('button');
        refreshBtn.className = 'overlay-refresh-btn';
        refreshBtn.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#icon-refresh"/></svg>';
        refreshBtn.title = '重新加载字幕';
        refreshBtn.addEventListener('click', () => {
            this._loadSubtitles();
        });

        const closeBtn = document.createElement('button');
        closeBtn.className = 'overlay-close-btn';
        closeBtn.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#icon-close"/></svg>';
        closeBtn.title = '关闭';
        closeBtn.addEventListener('click', () => {
            this.deactivate();
        });

        toolbar.appendChild(title);
        toolbar.appendChild(refreshBtn);
        toolbar.appendChild(closeBtn);

        this._contentEl = document.createElement('div');
        this._contentEl.className = 'overlay-content';
        this._contentEl.innerHTML = '<div class="overlay-loading">等待视频元素就绪…</div>';

        this._panelEl.appendChild(toolbar);
        this._panelEl.appendChild(this._contentEl);
        root.appendChild(this._panelEl);
    }

    /**
     * 设置全屏处理：全屏时重评估挂载点，保持 overlay 可见。
     */
    _setupFullscreenHandling() {
        this._originalMountPoint = this._container?._hostElement?.parentElement || null;
        this._fullscreenHandler = () => {
            const fsEl = document.fullscreenElement;
            const wrapper = this._container?._hostElement;
            if (!wrapper) return;

            if (fsEl && !fsEl.contains(wrapper)) {
                document.body.appendChild(wrapper);
                wrapper.style.zIndex = '2147483647';
            } else if (!fsEl && this._originalMountPoint && wrapper.parentElement !== this._originalMountPoint) {
                this._originalMountPoint.appendChild(wrapper);
                wrapper.style.zIndex = '';
            }
        };
        document.addEventListener('fullscreenchange', this._fullscreenHandler);
    }

    /**
     * 轮询等待 video 元素就绪，然后创建宿主适配器、挂载 UI、加载字幕。
     */
    _waitForVideoAndLoad() {
        const startTime = Date.now();
        const poll = () => {
            if (this._state !== STATES.ACTIVE && this._state !== STATES.REBINDING) return;
            const videoEl = document.querySelector('video');
            if (videoEl) {
                console.log('[OverlayController] video 元素已就绪');
                this._onVideoReady(videoEl);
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
     * video 元素就绪后：创建宿主适配器、挂载 UI、加载字幕。
     * @param {HTMLVideoElement} videoEl
     */
    _onVideoReady(videoEl) {
        this._hostAdapter = createHostAdapter(this._platform, this._channel);
        if (!this._hostAdapter) {
            console.error('[OverlayController] 宿主适配器创建失败');
            if (this._contentEl) {
                this._contentEl.innerHTML = '<div class="overlay-loading">不支持的平台</div>';
            }
            return;
        }

        this._abRepeat = new ABRepeat(this._hostAdapter);
        this._mountUI();
        this._state = STATES.ACTIVE;
        this._loadSubtitles();
    }

    /**
     * 挂载 UI 编排器到内容区，订阅组件聚合事件。
     */
    _mountUI() {
        this._orchestrator = createUIOrchestrator();
        this._orchestrator.mountUI(this._contentEl, { playbackPort: this._hostAdapter });

        this._orchestrator.on('card-click', ({ data }) => {
            if (data?.timestamp !== undefined) {
                this._hostAdapter?.seekTo(data.timestamp / 1000);
            }
        });
        this._orchestrator.on('seek', ({ data }) => {
            if (data?.direction === -1 || data?.direction === 1) {
                const cur = this._hostAdapter?.getCurrentTime?.() ?? 0;
                this._hostAdapter?.seekTo(Math.max(0, cur + data.direction * 5));
            } else if (data?.percent !== undefined) {
                const dur = this._hostAdapter?.getDuration?.() ?? 0;
                this._hostAdapter?.seekTo((data.percent / 100) * dur);
            }
        });
        this._orchestrator.on('play-pause', () => {
            const paused = this._hostAdapter?.isPaused?.();
            if (paused) this._hostAdapter?.play?.();
            else this._hostAdapter?.pause?.();
        });
        this._orchestrator.on('volume-change', ({ data }) => {
            if (data?.volume !== undefined) {
                this._hostAdapter?.setVolume?.(data.volume);
            } else if (data?.muted) {
                this._hostAdapter?.setMuted?.(true);
            }
        });
        this._orchestrator.on('speed-change', () => {
            // 倍速切换由 footer 组件内部处理，此处预留扩展
        });
        this._orchestrator.on('ab-set', ({ data }) => {
            if (this._abRepeat && data) {
                if (data.a !== undefined) this._abRepeat.setA(data.a);
                if (data.b !== undefined) this._abRepeat.setB(data.b);
            }
        });
        this._orchestrator.on('refresh', () => {
            this._loadSubtitles();
        });
    }

    /**
     * 加载字幕并通过 ui-orchestrator 分发。
     */
    async _loadSubtitles() {
        if (!this._contentEl || !this._orchestrator) return;

        try {
            const lines = await this._subtitleLoader.load(this._currentVideoId, {
                site: this._platform.getSite(),
            });
            console.log('[Overlay] SubtitleLoader.load 返回行数:', lines.length);

            if (lines.length === 0) {
                if (this._contentEl) {
                    this._contentEl.innerHTML = '<div class="overlay-loading">无字幕</div>';
                }
                return;
            }

            this._subtitlesData = lines;
            this._orchestrator.updateUI({ subtitles: lines });
            this._startRAF();
            console.log(`[OverlayController] 字幕加载完成: ${lines.length} 行`);
        } catch (e) {
            console.error('[OverlayController] 加载异常:', e);
            if (this._contentEl) {
                this._contentEl.innerHTML = `<div class="overlay-loading">异常: ${e.message}</div>`;
            }
        }
    }

    /**
     * rAF 循环：获取当前时间 → 查找活跃行 → 更新 UI。
     */
    _startRAF() {
        this._stopRAF();
        const tick = () => {
            if (this._state !== STATES.ACTIVE && this._state !== STATES.REBINDING) return;
            const currentTime = this._hostAdapter?.getCurrentTime?.() ?? 0;
            if (this._subtitlesData.length > 0 && this._orchestrator) {
                const activeIdx = findActiveLineIndex(this._subtitlesData, currentTime);
                this._orchestrator.updateUI({ activeLineIndex: activeIdx });
                this._orchestrator.updateUI({
                    playbackState: {
                        currentTime,
                        duration: this._hostAdapter?.getDuration?.() ?? 0,
                        paused: this._hostAdapter?.isPaused?.(),
                    },
                });
            }
            if (this._abRepeat) {
                this._abRepeat.checkAndLoop(currentTime);
            }
            this._rafHandle = requestAnimationFrame(tick);
        };
        this._rafHandle = requestAnimationFrame(tick);
    }

    /**
     * 停止 rAF 循环。
     */
    _stopRAF() {
        if (this._rafHandle) {
            cancelAnimationFrame(this._rafHandle);
            this._rafHandle = null;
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
            this._stopRAF();

            if (this._videoPollTimer) {
                clearTimeout(this._videoPollTimer);
                this._videoPollTimer = null;
            }

            if (this._orchestrator) {
                this._orchestrator.destroyUI();
                this._orchestrator = null;
            }

            if (this._unsubscribeNav) {
                this._unsubscribeNav();
                this._unsubscribeNav = null;
            }

            if (this._fullscreenHandler) {
                document.removeEventListener('fullscreenchange', this._fullscreenHandler);
                this._fullscreenHandler = null;
            }

            if (this._container) {
                this._container.destroy();
            }

            this._channel = null;
            this._hostAdapter = null;
            this._subtitleLoader = null;
            this._abRepeat = null;
            this._panelEl = null;
            this._contentEl = null;
            this._currentVideoId = null;
            this._subtitlesData = [];
            this._originalMountPoint = null;
            this._state = STATES.INACTIVE;

            try {
                await setActivationPreference(this._platform.getSite(), false);
            } catch (e) {
                console.warn('[OverlayController] 去激活偏好持久化失败:', e);
            }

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
            this._stopRAF();
            this._currentVideoId = videoId;

            if (this._orchestrator) {
                this._orchestrator.destroyUI();
                this._orchestrator = null;
            }

            if (this._contentEl) {
                this._contentEl.innerHTML = '<div class="overlay-loading">加载中…</div>';
            }

            this._waitForVideoAndLoad();
            console.log('[OverlayController] 重绑定中，等待视频就绪');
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
