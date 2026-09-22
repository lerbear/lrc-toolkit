// ============================================================
// sidepanel-media-engine.js - Phase 6 extracted module
// ============================================================

import { AppState, AppConstants, _log, _warn } from '../../modules/state.js';

import { updateSubtitleHighlight } from '../../player/modules/subtitle-navigate.js';
import { updateChapterStatus, mapGlobalToFilteredProgress } from '../../player/modules/search-outline.js';
import { formatTime } from '../../modules/ui-utils.js';
import * as LearningDB from '../../modules/learning-db.js';

import { updateCCOverlayContent } from './sidepanel-cc-inject.js';
import { renderRecentWatchList } from './sidepanel-chrome-bridge.js';
import { state } from './sidepanel-shared.js';;

const DEBUG_SEEK_DIAGNOSE = false;
let _refreshDiagCount = 0;

export const playBtn = document.getElementById('custom-play-btn');
export const seekBar = document.getElementById('seek-bar');
export const currentTimeEl = document.getElementById('current-time');
export const volumeIcon = document.getElementById('volume-icon');

export let _currentEngineType = 'youtube';

export const mediaEngine = {
    type: 'youtube',
    _platform: 'youtube',
    _tabId: null,
    _currentTime: 0,
    _duration: 0,
    _paused: true,
    _volume: 1,
    _muted: false,
    _playbackRate: 1,

    setTabId(tabId) { this._tabId = tabId; },
    setPlatform(platform) { this._platform = platform || 'youtube'; },

    async _executeInMainWorld(fn, args = []) {
        if (!this._tabId) return null;
        try {
            const results = await chrome.scripting.executeScript({
                target: { tabId: this._tabId },
                world: 'MAIN',
                func: fn,
                args: args,
            });
            return results?.[0]?.result;
        } catch (e) {
            console.error('[SeekDiagnose] _executeInMainWorld FAILED:', e.message, 'tabId:', this._tabId);
            return null;
        }
    },

    async play() {
        await this._executeInMainWorld(() => {
            if (location.hostname.includes('bilibili.com')) {
                const video = document.querySelector('video');
                if (video) video.play();
                return;
            }
            const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
            if (player && player.playVideo) player.playVideo();
        });
        this._paused = false;
        updatePlayState();
    },

    async pause() {
        await this._executeInMainWorld(() => {
            if (location.hostname.includes('bilibili.com')) {
                const video = document.querySelector('video');
                if (video) video.pause();
                return;
            }
            const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
            if (player && player.pauseVideo) player.pauseVideo();
        });
        this._paused = true;
        updatePlayState();
    },

    async togglePlay() {
        if (this._paused) { await this.play(); } else { await this.pause(); }
    },

    getCurrentTime() { return this._currentTime; },
    getDuration() { return this._duration; },
    isPaused() { return this._paused; },
    hasMedia() { return this._tabId !== null; },
    getVolume() { return this._volume; },
    getMuted() { return this._muted; },
    getVideoElement() { return null; },
    getPlaybackRate() { return this._playbackRate || 1; },

    async setCurrentTime(time) {
        console.log('[SeekDiagnose] setCurrentTime tabId=' + this._tabId + ' time=' + time);
        await this._executeInMainWorld((t) => {
            if (location.hostname.includes('bilibili.com')) {
                const video = document.querySelector('video');
                if (!video) return;
                const seekableInfo = video.seekable.length > 0
                    ? '[' + video.seekable.start(0).toFixed(1) + ',' + video.seekable.end(0).toFixed(1) + ']'
                    : 'empty';
                console.log('[SeekDiagnose] before', { target: t, cur: video.currentTime.toFixed(1), dur: video.duration, seekable: seekableInfo });

                video.currentTime = t;

                if (video.seekable.length > 0 && t >= video.seekable.start(0) && t <= video.seekable.end(0) + 0.5) {
                    return;
                }

                const biliPlayer = window.player
                    || (document.querySelector('.bpx-player-container') && document.querySelector('.bpx-player-container').__bpxPlayer)
                    || window.__bpxPlayer;
                if (biliPlayer && typeof biliPlayer.seek === 'function') {
                    biliPlayer.seek(t);
                    console.log('[SeekDiagnose] bpxPlayer.seek fallback', { target: t });
                    return;
                }

                const progressSelectors = [
                    '.bpx-player-progress',
                    '.bpx-player-progress-bar',
                    '.bilibili-player-video-progress',
                    '.squirtle-progress',
                    '.bpx-progress-bar',
                ];
                for (const sel of progressSelectors) {
                    const bar = document.querySelector(sel);
                    if (!bar || video.duration <= 0 || !isFinite(video.duration)) continue;
                    const rect = bar.getBoundingClientRect();
                    if (rect.width <= 0) continue;
                    const x = rect.left + Math.min(1, t / video.duration) * rect.width;
                    const y = rect.top + rect.height / 2;
                    const opts = { clientX: x, clientY: y, bubbles: true, cancelable: true };
                    bar.dispatchEvent(new PointerEvent('pointerdown', opts));
                    bar.dispatchEvent(new PointerEvent('pointerup', opts));
                    bar.dispatchEvent(new MouseEvent('mousedown', opts));
                    bar.dispatchEvent(new MouseEvent('mouseup', opts));
                    console.log('[SeekDiagnose] progress click fallback', { sel, target: t, x, y });
                    return;
                }
                return;
            }
            const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
            if (player && player.seekTo) player.seekTo(t, true);
        }, [time]);
        this._currentTime = time;
        if (DEBUG_SEEK_DIAGNOSE && this._tabId) {
            chrome.runtime.sendMessage({ type: 'SEEK_DIAGNOSE', tabId: this._tabId })
                .catch(() => {});
        }
    },

    async seekTo(time) { await this.setCurrentTime(time); },

    async setVolume(vol) {
        await this._executeInMainWorld((v) => {
            if (location.hostname.includes('bilibili.com')) {
                const video = document.querySelector('video');
                if (video) video.volume = Math.max(0, Math.min(1, v));
                return;
            }
            const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
            if (player && player.setVolume) player.setVolume(Math.round(v * 100));
        }, [vol]);
        this._volume = vol;
    },

    async setMuted(muted) {
        await this._executeInMainWorld((m) => {
            if (location.hostname.includes('bilibili.com')) {
                const video = document.querySelector('video');
                if (video) video.muted = !!m;
                return;
            }
            const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
            if (player) { m ? player.mute() : player.unMute(); }
        }, [muted]);
        this._muted = muted;
    },

    async isMuted() {
        const result = await this._executeInMainWorld(() => {
            if (location.hostname.includes('bilibili.com')) {
                const video = document.querySelector('video');
                return video ? video.muted : false;
            }
            const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
            return player && player.isMuted ? player.isMuted() : false;
        });
        this._muted = result || false;
        return this._muted;
    },

    async setPlaybackRate(rate) {
        await this._executeInMainWorld((r) => {
            if (location.hostname.includes('bilibili.com')) {
                const video = document.querySelector('video');
                if (video) video.playbackRate = r;
                return;
            }
            const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
            if (player && player.setPlaybackRate) player.setPlaybackRate(r);
        }, [rate]);
        this._playbackRate = rate;
    },

    async refreshState() {
        const result = await this._executeInMainWorld(() => {
            try {
                if (location.hostname.includes('bilibili.com')) {
                    const video = document.querySelector('video');
                    if (!video) return null;
                    const ct = video.currentTime;
                    const dur = video.duration;
                    const seekable = video.seekable.length > 0
                        ? { start: video.seekable.start(0), end: video.seekable.end(0) }
                        : null;
                    return {
                        currentTime: (ct && isFinite(ct) && ct >= 0) ? ct : 0,
                        duration: (dur && isFinite(dur) && dur > 0) ? dur : 0,
                        state: video.paused ? 2 : 1,
                        volume: video.volume || 1,
                        muted: video.muted || false,
                        seekable,
                    };
                }
                const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
                if (!player) return null;
                return {
                    currentTime: player.getCurrentTime ? player.getCurrentTime() : 0,
                    duration: player.getDuration ? player.getDuration() : 0,
                    state: player.getPlayerState ? player.getPlayerState() : -1,
                    volume: player.getVolume ? player.getVolume() / 100 : 1,
                    muted: player.isMuted ? player.isMuted() : false,
                };
            } catch (e) { return null; }
        });
        if (result) {
            if (_refreshDiagCount < 5) {
                _refreshDiagCount++;
                console.log('[SeekDiagnose] refreshState', {
                    currentTime: result.currentTime,
                    duration: result.duration,
                    seekable: result.seekable,
                    paused: result.state !== 1,
                });
            }
            const wasPaused = this._paused;
            this._currentTime = result.currentTime || 0;
            this._duration = result.duration || 0;
            this._paused = result.state !== 1;
            this._volume = result.volume || 1;
            this._muted = result.muted || false;
            if (wasPaused !== this._paused) updatePlayState();
        }
    },
};
export const localMediaEngine = {
    type: 'local',
    _element: null,       // HTMLAudioElement or HTMLVideoElement
    _objectUrl: null,     // Object URL for local files (needs revocation)
    _currentTime: 0,
    _duration: 0,
    _paused: true,
    _volume: 1,
    _muted: false,
    _playbackRate: 1,
    _mediaLoaded: false,
    _currentSourceId: null,
    _lastRecordFlushAt: 0,

    loadMedia(url, mediaType, sourceInfo) {
        this.cleanup();
        const tag = (mediaType === 'video') ? 'video' : 'audio';
        const el = document.createElement(tag);
        el.style.display = 'none';
        el.preload = 'auto';
        el.src = url;
        document.body.appendChild(el);
        this._element = el;
        this._mediaLoaded = false;

        this._currentSourceId = null;
        this._lastRecordFlushAt = 0;
        if (sourceInfo) {
            LearningDB.findOrCreatePairing(sourceInfo)
                .then(pairing => { this._currentSourceId = pairing.source_id; })
                .catch(e => console.warn('[LearningDB] findOrCreatePairing failed:', e));
        }

        el.addEventListener('loadedmetadata', () => {
            this._duration = el.duration || 0;
            this._mediaLoaded = true;
            updateMediaInfo();
            if (this._currentSourceId) {
                LearningDB.putRecord({
                    source_id: this._currentSourceId,
                    duration: this._duration,
                    increment_play: true,
                }).catch(e => console.warn('[LearningDB] putRecord failed:', e));
                setTimeout(renderRecentWatchList, 1500);
            }
        });
        el.addEventListener('timeupdate', () => {
            this._currentTime = el.currentTime || 0;
            if (this._currentSourceId) {
                const now = Date.now();
                if (now - this._lastRecordFlushAt >= 5000) {
                    this._lastRecordFlushAt = now;
                    LearningDB.putRecord({
                        source_id: this._currentSourceId,
                        position: this._currentTime,
                        duration: this._duration,
                    }).catch(e => console.warn('[LearningDB] putRecord failed:', e));
                }
            }
        });
        el.addEventListener('play', () => {
            this._paused = false;
            updatePlayState();
        });
        el.addEventListener('pause', () => {
            this._paused = true;
            updatePlayState();
        });
        el.addEventListener('ended', () => {
            this._paused = true;
            updatePlayState();
            handleMediaEnded();
        });
        el.addEventListener('volumechange', () => {
            this._volume = el.volume;
            this._muted = el.muted;
        });
        el.addEventListener('ratechange', () => {
            this._playbackRate = el.playbackRate;
        });
    },

    setObjectUrl(url) {
        this._objectUrl = url;
    },

    async play() {
        if (this._element) {
            try { await this._element.play(); } catch (e) { console.warn('[LRC Toolkit] play error:', e); }
        }
        this._paused = false;
        updatePlayState();
    },

    async pause() {
        if (this._element) {
            this._element.pause();
        }
        this._paused = true;
        updatePlayState();
    },

    async togglePlay() {
        if (this._paused) { await this.play(); } else { await this.pause(); }
    },

    getCurrentTime() { return this._currentTime; },
    getDuration() { return this._duration; },
    isPaused() { return this._paused; },
    hasMedia() { return this._mediaLoaded; },
    getVolume() { return this._volume; },
    getMuted() { return this._muted; },
    getVideoElement() { return this._element; },
    getPlaybackRate() { return this._playbackRate || 1; },

    async setCurrentTime(time) {
        if (this._element) {
            this._element.currentTime = time;
        }
        this._currentTime = time;
    },

    async seekTo(time) { await this.setCurrentTime(time); },

    async setVolume(vol) {
        if (this._element) {
            this._element.volume = vol;
        }
        this._volume = vol;
    },

    async setMuted(muted) {
        if (this._element) {
            this._element.muted = muted;
        }
        this._muted = muted;
    },

    async setPlaybackRate(rate) {
        if (this._element) {
            this._element.playbackRate = rate;
        }
        this._playbackRate = rate;
    },

    async refreshState() {
        if (this._element) {
            this._currentTime = this._element.currentTime || 0;
            this._duration = this._element.duration || 0;
            this._paused = this._element.paused;
            this._volume = this._element.volume;
            this._muted = this._element.muted;
            this._playbackRate = this._element.playbackRate;
        }
    },

    cleanup() {
        if (this._currentSourceId && this._currentTime > 0) {
            LearningDB.putRecord({
                source_id: this._currentSourceId,
                position: this._currentTime,
                duration: this._duration,
            }).catch(e => console.warn('[LearningDB] final flush failed:', e));
        }
        this._currentSourceId = null;
        this._lastRecordFlushAt = 0;
        if (this._element) {
            this._element.pause();
            this._element.src = '';
            if (this._element.parentNode) {
                this._element.parentNode.removeChild(this._element);
            }
            this._element = null;
        }
        if (this._objectUrl) {
            URL.revokeObjectURL(this._objectUrl);
            this._objectUrl = null;
        }
        this._currentTime = 0;
        this._duration = 0;
        this._paused = true;
        this._volume = 1;
        this._muted = false;
        this._playbackRate = 1;
        this._mediaLoaded = false;
    },
};

export function switchToLocalEngine() {
    if (_currentEngineType === 'local') return;
    _currentEngineType = 'local';
    mediaEngine.type = 'local';
    mediaEngine.play = localMediaEngine.play.bind(localMediaEngine);
    mediaEngine.pause = localMediaEngine.pause.bind(localMediaEngine);
    mediaEngine.togglePlay = localMediaEngine.togglePlay.bind(localMediaEngine);
    mediaEngine.getCurrentTime = localMediaEngine.getCurrentTime.bind(localMediaEngine);
    mediaEngine.getDuration = localMediaEngine.getDuration.bind(localMediaEngine);
    mediaEngine.isPaused = localMediaEngine.isPaused.bind(localMediaEngine);
    mediaEngine.hasMedia = localMediaEngine.hasMedia.bind(localMediaEngine);
    mediaEngine.getVolume = localMediaEngine.getVolume.bind(localMediaEngine);
    mediaEngine.getMuted = localMediaEngine.getMuted.bind(localMediaEngine);
    mediaEngine.setCurrentTime = localMediaEngine.setCurrentTime.bind(localMediaEngine);
    mediaEngine.seekTo = localMediaEngine.seekTo.bind(localMediaEngine);
    mediaEngine.setVolume = localMediaEngine.setVolume.bind(localMediaEngine);
    mediaEngine.setMuted = localMediaEngine.setMuted.bind(localMediaEngine);
    mediaEngine.setPlaybackRate = localMediaEngine.setPlaybackRate.bind(localMediaEngine);
    mediaEngine.refreshState = localMediaEngine.refreshState.bind(localMediaEngine);
    mediaEngine.getVideoElement = localMediaEngine.getVideoElement.bind(localMediaEngine);
    mediaEngine.getPlaybackRate = localMediaEngine.getPlaybackRate.bind(localMediaEngine);
    console.log('[LRC Toolkit] Switched to local media engine');
}

const _youtubeEngineMethods = {
    play: mediaEngine.play.bind(mediaEngine),
    pause: mediaEngine.pause.bind(mediaEngine),
    togglePlay: mediaEngine.togglePlay.bind(mediaEngine),
    getCurrentTime: mediaEngine.getCurrentTime.bind(mediaEngine),
    getDuration: mediaEngine.getDuration.bind(mediaEngine),
    isPaused: mediaEngine.isPaused.bind(mediaEngine),
    hasMedia: mediaEngine.hasMedia.bind(mediaEngine),
    getVolume: mediaEngine.getVolume.bind(mediaEngine),
    getMuted: mediaEngine.getMuted.bind(mediaEngine),
    setCurrentTime: mediaEngine.setCurrentTime.bind(mediaEngine),
    seekTo: mediaEngine.seekTo.bind(mediaEngine),
    setVolume: mediaEngine.setVolume.bind(mediaEngine),
    setMuted: mediaEngine.setMuted.bind(mediaEngine),
    setPlaybackRate: mediaEngine.setPlaybackRate.bind(mediaEngine),
    refreshState: mediaEngine.refreshState.bind(mediaEngine),
    getVideoElement: mediaEngine.getVideoElement.bind(mediaEngine),
    getPlaybackRate: mediaEngine.getPlaybackRate.bind(mediaEngine),
};

export function switchToYouTubeEngine() {
    if (_currentEngineType === 'youtube') return;
    _currentEngineType = 'youtube';
    mediaEngine.type = 'youtube';
    mediaEngine.play = _youtubeEngineMethods.play;
    mediaEngine.pause = _youtubeEngineMethods.pause;
    mediaEngine.togglePlay = _youtubeEngineMethods.togglePlay;
    mediaEngine.getCurrentTime = _youtubeEngineMethods.getCurrentTime;
    mediaEngine.getDuration = _youtubeEngineMethods.getDuration;
    mediaEngine.isPaused = _youtubeEngineMethods.isPaused;
    mediaEngine.hasMedia = _youtubeEngineMethods.hasMedia;
    mediaEngine.getVolume = _youtubeEngineMethods.getVolume;
    mediaEngine.getMuted = _youtubeEngineMethods.getMuted;
    mediaEngine.setCurrentTime = _youtubeEngineMethods.setCurrentTime;
    mediaEngine.seekTo = _youtubeEngineMethods.seekTo;
    mediaEngine.setVolume = _youtubeEngineMethods.setVolume;
    mediaEngine.setMuted = _youtubeEngineMethods.setMuted;
    mediaEngine.setPlaybackRate = _youtubeEngineMethods.setPlaybackRate;
    mediaEngine.refreshState = _youtubeEngineMethods.refreshState;
    mediaEngine.getVideoElement = _youtubeEngineMethods.getVideoElement;
    mediaEngine.getPlaybackRate = _youtubeEngineMethods.getPlaybackRate;
    console.log('[LRC Toolkit] Switched to YouTube media engine');
}

export function executeInMainWorld(tabId, func, args = []) {
    return chrome.scripting.executeScript({
        target: { tabId },
        func,
        args,
        world: 'MAIN'
    }).then(results => {
        if (results && results.length > 0) return results[0].result;
        return null;
    }).catch(e => {
        console.error('[LRC Toolkit] executeInMainWorld FAILED:', e.message);
        return null;
    });
}

export function sendToTab(tabId, message) {
    return chrome.tabs.sendMessage(tabId, message).catch(e => null);
}

export function updateUI() {
    if (!mediaEngine.hasMedia()) return;
    const duration = mediaEngine.getDuration();
    if (!duration) return;

    const currentTime = mediaEngine.getCurrentTime();

    if (AppState.filteredChapterIndex >= 0 && AppState.chapterEndTime > 0) {
        if (currentTime >= AppState.chapterEndTime) {
            mediaEngine.pause();
            mediaEngine.setCurrentTime(AppState.chapterEndTime);
            return;
        }
    }

    const percent = mapGlobalToFilteredProgress(currentTime);

    if (seekBar) {
        seekBar.value = percent;
        updateSliderBackground(percent);
    }
    if (currentTimeEl) currentTimeEl.textContent = formatTime(currentTime);

    const totalTimeEl = document.getElementById('total-time');
    if (totalTimeEl) {
        if (AppState.filteredChapterIndex >= 0 && AppState.chapterEndTime > 0) {
            totalTimeEl.textContent = formatTime(AppState.chapterEndTime);
        } else {
            totalTimeEl.textContent = formatTime(duration);
        }
    }
}

export function updatePlayState() {
    if (!playBtn) return;
    if (!mediaEngine.isPaused()) {
        playBtn.innerHTML = '<span class="btn-icon">⏸</span>';
    } else {
        playBtn.innerHTML = '<span class="btn-icon">▶</span>';
    }
}

export function updateSliderBackground(value) {
    if (!seekBar) return;
    const isDarkMode = document.body.classList.contains('dark-mode');
    if (isDarkMode) {
        seekBar.style.background = `linear-gradient(to right, #C4A77D ${value}%, rgba(150, 130, 110, 0.3) ${value}%)`;
    } else {
        seekBar.style.background = `linear-gradient(to right, #C4A77D ${value}%, rgba(210, 180, 140, 0.4) ${value}%)`;
    }
}

export function updateMediaInfo() {
    if (!mediaEngine.hasMedia()) return;
    const duration = mediaEngine.getDuration();

    if (AppState.filteredChapterIndex >= 0 && AppState.chapterEndTime > 0) {
        const totalTimeEl = document.getElementById('total-time');
        if (totalTimeEl) totalTimeEl.textContent = formatTime(AppState.chapterEndTime);
    } else if (duration) {
        const totalTimeEl = document.getElementById('total-time');
        if (totalTimeEl) totalTimeEl.textContent = formatTime(duration);
    }
}

export function handleMediaEnded() {
}

export function updateVolumeIcon(volume, muted) {
    if (!volumeIcon) return;
    if (muted || volume === 0) {
        volumeIcon.innerHTML = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line>';
    } else if (volume < 0.5) {
        volumeIcon.innerHTML = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>';
    } else {
        volumeIcon.innerHTML = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>';
    }
}

export function setPlaybackRate(rate) {
    mediaEngine.setPlaybackRate(rate);
    const speedSlider = document.getElementById('speed-slider');
    const speedVal = document.getElementById('speed-val');
    if (speedSlider) speedSlider.value = rate;
    if (speedVal) speedVal.textContent = rate.toFixed(1) + "x";
}

export function setupTimePolling() {
    let polling = false;
    setInterval(async () => {
        // For YouTube engine, check _tabId; for local engine, skip that check
        const isYouTube = _currentEngineType === 'youtube';
        if ((isYouTube && !mediaEngine._tabId) || polling) return;
        polling = true;
        try {
            await mediaEngine.refreshState();
            if (mediaEngine.hasMedia()) {
                updateUI();
                updateSubtitleHighlight();
                updateCCOverlayContent(mediaEngine.getCurrentTime());
                updateChapterStatus(mediaEngine.getCurrentTime());

                if (AppState.isRepeatMode && mediaEngine.getCurrentTime() * 1000 >= AppState.repeatEnd) {
                    mediaEngine.setCurrentTime(AppState.repeatStart / 1000);
                    if (mediaEngine.isPaused()) mediaEngine.play();
                }
            }
        } catch (e) { }
        polling = false;
    }, 250);
}
