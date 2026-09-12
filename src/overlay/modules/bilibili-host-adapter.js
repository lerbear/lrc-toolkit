// ============================================================
// bilibili-host-adapter.js — bilibili 宿主适配器（实现 PlaybackControlPort）
// ============================================================
// design.md §2.4.2：包装 bilibili <video> 元素
// 控制方法经 channel 发 PLAYER_COMMAND（同 frame → content-bridge → MAIN world）
// 读取方法直接读 videoEl 属性（isolated world 可读 <video> 属性）
// ============================================================

/**
 * 创建 bilibili 宿主适配器，实现完整 PlaybackControlPort 22 方法契约。
 * @param {{ videoEl: HTMLVideoElement|null, channel: { send: Function, on: Function }|null }} opts
 * @returns {PlaybackControlPort}
 */
export function createBilibiliHostAdapter({ videoEl, channel }) {
    function _sendCommand(action, params = {}) {
        if (channel?.send) return channel.send('PLAYER_COMMAND', { action, params });
        return Promise.resolve({ ok: false, error: 'no-channel' });
    }

    return {
        async play() { await _sendCommand('play'); },
        async pause() { await _sendCommand('pause'); },
        async togglePlay() {
            if (videoEl?.paused) await _sendCommand('play');
            else await _sendCommand('pause');
        },
        async seekTo(time) { await _sendCommand('seekTo', { time }); },
        async setCurrentTime(time) { await _sendCommand('seekTo', { time }); },
        getCurrentTime() { return videoEl?.currentTime ?? 0; },
        getDuration() { return videoEl?.duration ?? 0; },
        isPaused() { return videoEl ? videoEl.paused : true; },
        hasMedia() { return !!videoEl && videoEl.readyState > 0; },
        setPlaybackRate(rate) { if (videoEl) videoEl.playbackRate = rate; },
        getPlaybackRate() { return videoEl?.playbackRate ?? 1; },
        setVolume(val) { if (videoEl) videoEl.volume = val; },
        getVolume() { return videoEl?.volume ?? 0; },
        setMuted(val) { if (videoEl) videoEl.muted = val; },
        isMuted() { return videoEl ? videoEl.muted : false; },
        loadMedia() { /* noop：宿主视频已存在 */ },
        getMediaMeta() {
            return {
                currentUrl: location.href,
                currentFile: null,
                currentBlobUrl: null,
                mediaTitle: document.title,
                type: 'native',
            };
        },
        getVideoElement() { return videoEl; },
        setBlobUrl() { /* noop */ },
        getBlobUrl() { return null; },
        stop() { /* noop：不停止宿主视频 */ },
        subscribe(callback) {
            if (!videoEl) return () => {};
            const handler = () => {
                try { callback({ paused: videoEl.paused, currentTime: videoEl.currentTime, duration: videoEl.duration }); } catch (_) {}
            };
            videoEl.addEventListener('timeupdate', handler);
            videoEl.addEventListener('play', handler);
            videoEl.addEventListener('pause', handler);
            videoEl.addEventListener('ended', handler);
            return () => {
                videoEl.removeEventListener('timeupdate', handler);
                videoEl.removeEventListener('play', handler);
                videoEl.removeEventListener('pause', handler);
                videoEl.removeEventListener('ended', handler);
            };
        },
    };
}