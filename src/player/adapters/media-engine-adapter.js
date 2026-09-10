/**
 * media-engine-adapter.js — mediaEngine 端口适配器
 *
 * 将 player 专用 mediaEngine 包装为 PlaybackControlPort 契约实现。
 * 入口层（player.js）创建适配器后注入到消费方（player/modules、ui-components）。
 *
 * 归层：player/adapters（仅 player 消费，包装 player 专用 mediaEngine）
 * 边界：不 import sidepanel，不修改 mediaEngine 本身
 */

import { PLAYBACK_CONTROL_PORT } from '../../modules/ports/port-token.js';

/**
 * 创建 mediaEngine 端口适配器。
 * @param {Object} mediaEngine - player 专用 mediaEngine 对象
 * @returns {PlaybackControlPort}
 */
export function createMediaEngineAdapter(mediaEngine) {
    const _listeners = new Set();

    function _notifyStateChange() {
        if (_listeners.size === 0) return;
        const state = {
            paused: _safeCall(() => mediaEngine.isPaused(), true),
            currentTime: _safeCall(() => mediaEngine.getCurrentTime(), 0),
            duration: _safeCall(() => mediaEngine.getDuration(), 0),
        };
        for (const cb of _listeners) {
            try { cb(state); } catch (e) { console.warn('[media-engine-adapter] listener error', e); }
        }
    }

    return {
        [PLAYBACK_CONTROL_PORT]: true,

        async play() { mediaEngine.play(); },
        async pause() { mediaEngine.pause(); },
        async togglePlay() { mediaEngine.togglePlay(); },

        async seekTo(time) { mediaEngine.seekTo(time); },
        async setCurrentTime(time) { mediaEngine.setCurrentTime(time); },

        getCurrentTime() {
            return _safeCall(() => mediaEngine.getCurrentTime(), 0);
        },
        getDuration() {
            return _safeCall(() => mediaEngine.getDuration(), 0);
        },
        isPaused() {
            return _safeCall(() => mediaEngine.isPaused(), true);
        },
        hasMedia() {
            return _safeCall(() => mediaEngine.hasMedia(), false);
        },

        setPlaybackRate(rate) { mediaEngine.setPlaybackRate(rate); },
        getPlaybackRate() {
            return _safeCall(() => mediaEngine.getPlaybackRate?.(), 1);
        },

        setVolume(val) { mediaEngine.setVolume(val); },
        getVolume() {
            return _safeCall(() => mediaEngine.getVolume(), 1);
        },
        setMuted(val) { mediaEngine.setMuted(val); },
        isMuted() {
            return _safeCall(() => mediaEngine.isMuted(), false);
        },

        loadMedia(url, title, file = null, autoplay = true) {
            mediaEngine.loadMedia(url, title, file, autoplay);
        },

        getMediaMeta() {
            return {
                currentUrl: mediaEngine.currentUrl ?? null,
                currentFile: mediaEngine.currentFile ?? null,
                currentBlobUrl: mediaEngine.currentBlobUrl ?? null,
                mediaTitle: mediaEngine.mediaTitle ?? '未选择媒体文件',
                type: mediaEngine.type ?? 'none',
            };
        },

        getVideoElement() {
            return _safeCall(() => mediaEngine.getVideoElement?.(), null);
        },

        setBlobUrl(url) { mediaEngine.currentBlobUrl = url; },
        getBlobUrl() { return mediaEngine.currentBlobUrl ?? null; },

        stop() { mediaEngine.stop(); },

        subscribe(callback) {
            _listeners.add(callback);
            return () => { _listeners.delete(callback); };
        },

        _notifyStateChange,
    };
}

function _safeCall(fn, defaultValue) {
    try {
        const result = fn();
        return result ?? defaultValue;
    } catch (e) {
        return defaultValue;
    }
}