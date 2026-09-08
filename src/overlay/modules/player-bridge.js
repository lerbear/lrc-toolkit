// ============================================================
// player-bridge.js — 播放器桥接（overlay 专用）
// ============================================================
// design.md §2.2.2 D 节
// 职责：封装视频控制动作（经 content-bridge 消息通道）+ 
//       高频时间读取（直接读 DOM，无消息开销）。
// ============================================================

const COMMAND_TIMEOUT = 5000;

export class PlayerBridge {
    constructor() {
        this._videoEl = null;
        this._ready = false;
    }

    /**
     * 绑定视频元素（isolated world 可直接访问 DOM）。
     * @param {HTMLVideoElement} videoEl
     */
    bind(videoEl) {
        this._videoEl = videoEl;
        this._ready = !!videoEl;
    }

    /**
     * 查找并绑定页面中的 <video> 元素。
     * @returns {boolean} 是否成功绑定
     */
    autoBind() {
        const video = document.querySelector('video');
        if (video) {
            this.bind(video);
            return true;
        }
        console.warn('[PlayerBridge] 未找到 <video> 元素');
        this._ready = false;
        return false;
    }

    /**
     * 获取当前播放时间（秒）。直接读 DOM，无 Promise。
     * @returns {number}
     */
    getCurrentTime() {
        if (this._videoEl) {
            return this._videoEl.currentTime || 0;
        }
        return 0;
    }

    /**
     * 获取视频总时长（秒）。直接读 DOM，无 Promise。
     * @returns {number}
     */
    getDuration() {
        if (this._videoEl) {
            return this._videoEl.duration || 0;
        }
        return 0;
    }

    /**
     * 发送控制命令。
     * @param {string} action - play/pause/seekTo/setPlaybackRate
     * @param {Object} [params] - 命令参数
     * @returns {Promise<Object>}
     */
    async _sendCommand(action, params = {}) {
        try {
            const response = await Promise.race([
                chrome.runtime.sendMessage({ type: 'PLAYER_COMMAND', action, params }),
                new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), COMMAND_TIMEOUT)),
            ]);
            if (!response) {
                console.warn('[PlayerBridge] 控制通道未就绪');
                return { success: false, error: 'channel_not_ready' };
            }
            return response;
        } catch (e) {
            console.error(`[PlayerBridge] ${action} 失败:`, e);
            return { success: false, error: e.message };
        }
    }

    async play() {
        return this._sendCommand('play');
    }

    async pause() {
        return this._sendCommand('pause');
    }

    async seekTo(time) {
        return this._sendCommand('seekTo', { time });
    }

    async setPlaybackRate(rate) {
        return this._sendCommand('setPlaybackRate', { rate });
    }

    async getPlayerState() {
        return this._sendCommand('getState');
    }

    isReady() {
        return this._ready;
    }
}