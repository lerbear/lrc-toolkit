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
 * @param {Object | (() => Object)} mediaEngineOrGetter - mediaEngine 对象或返回当前 mediaEngine 的 getter 函数
 * @returns {PlaybackControlPort}
 */
export function createMediaEngineAdapter(mediaEngineOrGetter) {
    const _listeners = new Set();
    const _get = typeof mediaEngineOrGetter === 'function' ? mediaEngineOrGetter : () => mediaEngineOrGetter;

    function _notifyStateChange() {
        if (_listeners.size === 0) return;
        const engine = _get();
        const state = {
            paused: _safeCall(() => engine.isPaused(), true),
            currentTime: _safeCall(() => engine.getCurrentTime(), 0),
            duration: _safeCall(() => engine.getDuration(), 0),
        };
        for (const cb of _listeners) {
            try { cb(state); } catch (e) { console.warn('[media-engine-adapter] listener error', e); }
        }
    }

    return {
        [PLAYBACK_CONTROL_PORT]: true,

        async play() { _get().play(); },
        async pause() { _get().pause(); },
        async togglePlay() { _get().togglePlay(); },

        async seekTo(time) { _get().seekTo(time); },
        async setCurrentTime(time) { _get().setCurrentTime?.(time); },

        getCurrentTime() {
            return _safeCall(() => _get().getCurrentTime(), 0);
        },
        getDuration() {
            return _safeCall(() => _get().getDuration(), 0);
        },
        isPaused() {
            return _safeCall(() => _get().isPaused(), true);
        },
        hasMedia() {
            return _safeCall(() => _get().hasMedia(), false);
        },

        setPlaybackRate(rate) { _get().setPlaybackRate(rate); },
        getPlaybackRate() {
            return _safeCall(() => _get().getPlaybackRate?.(), 1);
        },

        setVolume(val) { _get().setVolume(val); },
        getVolume() {
            return _safeCall(() => _get().getVolume(), 1);
        },
        setMuted(val) { _get().setMuted(val); },
        isMuted() {
            return _safeCall(() => _get().isMuted(), false);
        },

        loadMedia(url, title, file = null, autoplay = true) {
            _get().loadMedia(url, title, file, autoplay);
        },

        getMediaMeta() {
            const engine = _get();
            return {
                currentUrl: engine.currentUrl ?? null,
                currentFile: engine.currentFile ?? null,
                currentBlobUrl: engine.currentBlobUrl ?? null,
                mediaTitle: engine.mediaTitle ?? '未选择媒体文件',
                type: engine.type ?? 'none',
            };
        },

        getVideoElement() {
            return _safeCall(() => _get().getVideoElement?.() ?? _get().nativeEl ?? null, null);
        },

        setBlobUrl(url) { _get().currentBlobUrl = url; },
        getBlobUrl() { return _get().currentBlobUrl ?? null; },

        stop() { _get().stop?.(); },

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
