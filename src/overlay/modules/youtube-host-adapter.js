// ============================================================
// youtube-host-adapter.js — youtube 宿主适配器（实现 PlaybackControlPort）
// ============================================================
// design.md §2.4.3：包装 youtube #movie_player API
// 控制方法经 channel 调 #movie_player API（MAIN world API isolated 无权直接调）
// getCurrentTime 优先直接读 videoEl.currentTime（性能优化，保障高亮 ≤ 100ms）
// ============================================================

/**
 * 创建 youtube 宿主适配器，实现完整 PlaybackControlPort 22 方法契约。
 * @param {{ moviePlayer: object|null, videoEl: HTMLVideoElement|null, channel: { send: Function, on: Function }|null }} opts
 * @returns {PlaybackControlPort}
 */
export function createYouTubeHostAdapter({ moviePlayer, videoEl, channel }) {
    function _sendCommand(action, params = {}) {
        if (channel?.send) return channel.send('PLAYER_COMMAND', { action, params });
        return Promise.resolve({ ok: false, error: 'no-channel' });
    }

    return {
        async play() { await _sendCommand('playVideo'); },
        async pause() { await _sendCommand('pauseVideo'); },
        async togglePlay() {
            if (videoEl?.paused) await _sendCommand('playVideo');
            else await _sendCommand('pauseVideo');
        },
        async seekTo(time) { await _sendCommand('seekTo', { time }); },
        async setCurrentTime(time) { await _sendCommand('seekTo', { time }); },
        getCurrentTime() { return videoEl?.currentTime ?? 0; },
        getDuration() { return videoEl?.duration ?? 0; },
        isPaused() { return videoEl ? videoEl.paused : true; },
        hasMedia() { return !!videoEl && videoEl.readyState > 0; },
        setPlaybackRate(rate) { _sendCommand('setPlaybackRate', { rate }); },
        getPlaybackRate() { return videoEl?.playbackRate ?? 1; },
        setVolume(val) { _sendCommand('setVolume', { volume: val }); },
        getVolume() { return videoEl?.volume ?? 0; },
        setMuted(val) { _sendCommand(val ? 'mute' : 'unMute'); },
        isMuted() { return videoEl ? videoEl.muted : false; },
        loadMedia() { /* noop：宿主视频已存在 */ },
        getMediaMeta() {
            return {
                currentUrl: location.href,
                currentFile: null,
                currentBlobUrl: null,
                mediaTitle: document.title,
                type: 'youtube',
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