// ============================================================
// player-bridge.js — 播放器桥接（overlay 专用）
// ============================================================
// 经 background.js 中转到 content-bridge → MAIN world
// ============================================================

const COMMAND_TIMEOUT = 5000;

export class PlayerBridge {
    constructor() {
        this._videoEl = null;
        this._ready = false;
    }

    bind(videoEl) {
        this._videoEl = videoEl;
        this._ready = !!videoEl;
    }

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

    getCurrentTime() {
        if (this._videoEl) {
            return this._videoEl.currentTime || 0;
        }
        return 0;
    }

    getDuration() {
        if (this._videoEl) {
            return this._videoEl.duration || 0;
        }
        return 0;
    }

    async _sendCommand(action, params = {}) {
        try {
            await Promise.race([
                chrome.runtime.sendMessage({ type: 'OVERLAY_PLAYER_COMMAND', action, params }),
                new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), COMMAND_TIMEOUT)),
            ]);
            return { success: true };
        } catch (e) {
            console.error(`[PlayerBridge] ${action} 失败:`, e);
            return { success: false, error: e.message };
        }
    }

    async play() { return this._sendCommand('play'); }
    async pause() { return this._sendCommand('pause'); }
    async seekTo(time) { return this._sendCommand('seekTo', { time }); }
    async setPlaybackRate(rate) { return this._sendCommand('setPlaybackRate', { rate }); }

    async getPlayerState() {
        try {
            return await chrome.runtime.sendMessage({ type: 'OVERLAY_GET_PLAYER_STATE' });
        } catch (e) {
            return null;
        }
    }

    isReady() {
        return this._ready;
    }
}
