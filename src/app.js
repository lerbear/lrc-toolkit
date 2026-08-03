import { parseJson3, detectLanguage, segmentJapaneseSubtitles, segmentJapaneseSubtitlesAsync, segmentEnglishSubtitles, segmentSubtitlesUnified } from './modules/subtitle-processor.js';
import { createSubtitleCard, formatTime, downloadFile, POS_COLORS, JLPT_COLORS } from './modules/ui-utils.js';
import { DictManager } from './modules/dict-manager.js';
import { subtitleSegmenter } from './modules/subtitle-segmenter.js';
import { OpenListClient } from './modules/openlist-client.js';
import * as LearningDB from './modules/learning-db.js';
import * as NetEaseAPI from './modules/netease-api.js';
import * as QQMusicAPI from './modules/qqmusic-api.js';
import * as KugouAPI from './modules/kugou-api.js';
import '../../lrc-toolkit/frontend/js/wordbook.js';
import { initSelectionToolbar } from './modules/selection-toolbar.js';

// ============================================================
// Constants (inlined from state.js)
// ============================================================
const DEBUG = false;
function _log(...args) { if (DEBUG) console.log('[LRC]', ...args); }

const BATCH_SIZE = 50;
const MAX_CARDS = 200;
const SCROLL_LOCK_TIME = 2000;
const SCROLL_THROTTLE = 100;
const RERENDER_COOLDOWN = 500;
const TIMING = { IMMEDIATE: 0 };
const COLOR_PALETTE = [
    '#ffccd5', '#ffe0b2', '#fff9c4', '#bbdefb', '#b2ebf2',
    '#d1c4e9', '#f8bbd0', '#c8e6c9', '#ffecb3', '#cfd8dc',
    '#d7ccc8', '#f0f4c3',
];
const posColors = {
    '名詞': '#D1F2EB', '動詞': '#D6EAF8', '形容詞': '#FCF3CF',
    '形容動詞': '#EBDEF0', '助詞': '#FAE5D3', '助動詞': '#D6EAF8',
    '副詞': '#E6D6D0', '連体詞': '#EBEDEF', '接続詞': '#FFF0D0',
    '感動詞': '#E8F8F5', '補助記号': '#F2F3F4', '記号': '#F2F3F4',
    '接頭詞': '#E8DAEF', '接尾詞': '#D2B4DE', 'その他': '#FAFAFA',
    'EN': 'transparent', 'Punctuation': 'transparent', 'Unknown': 'transparent',
};

// ============================================================
// State (inlined from state.js, converted to module-level vars)
// ============================================================
let subtitlesData = [];
let chaptersData = [];
let currentLanguage = 'ja';
let isTranslating = false;
let translationSettings = { provider: 'google', targetLang: 'zh-CN', autoTranslateYouTube: true };

let cachedCards = [];
let allCardElements = [];
let renderedEndIndex = 0;
let scrollSentinel = null;
let observer = null;
let lastActiveLineIndex = -1;
let activeCardEl = null;
let vocabPrototypeMap = new Map();
let cards = [];

let allTypes = [];
let allLevels = [];
const filterState = {
    type: new Set(),
    level: new Set(),
    selectedSpeakers: null,
    bookmarked: false,
};

let isRubyVisible = true;
let isTranslationVisible = true;
let showSpeakerTags = true;

let isSpeakerMaskMode = false;
let isMuteOnSpeakerMask = false;
let isMutedByMask = false;

let isRepeatMode = false;
let repeatStart = 0;
let repeatEnd = 0;
let repeatCardIndex = -1;
let lastVolume = 0.5;

let autoScrollEnabled = true;
let userScrolling = false;
let scrollTimeout = null;
let lastScrollTime = 0;
let userScrollingSidebar = false;
let ignoreNextScroll = false;
let lastReRenderTime = 0;
let ignoreSidebarScroll = false;

let isChapterFilterMode = false;
let filteredChapterIndex = -1;
let chapterStartTime = 0;
let chapterEndTime = 0;

let studylistRenderedCount = 0;
let studylistFilteredItems = [];
let isSearching = false;
let studylistObserver = null;
let studylistSentinel = null;
let currentSearchQuery = '';

let currentCardIndex = -1;
let keyboardControlActive = false;
let keyboardIndicatorTimeout = null;

let controlsTimer = null;

let subtitlesContainer;

const dictManager = new DictManager();

// ============================================================
// mediaEngine - YouTube Player API Adapter
// ============================================================
const mediaEngine = {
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
        } catch (e) { return null; }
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

    async setCurrentTime(time) {
        await this._executeInMainWorld((t) => {
            if (location.hostname.includes('bilibili.com')) {
                const video = document.querySelector('video');
                if (video) video.currentTime = t;
                return;
            }
            const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
            if (player && player.seekTo) player.seekTo(t, true);
        }, [time]);
        this._currentTime = time;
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
                    return {
                        currentTime: (ct && isFinite(ct) && ct >= 0) ? ct : 0,
                        duration: (dur && isFinite(dur) && dur > 0) ? dur : 0,
                        state: video.paused ? 2 : 1,
                        volume: video.volume || 1,
                        muted: video.muted || false,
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

// ============================================================
// localMediaEngine - HTML5 Audio/Video Player Adapter
// ============================================================
const localMediaEngine = {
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

window.getCurrentSourceId = function () {
    if (typeof localMediaEngine !== 'undefined' && localMediaEngine && localMediaEngine._currentSourceId) {
        return localMediaEngine._currentSourceId;
    }
    if (typeof youtubeController !== 'undefined' && youtubeController && youtubeController.videoId) {
        return 'yt:' + youtubeController.videoId;
    }
    return null;
};

window.addEventListener('pagehide', () => {
    if (localMediaEngine._currentSourceId && localMediaEngine._currentTime > 0) {
        LearningDB.putRecord({
            source_id: localMediaEngine._currentSourceId,
            position: localMediaEngine._currentTime,
            duration: localMediaEngine._duration,
        }).catch(() => {});
    }
});

// ============================================================
// Active Engine Switching
// ============================================================
// Save original YouTube engine methods for restoration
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
};

let _currentEngineType = 'youtube';

function switchToLocalEngine() {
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
    console.log('[LRC Toolkit] Switched to local media engine');
}

function switchToYouTubeEngine() {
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
    console.log('[LRC Toolkit] Switched to YouTube media engine');
}

// ============================================================
// Helper: executeInMainWorld (standalone, for non-mediaEngine use)
// ============================================================
function executeInMainWorld(tabId, func, args = []) {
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

function sendToTab(tabId, message) {
    return chrome.tabs.sendMessage(tabId, message).catch(e => null);
}

// ============================================================
// DOMAIN: Theme / Fullscreen
// ============================================================
function toggleTheme() {
    const body = document.body;
    const sunIcon = document.getElementById('theme-icon-sun');
    const moonIcon = document.getElementById('theme-icon-moon');
    const sunIconDrawer = document.getElementById('theme-icon-sun-drawer');
    const moonIconDrawer = document.getElementById('theme-icon-moon-drawer');

    if (body.classList.contains('dark-mode')) {
        body.classList.remove('dark-mode');
        if (sunIcon) sunIcon.style.display = 'none';
        if (moonIcon) moonIcon.style.display = 'block';
        if (sunIconDrawer) sunIconDrawer.style.display = 'none';
        if (moonIconDrawer) moonIconDrawer.style.display = 'block';
        localStorage.setItem('theme', 'light');
        chrome.storage.local.set({ lrc_theme: 'light' });
    } else {
        body.classList.add('dark-mode');
        if (sunIcon) sunIcon.style.display = 'block';
        if (moonIcon) moonIcon.style.display = 'none';
        if (sunIconDrawer) sunIconDrawer.style.display = 'block';
        if (moonIconDrawer) moonIconDrawer.style.display = 'none';
        localStorage.setItem('theme', 'dark');
        chrome.storage.local.set({ lrc_theme: 'dark' });
    }
}

function initTheme() {
    const savedTheme = localStorage.getItem('theme');
    const sunIcon = document.getElementById('theme-icon-sun');
    const moonIcon = document.getElementById('theme-icon-moon');
    const sunIconDrawer = document.getElementById('theme-icon-sun-drawer');
    const moonIconDrawer = document.getElementById('theme-icon-moon-drawer');

    const applyTheme = (theme) => {
        if (theme === 'dark') {
            document.body.classList.add('dark-mode');
            if (sunIcon) sunIcon.style.display = 'block';
            if (moonIcon) moonIcon.style.display = 'none';
            if (sunIconDrawer) sunIconDrawer.style.display = 'block';
            if (moonIconDrawer) moonIconDrawer.style.display = 'none';
        } else {
            document.body.classList.remove('dark-mode');
            if (sunIcon) sunIcon.style.display = 'none';
            if (moonIcon) moonIcon.style.display = 'block';
            if (sunIconDrawer) sunIconDrawer.style.display = 'none';
            if (moonIconDrawer) moonIconDrawer.style.display = 'block';
        }
    };

    if (savedTheme === 'dark' || savedTheme === 'light') {
        applyTheme(savedTheme);
    } else {
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        applyTheme(prefersDark ? 'dark' : 'light');
    }
}

function toggleFullscreen() {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(err => {
            console.error(`Error attempting to enable fullscreen: ${err.message}`);
        });
    } else {
        if (document.exitFullscreen) document.exitFullscreen();
    }
}

document.addEventListener('fullscreenchange', () => {
    const body = document.body;
    if (document.fullscreenElement) {
        body.classList.add('fullscreen-mode');
        body.classList.add('show-controls');
        startControlsTimer();
    } else {
        body.classList.remove('fullscreen-mode');
        body.classList.remove('show-controls');
        clearControlsTimer();
    }
});

function startControlsTimer() {
    clearTimeout(controlsTimer);
    document.body.classList.add('show-controls');
    controlsTimer = setTimeout(() => {
        if (document.fullscreenElement) {
            document.body.classList.remove('show-controls');
        }
    }, 3000);
}

function clearControlsTimer() {
    clearTimeout(controlsTimer);
}

// ============================================================
// DOMAIN: Markdown Helpers
// ============================================================
function renderMarkdown(text) {
    if (!text) return '';
    let html = text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

    const codeBlockRegex = /```([\s\S]*?)```/g;
    const codeBlocks = [];
    html = html.replace(codeBlockRegex, (match, code) => {
        codeBlocks.push(code);
        return `__CODE_BLOCK_${codeBlocks.length - 1}__`;
    });

    const inlineCodeRegex = /`([^`]+)`/g;
    const inlineCodes = [];
    html = html.replace(inlineCodeRegex, (match, code) => {
        inlineCodes.push(code);
        return `__INLINE_CODE_${inlineCodes.length - 1}__`;
    });

    html = html.replace(/\*\*(.*?)\*\*/g, '<b>$1</b>');
    html = html.replace(/==(.*?)==/g, '<mark>$1</mark>');
    html = html.replace(/__(.*?)__/g, '<u>$1</u>');
    html = html.replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/gi, '<u>$1</u>');

    html = html.replace(/__INLINE_CODE_(\d+)__/g, (match, index) => {
        return `<code>${inlineCodes[index]}</code>`;
    });
    html = html.replace(/__CODE_BLOCK_(\d+)__/g, (match, index) => {
        return `<pre><code>${codeBlocks[index]}</code></pre>`;
    });

    html = html.replace(/\n/g, '<br>');
    return html;
}

function insertMarkdownSyntax(textarea, prefix, suffix) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value;
    const before = text.substring(0, start);
    const selected = text.substring(start, end);
    const after = text.substring(end);
    textarea.value = before + prefix + selected + suffix + after;
    textarea.selectionStart = start + prefix.length;
    textarea.selectionEnd = end + prefix.length;
    textarea.focus();
}

function simpleMarkdown(text) {
    if (!text) return "";
    let html = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    html = html.replace(/`(.*?)`/g, '<span class="md-code">$1</span>');
    html = html.replace(/==(.*?)==/g, '<span class="md-highlight">$1</span>');
    html = html.replace(/\*\*(.*?)\*\*/g, '<span class="md-bold">$1</span>');
    html = html.replace(/\*(.*?)\*/g, '<span class="md-italic">$1</span>');
    html = html.replace(/__(.*?)__/g, '<u>$1</u>');
    return html;
}

function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function debounce(fn, ms) {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), ms);
    };
}

// ============================================================
// DOMAIN: YouTube Interaction (Extension-specific)
// ============================================================
function detectCompanionPlatform(url) {
    if (!url) return null;
    if (url.includes('youtube.com') || url.includes('youtu.be')) return 'youtube';
    if (url.includes('bilibili.com/video/')) return 'bilibili';
    return null;
}

function isVideoUrlForPlatform(url, platform) {
    if (!url) return false;
    if (platform === 'youtube') {
        return url.includes('/watch?') || url.includes('/shorts/') || url.includes('/live/') || url.includes('youtu.be/');
    }
    if (platform === 'bilibili') {
        return /\/video\/(BV[a-zA-Z0-9]+|av\d+)/i.test(url);
    }
    return false;
}

async function findCompanionVideoTab() {
    try {
        const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        const activePlatform = detectCompanionPlatform(activeTab?.url || '');
        if (activeTab && activePlatform && isVideoUrlForPlatform(activeTab.url, activePlatform)) {
            return { ...activeTab, platform: activePlatform };
        }

        const candidates = [
            ...(await chrome.tabs.query({ url: 'https://www.youtube.com/*', currentWindow: true })),
            ...(await chrome.tabs.query({ url: 'https://www.bilibili.com/*', currentWindow: true })),
        ];
        const videoTabs = candidates
            .map(tab => ({ ...tab, platform: detectCompanionPlatform(tab.url || '') }))
            .filter(tab => tab.platform && isVideoUrlForPlatform(tab.url, tab.platform));
        if (videoTabs.length > 0) return videoTabs.find(tab => tab.active) || videoTabs[0];

        const allCandidates = [
            ...(await chrome.tabs.query({ url: 'https://www.youtube.com/*' })),
            ...(await chrome.tabs.query({ url: 'https://www.bilibili.com/*' })),
        ];
        const allVideoTabs = allCandidates
            .map(tab => ({ ...tab, platform: detectCompanionPlatform(tab.url || '') }))
            .filter(tab => tab.platform && isVideoUrlForPlatform(tab.url, tab.platform));
        if (allVideoTabs.length > 0) return allVideoTabs[0];
    } catch (e) {
        console.error('[LRC Toolkit] findCompanionVideoTab error:', e);
    }
    return null;
}

async function findYouTubeVideoTab() {
    try {
        // 最高优先级：直接获取当前激活的标签页，判断是否为YouTube视频页
        // 这解决了侧边栏跨标签页共享时，currentWindow查询可能返回错误标签的问题
        const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (activeTab && activeTab.url && activeTab.url.includes('youtube.com') &&
            (activeTab.url.includes('/watch?') || activeTab.url.includes('/shorts/') || activeTab.url.includes('/live/'))) {
            console.log('[LRC Toolkit] findYouTubeVideoTab: using active tab', activeTab.id, activeTab.url);
            return activeTab;
        }

        // 次优先级：在当前活动窗口查找YouTube视频标签页
        const activeWindowTabs = await chrome.tabs.query({ url: 'https://www.youtube.com/*', currentWindow: true });
        const activeVideoTabs = activeWindowTabs.filter(t =>
            t.url.includes('/watch?') || t.url.includes('/shorts/') || t.url.includes('/live/')
        );
        if (activeVideoTabs.length > 0) {
            // 优先选择当前激活的tab
            const active = activeVideoTabs.find(t => t.active);
            console.log('[LRC Toolkit] findYouTubeVideoTab: found', activeVideoTabs.length, 'YT video tabs, active:', active?.id, 'first:', activeVideoTabs[0]?.id);
            return active || activeVideoTabs[0];
        }

        // 回退到所有窗口查找
        const allYtTabs = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
        const videoTabs = allYtTabs.filter(t =>
            t.url.includes('/watch?') || t.url.includes('/shorts/') || t.url.includes('/live/')
        );
        if (videoTabs.length > 0) return videoTabs[0];
        if (allYtTabs.length > 0) return { id: null, url: allYtTabs[0].url, noVideoId: true };
    } catch (e) {
        console.error('[LRC Toolkit] findYouTubeVideoTab error:', e);
    }
    return null;
}

async function getCaptionTracks(tabId) {
    let result = await executeInMainWorld(tabId, () => {
        try {
            if (window.__lrcToolkit && typeof window.__lrcToolkit.extractCaptionTracks === 'function') {
                var trackResult = window.__lrcToolkit.extractCaptionTracks();
                if (trackResult && !trackResult.error && trackResult.tracks) {
                    var timedtextUrls = window.__lrcToolkit.getTimedtextUrls ? window.__lrcToolkit.getTimedtextUrls() : {};
                    trackResult.timedtextUrls = timedtextUrls;
                }
                return trackResult;
            }
            return null;
        } catch (e) {
            return { error: '__lrcToolkit error: ' + e.message };
        }
    });
    if (result && result.site === 'bilibili') return result;
    if (result && !result.error && result.tracks && result.tracks.length > 0) return result;

    // Bilibili fallback: extract from __INITIAL_STATE__ directly (doesn't need content.js)
    result = await executeInMainWorld(tabId, () => {
        if (!location.hostname.includes('bilibili.com')) return null;
        var bv = location.pathname.match(/\/video\/(BV[a-zA-Z0-9]+)/);
        var av = location.pathname.match(/\/video\/av(\d+)/i);
        var bvid = bv ? bv[1] : '';
        var aid = av ? av[1] : '';
        if (!bvid && !aid) return null;

        var cid = 0;
        var title = document.title.replace(/_哔哩哔哩_bilibili.*$/, '').trim();
        var tracks = [];

        try {
            if (typeof window.__INITIAL_STATE__ !== 'undefined' && window.__INITIAL_STATE__) {
                var state = window.__INITIAL_STATE__;
                var videoData = state.videoData || state.videoInfo || {};
                cid = Number(videoData.cid || (state.pages && state.pages[0] && state.pages[0].cid) || 0);
                if (videoData.aid) aid = String(videoData.aid);
                if (videoData.bvid) bvid = videoData.bvid;
                title = videoData.title || title;
                var subtitle = videoData.subtitle || state.subtitle;
                if (subtitle && Array.isArray(subtitle.list)) {
                    subtitle.list.forEach(function(item) {
                        var rawUrl = item.subtitle_url || item.subtitle_url_v2 || item.url;
                        var url = '';
                        if (rawUrl) {
                            if (rawUrl.startsWith('//')) url = 'https:' + rawUrl;
                            else if (rawUrl.startsWith('/')) url = 'https://api.bilibili.com' + rawUrl;
                            else url = rawUrl;
                        }
                        if (url) {
                            tracks.push({
                                languageCode: item.lan || 'auto',
                                name: item.lan_doc || item.lan || 'Bilibili subtitle',
                                url: url,
                                kind: item.type || ''
                            });
                        }
                    });
                }
            }
        } catch (e) { /* skip */ }

        // Also try __playinfo__ for cid
        if (!cid) {
            try {
                if (typeof window.__playinfo__ !== 'undefined' && window.__playinfo__) {
                    cid = Number(window.__playinfo__.cid || 0);
                }
            } catch (e) { /* skip */ }
        }

        return {
            site: 'bilibili',
            videoId: bvid || aid,
            bvid: bvid,
            aid: aid,
            cid: cid,
            title: title,
            tracks: tracks,
            needsApiFetch: tracks.length === 0
        };
    });
    if (result && result.site === 'bilibili') return result;

    result = await executeInMainWorld(tabId, () => {
        var debugInfo = {};
        var urlParams = new URLSearchParams(window.location.search);
        var videoId = urlParams.get('v')
            || (window.location.pathname.match(/\/shorts\/([a-zA-Z0-9_-]+)/) || [])[1]
            || (window.location.pathname.match(/\/watch\/([a-zA-Z0-9_-]+)/) || [])[1];
        debugInfo.videoId = videoId;
        debugInfo.href = window.location.href;
        if (!videoId) return { error: 'Cannot find video ID', debugInfo };

        var title = '';
        var captionTracks = [];
        var timedtextUrls = {};

        try {
            if (window.__lrcToolkit && typeof window.__lrcToolkit.getTimedtextUrls === 'function') {
                timedtextUrls = window.__lrcToolkit.getTimedtextUrls();
                debugInfo.timedtextUrlsCount = Object.keys(timedtextUrls).length;
            }
        } catch (e) {
            debugInfo.timedtextUrlsError = e.message;
        }

        try {
            var player = document.querySelector('#movie_player');
            debugInfo.playerFound = !!player;
            if (player && player.getPlayerResponse) {
                var response = player.getPlayerResponse();
                debugInfo.playerResponseFound = !!response;
                if (response) {
                    title = response.videoDetails?.title || '';
                    var captions = response.captions?.playerCaptionsTracklistRenderer;
                    debugInfo.captionsFound = !!captions;
                    debugInfo.captionTracksCount = captions?.captionTracks?.length || 0;
                    if (captions?.captionTracks?.length) {
                        captionTracks = captions.captionTracks.map(function(t) {
                            return {
                                languageCode: t.languageCode || '',
                                name: (t.name && (t.name.simpleText || (t.name.runs && t.name.runs.map(r => r.text).join('')))) || '',
                                url: (t.baseUrl && (!t.baseUrl.includes('://') ? location.origin + t.baseUrl : t.baseUrl)) || '',
                                kind: t.kind || ''
                            };
                        });
                    }
                }
            }
        } catch (e) {
            debugInfo.method1Error = e.message;
        }

        if (captionTracks.length === 0) {
            try {
                if (typeof ytInitialPlayerResponse !== 'undefined') {
                    title = title || (ytInitialPlayerResponse && ytInitialPlayerResponse.videoDetails && ytInitialPlayerResponse.videoDetails.title) || '';
                    var captions2 = ytInitialPlayerResponse && ytInitialPlayerResponse.captions && ytInitialPlayerResponse.captions.playerCaptionsTracklistRenderer;
                    debugInfo.ytInitialCaptionsFound = !!captions2;
                    if (captions2 && captions2.captionTracks && captions2.captionTracks.length) {
                        captionTracks = captions2.captionTracks.map(function(t) {
                            return {
                                languageCode: t.languageCode || '',
                                name: (t.name && (t.name.simpleText || (t.name.runs && t.name.runs.map(function(r) { return r.text; }).join('')))) || '',
                                url: (t.baseUrl && (!t.baseUrl.includes('://') ? location.origin + t.baseUrl : t.baseUrl)) || '',
                                kind: t.kind || ''
                            };
                        });
                    }
                }
            } catch (e) {
                debugInfo.method2Error = e.message;
            }
        }

        if (captionTracks.length === 0) return { error: 'No caption tracks found', debugInfo: debugInfo };

        var sorted = captionTracks.slice().sort(function(a, b) {
            if (a.kind === 'asr' && b.kind !== 'asr') return 1;
            if (a.kind !== 'asr' && b.kind === 'asr') return -1;
            return 0;
        });

        return { videoId: videoId, title: title, tracks: sorted, timedtextUrls: timedtextUrls, debugInfo: debugInfo };
    });
    if (result && !result.error && result.tracks && result.tracks.length > 0) return result;

    result = await sendToTab(tabId, { type: 'GET_CAPTION_TRACKS' });
    if (result && !result.error && result.tracks && result.tracks.length > 0) return result;

    return result || { error: 'All methods failed to get caption tracks' };
}

async function fetchJson3(tabId, baseUrl, timedtextUrls, videoId, langCode) {
    if (baseUrl && (baseUrl.includes('bilibili.com') || baseUrl.includes('hdslb.com'))) {
        // hdslb.com returns Access-Control-Allow-Origin: * which conflicts with credentials:'include'
        // Use same-origin for hdslb.com, include for bilibili.com API
        const isHdslb = baseUrl.includes('hdslb.com');
        const result = await executeInMainWorld(tabId, (url, useSameOrigin) => {
            return fetch(url, { credentials: useSameOrigin ? 'same-origin' : 'include' })
                .then(function(resp) { if (!resp.ok) throw new Error('HTTP ' + resp.status); return resp.json(); })
                .then(function(data) { return { data: data, format: 'bilibili-json' }; })
                .catch(function(err) { return { error: err.message }; });
        }, [baseUrl, isHdslb]);
        if (result && result.data) return result;

        // Fallback: proxy through background SW (bypasses CORS)
        if (!result || result.error) {
            console.log('[LRC Toolkit] MAIN world fetch failed, trying background SW proxy:', result?.error);
            try {
                const bgResult = await chrome.runtime.sendMessage({
                    type: 'BILIBILI_FETCH',
                    url: baseUrl,
                    credentials: isHdslb ? undefined : 'include'
                });
                if (bgResult && bgResult.ok && bgResult.text) {
                    const data = JSON.parse(bgResult.text);
                    return { data, format: 'bilibili-json' };
                }
            } catch (e) {
                console.error('[LRC Toolkit] Background SW Bilibili fetch failed:', e);
            }
        }
        return result || { error: 'Bilibili subtitle fetch failed' };
    }

    var cachedUrl = null;
    if (timedtextUrls && videoId && timedtextUrls[videoId]) {
        cachedUrl = timedtextUrls[videoId];
    }

    if (cachedUrl) {
        var result = await executeInMainWorld(tabId, (url) => {
            return fetch(url, { credentials: 'include' })
                .then(function(resp) {
                    if (!resp.ok) throw new Error('HTTP ' + resp.status);
                    return resp.text();
                })
                .then(function(text) {
                    if (!text || text.length < 5) throw new Error('Empty response body');
                    if (text.trim().startsWith('{')) {
                        try { var data = JSON.parse(text); if (data.events || data.xml || data.body) return { data: data, format: 'json3' }; } catch (e) {}
                    }
                    if (text.trim().startsWith('<')) return { data: text, format: 'xml' };
                    throw new Error('Unknown response format');
                })
                .catch(function(err) { return { error: err.message }; });
        }, [cachedUrl]);
        if (result && result.data) return result;
    }

    result = await executeInMainWorld(tabId, (url) => {
        var json3Url = url;
        if (json3Url.indexOf('fmt=') !== -1) {
            json3Url = json3Url.replace(/fmt=[^&]*/, 'fmt=json3');
        } else {
            json3Url += (json3Url.indexOf('?') !== -1 ? '&' : '?') + 'fmt=json3';
        }
        return fetch(json3Url, { credentials: 'include' })
            .then(function(resp) { if (!resp.ok) throw new Error('HTTP ' + resp.status); return resp.text(); })
            .then(function(text) {
                if (!text || text.length < 10) throw new Error('Empty response body');
                if (text.trim().startsWith('{')) { var data = JSON.parse(text); if (data.events || data.xml || data.body) return { data: data, format: 'json3' }; }
                if (text.trim().startsWith('<')) return { data: text, format: 'xml' };
                throw new Error('No valid subtitle data');
            })
            .catch(function(err) { return { error: err.message }; });
    }, [baseUrl]);
    if (result && result.data) return result;

    result = await executeInMainWorld(tabId, (url) => {
        return fetch(url, { credentials: 'include' })
            .then(function(resp) { if (!resp.ok) throw new Error('HTTP ' + resp.status); return resp.text(); })
            .then(function(text) {
                if (!text || text.length < 5) throw new Error('Empty response body');
                if (text.trim().startsWith('{')) { try { var data = JSON.parse(text); if (data.events || data.xml || data.body) return { data: data, format: 'json3' }; } catch (e) {} }
                if (text.trim().startsWith('<')) return { data: text, format: 'xml' };
                throw new Error('Unknown format');
            })
            .catch(function(err) { return { error: err.message }; });
    }, [baseUrl]);
    if (result && result.data) return result;

    // 最后的fallback: 等待XHR拦截器捕获到timedtext URL（可能需要CC开启后YouTube才会请求）
    if (videoId && !cachedUrl) {
        try {
            var waitedUrl = await executeInMainWorld(tabId, (vid) => {
                if (window.__lrcToolkit && typeof window.__lrcToolkit.waitForTimedtextUrl === 'function') {
                    return window.__lrcToolkit.waitForTimedtextUrl(vid, 5000);
                }
                return null;
            }, [videoId]);
            if (waitedUrl) {
                result = await executeInMainWorld(tabId, (url) => {
                    return fetch(url, { credentials: 'include' })
                        .then(function(resp) { if (!resp.ok) throw new Error('HTTP ' + resp.status); return resp.text(); })
                        .then(function(text) {
                            if (!text || text.length < 5) throw new Error('Empty response body');
                            if (text.trim().startsWith('{')) { try { var data = JSON.parse(text); if (data.events || data.xml || data.body) return { data: data, format: 'json3' }; } catch (e) {} }
                            if (text.trim().startsWith('<')) return { data: text, format: 'xml' };
                            throw new Error('Unknown format');
                        })
                        .catch(function(err) { return { error: err.message }; });
                }, [waitedUrl]);
                if (result && result.data) return result;
            }
        } catch (e) {
            console.warn('[LRC Toolkit] waitForTimedtextUrl fallback failed:', e.message);
        }
    }

    return { error: 'All fetch methods failed' };
}

// ============================================================
// DOMAIN: Subtitle Processing (Extension-specific)
// ============================================================
async function processSubtitles(jsonData, lang) {
    // 将 languageCode 传入 parseJson3，避免字符检测误判
    const parseResult = parseJson3(jsonData, lang);
    if (!parseResult.wordsWithTime || parseResult.wordsWithTime.length === 0) {
        alert('未找到字幕内容');
        return;
    }

    if (lang === 'auto') lang = detectLanguage(parseResult);
    currentLanguage = lang;

    const totalChars = parseResult.wordsWithTime.length;
    const LARGE_THRESHOLD = 50000;

    let lines;
    if (lang === 'ja') {
        // 方案A: kuromoji优先（提供词性/原形/读音），无kuromoji时回退BudouX+Intl.Segmenter
        let kuromojiReady = false;
        try {
            const statusResp = await chrome.runtime.sendMessage({ type: 'CHECK_STATUS' });
            kuromojiReady = statusResp?.ready;
        } catch (e) {}

        if (kuromojiReady) {
            try {
                lines = await segmentWithTokenizer(parseResult);
            } catch (e) {
                console.warn('[LRC Toolkit] Kuromoji segmentation failed, falling back to BudouX:', e);
                try {
                    lines = segmentSubtitlesUnified(parseResult, lang, subtitleSegmenter);
                } catch (e2) {
                    lines = segmentJapaneseSubtitles(parseResult, null);
                }
            }
        } else {
            try {
                lines = segmentSubtitlesUnified(parseResult, lang, subtitleSegmenter);
            } catch (e) {
                console.warn('[LRC Toolkit] BudouX segmentation failed, falling back:', e);
                lines = segmentJapaneseSubtitles(parseResult, null);
            }
        }
    } else {
        // 英语: 使用 SubtitleSegmenter 统一断句
        try {
            lines = segmentSubtitlesUnified(parseResult, lang, subtitleSegmenter);
        } catch (e) {
            console.warn('[LRC Toolkit] Unified segmentation failed, falling back:', e);
            lines = segmentEnglishSubtitles(parseResult);
        }
    }

    for (let i = 0; i < lines.length; i++) {
        if (!lines[i].durationMs) {
            if (i + 1 < lines.length) {
                lines[i].durationMs = lines[i + 1].tStartMs - lines[i].tStartMs;
            } else {
                lines[i].durationMs = 3000;
            }
        }
    }

    if (lang === 'ja') {
        await annotateVocab(lines);
    }

    subtitlesData = convertLinesToSubtitlesData(lines);
    _renderSubtitleCards();
    _initAfterDataLoaded();
    showPlayer();

    // 自动翻译（YouTube 字幕，默认开启）
    if (translationSettings.autoTranslateYouTube && mediaEngine._tabId && subtitlesData.length > 0) {
        translateAllSubtitles(false);
    }

    if (mediaEngine._tabId && ccActive) {
        activateCC();
    }
}

async function processXmlSubtitles(xmlText, lang) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'text/xml');
    const textNodes = doc.querySelectorAll('text');

    var wordsWithTime = [];
    var detectedLang = 'en';

    for (const node of textNodes) {
        const startMs = Math.round(parseFloat(node.getAttribute('start')) * 1000);
        const durMs = Math.round(parseFloat(node.getAttribute('dur') || '3') * 1000);
        const text = (node.textContent || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();
        if (!text) continue;

        var words = text.split(/\s+/).filter(function(w) { return w; });
        if (words.length === 0) continue;

        var isEnglishWord = /^[a-zA-Z]/.test(words[0]);
        if (isEnglishWord) {
            var msPerWord = durMs / words.length;
            for (var j = 0; j < words.length; j++) {
                wordsWithTime.push({ char: words[j], tStart: startMs + Math.round(j * msPerWord), isPrecise: false, isEstimated: true, isSeverelyEstimated: false });
            }
        } else {
            detectedLang = 'ja';
            var charCount = text.replace(/ /g, '').length;
            var msPerChar = charCount > 0 ? durMs / charCount : durMs;
            var charIdx = 0;
            for (var ci = 0; ci < text.length; ci++) {
                var ch = text[ci];
                if (ch !== ' ') {
                    wordsWithTime.push({ char: ch, tStart: startMs + Math.round(charIdx * msPerChar), isPrecise: false, isEstimated: true, isSeverelyEstimated: false });
                    charIdx++;
                }
            }
        }
    }

    const parseResult = { wordsWithTime: wordsWithTime, language: detectedLang };
    if (parseResult.wordsWithTime.length === 0) { alert('未找到字幕内容'); return; }

    if (lang === 'auto') lang = detectLanguage(parseResult);
    currentLanguage = lang;

    let lines;
    if (lang === 'ja') {
        try {
            lines = segmentSubtitlesUnified(parseResult, lang, subtitleSegmenter);
        } catch (e) {
            console.warn('[LRC Toolkit] BudouX segmentation failed, falling back:', e);
            const statusResp = await chrome.runtime.sendMessage({ type: 'CHECK_STATUS' });
            if (statusResp?.ready) {
                lines = await segmentWithTokenizer(parseResult);
            } else {
                lines = segmentJapaneseSubtitles(parseResult, null);
            }
        }
    } else {
        try {
            lines = segmentSubtitlesUnified(parseResult, lang, subtitleSegmenter);
        } catch (e) {
            console.warn('[LRC Toolkit] Unified segmentation failed, falling back:', e);
            lines = segmentEnglishSubtitles(parseResult);
        }
    }

    for (let i = 0; i < lines.length; i++) {
        if (!lines[i].durationMs) {
            if (i + 1 < lines.length) {
                lines[i].durationMs = lines[i + 1].tStartMs - lines[i].tStartMs;
            } else {
                lines[i].durationMs = 3000;
            }
        }
    }

    if (lang === 'ja') {
        await annotateVocab(lines);
    }

    subtitlesData = convertLinesToSubtitlesData(lines);
    _renderSubtitleCards();
    _initAfterDataLoaded();
    showPlayer();

    // 本地字幕不自动翻译，需要用户在 popup 手动点击翻译

    if (mediaEngine._tabId && ccActive) {
        activateCC();
    }
}

async function processBilibiliSubtitles(jsonData, lang = 'auto') {
    const body = Array.isArray(jsonData?.body) ? jsonData.body : [];

    // Keep original line structure for B站 subtitles (no sentence segmentation)
    // Each line will be word-segmented internally, but line count stays the same
    const lines = [];
    var detectedLang = 'en';
    var hasHiraganaKatakana = false;
    var hasCJK = false;

    // Detect language from all lines first
    for (const item of body) {
        const text = String(item.content || '').trim();
        if (!text) continue;
        if (/[\u3040-\u309F\u30A0-\u30FF]/.test(text)) hasHiraganaKatakana = true;
        if (/[\u4E00-\u9FFF]/.test(text)) hasCJK = true;
    }

    if (hasHiraganaKatakana) detectedLang = 'ja';
    else if (hasCJK) detectedLang = 'zh';

    // Map track languageCode to internal lang
    if (lang !== 'auto') {
        const lower = lang.toLowerCase();
        if (lower.startsWith('ja')) lang = 'ja';
        else if (lower.startsWith('zh') || lower.startsWith('yue')) lang = 'zh';
        else if (lower.startsWith('en')) lang = 'en';
        else if (lower.startsWith('ko')) lang = 'ko';
        else if (lower.startsWith('fr') || lower.startsWith('de') || lower.startsWith('es') || lower.startsWith('ru')) lang = 'en';
        else lang = detectedLang;
    } else {
        lang = detectedLang;
    }
    currentLanguage = lang;

    // Process each line: keep original structure, do word segmentation internally
    for (const item of body) {
        const startMs = Math.round(Number(item.from || 0) * 1000);
        const endMs = Math.round(Number(item.to || 0) * 1000);
        const durMs = Math.max(endMs - startMs, 500);
        const text = String(item.content || '').trim();
        if (!text) continue;

        // Word segmentation based on language
        let wordSegments = [];
        if (lang === 'ja') {
            // Japanese: use kuromoji if available, fallback to character split
            try {
                const kuromojiReady = await new Promise(resolve => {
                    chrome.runtime.sendMessage({ type: 'CHECK_STATUS' }, resp => {
                        resolve(resp?.ready);
                    });
                });
                if (kuromojiReady) {
                    const tokens = await new Promise((resolve, reject) => {
                        chrome.runtime.sendMessage({ type: 'TOKENIZE', text }, resp => {
                            if (resp?.error) reject(new Error(resp.error));
                            else resolve(resp?.tokens || []);
                        });
                    });
                    wordSegments = tokens.map(t => ({
                        surface: t.surface_form,
                        reading: t.reading || '',
                        pos: t.part_of_speech || 'その他',
                        is_vocab: false
                    }));
                } else {
                    // Fallback: character split
                    wordSegments = text.split('').filter(c => c !== ' ').map(c => ({
                        surface: c, reading: '', pos: 'その他', is_vocab: false
                    }));
                }
            } catch (e) {
                console.warn('[LRC Toolkit] Kuromoji failed, using char split:', e);
                wordSegments = text.split('').filter(c => c !== ' ').map(c => ({
                    surface: c, reading: '', pos: 'その他', is_vocab: false
                }));
            }
        } else if (lang === 'zh') {
            // Chinese: use Intl.Segmenter
            try {
                const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
                wordSegments = Array.from(segmenter.segment(text)).map(s => ({
                    surface: s.segment, reading: '', pos: 'その他', is_vocab: false
                }));
            } catch (e) {
                // Fallback: character split
                wordSegments = text.split('').filter(c => c !== ' ').map(c => ({
                    surface: c, reading: '', pos: 'その他', is_vocab: false
                }));
            }
        } else {
            // English/other: split by spaces
            wordSegments = text.split(/\s+/).filter(w => w).map(w => ({
                surface: w, reading: '', pos: 'EN', is_vocab: false
            }));
        }

        // Assign timestamps to words within this line
        const wordCount = wordSegments.length;
        const msPerWord = wordCount > 0 ? durMs / wordCount : durMs;
        for (let j = 0; j < wordSegments.length; j++) {
            wordSegments[j].timestamp = startMs + Math.round(j * msPerWord);
        }

        lines.push({
            text,
            tStartMs: startMs,
            durationMs: durMs,
            words: wordSegments,
            translation: '',
            notes: '',
            speaker: '-'
        });
    }

    if (lines.length === 0) {
        alert('未找到 B 站字幕内容');
        return;
    }

    // Annotate vocabulary for Japanese
    if (lang === 'ja') {
        await annotateVocab(lines);
    }

    console.log('[LRC Toolkit] Bilibili subtitles processed:', lines.length, 'lines, lang:', lang);

    // Convert to subtitlesData format
    subtitlesData = convertLinesToSubtitlesData(lines);
    _renderSubtitleCards();
    _initAfterDataLoaded();
    showPlayer();

    if (mediaEngine._tabId && ccActive) {
        activateCC();
    }
}

async function segmentWithTokenizer(parseResult) {
    try {
        return await segmentJapaneseSubtitlesAsync(parseResult, async (text) => {
            const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE_HYBRID', text: text });
            return resp?.tokens || null;
        });
    } catch (e) {
        console.warn('[LRC Toolkit] Hybrid tokenizer failed, falling back to pure kuromoji:', e);
        try {
            return await segmentJapaneseSubtitlesAsync(parseResult, async (text) => {
                const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE', text: text });
                return resp?.tokens || null;
            });
        } catch (e2) {
            console.warn('[LRC Toolkit] Kuromoji tokenizer also failed:', e2);
        }
    }
    return segmentJapaneseSubtitles(parseResult, null);
}

const SKIP_POS_JA = new Set(['助詞', '補助記号', '記号', '空白', '接尾辞']);

const SKIP_WORDS_JA = new Set([
    'する', 'いる', 'ある', 'なる', 'できる', 'くる', 'いく', 'みる', 'いう',
    'これ', 'それ', 'あれ', 'ここ', 'そこ', 'あそこ', 'こちら', 'そちら', 'あちら',
    'この', 'その', 'あの', 'どの', 'こんな', 'そんな', 'あんな',
    'わたし', '私', 'あなた', '彼', '彼女',
    'もの', 'こと', 'ところ', 'とき', 'ひと', 'まえ', 'なか', 'うえ', 'した', 'そと', 'よこ',
    'ひとつ', 'ふたつ', 'みっつ', 'よっつ', 'いつつ', 'むっつ', 'ななつ', 'やっつ', 'ここのつ', 'とお',
    '一', '二', '三', '四', '五', '六', '七', '八', '九', '十',
    '百', '千', '万',
    '大きい', '小さい', '長い', '短い', '高い', '低い', '多い', '少ない', '新しい', '古い',
    '良い', '悪い', '早い', '遅い', '近い', '遠い', '広い', '狭い', '厚い', '薄い',
    '暑い', '寒い', '暖かい', '涼しい', '甘い', '辛い', '苦い', '酸っぱい', '美味しい',
    '行く', '来る', '帰る', '見る', '聞く', '読む', '書く', '話す', '食べる', '飲む',
    '買う', '売る', '作る', '使う', '持つ', '待つ', '立つ', '座る', '歩く', '走る',
    '寝る', '起きる', '入る', '出る', '開ける', '閉める', '始まる', '終わる',
    '思う', '知る', '教える', '学ぶ', '習う', '考える', '分かる', '忘れる',
    '好き', '嫌い', '上手', '下手', '元気', '大丈夫', '綺麗',
    '今日', '明日', '昨日', '毎日', '毎週', '毎月', '今年', '去年', '来年',
    '朝', '昼', '夜', '午前', '午後',
    '人', '日', '月', '年', '時', '分', '秒',
    '大', '小', '上', '下', '中', '外', '前', '後', '左', '右',
    '何', 'だれ', 'どこ', 'いつ', 'なぜ', 'どう',
    'はい', 'いいえ', 'そうです', 'いい',
    'ない', 'ある', 'いる', 'する', 'なる', 'できる',
    'です', 'ます', 'でした', 'ました', 'ではない', 'ません',
]);

async function annotateVocab(lines) {
    const levelSettings = await new Promise((resolve) => {
        chrome.storage.local.get(OPTIONS_STORAGE_KEY, (result) => {
            resolve(result[OPTIONS_STORAGE_KEY] || {});
        });
    });

    const PUNCT_RE = /[。、，．！？…⋯｣）】」』!?,.;:)\]}\u3001\u3002「『｢（【(\[{]+/g;

    const enabledLevels = new Set();
    if (levelSettings.levelN5 !== false) enabledLevels.add('N5');
    if (levelSettings.levelN4 !== false) enabledLevels.add('N4');
    if (levelSettings.levelN3 !== false) enabledLevels.add('N3');
    if (levelSettings.levelN2 !== false) enabledLevels.add('N2');
    if (levelSettings.levelN1 !== false) enabledLevels.add('N1');
    const allowUnknown = levelSettings.levelUnknown !== false;

    let vocabCount = 0;
    let totalWords = 0;
    let lookupCount = 0;

    for (const line of lines) {
        for (const word of line.words || []) {
            totalWords++;
            const pos = Array.isArray(word.partOfSpeech) ? word.partOfSpeech[0] : (word.partOfSpeech || '');
            if (SKIP_POS_JA.has(pos)) continue;

            const surface = word.surface || '';
            // Strip punctuation for lookup
            const cleanSurface = surface.replace(PUNCT_RE, '');
            if (!cleanSurface) continue;
            const dictForm = (word.dictionaryForm || surface).replace(PUNCT_RE, '') || cleanSurface;
            if (SKIP_WORDS_JA.has(cleanSurface) || SKIP_WORDS_JA.has(dictForm)) continue;

            lookupCount++;
            const lookupKey = dictForm;
            let result = await dictManager.lookup(lookupKey, currentLanguage, dictForm);
            if (!result && cleanSurface !== dictForm) {
                result = await dictManager.lookup(cleanSurface, currentLanguage, dictForm);
            }
            if (result) {
                const wordLevel = result.level || '';
                if (wordLevel) {
                    if (!enabledLevels.has(wordLevel)) continue;
                } else {
                    if (!allowUnknown) continue;
                }
                word.isVocab = true;
                word.vocabMeaning = result.meaning;
                word.vocabLevel = result.level;
                word.vocabReading = result.reading;
                vocabCount++;
            }
        }
    }
    console.log(`[LRC Toolkit] annotateVocab: totalWords=${totalWords}, lookups=${lookupCount}, vocabFound=${vocabCount}`);
}

function convertLinesToSubtitlesData(lines) {
    return lines.map(line => ({
        timestamp: line.tStartMs || line.timestamp || 0,
        text: line.text,
        translation: line.translation || '',
        notes: line.notes || '',
        speaker: line.speaker || '-',
        words: (line.words || []).map(w => ({
            surface: w.surface,
            reading: w.readingForm || w.reading || '',
            pos: Array.isArray(w.partOfSpeech) ? (w.partOfSpeech[0] || 'Unknown') : (w.partOfSpeech || w.pos || 'Unknown'),
            timestamp: w.tStartMs || w.timestamp || 0,
            is_vocab: w.isVocab || w.is_vocab || false,
            vocab_meaning: w.vocabMeaning || '',
            vocab_level: w.vocabLevel || '',
            vocab_prototype: w.dictionaryForm || '',
            vocab_reading: w.vocabReading || '',
            vocab_orig_text: w.surface,
            is_grammar: w.isGrammar || false,
            jlpt: w.vocabLevel || '',
            need_annotation: /[\u4E00-\u9FAF]/.test(w.surface) && !!((w.readingForm || w.reading) && (w.readingForm || w.reading) !== w.surface),
        })),
    }));
}

// ============================================================
// DOMAIN: Subtitle Rendering
// ============================================================
function _renderSubtitleCards() {
    if (!subtitlesData || subtitlesData.length === 0) return;
    const container = document.getElementById('subtitles-container');
    if (!container) return;

    const htmlParts = [];
    let lastSpeaker = null;

    for (let lineIdx = 0; lineIdx < subtitlesData.length; lineIdx++) {
        const line = subtitlesData[lineIdx];
        const lineTimestamp = line.timestamp || 0;
        const speaker = line.speaker;

        let hasTag = false;
        let displaySpeaker = null;
        const effectiveSpeaker = speaker || '-';

        if (effectiveSpeaker !== '-' && effectiveSpeaker !== lastSpeaker) {
            hasTag = true;
            displaySpeaker = effectiveSpeaker;
            lastSpeaker = effectiveSpeaker;
        } else if (effectiveSpeaker === '-') {
            lastSpeaker = '-';
        } else {
            lastSpeaker = effectiveSpeaker;
        }

        let cardClass = 'subtitle-card';
        if (hasTag) cardClass += ' has-tag';
        if (displaySpeaker === '-') cardClass += ' narrator-card';

        htmlParts.push(`<div class="${cardClass}" data-timestamp="${lineTimestamp}" data-line-index="${lineIdx}" data-lang="${currentLanguage || 'ja'}">`);

        if (hasTag && displaySpeaker) {
            htmlParts.push(`<div class="speaker-tag">${displaySpeaker}</div>`);
        }

        htmlParts.push('<div class="subtitle-words">');

        const words = line.words || [];
        if (!words.length) {
            htmlParts.push(`<span class="word" style="padding: 2px 4px;">${line.text || ''}</span>`);
        } else {
            const isEnglish = words.length > 0 && (words[0].pos === 'EN' || words[0].pos === 'Punctuation');

            for (let wordIdx = 0; wordIdx < words.length; wordIdx++) {
                const word = words[wordIdx];
                if (typeof word !== 'object') continue;

                const surface = word.surface || '';
                if (!surface || !surface.trim()) continue; // Skip empty/whitespace words

                const reading = word.reading || '';
                const pos = word.pos || 'Unknown';
                const timestamp = word.timestamp !== undefined ? word.timestamp : lineTimestamp;

                const classes = ['word'];
                if (surface.length === 1 && !isEnglish) classes.push('single-char');

                const isVocab = word.is_vocab || false;
                if (isVocab) classes.push('ai-vocab');
                if (word.is_grammar) classes.push('grammar-tag');

                const jlpt = word.jlpt || word.vocab_level;
                if (jlpt && jlpt !== '0' && jlpt !== 'Unknown') {
                    classes.push(`jlpt-${jlpt.toLowerCase()}`);
                }

                let attrs = `class="${classes.join(' ')}" data-timestamp="${timestamp}" data-line-index="${lineIdx}" data-word-index="${wordIdx}" data-pos="${pos}"`;

                if (isVocab) {
                    if (word.vocab_meaning) attrs += ` data-meaning="${word.vocab_meaning}"`;
                    if (word.vocab_prototype) attrs += ` data-prototype="${word.vocab_prototype}"`;
                    if (word.vocab_orig_text) attrs += ` data-orig-text="${word.vocab_orig_text}"`;
                    if (word.vocab_level) attrs += ` data-level="${word.vocab_level}"`;
                    if (word.vocab_reading) attrs += ` data-reading="${word.vocab_reading}"`;
                }

                htmlParts.push(`<span ${attrs}>`);

                if (reading) {
                    htmlParts.push(`<span class="reading">${reading}</span>`);
                }

                let bgStyle = '';
                if (pos === 'EN' || pos === 'Punctuation') {
                    bgStyle = ' style="background-color: transparent;"';
                } else {
                    const bgColor = posColors[pos] || posColors['Unknown'];
                    bgStyle = ` style="background-color: ${bgColor};"`;
                }
                htmlParts.push(`<span class="pos-bg"${bgStyle}>`);
                htmlParts.push(`<span class="surface">${surface}</span>`);
                htmlParts.push('</span>');
                htmlParts.push('</span>');

                if (wordIdx < words.length - 1) {
                    htmlParts.push('<span class="word-space"> </span>');
                }
            }
        }

        htmlParts.push('</div>');

        const translation = line.translation || '';
        const notes = line.notes || '';
        const contentParts = [];

        if (translation) contentParts.push(`<div class="subtitle-translation">${renderMarkdown(translation)}</div>`);
        if (notes) contentParts.push(`<div class="subtitle-notes">${renderMarkdown(notes)}</div>`);

        if (contentParts.length > 0) {
            htmlParts.push('<div class="subtitle-translation-box">');
            htmlParts.push(...contentParts);
            htmlParts.push('</div>');
        }

        htmlParts.push('</div>');
    }

    container.innerHTML = htmlParts.join('');
    activeCardEl = null;
}

// ============================================================
// DOMAIN: Translation
// ============================================================
function _showTranslationStatus(status, detail) {
    // 同步到 storage，供 popup 显示
    const storageStatus = {
        status: status,
        detail: detail || '',
        timestamp: Date.now()
    };
    chrome.storage.local.set({ lrc_translate_status: storageStatus });

    // 侧边栏不再显示翻译状态提示（已移至 popup）
    // 仅保留 storage 同步和翻译按钮样式反馈
    const translateBtn = document.getElementById('translate-btn');
    if (translateBtn) {
        if (status === 'translating') {
            translateBtn.style.opacity = '0.6';
        } else {
            translateBtn.style.opacity = '1';
        }
    }
}

async function translateAllSubtitles(forceRetranslate) {
    if (!subtitlesData || subtitlesData.length === 0) {
        console.warn('[LRC Toolkit] translateAllSubtitles: no subtitles data');
        return;
    }
    if (isTranslating) {
        console.warn('[LRC Toolkit] translateAllSubtitles: already translating');
        return;
    }
    isTranslating = true;
    console.log('[LRC Toolkit] Starting translation, forceRetranslate=', forceRetranslate, 'totalLines=', subtitlesData.length);

    // 显示翻译状态
    _showTranslationStatus('translating');

    try {
        // 加载翻译设置
        const result = await chrome.storage.local.get('lrc_translation_settings');
        const settings = result.lrc_translation_settings || {};
        const provider = settings.provider || 'google';
        const targetLang = settings.targetLang || 'zh-CN';
        const sourceLang = currentLanguage === 'ja' ? 'ja' : 'auto';
        console.log('[LRC Toolkit] Translation settings:', { provider, targetLang, sourceLang });

        // 收集需要翻译的文本
        const texts = [];
        const indices = [];
        for (let i = 0; i < subtitlesData.length; i++) {
            if (forceRetranslate || !subtitlesData[i].translation) {
                texts.push(subtitlesData[i].text);
                indices.push(i);
            }
        }

        if (texts.length === 0) {
            console.log('[LRC Toolkit] No texts to translate');
            isTranslating = false;
            _showTranslationStatus('done');
            return;
        }

        console.log('[LRC Toolkit] Translating', texts.length, 'lines...');

        // 播放位置优先翻译：以当前播放位置为中心，优先翻译附近的字幕
        const BATCH_SIZE = 50;
        const PRIORITY_RADIUS = 50; // 当前位置前后各50条

        // 找到当前播放位置对应的字幕索引
        const currentTimeMs = mediaEngine.getCurrentTime() * 1000;
        let centerIndex = 0;
        for (let i = 0; i < subtitlesData.length; i++) {
            if (subtitlesData[i].timestamp <= currentTimeMs) centerIndex = i;
            else break;
        }

        // 将索引按距离播放位置的远近排序
        const indicesWithDistance = indices.map((idx, arrIdx) => ({
            idx,
            arrIdx,
            distance: Math.abs(idx - centerIndex)
        }));
        indicesWithDistance.sort((a, b) => a.distance - b.distance);

        // 分为优先部分和后台部分
        const priorityCount = Math.min(PRIORITY_RADIUS * 2, indicesWithDistance.length);
        const priorityItems = indicesWithDistance.slice(0, priorityCount);
        const restItems = indicesWithDistance.slice(priorityCount);

        // 按原始顺序排列优先部分（翻译API按序返回结果）
        priorityItems.sort((a, b) => a.idx - b.idx);
        const priorityIndices = priorityItems.map(item => item.idx);
        const priorityTexts = priorityItems.map(item => texts[item.arrIdx]);

        // 按原始顺序排列后台部分
        restItems.sort((a, b) => a.idx - b.idx);
        const restIndices = restItems.map(item => item.idx);
        const restTexts = restItems.map(item => texts[item.arrIdx]);

        // 先翻译优先部分（播放位置附近）
        if (priorityTexts.length > 0) {
            const priorityBatches = Math.ceil(priorityTexts.length / BATCH_SIZE);
            for (let batch = 0; batch < priorityTexts.length; batch += BATCH_SIZE) {
                const batchNum = Math.floor(batch / BATCH_SIZE) + 1;
                const batchTexts = priorityTexts.slice(batch, batch + BATCH_SIZE);
                const batchIndices = priorityIndices.slice(batch, batch + BATCH_SIZE);

                try {
                    const resp = await chrome.runtime.sendMessage({
                        type: 'TRANSLATE',
                        texts: batchTexts,
                        sourceLang: sourceLang,
                        targetLang: targetLang,
                        provider: provider
                    });

                    if (resp && resp.translations) {
                        for (let j = 0; j < batchIndices.length; j++) {
                            const translation = resp.translations[j];
                            if (translation !== undefined && translation !== null) {
                                subtitlesData[batchIndices[j]].translation = translation;
                            }
                        }
                        _renderSubtitleCards();
                        _initAfterDataLoaded();
                    }
                    _showTranslationStatus('translating', `附近 ${batchNum}/${priorityBatches}`);
                } catch (e) {
                    console.warn('[LRC Toolkit] Translation batch failed:', e);
                }
            }
        }

        // 后台翻译剩余部分
        if (restTexts.length > 0) {
            const restBatches = Math.ceil(restTexts.length / BATCH_SIZE);
            for (let batch = 0; batch < restTexts.length; batch += BATCH_SIZE) {
                const batchNum = Math.floor(batch / BATCH_SIZE) + 1;
                const batchTexts = restTexts.slice(batch, batch + BATCH_SIZE);
                const batchIndices = restIndices.slice(batch, batch + BATCH_SIZE);

                try {
                    const resp = await chrome.runtime.sendMessage({
                        type: 'TRANSLATE',
                        texts: batchTexts,
                        sourceLang: sourceLang,
                        targetLang: targetLang,
                        provider: provider
                    });

                    if (resp && resp.translations) {
                        for (let j = 0; j < batchIndices.length; j++) {
                            const translation = resp.translations[j];
                            if (translation !== undefined && translation !== null) {
                                subtitlesData[batchIndices[j]].translation = translation;
                            }
                        }
                        // 每5批渲染一次，减少重绘开销
                        if (batchNum % 5 === 0 || batchNum === restBatches) {
                            _renderSubtitleCards();
                            _initAfterDataLoaded();
                        }
                    }
                    _showTranslationStatus('translating', `后台 ${batchNum}/${restBatches}`);
                } catch (e) {
                    console.warn('[LRC Toolkit] Translation batch failed:', e);
                }
            }
        }

        console.log('[LRC Toolkit] Translation complete, re-rendering...');
        // 重新渲染
        _renderSubtitleCards();
        _initAfterDataLoaded();
        _showTranslationStatus('done');
    } catch (e) {
        console.error('[LRC Toolkit] Translation failed:', e);
        _showTranslationStatus('error');
    } finally {
        isTranslating = false;
    }
}

function _initTranslation() {
    console.log('[LRC Toolkit] _initTranslation() called');
    // 加载翻译设置
    chrome.storage.local.get('lrc_translation_settings', (result) => {
        const settings = result.lrc_translation_settings || {};
        translationSettings.provider = settings.provider || 'google';
        translationSettings.targetLang = settings.targetLang || 'zh-CN';
        translationSettings.autoTranslateYouTube = settings.autoTranslateYouTube !== false;
        console.log('[LRC Toolkit] Translation settings loaded:', translationSettings);
    });

    // 监听来自 popup 的翻译请求（通过 chrome.storage，比 sendMessage 更可靠）
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && changes.lrc_translate_request) {
            const request = changes.lrc_translate_request.newValue;
            console.log('[LRC Toolkit] storage change detected: lrc_translate_request', request);
            if (request && request.timestamp) {
                console.log('[LRC Toolkit] Received translate request from popup, forceRetranslate=', request.forceRetranslate);
                // 清除请求标记，避免重复触发
                chrome.storage.local.remove('lrc_translate_request');
                translateAllSubtitles(request.forceRetranslate || false);
            }
        }
    });

    // 监听翻译设置变化
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && changes.lrc_translation_settings) {
            const newSettings = changes.lrc_translation_settings.newValue || {};
            const oldProvider = translationSettings.provider;
            const oldTargetLang = translationSettings.targetLang;
            translationSettings.provider = newSettings.provider || 'google';
            translationSettings.targetLang = newSettings.targetLang || 'zh-CN';
            translationSettings.autoTranslateYouTube = newSettings.autoTranslateYouTube !== false;

            // 翻译源或目标语言变化时重新翻译
            if (oldProvider !== translationSettings.provider || oldTargetLang !== translationSettings.targetLang) {
                for (const line of subtitlesData) {
                    line.translation = '';
                }
                translateAllSubtitles(true);
            }
        }
    });
}

// ============================================================
// DOMAIN: Container Migration (Sidebar ↔ Tab)
// ============================================================
function serializeCurrentState() {
    const exportState = {
        // 字幕数据
        subtitlesData: subtitlesData,
        currentLanguage: currentLanguage,
        videoId: state.videoId,
        videoTitle: state.videoTitle,
        ytTabId: state.ytTabId,

        // 播放位置
        currentTime: mediaEngine.getCurrentTime(),

        // 翻译设置
        translationSettings: translationSettings,

        // CC 状态
        ccActive: ccActive,

        // 章节数据
        chaptersData: chaptersData,

        // UI 设置
        isRubyVisible: isRubyVisible,
        isTranslationVisible: isTranslationVisible,

        // 来源标识
        source: 'sidepanel',
        timestamp: Date.now()
    };
    return exportState;
}

function deserializeAndApplyState(migratedState) {
    if (!migratedState) return false;

    try {
        // 恢复字幕数据
        if (migratedState.subtitlesData && migratedState.subtitlesData.length > 0) {
            subtitlesData = migratedState.subtitlesData;
            currentLanguage = migratedState.currentLanguage || 'ja';
        }

        // 恢复视频信息
        if (migratedState.videoId) state.videoId = migratedState.videoId;
        if (migratedState.videoTitle) state.videoTitle = migratedState.videoTitle;
        if (migratedState.ytTabId) {
            state.ytTabId = migratedState.ytTabId;
            mediaEngine.setTabId(migratedState.ytTabId);
        }

        // 恢复翻译设置
        if (migratedState.translationSettings) {
            Object.assign(translationSettings, migratedState.translationSettings);
        }

        // 恢复CC状态
        if (migratedState.ccActive) ccActive = migratedState.ccActive;

        // 恢复章节数据
        if (migratedState.chaptersData) chaptersData = migratedState.chaptersData;

        // 恢复UI设置
        if (migratedState.isRubyVisible !== undefined) isRubyVisible = migratedState.isRubyVisible;
        if (migratedState.isTranslationVisible !== undefined) isTranslationVisible = migratedState.isTranslationVisible;

        // 渲染
        if (subtitlesData.length > 0) {
            _renderSubtitleCards();
            _initAfterDataLoaded();
            showPlayer();

            // 恢复播放位置
            if (migratedState.currentTime && mediaEngine.hasMedia()) {
                mediaEngine.setCurrentTime(migratedState.currentTime);
            }

            // 恢复CC
            if (ccActive) activateCC();

            // 更新标题
            const mediaTitle = document.getElementById('media-title');
            if (mediaTitle && state.videoTitle) mediaTitle.textContent = state.videoTitle;
        }

        console.log('[LRC Toolkit] State restored from migration:', {
            lines: subtitlesData.length,
            videoId: state.videoId,
            currentTime: migratedState.currentTime
        });
        return true;
    } catch (e) {
        console.error('[LRC Toolkit] Failed to restore migrated state:', e);
        return false;
    }
}

async function migrateToTab() {
    if (subtitlesData.length === 0) {
        console.warn('[LRC Toolkit] No data to migrate');
        return;
    }

    const exportState = serializeCurrentState();
    console.log('[LRC Toolkit] Migrating state to tab, lines:', exportState.subtitlesData?.length);

    try {
        // 将状态写入 session storage
        await chrome.storage.session.set({ lrc_migrated_state: exportState });

        // 打开 player.html 标签页，带 YouTube 模式参数
        const playerUrl = chrome.runtime.getURL('src/player.html') + '?mode=youtube';
        await chrome.tabs.create({ url: playerUrl });
    } catch (e) {
        console.error('[LRC Toolkit] Migration failed:', e);
    }
}

// ============================================================
// DOMAIN: App Init / After Data Loaded
// ============================================================
function _initAfterDataLoaded() {
    if (!subtitlesData || subtitlesData.length === 0) return;

    try {
        initDynamicTags();
        initGlobalScrollListeners();
        generateOutline();
        renderFilters();
    } catch (e) {
        subtitlesContainer.innerHTML = `<div style='color: red; padding: 20px;'>错误: 初始化失败: ${e.message}<br><pre>${e.stack}</pre></div>`;
        return;
    }

    try {
        initSubtitles();
        initSpeakerFilter();
    } catch (e) {
        console.error("Init subtitles error:", e);
    }

    try {
        bindGlobalCCSettings();
    } catch (e) {
        console.error("Init settings error:", e);
    }

    // 初始化单词本 Dashboard
    try {
        if (window.Wordbook && window.Wordbook.updateDashboard) {
            window.Wordbook.updateDashboard();
        }
    } catch (e) {
        console.error("Init wordbook dashboard error:", e);
    }
}

function showPlayer() {
    const welcomeScreen = document.getElementById('welcome-screen');
    const subtitlesContainerEl = document.getElementById('subtitles-container');
    const playerFooter = document.getElementById('player-footer');
    if (welcomeScreen) welcomeScreen.style.display = 'none';
    if (subtitlesContainerEl) subtitlesContainerEl.style.display = 'block';
    if (playerFooter) playerFooter.style.display = 'block';

    // 根据当前语言动态设置 html lang，让 CSS 语言选择器生效
    if (currentLanguage) {
        document.documentElement.lang = currentLanguage === 'ja' ? 'ja' : 'en';
    }
}

// ============================================================
// DOMAIN: Dynamic Tags / Filters
// ============================================================
function initDynamicTags() {
    if (!subtitlesData) return;

    const typeSet = new Set();
    const levelSet = new Set();
    subtitlesData.forEach(line => {
        if (line.words) {
            line.words.forEach(w => {
                if (w.is_vocab) {
                    if (w.vocab_type) typeSet.add(w.vocab_type);
                    if (w.vocab_level) levelSet.add(w.vocab_level);
                }
            });
        }
    });
    allTypes = Array.from(typeSet).sort();
    allLevels = Array.from(levelSet).sort();

    filterState.type = new Set(allTypes);
    filterState.level = new Set(allLevels);

    const styleId = 'dynamic-tag-styles';
    let styleEl = document.getElementById(styleId);
    if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = styleId;
        document.head.appendChild(styleEl);
    }

    let cssRules = '';
    allLevels.forEach((tag, index) => {
        const color = COLOR_PALETTE[index % COLOR_PALETTE.length];
        const safeTag = tag.replace(/"/g, '\\"');
        cssRules += `.word[data-level="${safeTag}"] { --marker-color: ${color}; }`;
        cssRules += `body.mask-mode.unmask-tag-${index} .word.ai-vocab[data-level="${safeTag}"] .surface, body.mask-mode.unmask-tag-${index} .word.ai-vocab[data-level="${safeTag}"] .reading { color: inherit !important; }`;
    });
    styleEl.textContent = cssRules;

    renderFilters();
}

function renderFilters() {
    const typeContainer = document.getElementById('filter-type-container');
    const levelContainer = document.getElementById('filter-level-container');

    if (typeContainer && allTypes.length > 0) {
        let html = '<span class="filter-label">类型</span>';
        allTypes.forEach(type => {
            const checked = filterState.type.has(type) ? 'checked' : '';
            html += `<label class="filter-chip"><input type="checkbox" ${checked} data-filter-type="${type}"><span>${type}</span></label>`;
        });
        typeContainer.innerHTML = html;

        typeContainer.querySelectorAll('input[data-filter-type]').forEach(input => {
            input.addEventListener('change', (e) => {
                if (e.target.checked) filterState.type.add(e.target.dataset.filterType);
                else filterState.type.delete(e.target.dataset.filterType);
                renderStudyList();
            });
        });
    }

    if (levelContainer && allLevels.length > 0) {
        let html = '<span class="filter-label">等级</span>';
        allLevels.forEach(level => {
            const checked = filterState.level.has(level) ? 'checked' : '';
            html += `<label class="filter-chip"><input type="checkbox" ${checked} data-filter-level="${level}"><span>${level}</span></label>`;
        });
        levelContainer.innerHTML = html;

        levelContainer.querySelectorAll('input[data-filter-level]').forEach(input => {
            input.addEventListener('change', (e) => {
                if (e.target.checked) filterState.level.add(e.target.dataset.filterLevel);
                else filterState.level.delete(e.target.dataset.filterLevel);
                renderStudyList();
            });
        });
    }

    // 收藏筛选
    const bookmarkContainer = document.getElementById('filter-bookmark-container');
    if (bookmarkContainer) {
        const checked = filterState.bookmarked ? 'checked' : '';
        bookmarkContainer.innerHTML = `<span class="filter-label">收藏</span><label class="filter-chip ${filterState.bookmarked ? 'active bookmark-active' : ''}"><input type="checkbox" ${checked} id="filter-bookmark-checkbox"><span>☆ 已收藏</span></label>`;

        const checkbox = bookmarkContainer.querySelector('#filter-bookmark-checkbox');
        if (checkbox) {
            checkbox.addEventListener('change', (e) => {
                filterState.bookmarked = e.target.checked;
                renderFilters();
            });
        }
    }
}

// ============================================================
// DOMAIN: Bookmark / Wordbook Integration
// ============================================================

async function toggleStudyBookmark(btn, word) {
    if (!window.Wordbook) return;

    const isBookmarked = Wordbook.isBookmarked(word);
    const svg = btn.querySelector('svg');

    if (isBookmarked) {
        await Wordbook.removeBookmark(word);
        btn.classList.remove('bookmarked');
        svg.setAttribute('fill', 'none');
        btn.title = '收藏';
    } else {
        const item = studylistFilteredItems.find(i => (i.vocab_prototype || i.surface) === word);
        if (!item) return;

        const mediaTitle = document.getElementById('media-title')?.textContent || '';
        const mediaType = _detectMediaTypeForTooltip();

        await Wordbook.addBookmark(
            {
                word: item.vocab_prototype || item.surface,
                surface: item.surface || '',
                reading: item.vocab_reading || '',
                meaning: item.vocab_meaning || '',
                level: item.vocab_level || '',
                type: item.vocab_type || 'word',
            },
            {
                mediaTitle,
                mediaType,
                timestamp: item.timestamp ?? null,
                contextSentence: item.lineText || '',
                subtitleIndex: item.lineIdx ?? null,
                screenshot: null,
            }
        );
        btn.classList.add('bookmarked');
        svg.setAttribute('fill', 'currentColor');
        btn.title = '取消收藏';
    }

    if (filterState.bookmarked) {
        renderStudyList();
    }
};

// 监听单词本变更事件
document.addEventListener('wordbook:changed', () => {
    const studyItems = document.querySelectorAll('.study-item .study-bookmark-btn');
    studyItems.forEach(btn => {
        const word = btn.getAttribute('data-word');
        if (!word) return;
        const isNowBookmarked = window.Wordbook && Wordbook.isBookmarked(word);
        const svg = btn.querySelector('svg');
        if (isNowBookmarked) {
            btn.classList.add('bookmarked');
            btn.title = '取消收藏';
            if (svg) svg.setAttribute('fill', 'currentColor');
        } else {
            btn.classList.remove('bookmarked');
            btn.title = '收藏';
            if (svg) svg.setAttribute('fill', 'none');
        }
    });
});

// 单词本 UI 事件绑定（兼容 ES module，不使用 onclick）
function initWordbookUI() {
    // 打开 options 页面的单词本
    const openOptionsBtn = document.getElementById('wordbook-open-options-btn');
    if (openOptionsBtn) openOptionsBtn.addEventListener('click', () => {
        chrome.runtime.openOptionsPage();
    });

    // 模态框（如果存在）
    const overlay = document.getElementById('wordbook-modal-overlay');
    if (overlay) overlay.addEventListener('click', (e) => { if (e.target === overlay) window.closeWordbookModal?.(); });

    const closeBtn = document.getElementById('wordbook-modal-close-btn');
    if (closeBtn) closeBtn.addEventListener('click', () => window.closeWordbookModal?.());

    const searchInput = document.getElementById('wordbook-search-input');
    if (searchInput) searchInput.addEventListener('input', () => window.filterWordbookList?.());

    const filterType = document.getElementById('wordbook-filter-type');
    if (filterType) filterType.addEventListener('change', () => window.filterWordbookList?.());

    const filterLevel = document.getElementById('wordbook-filter-level');
    if (filterLevel) filterLevel.addEventListener('change', () => window.filterWordbookList?.());
}

// 在 DOM 就绪后绑定
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initWordbookUI);
} else {
    initWordbookUI();
}

// ============================================================
// DOMAIN: Lazy Loading / Card Management
// ============================================================
function initCards() {
    subtitlesContainer = document.getElementById('subtitles-container');
    if (!subtitlesContainer) return;

    let allCards = Array.from(subtitlesContainer.querySelectorAll(".subtitle-card"));

    if (filteredChapterIndex >= 0 && allCards.length > 0) {
        const originalAllCards = allCards;
        allCards = originalAllCards.filter((card, originalIndex) => {
            const cardStartTime = parseInt(card.getAttribute('data-timestamp')) / 1000;
            let cardEndTime;
            if (originalIndex < originalAllCards.length - 1) {
                cardEndTime = parseInt(originalAllCards[originalIndex + 1].getAttribute('data-timestamp')) / 1000;
            } else {
                const duration = mediaEngine ? mediaEngine.getDuration() : 0;
                cardEndTime = chapterEndTime > 0 ? chapterEndTime : duration;
            }
            return isInFilteredChapter(cardStartTime, cardEndTime);
        });
    }

    allCardElements = allCards;
    cachedCards = allCardElements;

    vocabPrototypeMap.clear();
    allCardElements.forEach(card => {
        const vocabs = card.querySelectorAll('.word.ai-vocab');
        vocabs.forEach(el => {
            const proto = el.getAttribute('data-prototype');
            if (proto) {
                if (!vocabPrototypeMap.has(proto)) vocabPrototypeMap.set(proto, []);
                vocabPrototypeMap.get(proto).push(el);
            }
        });
    });

    if (allCardElements.length > 0) {
        subtitlesContainer.innerHTML = '';
        renderedEndIndex = 0;
        renderNextBatch();
        setupIntersectionObserver();
    }
}

function renderNextBatch() {
    if (renderedEndIndex >= allCardElements.length) return;

    const fragment = document.createDocumentFragment();
    const endIndex = Math.min(renderedEndIndex + BATCH_SIZE, allCardElements.length);

    for (let i = renderedEndIndex; i < endIndex; i++) {
        fragment.appendChild(allCardElements[i]);
    }
    renderedEndIndex = endIndex;

    if (scrollSentinel) scrollSentinel.remove();
    subtitlesContainer.appendChild(fragment);

    const currentCards = subtitlesContainer.querySelectorAll('.subtitle-card');
    if (currentCards.length > MAX_CARDS + 50) {
        const toRemove = currentCards.length - MAX_CARDS;
        let removedCount = 0;
        for (let i = 0; i < currentCards.length && removedCount < toRemove; i++) {
            const card = currentCards[i];
            if (card && !card.classList.contains('scroll-sentinel') && !card.classList.contains('active')) {
                card.remove();
                removedCount++;
            }
        }
    }

    if (renderedEndIndex < allCardElements.length) {
        scrollSentinel = document.createElement('div');
        scrollSentinel.className = 'scroll-sentinel';
        scrollSentinel.style.height = '20px';
        scrollSentinel.style.width = '100%';
        subtitlesContainer.appendChild(scrollSentinel);
        if (observer) observer.observe(scrollSentinel);
    }
}

function setupIntersectionObserver() {
    if (observer) observer.disconnect();
    observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) renderNextBatch();
        });
    }, { root: subtitlesContainer, rootMargin: '400px' });
    if (scrollSentinel) observer.observe(scrollSentinel);
}

function renderUntilIndex(index) {
    while (renderedEndIndex <= index && renderedEndIndex < allCardElements.length) {
        renderNextBatch();
    }
}

// ============================================================
// DOMAIN: Init Subtitles (Event Delegation)
// ============================================================
function initSubtitles() {
    initCards();

    const container = document.getElementById('subtitles-container');
    if (!container) return;

    container.addEventListener('click', function (e) {
        if (e.target.closest('.line-editor') || e.target.classList.contains('line-editor')) return;

        const wordEl = e.target.closest('.word');
        if (wordEl) {
            const sel = window.getSelection();
            if (sel && sel.toString().trim().length > 0) return;

            e.stopPropagation();
            const timestamp = parseInt(wordEl.dataset.timestamp);
            const lineIndex = parseInt(wordEl.dataset.lineIndex);

            if (isRepeatMode) {
                const endTime = (lineIndex < subtitlesData.length - 1) ?
                    subtitlesData[lineIndex + 1].timestamp :
                    (mediaEngine.getDuration() || 0) * 1000;
                setRepeatInterval(timestamp, endTime, lineIndex);
            } else {
                autoScrollEnabled = true;
                userScrolling = false;
                if (mediaEngine && mediaEngine.hasMedia()) {
                    mediaEngine.setCurrentTime(timestamp / 1000);
                    mediaEngine.play();
                }
            }
            return;
        }

        const cardEl = e.target.closest('.subtitle-card');
        if (cardEl) {
            const sel2 = window.getSelection();
            if (sel2 && sel2.toString().trim().length > 0) return;

            const lineIndex = parseInt(cardEl.dataset.lineIndex);
            const timestamp = parseInt(cardEl.dataset.timestamp);
            const line = subtitlesData[lineIndex];
            const speaker = line.speaker || '-';

            if (isRepeatMode) {
                const endTime = (lineIndex < subtitlesData.length - 1) ?
                    subtitlesData[lineIndex + 1].timestamp :
                    (mediaEngine.getDuration() || 0) * 1000;
                setRepeatInterval(timestamp, endTime, lineIndex);
            } else {
                if (filterState.selectedSpeakers && !filterState.selectedSpeakers.has(speaker) && !isSpeakerMaskMode) {
                    let foundInCached = false;
                    let currentCardIndex = -1;
                    for (let i = 0; i < cachedCards.length; i++) {
                        if (parseInt(cachedCards[i].getAttribute('data-timestamp')) === timestamp) {
                            currentCardIndex = i;
                            foundInCached = true;
                            break;
                        }
                    }
                    if (!foundInCached) return;

                    let nextCardIndex = currentCardIndex + 1;
                    while (nextCardIndex < cachedCards.length) {
                        const nextCard = cachedCards[nextCardIndex];
                        const nextCardTime = parseInt(nextCard.getAttribute('data-timestamp'));
                        const nextLine = subtitlesData.find(line => line.timestamp === nextCardTime);
                        if (nextLine) {
                            const nextSpk = nextLine.speaker || '-';
                            if (filterState.selectedSpeakers.has(nextSpk)) {
                                mediaEngine.setCurrentTime(nextCardTime / 1000);
                                mediaEngine.play();
                                return;
                            }
                        }
                        nextCardIndex++;
                    }
                    return;
                }

                autoScrollEnabled = true;
                userScrolling = false;

                let scrollIndex = lineIndex;
                if (filteredChapterIndex >= 0) {
                    for (let i = 0; i < cachedCards.length; i++) {
                        const cardTime = parseInt(cachedCards[i].getAttribute('data-timestamp'));
                        if (cardTime === timestamp) { scrollIndex = i; break; }
                    }
                }

                scrollToCard(scrollIndex, true);
                if (mediaEngine && mediaEngine.hasMedia()) {
                    mediaEngine.setCurrentTime(timestamp / 1000);
                    mediaEngine.play();
                }
            }
        }
    });

    container.addEventListener('mouseover', function (e) {
        const vocabEl = e.target.closest('.ai-vocab');
        if (vocabEl) { showTooltip(vocabEl); highlightSameWords(vocabEl, true); }
    });

    container.addEventListener('mouseout', function (e) {
        const vocabEl = e.target.closest('.ai-vocab');
        if (vocabEl) {
            // 检查鼠标是否移向了 tooltip（允许用户点击收藏按钮）
            const relatedTarget = e.relatedTarget;
            if (relatedTarget && tooltip.contains(relatedTarget)) return;
            hideTooltip();
            highlightSameWords(vocabEl, false);
        }
    });

    container.addEventListener('dblclick', function (e) {
        const cardEl = e.target.closest('.subtitle-card');
        if (cardEl) toggleEditMode(cardEl);
    });

    container.addEventListener('contextmenu', function (e) {
        const wordEl = e.target.closest('.word');
        if (wordEl) {
            const range = document.createRange();
            const selection = window.getSelection();
            range.selectNode(wordEl);
            selection.removeAllRanges();
            selection.addRange(range);
        }
    });
}

// ============================================================
// DOMAIN: Edit Mode
// ============================================================
function toggleEditMode(card = null) {
    let targetCard = card;

    if (!targetCard) {
        const existingEditor = subtitlesContainer.querySelector('.line-editor');
        if (existingEditor) { existingEditor.remove(); return; }
        targetCard = subtitlesContainer.querySelector('.subtitle-card:first-child');
    }

    if (!targetCard) return;

    const existingEditor = targetCard.querySelector('.line-editor');
    if (existingEditor) { existingEditor.remove(); return; }

    if (mediaEngine.hasMedia()) mediaEngine.pause();

    document.querySelectorAll('.line-editor').forEach(editor => editor.remove());

    const lineIndex = parseInt(targetCard.dataset.lineIndex);
    const lineData = subtitlesData[lineIndex];

    let rubyText = '';
    lineData.words.forEach(word => {
        const surface = word.surface;
        const reading = word.reading;
        if (reading) { rubyText += `${surface}[${reading}]`; } else { rubyText += surface; }
    });

    const editorContainer = document.createElement('div');
    editorContainer.className = 'line-editor';
    editorContainer.style.marginTop = '10px';
    editorContainer.style.padding = '15px';
    editorContainer.style.backgroundColor = '#f8f9fa';
    editorContainer.style.border = '1px solid #dee2e6';
    editorContainer.style.borderRadius = '4px';
    editorContainer.style.display = 'flex';
    editorContainer.style.flexDirection = 'column';
    editorContainer.style.gap = '15px';

    editorContainer.addEventListener('click', function (e) { e.stopPropagation(); });
    editorContainer.addEventListener('contextmenu', function (e) { e.stopPropagation(); });
    editorContainer.addEventListener('keydown', function (e) { e.stopPropagation(); });

    function setupAutoExpandTextarea(textarea, initialValue) {
        textarea.value = initialValue;
        textarea.style.width = '100%';
        textarea.style.minHeight = '45px';
        textarea.style.padding = '8px';
        textarea.style.border = '1px solid #ced4da';
        textarea.style.borderRadius = '4px';
        textarea.style.fontSize = '14px';
        textarea.style.fontFamily = 'inherit';
        textarea.setAttribute('lang', 'ja');
        textarea.style.resize = 'none';
        textarea.style.overflow = 'hidden';
        textarea.style.whiteSpace = 'pre-wrap';
        textarea.style.wordWrap = 'break-word';

        function autoExpand() {
            this.style.height = 'auto';
            this.style.height = this.scrollHeight + 16 + 'px';
        }
        textarea.addEventListener('input', autoExpand);
        textarea.addEventListener('change', autoExpand);
        autoExpand.call(textarea);
    }

    const rubyEditorDiv = document.createElement('div');
    rubyEditorDiv.innerHTML = '<strong>假名/原文编辑：</strong>';
    rubyEditorDiv.style.marginBottom = '5px';
    const rubyTextarea = document.createElement('textarea');
    setupAutoExpandTextarea(rubyTextarea, rubyText);
    rubyEditorDiv.appendChild(rubyTextarea);
    editorContainer.appendChild(rubyEditorDiv);

    const noteEditorDiv = document.createElement('div');
    noteEditorDiv.innerHTML = '<strong>笔记/翻译编辑 (支持Markdown)：</strong>';
    noteEditorDiv.style.marginBottom = '5px';
    const noteTextarea = document.createElement('textarea');
    let initialContent = lineData.translation || '';
    if (lineData.notes) {
        if (initialContent) initialContent = initialContent + '\n' + lineData.notes;
        else initialContent = lineData.notes;
    }
    setupAutoExpandTextarea(noteTextarea, initialContent);

    noteTextarea.addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key === 'b') { e.preventDefault(); insertMarkdownSyntax(this, '**', '**'); }
        else if ((e.ctrlKey || e.metaKey) && e.key === 'h') { e.preventDefault(); insertMarkdownSyntax(this, '==', '=='); }
        else if ((e.ctrlKey || e.metaKey) && e.key === 'u') { e.preventDefault(); insertMarkdownSyntax(this, '__', '__'); }
        else if ((e.ctrlKey || e.metaKey) && e.key === '`') { e.preventDefault(); insertMarkdownSyntax(this, '`', '`'); }
    });

    noteEditorDiv.appendChild(noteTextarea);
    editorContainer.appendChild(noteEditorDiv);

    const buttonContainer = document.createElement('div');
    buttonContainer.style.display = 'flex';
    buttonContainer.style.gap = '10px';
    buttonContainer.style.marginTop = '10px';
    buttonContainer.style.justifyContent = 'flex-start';

    const saveBtn = document.createElement('button');
    saveBtn.textContent = '保存';
    saveBtn.style.padding = '6px 12px';
    saveBtn.style.backgroundColor = '#28a745';
    saveBtn.style.color = 'white';
    saveBtn.style.border = 'none';
    saveBtn.style.borderRadius = '4px';
    saveBtn.style.cursor = 'pointer';
    saveBtn.addEventListener('click', function () {
        saveEdit(lineIndex, rubyTextarea.value, noteTextarea.value);
        editorContainer.remove();
    });
    buttonContainer.appendChild(saveBtn);

    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = '取消';
    cancelBtn.style.padding = '6px 12px';
    cancelBtn.style.backgroundColor = '#dc3545';
    cancelBtn.style.color = 'white';
    cancelBtn.style.border = 'none';
    cancelBtn.style.borderRadius = '4px';
    cancelBtn.style.cursor = 'pointer';
    cancelBtn.addEventListener('click', function () { editorContainer.remove(); });
    buttonContainer.appendChild(cancelBtn);

    editorContainer.appendChild(buttonContainer);
    targetCard.appendChild(editorContainer);
    rubyTextarea.focus();

    editorContainer.addEventListener('keydown', function (e) {
        if (e.ctrlKey && (e.code === 'Enter' || e.key === 's')) {
            saveEdit(lineIndex, rubyTextarea.value, noteTextarea.value);
            editorContainer.remove();
        }
    });
}

function saveEdit(lineIndex, rubyText, noteText) {
    const lineData = subtitlesData[lineIndex];
    parseAndSaveRubyText(lineIndex, rubyText);

    const lines = noteText.split('\n').filter(line => line.trim() !== '');
    if (lines.length > 0) {
        lineData.translation = lines[0];
        if (lines.length > 1) lineData.notes = lines.slice(1).join('\n');
        else lineData.notes = '';
    } else {
        lineData.translation = '';
        lineData.notes = '';
    }

    updateCardDOM(lineIndex);
}

function parseAndSaveRubyText(lineIndex, rubyText) {
    const lineData = subtitlesData[lineIndex];
    lineData.words.forEach(word => { word.reading = ""; });

    let remainingText = rubyText.trim();
    for (let i = 0; i < lineData.words.length; i++) {
        const word = lineData.words[i];
        const surface = word.surface;
        remainingText = remainingText.trim();

        if (remainingText.startsWith(surface)) {
            remainingText = remainingText.substring(surface.length);
            const nextOpenBracket = remainingText.trim().indexOf('[');

            if (nextOpenBracket === 0) {
                remainingText = remainingText.trim();
                const closeBracket = remainingText.indexOf(']');
                if (closeBracket !== -1) {
                    const newReading = remainingText.substring(1, closeBracket);
                    word.reading = newReading;
                    word.need_annotation = true;
                    remainingText = remainingText.substring(closeBracket + 1);
                }
            } else {
                word.need_annotation = false;
            }
        }
    }
}

function updateCardDOM(lineIndex) {
    const card = document.querySelector(`.subtitle-card[data-line-index="${lineIndex}"]`);
    if (!card) return;

    const line = subtitlesData[lineIndex];
    if (line.translation) console.log('[LRC Toolkit] updateCardDOM line', lineIndex, 'has translation:', line.translation.substring(0, 30));

    let wordsEl = card.querySelector('.subtitle-words');
    if (!wordsEl) {
        wordsEl = document.createElement('div');
        wordsEl.className = 'subtitle-words';
        card.prepend(wordsEl);
    }
    wordsEl.innerHTML = '';

    if (!line.words || line.words.length === 0) {
        const textEl = document.createElement("span");
        textEl.className = "word";
        textEl.textContent = line.text;
        textEl.style.padding = "2px 4px";
        wordsEl.appendChild(textEl);
    } else {
        line.words.forEach((word, wordIndex) => {
            const wordEl = document.createElement("span");
            wordEl.className = "word";
            if (word.surface && word.surface.length === 1) wordEl.classList.add("single-char");

            const timestamp = word.timestamp || line.timestamp;
            wordEl.dataset.timestamp = timestamp;
            wordEl.dataset.lineIndex = lineIndex;
            wordEl.dataset.wordIndex = wordIndex;

            if (word.is_vocab) {
                wordEl.classList.add('ai-vocab');
                if (word.vocab_meaning) wordEl.setAttribute('data-meaning', word.vocab_meaning);
                if (word.vocab_prototype) wordEl.setAttribute('data-prototype', word.vocab_prototype);
                if (word.vocab_level) wordEl.setAttribute('data-level', word.vocab_level);
            }
            if (word.jlpt && word.jlpt !== '0' && word.jlpt !== 'Unknown') wordEl.classList.add('jlpt-' + word.jlpt.toLowerCase());
            if (word.is_grammar) wordEl.classList.add('grammar-tag');

            if (word.reading && (currentLanguage === 'ja' || currentLanguage === undefined)) {
                const readingEl = document.createElement("span");
                readingEl.className = "reading";
                readingEl.textContent = word.reading;
                wordEl.appendChild(readingEl);
            }

            const posBgEl = document.createElement("span");
            posBgEl.className = "pos-bg";
            if (currentLanguage === 'en' || word.pos === 'EN' || word.pos === 'Punctuation') {
                posBgEl.style.backgroundColor = 'transparent';
            } else {
                posBgEl.style.backgroundColor = posColors[word.pos] || posColors["Unknown"];
            }

            const surfaceEl = document.createElement("span");
            surfaceEl.className = "surface";
            surfaceEl.textContent = word.surface;
            posBgEl.appendChild(surfaceEl);
            wordEl.appendChild(posBgEl);
            wordsEl.appendChild(wordEl);
        });
    }

    let translationBox = card.querySelector('.subtitle-translation-box');
    const oldTranslationEl = card.querySelector('.subtitle-translation:not(.subtitle-translation-box .subtitle-translation)');
    if (oldTranslationEl && !translationBox) oldTranslationEl.remove();

    if (!translationBox) {
        translationBox = document.createElement('div');
        translationBox.className = 'subtitle-translation-box';
        card.appendChild(translationBox);
    }

    let translationEl = translationBox.querySelector('.subtitle-translation');
    if (!translationEl) {
        translationEl = document.createElement('div');
        translationEl.className = 'subtitle-translation';
        translationBox.appendChild(translationEl);
    }
    translationEl.innerHTML = line.translation ? simpleMarkdown(line.translation) : '';

    let notesEl = translationBox.querySelector('.subtitle-notes');
    if (line.notes) {
        if (!notesEl) {
            notesEl = document.createElement('div');
            notesEl.className = 'subtitle-notes';
            translationBox.appendChild(notesEl);
        }
        notesEl.innerHTML = '';
        const noteLines = line.notes.split('\n');
        noteLines.forEach(noteLine => {
            if (noteLine.trim()) {
                const noteLineEl = document.createElement('div');
                noteLineEl.className = 'note-line';
                noteLineEl.innerHTML = simpleMarkdown(noteLine);
                notesEl.appendChild(noteLineEl);
            }
        });
    } else {
        if (notesEl) notesEl.remove();
    }

    if (!line.translation && !line.notes) {
        if (translationBox) translationBox.remove();
    }
}

// ============================================================
// DOMAIN: Player Controls
// ============================================================
const playBtn = document.getElementById('custom-play-btn');
const seekBar = document.getElementById('seek-bar');
const currentTimeEl = document.getElementById('current-time');
const totalTimeEl = document.getElementById('total-time');

if (playBtn) {
    playBtn.addEventListener('click', function () {
        mediaEngine.togglePlay();
    });
}

if (seekBar) {
    seekBar.addEventListener('input', function () {
        if (mediaEngine.hasMedia()) {
            const duration = mediaEngine.getDuration();
            if (duration > 0) {
                const time = mapFilteredToGlobalTime(this.value);
                mediaEngine.setCurrentTime(time);
                if (currentTimeEl) currentTimeEl.textContent = formatTime(time);
                updateSliderBackground(this.value);
                autoScrollEnabled = true;
                userScrolling = false;
                if (scrollTimeout) clearTimeout(scrollTimeout);
                updateSubtitleHighlight();
            }
        }
    });
}

function updateUI() {
    if (!mediaEngine.hasMedia()) return;
    const duration = mediaEngine.getDuration();
    if (!duration) return;

    const currentTime = mediaEngine.getCurrentTime();

    if (filteredChapterIndex >= 0 && chapterEndTime > 0) {
        if (currentTime >= chapterEndTime) {
            mediaEngine.pause();
            mediaEngine.setCurrentTime(chapterEndTime);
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
        if (filteredChapterIndex >= 0 && chapterEndTime > 0) {
            totalTimeEl.textContent = formatTime(chapterEndTime);
        } else {
            totalTimeEl.textContent = formatTime(duration);
        }
    }
}

function updatePlayState() {
    if (!playBtn) return;
    if (!mediaEngine.isPaused()) {
        playBtn.innerHTML = '<span class="btn-icon">⏸</span>';
    } else {
        playBtn.innerHTML = '<span class="btn-icon">▶</span>';
    }
}

function updateSliderBackground(value) {
    if (!seekBar) return;
    const isDarkMode = document.body.classList.contains('dark-mode');
    if (isDarkMode) {
        seekBar.style.background = `linear-gradient(to right, #C4A77D ${value}%, rgba(150, 130, 110, 0.3) ${value}%)`;
    } else {
        seekBar.style.background = `linear-gradient(to right, #C4A77D ${value}%, rgba(210, 180, 140, 0.4) ${value}%)`;
    }
}

function updateMediaInfo() {
    if (!mediaEngine.hasMedia()) return;
    const duration = mediaEngine.getDuration();

    if (filteredChapterIndex >= 0 && chapterEndTime > 0) {
        const totalTimeEl = document.getElementById('total-time');
        if (totalTimeEl) totalTimeEl.textContent = formatTime(chapterEndTime);
    } else if (duration) {
        const totalTimeEl = document.getElementById('total-time');
        if (totalTimeEl) totalTimeEl.textContent = formatTime(duration);
    }
}

function handleMediaEnded() {
}

// ============================================================
// DOMAIN: Volume Control
// ============================================================
const volumeSlider = document.getElementById('volume-slider');
const muteBtn = document.getElementById('mute-btn');
const volumeIcon = document.getElementById('volume-icon');

function updateVolumeIcon(volume, muted) {
    if (!volumeIcon) return;
    if (muted || volume === 0) {
        volumeIcon.innerHTML = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line>';
    } else if (volume < 0.5) {
        volumeIcon.innerHTML = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>';
    } else {
        volumeIcon.innerHTML = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>';
    }
}

if (volumeSlider) {
    volumeSlider.addEventListener('input', function () {
        isMutedByMask = false;
        const val = parseFloat(this.value);
        mediaEngine.setVolume(val);
        const isZero = (val === 0);
        mediaEngine.setMuted(isZero);
        if (val > 0) lastVolume = val;
        updateVolumeIcon(val, isZero);
    });
}

if (muteBtn) {
    muteBtn.addEventListener('click', function () {
        isMutedByMask = false;
        const isMuted = mediaEngine.getMuted();
        if (isMuted) {
            mediaEngine.setMuted(false);
            let currentVol = mediaEngine.getVolume();
            if (currentVol === 0) {
                currentVol = (lastVolume > 0) ? lastVolume : 0.5;
                mediaEngine.setVolume(currentVol);
            }
            if (volumeSlider) volumeSlider.value = currentVol;
            updateVolumeIcon(currentVol, false);
        } else {
            mediaEngine.setMuted(true);
            if (volumeSlider) volumeSlider.value = 0;
            updateVolumeIcon(0, true);
        }
    });
}

// ============================================================
// DOMAIN: Playback Rate
// ============================================================
function setPlaybackRate(rate) {
    mediaEngine.setPlaybackRate(rate);
    const speedSlider = document.getElementById('speed-slider');
    const speedVal = document.getElementById('speed-val');
    if (speedSlider) speedSlider.value = rate;
    if (speedVal) speedVal.textContent = rate.toFixed(1) + "x";
}

const speedSlider = document.getElementById('speed-slider');
const speedVal = document.getElementById('speed-val');

if (speedSlider) {
    speedSlider.addEventListener('input', function () {
        const val = parseFloat(this.value);
        setPlaybackRate(val);
        if (speedVal) speedVal.textContent = val.toFixed(1) + 'x';
    });
}

const resetSpeedBtn = document.getElementById('reset-speed-btn');
if (resetSpeedBtn) {
    resetSpeedBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (speedSlider) {
            speedSlider.value = 1.0;
            setPlaybackRate(1.0);
            if (speedVal) speedVal.textContent = '1.0x';
        }
    });
}

// ============================================================
// DOMAIN: Font Size / Width Controls
// ============================================================
const fontSizeSlider = document.getElementById('font-size-slider-display');
document.documentElement.style.setProperty('--card-scale', fontSizeSlider ? fontSizeSlider.value : 1.0);

if (fontSizeSlider) {
    const fontSizeValue = document.getElementById('font-size-value-display');
    fontSizeSlider.addEventListener('input', function () {
        document.documentElement.style.setProperty('--card-scale', this.value);
        if (fontSizeValue) fontSizeValue.textContent = parseFloat(this.value).toFixed(1);
    });
    if (fontSizeValue) fontSizeValue.textContent = parseFloat(fontSizeSlider.value).toFixed(1);
}

const resetFontSizeBtn = document.getElementById('reset-font-size-btn-display');
if (resetFontSizeBtn) {
    resetFontSizeBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (fontSizeSlider) {
            fontSizeSlider.value = 1.0;
            document.documentElement.style.setProperty('--card-scale', '1.0');
            const fontSizeValue = document.getElementById('font-size-value-display');
            if (fontSizeValue) fontSizeValue.textContent = '1.0';
        }
    });
}

const widthSlider = document.getElementById('width-slider-display');
const widthValue = document.getElementById('width-value-display');

if (widthSlider) {
    function updateWidth(val) {
        document.documentElement.style.setProperty('--card-max-width', val + 'px');
        if (widthValue) widthValue.textContent = val + 'px';
    }
    widthSlider.addEventListener('input', function () { updateWidth(this.value); });
    updateWidth(widthSlider.value);
}

const resetWidthBtn = document.getElementById('reset-width-btn-display');
if (resetWidthBtn) {
    resetWidthBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (widthSlider) {
            widthSlider.value = 800;
            document.documentElement.style.setProperty('--card-max-width', '800px');
            if (widthValue) widthValue.textContent = '800px';
        }
    });
}

// ============================================================
// DOMAIN: Display Settings (Checkboxes)
// ============================================================
const syncPiPBodyClasses = () => {};

const showRubyCheckbox = document.getElementById('show-ruby-checkbox');
const showTranslationCheckbox = document.getElementById('show-translation-checkbox');
const showNotesCheckbox = document.getElementById('show-notes-checkbox');
const showPosColorCheckbox = document.getElementById('show-pos-color-checkbox');
const showUnderlineCheckbox = document.getElementById('show-underline-checkbox');
const showHighlightCheckbox = document.getElementById('show-highlight-checkbox');
const recitationMaskCheckbox = document.getElementById('recitation-mask-checkbox');
const maskShowReadingCheckbox = document.getElementById('mask-show-reading-checkbox');

if (showRubyCheckbox) showRubyCheckbox.addEventListener('change', function () { document.body.classList.toggle('hide-ruby', !this.checked); syncToggleToStorage('showRuby', this.checked); });
if (showTranslationCheckbox) showTranslationCheckbox.addEventListener('change', function () { document.body.classList.toggle('hide-translation', !this.checked); syncToggleToStorage('showTranslation', this.checked); });
if (showNotesCheckbox) showNotesCheckbox.addEventListener('change', function () { document.body.classList.toggle('hide-notes', !this.checked); syncToggleToStorage('showNotes', this.checked); });
if (showPosColorCheckbox) showPosColorCheckbox.addEventListener('change', function () { document.body.classList.toggle('hide-pos-color', !this.checked); syncToggleToStorage('showPosColor', this.checked); });
if (showUnderlineCheckbox) showUnderlineCheckbox.addEventListener('change', function () { document.body.classList.toggle('hide-underline', !this.checked); syncToggleToStorage('showUnderline', this.checked); });
if (showHighlightCheckbox) showHighlightCheckbox.addEventListener('change', function () { document.body.classList.toggle('hide-highlight', !this.checked); syncToggleToStorage('showHighlight', this.checked); });
if (recitationMaskCheckbox) recitationMaskCheckbox.addEventListener('change', function () { document.body.classList.toggle('recitation-mode', this.checked); });
if (maskShowReadingCheckbox) maskShowReadingCheckbox.addEventListener('change', function () { document.body.classList.toggle('mask-show-reading', this.checked); syncToggleToStorage('maskShowReading', this.checked); });

// ============================================================
// DOMAIN: Scroll / Highlight
// ============================================================
const handleUserScroll = () => {
    if (ignoreNextScroll) return;
    if (autoScrollEnabled) {
        autoScrollEnabled = false;
        userScrolling = true;
        clearTimeout(scrollTimeout);
        scrollTimeout = setTimeout(() => {
            autoScrollEnabled = true;
            userScrolling = false;
        }, SCROLL_LOCK_TIME);
    }
};

function initGlobalScrollListeners() {
    if (!subtitlesContainer) return;
    subtitlesContainer.addEventListener("scroll", () => handleUserScroll(), { passive: true });
    subtitlesContainer.addEventListener("wheel", () => handleUserScroll(), { passive: true });
    subtitlesContainer.addEventListener("touchmove", () => handleUserScroll(), { passive: true });
    subtitlesContainer.addEventListener("touchend", () => handleUserScroll(), { passive: true });
}

function findActiveLineIndex(currentTimeMs) {
    if (!Number.isFinite(currentTimeMs) || currentTimeMs < 0 || subtitlesData.length === 0) return -1;
    let lo = 0, hi = subtitlesData.length - 1, res = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (subtitlesData[mid].timestamp <= currentTimeMs) { res = mid; lo = mid + 1; }
        else hi = mid - 1;
    }
    return res;
}

function updateCachedCards() {
    cachedCards = Array.from(document.querySelectorAll(".subtitle-card"));
}

function _scrollToCardElement(cardEl) {
    if (!cardEl || !subtitlesContainer) return;
    if (!autoScrollEnabled || userScrolling) return;
    const now = Date.now();
    if (now - lastScrollTime < SCROLL_THROTTLE) return;
    lastScrollTime = now;

    const containerRect = subtitlesContainer.getBoundingClientRect();
    const visibleHeight = containerRect.height;
    const targetScrollTop = cardEl.offsetTop - (visibleHeight / 3);
    subtitlesContainer.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
}

function scrollToCard(index, force = false) {
    if (index < 0 || index >= cachedCards.length) return;

    const targetCard = cachedCards[index];
    const shouldSkipReRender = filteredChapterIndex >= 0;

    const isJump = Math.abs(index - lastActiveLineIndex) > 5;
    if (isJump) force = true;

    const needsRerender = !shouldSkipReRender && !subtitlesContainer.contains(targetCard);
    if (needsRerender && (isJump || (Date.now() - lastReRenderTime) >= RERENDER_COOLDOWN)) {
        const startIndex = Math.max(0, index - 20);
        const endIndex = Math.min(allCardElements.length, index + 30);
        subtitlesContainer.innerHTML = '';
        const fragment = document.createDocumentFragment();
        for (let i = startIndex; i < endIndex; i++) fragment.appendChild(allCardElements[i]);
        subtitlesContainer.appendChild(fragment);
        renderedEndIndex = endIndex;

        if (renderedEndIndex < allCardElements.length) {
            if (scrollSentinel) scrollSentinel.remove();
            scrollSentinel = document.createElement('div');
            scrollSentinel.className = 'scroll-sentinel';
            scrollSentinel.style.height = '20px';
            scrollSentinel.style.width = '100%';
            subtitlesContainer.appendChild(scrollSentinel);
            if (observer) observer.observe(scrollSentinel);
        }

        subtitlesContainer.querySelectorAll('.subtitle-card.active').forEach(card => {
            card.classList.remove('active');
            card.querySelectorAll('.word.active').forEach(w => w.classList.remove('active'));
        });
        activeCardEl = null;
        lastReRenderTime = Date.now();
    }

    if (force) { autoScrollEnabled = true; userScrolling = false; }
    if (!force && (!autoScrollEnabled || userScrolling)) return;
    const now = Date.now();
    if (!force && now - lastScrollTime < SCROLL_THROTTLE) return;
    lastScrollTime = now;

    if (isRepeatMode) {
        const containerRect = subtitlesContainer.getBoundingClientRect();
        const cardRect = targetCard.getBoundingClientRect();
        const relativeTop = cardRect.top - containerRect.top;
        const relativeBottom = cardRect.bottom - containerRect.top;
        const paddingTop = parseFloat(window.getComputedStyle(subtitlesContainer).paddingTop) || 0;
        const paddingBottom = parseFloat(window.getComputedStyle(subtitlesContainer).paddingBottom) || 0;
        const visibleHeight = containerRect.height - paddingTop - paddingBottom;
        if (relativeTop >= 0 && relativeBottom <= visibleHeight) return;
    }

    const containerRect = subtitlesContainer.getBoundingClientRect();
    const paddingTop = parseFloat(window.getComputedStyle(subtitlesContainer).paddingTop) || 0;
    const paddingBottom = parseFloat(window.getComputedStyle(subtitlesContainer).paddingBottom) || 0;
    const visibleHeight = containerRect.height - paddingTop - paddingBottom;

    let targetScrollTop;
    let totalHeight = 0;
    for (const card of cachedCards) totalHeight += card.offsetHeight + 10;
    const allCardsFit = totalHeight <= containerRect.height;

    if (allCardsFit) {
        targetScrollTop = targetCard.offsetTop - (visibleHeight / 3) + (targetCard.offsetHeight / 2) - paddingTop;
    } else {
        if (index === 0) {
            targetScrollTop = 0;
        } else if (index >= cachedCards.length - 2) {
            const cardRect = targetCard.getBoundingClientRect();
            const relativeTop = cardRect.top - containerRect.top;
            const relativeBottom = cardRect.bottom - containerRect.top;
            if (relativeTop >= 0 && relativeBottom <= visibleHeight) return;
            targetScrollTop = targetCard.offsetTop + targetCard.offsetHeight - visibleHeight - paddingTop;
        } else {
            targetScrollTop = targetCard.offsetTop - (visibleHeight / 3);
        }
    }

    if (filteredChapterIndex >= 0) {
        const currentScrollTop = subtitlesContainer.scrollTop;
        if (Math.abs(targetScrollTop - currentScrollTop) < 10) return;
    }

    ignoreNextScroll = true;
    subtitlesContainer.scrollTo({ top: Math.max(0, targetScrollTop), behavior: "smooth" });
    setTimeout(() => { ignoreNextScroll = false; }, 500);
}

function clearAllHighlights() {
    document.querySelectorAll('.subtitle-card.active').forEach(card => card.classList.remove('active'));
    document.querySelectorAll('.word.active').forEach(word => word.classList.remove('active'));
    lastActiveLineIndex = -1;
    activeCardEl = null;
}

function updateSubtitleHighlight() {
    if (!mediaEngine.hasMedia()) return;

    const currentTime = mediaEngine.getCurrentTime() * 1000;
    let activeLineIndex = -1;
    let activeWordIndex = -1;

    const foundActive = findActiveLineIndex(currentTime);

    if (foundActive !== -1 && filterState.selectedSpeakers) {
        const line = subtitlesData[foundActive];
        const spk = line.speaker || '-';
        if (!filterState.selectedSpeakers.has(spk) && !isSpeakerMaskMode) {
            if (!mediaEngine.isPaused()) {
                if (!window.speakerFilterSkipTime || (currentTime - window.speakerFilterSkipTime) > 500) {
                    let currentCardIndex = -1;
                    for (let i = 0; i < cachedCards.length; i++) {
                        if (parseInt(cachedCards[i].getAttribute('data-timestamp')) === line.timestamp) {
                            currentCardIndex = i;
                            break;
                        }
                    }
                    if (currentCardIndex === -1) {
                        for (let i = 0; i < cachedCards.length; i++) {
                            const cardTime = parseInt(cachedCards[i].getAttribute('data-timestamp')) / 1000;
                            if (cardTime > currentTime / 1000) { currentCardIndex = i; break; }
                        }
                    }
                    let nextCardIndex = currentCardIndex + 1;
                    while (nextCardIndex < cachedCards.length) {
                        const nextCard = cachedCards[nextCardIndex];
                        const nextCardTime = parseInt(nextCard.getAttribute('data-timestamp'));
                        const nextLine = subtitlesData.find(line => line.timestamp === nextCardTime);
                        if (nextLine) {
                            const nextSpk = nextLine.speaker || '-';
                            if (filterState.selectedSpeakers.has(nextSpk)) {
                                window.speakerFilterSkipTime = currentTime;
                                mediaEngine.setCurrentTime(nextCardTime / 1000);
                                mediaEngine.play();
                                return;
                            }
                        }
                        nextCardIndex++;
                    }
                    mediaEngine.pause();
                }
            }
            return;
        }
    }

    const isRepeatJumpPending = isRepeatMode && currentTime >= repeatEnd;
    const canEarlyExit = foundActive === lastActiveLineIndex
        && !filterState.selectedSpeakers
        && filteredChapterIndex < 0
        && !isRepeatJumpPending
        && activeCardEl && subtitlesContainer.contains(activeCardEl);
    if (canEarlyExit) {
        const card = activeCardEl;
        card.querySelectorAll('.word.active').forEach(w => w.classList.remove('active'));
        const line = subtitlesData[foundActive];
        let aw = -1;
        for (let j = 0; j < line.words.length; j++) {
            if (currentTime >= line.words[j].timestamp) aw = j; else break;
        }
        if (aw >= 0) card.querySelectorAll('.word')[aw]?.classList.add('active');
        return;
    }

    if (activeCardEl) {
        activeCardEl.classList.remove('active');
        activeCardEl.querySelectorAll('.word.active').forEach(w => w.classList.remove('active'));
    }

    let filteredActiveLineIndex = -1;
    for (let i = 0; i <= foundActive; i++) {
        const line = subtitlesData[i];
        if (filteredChapterIndex >= 0) {
            const lineTime = line.timestamp / 1000;
            const lineEndTime = i < subtitlesData.length - 1 ? subtitlesData[i + 1].timestamp / 1000 : chapterEndTime;
            if (!isInFilteredChapter(lineTime, lineEndTime)) continue;
        }

        activeLineIndex = i;
        for (let j = 0; j < cachedCards.length; j++) {
            const cardTime = parseInt(cachedCards[j].getAttribute('data-timestamp'));
            if (cardTime === line.timestamp) { filteredActiveLineIndex = j; break; }
        }
        for (let j = 0; j < line.words.length; j++) {
            const word = line.words[j];
            if (currentTime >= word.timestamp) activeWordIndex = j;
            else break;
        }
    }

    const cardIndexToUse = filteredChapterIndex >= 0 ? filteredActiveLineIndex : activeLineIndex;

    let activeCard = null;
    if (activeLineIndex >= 0) {
        activeCard = subtitlesContainer.querySelector(`.subtitle-card[data-line-index="${activeLineIndex}"]`);
        if (!activeCard) activeCard = cachedCards.find(c => parseInt(c.getAttribute('data-line-index')) === activeLineIndex);
    }

    if (activeCard) {
        activeCard.classList.add("active");
        activeCardEl = activeCard;

        if (cardIndexToUse !== lastActiveLineIndex) {
            // 播放行切换时隐藏tooltip，避免快速切换时tooltip位置跳动
            hideTooltip();
            try {
                // 遮罩时静音：说话人遮罩 或 背诵遮罩 时都静音
                const isSpeakerMasked = activeCard.classList.contains('speaker-masked');
                const isRecitationMode = document.body.classList.contains('recitation-mode');
                const hasVocabWords = activeCard.querySelector('.ai-vocab') !== null;
                const shouldMute = isMuteOnSpeakerMask && (isSpeakerMasked || (isRecitationMode && hasVocabWords));
                if (shouldMute) {
                    if (!mediaEngine.getMuted()) {
                        mediaEngine.setMuted(true);
                        isMutedByMask = true;
                        if (muteBtn) {
                            updateVolumeIcon(mediaEngine.getVolume(), true);
                            if (volumeSlider) volumeSlider.value = 0;
                        }
                    }
                } else {
                    if (isMutedByMask) {
                        mediaEngine.setMuted(false);
                        isMutedByMask = false;
                        if (lastVolume > 0) {
                            mediaEngine.setVolume(lastVolume);
                            if (volumeSlider) volumeSlider.value = lastVolume;
                            updateVolumeIcon(lastVolume, false);
                        } else {
                            mediaEngine.setVolume(0.5);
                            if (volumeSlider) volumeSlider.value = 0.5;
                            updateVolumeIcon(0.5, false);
                        }
                    }
                }
            } catch (e) { console.warn("Auto-mute error:", e); }
        }

        const activeOutline = document.getElementById(`outline-line-${activeLineIndex}`);
        if (activeOutline && !activeOutline.classList.contains('active')) {
            document.querySelectorAll('.outline-item.active').forEach(el => el.classList.remove('active'));
            activeOutline.classList.add('active');
        }

        document.querySelectorAll('.study-item.active').forEach(el => el.classList.remove('active'));
        document.querySelectorAll(`.study-item[data-line-idx="${activeLineIndex}"]`).forEach(el => el.classList.add('active'));

        if (activeCard) {
            const cardIdx = cachedCards.indexOf(activeCard);
            if (cardIdx >= 0) scrollToCard(cardIdx);
            else _scrollToCardElement(activeCard);
        }

        const drawerPanel = document.getElementById('drawer-panel');
        const isDrawerOpen = drawerPanel && drawerPanel.classList.contains('open');
        if (isDrawerOpen && !userScrollingSidebar) {
            if (activeOutline) activeOutline.scrollIntoView({ behavior: 'smooth', block: 'center' });
            const activeStudyItem = document.querySelector('.study-item.active');
            if (activeStudyItem) activeStudyItem.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }

        lastActiveLineIndex = activeLineIndex;

        if (activeWordIndex >= 0) {
            const words = activeCard.querySelectorAll(".word");
            const activeWord = words[activeWordIndex];
            if (activeWord) activeWord.classList.add("active");
        }
    }

    if (isRepeatMode && currentTime >= repeatEnd) {
        let lastCard = subtitlesContainer.querySelector(`.subtitle-card[data-line-index="${lastActiveLineIndex}"]`);
        if (lastCard) {
            lastCard.classList.remove("active");
            lastCard.querySelectorAll(".word.active").forEach(w => w.classList.remove("active"));
        }
        mediaEngine.setCurrentTime(repeatStart / 1000);
        if (mediaEngine.isPaused()) mediaEngine.play();
        setTimeout(() => updateSubtitleHighlight(), 150);
    }
}

// ============================================================
// DOMAIN: Repeat Mode
// ============================================================
const repeatBtn = document.getElementById('repeat-btn');

function toggleRepeatMode() {
    isRepeatMode = !isRepeatMode;
    if (repeatBtn) repeatBtn.classList.toggle('active', isRepeatMode);

    const repeatBadge = document.getElementById('repeat-timer-badge');
    if (isRepeatMode) {
        if (repeatBadge) repeatBadge.style.display = 'block';
        const hasMedia = mediaEngine.hasMedia();
        repeatStart = hasMedia ? mediaEngine.getCurrentTime() * 1000 : 0;
        repeatEnd = hasMedia ? mediaEngine.getDuration() * 1000 : 0;
        updateRepeatInfo();
    } else {
        if (repeatBadge) repeatBadge.style.display = 'none';
        cachedCards.forEach(card => card.classList.remove('repeat-mode'));
    }
}

function updateRepeatInfo() {
    const repeatBadge = document.getElementById('repeat-timer-badge');
    const repeatStartEl = repeatBadge ? repeatBadge.querySelector('#repeat-start') : null;
    const repeatEndEl = repeatBadge ? repeatBadge.querySelector('#repeat-end') : null;

    if (repeatBadge && repeatStartEl && repeatEndEl) {
        repeatStartEl.textContent = formatTime(repeatStart / 1000);
        repeatEndEl.textContent = formatTime(repeatEnd / 1000);
    }
}

function setRepeatInterval(start, end, cardIndex) {
    repeatStart = start;
    repeatEnd = end;
    repeatCardIndex = cardIndex;
    updateRepeatInfo();

    if (mediaEngine.hasMedia()) {
        mediaEngine.setCurrentTime(start / 1000);
        mediaEngine.play();

        if (lastActiveLineIndex !== -1 && cachedCards[lastActiveLineIndex]) {
            cachedCards[lastActiveLineIndex].classList.remove("active");
            cachedCards[lastActiveLineIndex].querySelectorAll(".word.active").forEach(w => w.classList.remove("active"));
        }
    }

    cachedCards.forEach((card, index) => {
        if (index === cardIndex) card.classList.add('repeat-mode');
        else card.classList.remove('repeat-mode');
    });
}

if (repeatBtn) repeatBtn.addEventListener("click", toggleRepeatMode);

window.setRepeatFromToolbar = function(startTimestampMs, endTimestampMs, lineIndex) {
    if (!isRepeatMode) {
        isRepeatMode = true;
        if (repeatBtn) repeatBtn.classList.add('active');
        const repeatBadge = document.getElementById('repeat-timer-badge');
        if (repeatBadge) repeatBadge.style.display = 'block';
    }

    let endTime;
    if (endTimestampMs != null) {
        endTime = endTimestampMs;
    } else {
        const li = lineIndex || 0;
        endTime = (li < subtitlesData.length - 1) ?
            subtitlesData[li + 1].timestamp :
            (mediaEngine.getDuration() || 0) * 1000;
    }

    setRepeatInterval(startTimestampMs, endTime, lineIndex || 0);
};

// ============================================================
// DOMAIN: Sentence Navigation
// ============================================================
function jumpToSentence(direction) {
    if (!mediaEngine.hasMedia()) return;
    const duration = mediaEngine.getDuration();
    if (!duration || !subtitlesData) return;

    const currentTime = mediaEngine.getCurrentTime() * 1000;
    let currentIndex = -1;

    for (let i = 0; i < subtitlesData.length; i++) {
        if (currentTime >= subtitlesData[i].timestamp) {
            if (i === subtitlesData.length - 1 || currentTime < subtitlesData[i + 1].timestamp) {
                currentIndex = i;
                break;
            }
        }
    }

    if (filteredChapterIndex >= 0 || (filterState.selectedSpeakers && !isSpeakerMaskMode)) {
        const visibleIndices = [];
        for (let i = 0; i < subtitlesData.length; i++) {
            const line = subtitlesData[i];
            if (filteredChapterIndex >= 0) {
                const lineTime = line.timestamp / 1000;
                const lineEndTime = i < subtitlesData.length - 1 ? subtitlesData[i + 1].timestamp / 1000 : chapterEndTime;
                if (!isInFilteredChapter(lineTime, lineEndTime)) continue;
            }
            if (filterState.selectedSpeakers) {
                const spk = line.speaker || '-';
                if (!filterState.selectedSpeakers.has(spk) && !isSpeakerMaskMode) continue;
            }
            visibleIndices.push(i);
        }

        let visiblePosition = -1;
        for (let i = 0; i < visibleIndices.length; i++) {
            if (visibleIndices[i] === currentIndex) { visiblePosition = i; break; }
        }

        if (visiblePosition === -1) {
            if (direction === -1) {
                for (let i = currentIndex - 1; i >= 0; i--) {
                    if (visibleIndices.includes(i)) { visiblePosition = visibleIndices.indexOf(i); break; }
                }
            } else {
                for (let i = currentIndex + 1; i < subtitlesData.length; i++) {
                    if (visibleIndices.includes(i)) { visiblePosition = visibleIndices.indexOf(i); break; }
                }
            }
        }

        let targetPosition = visiblePosition + direction;
        if (targetPosition < 0) targetPosition = 0;
        if (targetPosition >= visibleIndices.length) targetPosition = visibleIndices.length - 1;

        const targetIndex = visibleIndices[targetPosition];
        const targetTime = subtitlesData[targetIndex].timestamp / 1000;
        mediaEngine.setCurrentTime(targetTime);
        updateSelectedCard(filteredChapterIndex >= 0 ? targetPosition : targetIndex);
    } else {
        let targetIndex = currentIndex + direction;
        if (targetIndex < 0) targetIndex = 0;
        if (targetIndex >= subtitlesData.length) targetIndex = subtitlesData.length - 1;
        const targetTime = subtitlesData[targetIndex].timestamp / 1000;
        mediaEngine.setCurrentTime(targetTime);
        updateSelectedCard(targetIndex);
    }
}

function updateSelectedCard(index) {
    if (index < 0) index = 0;
    const targetCards = cachedCards && cachedCards.length > 0 ? cachedCards : cards;
    if (index >= targetCards.length) index = targetCards.length - 1;
    currentCardIndex = index;
    const currentCard = targetCards[currentCardIndex];
    if (currentCard && subtitlesContainer) {
        const containerRect = subtitlesContainer.getBoundingClientRect();
        const targetScrollTop = currentCard.offsetTop - (containerRect.height / 2) + (currentCard.offsetHeight / 2);
        subtitlesContainer.scrollTo({ top: Math.max(0, targetScrollTop), behavior: "smooth" });
    }
}

const prevSentenceBtn = document.getElementById('prev-sentence-btn');
if (prevSentenceBtn) prevSentenceBtn.addEventListener('click', () => jumpToSentence(-1));

const nextSentenceBtn = document.getElementById('next-sentence-btn');
if (nextSentenceBtn) nextSentenceBtn.addEventListener('click', () => jumpToSentence(1));

// ============================================================
// DOMAIN: Keyboard Shortcuts
// ============================================================
const keyboardIndicator = document.getElementById("keyboard-indicator");

function showKeyboardIndicator() {
    keyboardControlActive = true;
    if (keyboardIndicator) {
        keyboardIndicator.classList.remove("hidden");
        if (keyboardIndicatorTimeout) clearTimeout(keyboardIndicatorTimeout);
        keyboardIndicatorTimeout = setTimeout(() => { keyboardIndicator.classList.add("hidden"); }, 3000);
    }
}

document.addEventListener("keydown", function (e) {
    const isInputFocused = e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA';

    if (e.ctrlKey && e.key === 'e') {
        e.preventDefault();
        toggleEditMode();
        return;
    }

    if (e.key === ' ') {
        if (isInputFocused) return;
        e.preventDefault();
        mediaEngine.togglePlay();
        return;
    }

    if (cards.length === 0) { initCards(); if (cards.length === 0) return; }
    if (!isInputFocused) showKeyboardIndicator();
    if (isInputFocused) return;

    switch (e.key) {
        case "ArrowUp":
            if (e.ctrlKey) {
                e.preventDefault();
                autoScrollEnabled = true; userScrolling = false;
                if (mediaEngine.hasMedia()) {
                    const currentTime = mediaEngine.getCurrentTime() * 1000;
                    for (let i = subtitlesData.length - 1; i >= 0; i--) {
                        if (subtitlesData[i].timestamp < currentTime - 1000) { mediaEngine.setCurrentTime(subtitlesData[i].timestamp / 1000); break; }
                    }
                }
            } else { e.preventDefault(); updateSelectedCard(currentCardIndex - 1); }
            break;
        case "ArrowDown":
            if (e.ctrlKey) {
                e.preventDefault();
                autoScrollEnabled = true; userScrolling = false;
                if (mediaEngine.hasMedia()) {
                    const currentTime = mediaEngine.getCurrentTime() * 1000;
                    for (let i = 0; i < subtitlesData.length; i++) {
                        if (subtitlesData[i].timestamp > currentTime + 1000) { mediaEngine.setCurrentTime(subtitlesData[i].timestamp / 1000); break; }
                    }
                }
            } else { e.preventDefault(); updateSelectedCard(currentCardIndex + 1); }
            break;
        case "ArrowLeft":
            e.preventDefault();
            autoScrollEnabled = true; userScrolling = false;
            if (mediaEngine.hasMedia()) {
                const currentTime = mediaEngine.getCurrentTime();
                mediaEngine.setCurrentTime(Math.max(0, currentTime - 5));
            }
            break;
        case "ArrowRight":
            e.preventDefault();
            autoScrollEnabled = true; userScrolling = false;
            if (mediaEngine.hasMedia()) {
                const currentTime = mediaEngine.getCurrentTime();
                const duration = mediaEngine.getDuration();
                mediaEngine.setCurrentTime(Math.min(duration, currentTime + 5));
            }
            break;
    }
});

// ============================================================
// DOMAIN: Drawer / Tabs
// ============================================================
function toggleDrawer(show) {
    const drawerPanel = document.getElementById('drawer-panel');
    const drawerOverlay = document.getElementById('drawer-overlay');

    if (show) {
        userScrollingSidebar = false;
        if (drawerPanel) drawerPanel.classList.add("open");
        if (drawerOverlay) drawerOverlay.classList.add("open");
        setTimeout(() => {
            const activeItem = document.querySelector('#outline-container .outline-item.active');
            if (activeItem) activeItem.scrollIntoView({ block: 'center', behavior: 'instant' });
        }, 320);
    } else {
        if (drawerPanel) drawerPanel.classList.remove("open");
        if (drawerOverlay) drawerOverlay.classList.remove("open");
    }
}

function switchTab(tabName, btnElement) {
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    if (btnElement) btnElement.classList.add('active');
    document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));
    const tabEl = document.getElementById('tab-' + tabName);
    if (tabEl) tabEl.classList.add('active');
    if (tabName === 'study') {
        renderStudyList();
        renderFilters();
    }
}

function setupSidebarScrollListeners() {
    const dp = document.getElementById('drawer-panel');
    if (dp) {
        dp.addEventListener('scroll', () => {
            if (ignoreSidebarScroll) return;
            userScrollingSidebar = true;
        }, { passive: true });
    }
    ['tab-outline', 'tab-study'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('scroll', () => { if (ignoreSidebarScroll) return; userScrollingSidebar = true; }, { passive: true });
    });
}

setupSidebarScrollListeners();

const moreBtn = document.getElementById("more-btn");
if (moreBtn) moreBtn.addEventListener("click", () => toggleDrawer(true));

// ============================================================
// DOMAIN: Outline
// ============================================================
function generateOutline() {
    const container = document.getElementById('outline-container');
    if (!container) return;
    container.innerHTML = '';

    subtitlesData.forEach((line, index) => {
        const item = document.createElement('div');
        item.className = 'outline-item';
        item.id = `outline-line-${index}`;

        item.onclick = (e) => {
            e.stopPropagation();
            let scrollIndex = index;
            if (filteredChapterIndex >= 0) {
                const line = subtitlesData[index];
                if (line) {
                    for (let i = 0; i < cachedCards.length; i++) {
                        const cardTime = parseInt(cachedCards[i].getAttribute('data-timestamp'));
                        if (cardTime === line.timestamp) { scrollIndex = i; break; }
                    }
                }
            }
            scrollToCard(scrollIndex, true);

            if (cachedCards[scrollIndex]) {
                const card = cachedCards[scrollIndex];
                card.classList.remove('highlight-flash');
                void card.offsetWidth;
                card.classList.add('highlight-flash');
                setTimeout(() => card.classList.remove('highlight-flash'), 1500);
            }

            if (mediaEngine.hasMedia()) {
                const duration = mediaEngine.getDuration();
                if (duration > 0) {
                    mediaEngine.setCurrentTime(line.timestamp / 1000);
                    mediaEngine.play();
                }
            }
        };

        const lineNumber = (index + 1).toString();
        const safeText = line.text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
        item.innerHTML = `<span class="outline-time">${lineNumber}</span>${safeText}`;
        container.appendChild(item);
    });
}

// ============================================================
// DOMAIN: Search
// ============================================================
const searchToggleBtn = document.getElementById('outline-search-toggle');
const outlineSearchInput = document.getElementById('outline-search-input');
const studySearchInput = document.getElementById('study-search-input');

if (searchToggleBtn) searchToggleBtn.addEventListener('click', () => toggleSearchBox('outline'));

if (outlineSearchInput) {
    outlineSearchInput.addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        const container = document.getElementById('outline-container');
        if (!container) return;
        container.querySelectorAll('.outline-item').forEach(item => {
            const text = item.textContent.toLowerCase();
            if (text.includes(query)) { item.style.display = ''; item.classList.remove('hidden'); }
            else { item.style.display = 'none'; item.classList.add('hidden'); }
        });
    });
}

if (studySearchInput) {
    studySearchInput.addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        currentSearchQuery = query;
        const container = document.getElementById('study-list');
        if (!container) return;

        const items = container.querySelectorAll('.outline-item');
        if (!query) {
            isSearching = false;
            items.forEach(item => { item.style.display = ''; item.classList.remove('hidden'); });
            return;
        }
        isSearching = true;

        const exactMatches = [];
        const partialMatches = [];
        for (let i = 0; i < studylistFilteredItems.length; i++) {
            const item = studylistFilteredItems[i];
            const vocabText = (item.vocab_prototype || item.surface || '').toLowerCase();
            if (vocabText === query) exactMatches.push(i);
            else if (vocabText.includes(query)) partialMatches.push(i);
        }
        const matchIndices = [...exactMatches, ...partialMatches];

        if (matchIndices.length === 0) {
            isSearching = false;
            items.forEach(item => { item.style.display = 'none'; item.classList.add('hidden'); });
            return;
        }

        const matchedLineIndices = new Set();
        matchIndices.forEach(idx => {
            const item = studylistFilteredItems[idx];
            if (item && item.lineIdx !== undefined) matchedLineIndices.add(item.lineIdx);
        });

        let visibleCount = 0;
        const shownLines = new Set();
        items.forEach(item => {
            const lineIdx = parseInt(item.getAttribute('data-line-idx'));
            let isMatch = matchedLineIndices.has(lineIdx);
            const vocabText = (item.textContent.split('\n')[0] || '').toLowerCase().trim();
            const isPartialMatch = isMatch && vocabText !== query;

            if (isMatch && isPartialMatch && shownLines.has(lineIdx)) {
                item.style.display = 'none'; item.classList.add('hidden');
            } else if (isMatch) {
                item.style.display = ''; item.classList.remove('hidden');
                if (isPartialMatch) shownLines.add(lineIdx);
                visibleCount++;
            } else {
                item.style.display = 'none'; item.classList.add('hidden');
            }
        });
        isSearching = false;
    });
}

document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();
        toggleDrawer(true);
        const outlineTabBtn = document.querySelector('.tab-btn[onclick*="outline"]');
        if (outlineTabBtn && !outlineTabBtn.classList.contains('active')) switchTab('outline', outlineTabBtn);
        toggleSearchBox('outline');
    }
});

function toggleSearchBox(type) {
    const box = document.getElementById(type + '-search-box');
    if (box) {
        const isHidden = box.style.display === 'none' || getComputedStyle(box).display === 'none';
        box.style.display = isHidden ? 'flex' : 'none';
        if (isHidden) {
            const input = box.querySelector('input');
            if (input) input.focus();
        }
    }
}

function toggleFocusMode(btn, type) {
    if (btn) btn.classList.toggle('active');
}

function toggleFilterSection() {
    const section = document.querySelector('.filter-section');
    if (section) section.style.display = section.style.display === 'none' ? 'block' : 'none';
}

// ============================================================
// DOMAIN: Tooltip / Vocab Highlight
// ============================================================
const tooltip = document.createElement('div');
tooltip.className = 'vocab-tooltip';
document.body.appendChild(tooltip);

// Tooltip 交互状态
let _tooltipVocabData = null;
let _tooltipHideTimer = null;

function showTooltip(el) {
    const meaning = el.getAttribute('data-meaning');
    const level = el.getAttribute('data-level');
    const reading = el.getAttribute('data-reading');
    const prototype = el.getAttribute('data-prototype');
    const origText = el.getAttribute('data-orig-text');
    const pos = el.getAttribute('data-pos');

    if (!meaning) return;

    _tooltipVocabData = { meaning, level, reading, prototype, origText, pos, el };

    if (_tooltipHideTimer) {
        clearTimeout(_tooltipHideTimer);
        _tooltipHideTimer = null;
    }

    const displayWord = prototype || origText || '';
    const isBookmarked = window.Wordbook && displayWord && Wordbook.isBookmarked(displayWord);
    const bookmarkFill = isBookmarked ? 'currentColor' : 'none';
    const bookmarkTitle = isBookmarked ? '取消收藏' : '收藏到单词本';

    let content = `<div style="display:flex; align-items:flex-start; gap:8px;">`;
    content += `<div style="flex:1; line-height:1.4;">`;

    let showReading = false;
    if (reading) {
        if (pos === 'EN') { showReading = true; }
        else {
            if (prototype && origText) {
                const cleanPrototype = prototype.replace(/[。.、，,？！?!]/g, '');
                const cleanOrigText = origText.replace(/[。.、，,？！?!]/g, '');
                if (cleanPrototype !== cleanOrigText) showReading = true;
            }
        }
    }

    if (showReading) {
        if (pos === 'EN') content += `<div style="font-size:1.1em; color:#FFD700;">${reading}</div>`;
        else content += `<div style="font-size:1.1em; color:#FFD700;">${prototype}</div>`;
    }

    const formattedMeaning = (meaning || '').replace(/\r?\n/g, '<br>');
    content += `<div style="font-size:1em; color:white;">${level ? `【${level}・${formattedMeaning}】` : `【${formattedMeaning}】`}</div>`;
    content += `</div>`;

    if (displayWord) {
        content += `<button class="tooltip-bookmark-btn ${isBookmarked ? 'bookmarked' : ''}" data-tooltip-bookmark title="${bookmarkTitle}" style="background:none; border:none; cursor:pointer; padding:2px; flex-shrink:0; pointer-events:auto;">
            <svg viewBox="0 0 24 24" width="16" height="16" stroke="#f59e0b" stroke-width="2" fill="${bookmarkFill}" stroke-linecap="round" stroke-linejoin="round">
                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
            </svg>
        </button>`;
    }

    content += `</div>`;
    tooltip.innerHTML = content;
    tooltip.classList.add('visible');

    // 给 tooltip 收藏按钮绑定事件
    const tooltipBookmarkBtn = tooltip.querySelector('[data-tooltip-bookmark]');
    if (tooltipBookmarkBtn) {
        tooltipBookmarkBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleTooltipBookmark();
        });
    }

    const rect = el.getBoundingClientRect();
    const tooltipHeight = tooltip.offsetHeight || 40;
    const tooltipWidth = tooltip.offsetWidth || 120;
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;

    const centerX = rect.left + rect.width / 2;
    const spaceAbove = rect.top;
    const spaceBelow = viewportHeight - rect.bottom;

    let top, transformY;
    if (spaceAbove >= tooltipHeight + 8) {
        top = rect.top;
        transformY = '-100%';
    } else if (spaceBelow >= tooltipHeight + 8) {
        top = rect.bottom;
        transformY = '0';
    } else {
        if (spaceAbove >= spaceBelow) {
            top = rect.top;
            transformY = '-100%';
        } else {
            top = rect.bottom;
            transformY = '0';
        }
    }

    let left = centerX;
    const halfWidth = tooltipWidth / 2;
    if (left - halfWidth < 4) left = halfWidth + 4;
    if (left + halfWidth > viewportWidth - 4) left = viewportWidth - halfWidth - 4;

    tooltip.style.left = left + 'px';
    tooltip.style.top = top + 'px';
    tooltip.style.transform = `translate(-50%, ${transformY})`;
    tooltip.style.marginTop = transformY === '-100%' ? '-8px' : '8px';
}

function hideTooltip() {
    _tooltipHideTimer = setTimeout(() => {
        tooltip.classList.remove('visible');
        _tooltipVocabData = null;
    }, 200);
}

// 鼠标进入 tooltip 时取消隐藏
tooltip.addEventListener('mouseenter', () => {
    if (_tooltipHideTimer) {
        clearTimeout(_tooltipHideTimer);
        _tooltipHideTimer = null;
    }
});
tooltip.addEventListener('mouseleave', () => {
    hideTooltip();
});

/**
 * 切换 tooltip 中的收藏状态
 */
async function toggleTooltipBookmark() {
    if (!window.Wordbook || !_tooltipVocabData) return;

    const { prototype, origText, reading, meaning, level, pos, el } = _tooltipVocabData;
    const displayWord = prototype || origText || '';
    if (!displayWord) return;

    const isBookmarked = Wordbook.isBookmarked(displayWord);
    const btn = tooltip.querySelector('.tooltip-bookmark-btn');
    const svg = btn?.querySelector('svg');

    if (isBookmarked) {
        await Wordbook.removeBookmark(displayWord);
        if (btn) { btn.classList.remove('bookmarked'); btn.title = '收藏到单词本'; }
        if (svg) svg.setAttribute('fill', 'none');
    } else {
        const mediaTitle = document.getElementById('media-title')?.textContent || '';
        const mediaType = _detectMediaTypeForTooltip();

        const card = el.closest('.subtitle-card');
        let contextSentence = '';
        let timestamp = null;
        let subtitleIndex = null;
        if (card) {
            const textEl = card.querySelector('.text');
            if (textEl) contextSentence = textEl.textContent || '';
            timestamp = parseInt(card.getAttribute('data-timestamp')) || null;
            subtitleIndex = parseInt(card.getAttribute('data-line-index')) ?? null;
        }

        await Wordbook.addBookmark(
            { word: displayWord, surface: origText || displayWord, reading: reading || '', meaning: meaning || '', level: level || '', type: 'word' },
            { mediaTitle, mediaType, timestamp, contextSentence, subtitleIndex, screenshot: null }
        );
        if (btn) { btn.classList.add('bookmarked'); btn.title = '取消收藏'; }
        if (svg) svg.setAttribute('fill', 'currentColor');
    }

    _syncStudylistBookmarkState(displayWord);
};

function _detectMediaTypeForTooltip() {
    const stage = document.getElementById('stage');
    if (!stage) return 'text';
    if (stage.querySelector('video')) return 'video';
    if (stage.querySelector('audio')) return 'audio';
    return 'text';
}

function _syncStudylistBookmarkState(word) {
    const btns = document.querySelectorAll(`.study-bookmark-btn[data-word="${word}"]`);
    const isNowBookmarked = window.Wordbook && Wordbook.isBookmarked(word);
    btns.forEach(btn => {
        const svg = btn.querySelector('svg');
        if (isNowBookmarked) {
            btn.classList.add('bookmarked');
            btn.title = '取消收藏';
            if (svg) svg.setAttribute('fill', 'currentColor');
        } else {
            btn.classList.remove('bookmarked');
            btn.title = '收藏';
            if (svg) svg.setAttribute('fill', 'none');
        }
    });
}
window._syncStudylistBookmarkState = _syncStudylistBookmarkState;

function highlightSameWords(sourceEl, isActive) {
    const prototype = sourceEl.getAttribute('data-prototype');
    if (!prototype) return;
    const elements = vocabPrototypeMap.get(prototype);
    if (elements) {
        if (isActive) elements.forEach(el => el.classList.add('active-hover'));
        else elements.forEach(el => el.classList.remove('active-hover'));
    }
}

// ============================================================
// DOMAIN: Study List
// ============================================================
function renderStudyList() {
    const container = document.getElementById('study-list');
    if (!container) return;
    container.innerHTML = '';
    studylistRenderedCount = 0;
    studylistFilteredItems = [];

    if (!subtitlesData || subtitlesData.length === 0) return;

    const seen = new Map();
    for (let i = 0; i < subtitlesData.length; i++) {
        const line = subtitlesData[i];
        if (!line.words) continue;
        for (const word of line.words) {
            if (!word.isVocab && !word.is_vocab) continue;
            if (filterState.type.size > 0 && word.vocab_type && !filterState.type.has(word.vocab_type)) continue;
            if (filterState.level.size > 0 && word.vocab_level && !filterState.level.has(word.vocab_level)) continue;

            const key = word.vocab_prototype || word.dictionaryForm || word.surface;
            if (!seen.has(key)) {
                // 收藏筛选
                const bookmarkMatch = !filterState.bookmarked || (window.Wordbook && Wordbook.isBookmarked(key));
                if (!bookmarkMatch) continue;

                seen.set(key, {
                    surface: word.surface,
                    vocab_prototype: word.dictionaryForm || word.vocab_prototype,
                    vocab_reading: word.vocabReading || word.vocab_reading || '',
                    vocab_meaning: word.vocabMeaning || word.vocab_meaning,
                    vocab_level: word.vocabLevel || word.vocab_level,
                    vocab_type: word.vocabType || word.vocab_type || 'word',
                    lineIdx: i,
                    timestamp: line.timestamp,
                    lineText: line.text,
                    pos: word.partOfSpeech || word.pos
                });
            }
        }
    }

    studylistFilteredItems = Array.from(seen.values());
    renderStudyListBatch(container);
    setupStudyListObserver(container);
}

function renderStudyListBatch(container) {
    const fragment = document.createDocumentFragment();
    const endIndex = Math.min(studylistRenderedCount + 50, studylistFilteredItems.length);

    for (let i = studylistRenderedCount; i < endIndex; i++) {
        const item = studylistFilteredItems[i];
        const el = document.createElement('div');
        el.className = 'outline-item study-item';
        el.setAttribute('data-line-idx', item.lineIdx);

        const displayWord = item.vocab_prototype || item.surface || '未知词汇';
        const reading = item.vocab_reading || '';
        const shouldShowReading = reading && reading !== displayWord;
        const displayReading = shouldShowReading ? `<span style="font-weight:normal; color:#666; margin-left:6px; font-size:0.9em;">${reading}</span>` : '';

        const level = item.vocab_level || '';
        const type = item.vocab_type || 'word';
        const typeLabels = { 'word': '单词', 'phrase': '词组', 'structure': '语法', 'grammar': '语法' };
        const typeLabel = typeLabels[type] || type;
        const meaning = (item.vocab_meaning || '暂无释义').replace(/\r?\n/g, '<br>');

        // 收藏状态
        const isBookmarked = window.Wordbook && Wordbook.isBookmarked(displayWord);
        const bookmarkClass = isBookmarked ? 'bookmarked' : '';
        const bookmarkFill = isBookmarked ? 'currentColor' : 'none';

        // 上下文高亮
        let contextHtml = '';
        if (item.lineText) {
            const targetWord = item.surface || '';
            if (targetWord) {
                try {
                    const safeText = item.lineText.replace(/</g, "&lt;").replace(/>/g, "&gt;");
                    const regex = new RegExp(displayWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
                    contextHtml = safeText.replace(regex, `<b style="color:#2563eb; background:rgba(37,99,235,0.1); padding:0 2px; border-radius:2px;">$&</b>`);
                } catch (e) {
                    contextHtml = item.lineText.replace(/</g, "&lt;").replace(/>/g, "&gt;");
                }
            } else {
                contextHtml = item.lineText.replace(/</g, "&lt;").replace(/>/g, "&gt;");
            }
        }

        el.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:4px;">
                <div style="font-weight:600; font-size:15px; color:#1f2937;">
                    ${displayWord}${displayReading}
                </div>
                <div style="display:flex; gap:4px; align-items:center;">
                    <span style="font-size:10px; padding:2px 6px; border-radius:10px; background-color:#e0e7ff; color:#4f46e5; font-weight:600;">${typeLabel}</span>
                    ${level ? `<span style="font-size:10px; padding:2px 6px; border-radius:10px; background-color:#f3f4f6; color:#6b7280; font-weight:600;">${level}</span>` : ''}
                    <button class="study-bookmark-btn ${bookmarkClass}" data-word="${displayWord}" title="${isBookmarked ? '取消收藏' : '收藏'}">
                        <svg viewBox="0 0 24 24" width="16" height="16" stroke="#f59e0b" stroke-width="2" fill="${bookmarkFill}" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
                        </svg>
                    </button>
                </div>
            </div>
            <div style="font-size:13px; color:#4b5563; margin-bottom:6px; line-height:1.4;">
                ${meaning}
            </div>
            ${contextHtml ? `<div style="font-size:11px; color:#9ca3af; display:flex; gap:8px; align-items:flex-start; padding-top:6px; border-top:1px dashed #f3f4f6;">
                <span style="font-family:monospace; opacity:0.7;">#${item.lineIdx + 1}</span>
                <div style="flex:1; line-height:1.4; overflow:hidden; text-overflow:ellipsis; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical;">
                    ${contextHtml}
                </div>
            </div>` : ''}
        `;

        // 收藏按钮事件（用 addEventListener 代替 onclick，兼容 ES module）
        const bookmarkBtn = el.querySelector('.study-bookmark-btn');
        if (bookmarkBtn) {
            bookmarkBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleStudyBookmark(bookmarkBtn, displayWord);
            });
        }

        el.addEventListener('click', (e) => {

            const line = subtitlesData[item.lineIdx];
            if (line && mediaEngine.hasMedia()) {
                mediaEngine.setCurrentTime(line.timestamp / 1000);
                mediaEngine.play();
            }
            let scrollIndex = item.lineIdx;
            if (filteredChapterIndex >= 0) {
                for (let j = 0; j < cachedCards.length; j++) {
                    if (parseInt(cachedCards[j].getAttribute('data-timestamp')) === line.timestamp) { scrollIndex = j; break; }
                }
            }
            scrollToCard(scrollIndex, true);
        });

        fragment.appendChild(el);
    }
    studylistRenderedCount = endIndex;
    container.appendChild(fragment);
}

function setupStudyListObserver(container) {
    if (studylistObserver) studylistObserver.disconnect();
    studylistObserver = new IntersectionObserver((entries) => {
        entries.forEach(entry => { if (entry.isIntersecting) renderStudyListBatch(container); });
    }, { root: container, rootMargin: '200px' });

    if (studylistSentinel) studylistSentinel.remove();
    studylistSentinel = document.createElement('div');
    studylistSentinel.className = 'study-sentinel';
    studylistSentinel.style.height = '10px';
    container.appendChild(studylistSentinel);
    studylistObserver.observe(studylistSentinel);
}

// ============================================================
// DOMAIN: Speaker Filter
// ============================================================
function toggleSpeakerFilter(speaker) {
    const container = document.getElementById('speaker-filter-dropdown');
    if (!container) return;

    if (speaker === '__ALL__') {
        const allSpeakers = new Set();
        subtitlesData.forEach(line => { if (line.speaker && line.speaker !== '-') allSpeakers.add(line.speaker); });
        allSpeakers.add('-');

        let isFull = true;
        allSpeakers.forEach(s => { if (!filterState.selectedSpeakers.has(s)) isFull = false; });
        if (isFull) filterState.selectedSpeakers.clear();
        else allSpeakers.forEach(s => filterState.selectedSpeakers.add(s));
    } else {
        if (filterState.selectedSpeakers.has(speaker)) filterState.selectedSpeakers.delete(speaker);
        else filterState.selectedSpeakers.add(speaker);
    }

    const items = container.querySelectorAll('.speaker-filter-item');
    const allSpeakersCheck = new Set();
    subtitlesData.forEach(line => { if (line.speaker && line.speaker !== '-') allSpeakersCheck.add(line.speaker); });
    allSpeakersCheck.add('-');

    let countSelected = 0;
    items.forEach(item => {
        const spk = item.dataset.speaker;
        const cb = item.querySelector('input');
        if (spk === '__ALL__') return;
        if (filterState.selectedSpeakers.has(spk)) { item.classList.add('active'); cb.checked = true; countSelected++; }
        else { item.classList.remove('active'); cb.checked = false; }
    });

    const allItem = container.querySelector('.speaker-filter-item[data-speaker="__ALL__"]');
    if (allItem) {
        const allCb = allItem.querySelector('input');
        if (countSelected === allSpeakersCheck.size) { allItem.classList.add('active'); allCb.checked = true; allCb.indeterminate = false; }
        else if (countSelected === 0) { allItem.classList.remove('active'); allCb.checked = false; allCb.indeterminate = false; }
        else { allItem.classList.remove('active'); allCb.checked = false; allCb.indeterminate = true; }
    }

    updateSpeakerVisibility();
}

function initSpeakerFilter() {
    const speakers = new Set();
    subtitlesData.forEach(line => { if (line.speaker) speakers.add(line.speaker); });

    const container = document.getElementById('speaker-filter-dropdown');
    if (!container) return;
    container.innerHTML = '';

    filterState.selectedSpeakers = new Set();
    filterState.selectedSpeakers.add('-');
    speakers.forEach(s => filterState.selectedSpeakers.add(s));

    const toggleBtn = document.getElementById('speaker-filter-toggle');
    if (toggleBtn) {
        toggleBtn.onclick = () => {
            const isHidden = container.style.display === 'none';
            container.style.display = isHidden ? 'flex' : 'none';
            const icon = toggleBtn.querySelector('svg');
            if (icon) icon.style.transform = isHidden ? 'rotate(180deg)' : 'rotate(0deg)';
        };
    }

    if (speakers.size === 0) {
        container.innerHTML = '<div style="font-size: 13px; color: #666; text-align: center; padding: 10px;">暂无说话人数据</div>';
        updateSpeakerVisibility();
        return;
    }

    const allRow = document.createElement('div');
    allRow.className = 'speaker-filter-item active';
    allRow.dataset.speaker = '__ALL__';
    allRow.innerHTML = `<span class="speaker-name-label">全部 (All)</span><input type="checkbox" checked class="speaker-filter-checkbox">`;
    allRow.onclick = () => toggleSpeakerFilter('__ALL__');
    container.appendChild(allRow);

    Array.from(speakers).sort().forEach((spk) => {
        const row = document.createElement('div');
        row.className = 'speaker-filter-item active';
        row.dataset.speaker = spk;
        row.innerHTML = `<span class="speaker-name-label">${spk}</span><input type="checkbox" checked class="speaker-filter-checkbox">`;
        row.onclick = () => toggleSpeakerFilter(spk);
        container.appendChild(row);
    });

    const showSpeakerCheckbox = document.getElementById('show-speaker-checkbox');
    if (showSpeakerCheckbox) {
        showSpeakerTags = showSpeakerCheckbox.checked;
        showSpeakerCheckbox.addEventListener('change', (e) => { showSpeakerTags = e.target.checked; updateSpeakerVisibility(); });
    }

    const maskModeCheckbox = document.getElementById('speaker-mask-mode-checkbox');
    if (maskModeCheckbox) maskModeCheckbox.addEventListener('change', (e) => { isSpeakerMaskMode = e.target.checked; updateSpeakerVisibility(); syncToggleToStorage('speakerMaskMode', e.target.checked); });

    const maskMuteCheckbox = document.getElementById('speaker-mask-mute-checkbox');
    if (maskMuteCheckbox) maskMuteCheckbox.addEventListener('change', (e) => { isMuteOnSpeakerMask = e.target.checked; syncToggleToStorage('speakerMaskMute', e.target.checked); });

    const maskReadingCheckbox = document.getElementById('mask-show-reading-checkbox');
    if (maskReadingCheckbox) {
        if (maskReadingCheckbox.checked) document.body.classList.add('mask-show-reading');
        else document.body.classList.remove('mask-show-reading');
        maskReadingCheckbox.addEventListener('change', (e) => {
            if (e.target.checked) document.body.classList.add('mask-show-reading');
            else document.body.classList.remove('mask-show-reading');
        });
    }

    updateSpeakerVisibility();
}

function updateSpeakerVisibility() {
    if (!subtitlesData || !cachedCards.length) return;
    let lastSpeaker = null;

    cachedCards.forEach((card) => {
        const cardTimestamp = parseInt(card.getAttribute('data-timestamp'));
        const line = subtitlesData.find(line => line.timestamp === cardTimestamp);
        if (!line) return;
        const spk = line.speaker || '-';
        const isSelected = filterState.selectedSpeakers.has(spk);

        if (isSelected) {
            card.classList.remove('hidden-by-filter', 'speaker-masked');
            card.style.display = '';
            const existingTag = card.querySelector('.speaker-tag');
            if (existingTag) existingTag.remove();
            card.classList.remove('has-tag');

            if (showSpeakerTags && spk !== '-' && spk !== lastSpeaker) {
                const tag = document.createElement('div');
                tag.className = 'speaker-tag';
                tag.textContent = spk;
                card.appendChild(tag);
                card.classList.add('has-tag');
                lastSpeaker = spk;
            } else if (spk === '-') { lastSpeaker = '-'; } else { lastSpeaker = spk; }
        } else {
            if (isSpeakerMaskMode) {
                card.classList.remove('hidden-by-filter');
                card.style.display = '';
                card.classList.add('speaker-masked');
                const existingTag = card.querySelector('.speaker-tag');
                if (existingTag) existingTag.remove();
                card.classList.remove('has-tag');
                if (showSpeakerTags && spk !== '-' && spk !== lastSpeaker) {
                    const tag = document.createElement('div');
                    tag.className = 'speaker-tag';
                    tag.textContent = spk;
                    card.appendChild(tag);
                    card.classList.add('has-tag');
                    lastSpeaker = spk;
                } else if (spk === '-') { lastSpeaker = '-'; } else { lastSpeaker = spk; }
            } else {
                card.classList.add('hidden-by-filter');
                card.style.display = 'none';
                card.classList.remove('speaker-masked', 'has-tag');
            }
        }
    });
}

// ============================================================
// DOMAIN: Chapter
// ============================================================
function initChapters() {
    const chapterBtn = document.getElementById('chapter-btn');
    const chapterPopup = document.getElementById('chapter-popup');
    const chapterList = document.getElementById('chapter-list-container');

    if (chaptersData && chaptersData.length > 0 && chapterList) {
        chapterList.innerHTML = '';
        chaptersData.forEach((chapter, index) => {
            const title = chapter.title || "Chapter";
            let timeSec = 0;
            if (typeof chapter.time === 'number') timeSec = chapter.time;
            else if (typeof chapter.time === 'string') {
                const parts = chapter.time.split(':');
                if (parts.length === 2) timeSec = parseInt(parts[0]) * 60 + parseFloat(parts[1]);
                else if (parts.length === 3) timeSec = parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseFloat(parts[2]);
                else timeSec = parseFloat(chapter.time);
            }
            chapter._parsedTime = timeSec;

            const item = document.createElement('div');
            item.className = 'popup-item chapter-item';
            item.setAttribute('data-index', index);
            item.style.cursor = 'pointer';
            item.style.justifyContent = 'flex-start';
            item.style.padding = '8px 10px';
            item.innerHTML = `<span class="chapter-title" style="font-size: 13px; color: #333; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${title}</span>`;

            item.addEventListener('click', (e) => {
                e.stopPropagation();
                if (isChapterFilterMode) toggleChapterFilter(index);
                else { mediaEngine.seekTo(timeSec); mediaEngine.play(); }
                if (chapterPopup) chapterPopup.classList.remove('show');
            });

            chapterList.appendChild(item);
        });

        const chapterStatusText = document.getElementById('chapter-status-text');
        if (chapterStatusText) chapterStatusText.textContent = `1/${chaptersData.length}`;
    }

    if (chapterBtn && chapterPopup) {
        chapterBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const wasVisible = chapterPopup.classList.contains('show');
            document.querySelectorAll('.popup-menu').forEach(p => { p.classList.remove('show'); });
            if (!wasVisible) {
                chapterPopup.classList.add('show');
                const activeItem = chapterList?.querySelector('.active-chapter');
                if (activeItem) setTimeout(() => activeItem.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
            }
        });

        document.addEventListener('click', (e) => {
            if (chapterPopup.classList.contains('show') && !chapterPopup.contains(e.target) && !chapterBtn.contains(e.target))
                chapterPopup.classList.remove('show');
        });

        chapterPopup.addEventListener('click', (e) => e.stopPropagation());
    }
}

function updateChapterStatus(currentTime) {
    if (!chaptersData || chaptersData.length === 0) return;

    let currentIndex = -1;
    for (let i = 0; i < chaptersData.length; i++) {
        const time = chaptersData[i]._parsedTime;
        if (currentTime >= time) currentIndex = i;
        else break;
    }

    const displayIndex = (currentIndex === -1) ? 1 : currentIndex + 1;
    const total = chaptersData.length;

    const statusText = document.getElementById('chapter-status-text');
    if (statusText) statusText.textContent = `${displayIndex}/${total}`;

    const chapterList = document.getElementById('chapter-list-container');
    if (chapterList) {
        chapterList.querySelectorAll('.chapter-item').forEach((item, idx) => {
            if (idx === (currentIndex === -1 ? 0 : currentIndex)) {
                if (!item.classList.contains('active-chapter')) { item.classList.add('active-chapter'); item.style.backgroundColor = '#e0f2fe'; item.style.fontWeight = 'bold'; }
            } else {
                if (item.classList.contains('active-chapter')) { item.classList.remove('active-chapter'); item.style.backgroundColor = 'transparent'; item.style.fontWeight = 'normal'; }
            }
        });
    }
}

function toggleChapterFilterMode() {
    isChapterFilterMode = !isChapterFilterMode;
    const filterModeBtn = document.getElementById('chapter-filter-mode-btn');
    if (filterModeBtn) {
        if (isChapterFilterMode) filterModeBtn.classList.add('active');
        else filterModeBtn.classList.remove('active');
    }

    if (!isChapterFilterMode && filteredChapterIndex >= 0) {
        filteredChapterIndex = -1;
        chapterStartTime = 0;
        chapterEndTime = 0;
        clearAllHighlights();
        if (typeof initCards === 'function') initCards();
        updateUI();
        updateMediaInfo();
    }
}

function toggleChapterFilter(chapterIndex) {
    if (filteredChapterIndex === chapterIndex) {
        filteredChapterIndex = -1;
        chapterStartTime = 0;
        chapterEndTime = 0;
        clearAllHighlights();
        if (typeof initCards === 'function') initCards();
        updateUI();
        updateMediaInfo();
        return;
    }

    filteredChapterIndex = chapterIndex;
    chapterStartTime = chaptersData[chapterIndex]._parsedTime;
    chapterEndTime = chaptersData[chapterIndex].endTime;

    if (mediaEngine && mediaEngine.hasMedia()) mediaEngine.seekTo(chapterStartTime);

    clearAllHighlights();
    if (typeof initCards === 'function') initCards();
    updateUI();
    updateMediaInfo();

    if (subtitlesContainer) {
        ignoreNextScroll = true;
        subtitlesContainer.scrollTo({ top: 0, behavior: 'auto' });
        setTimeout(() => { ignoreNextScroll = false; }, 100);
    }
}

function mapGlobalToFilteredProgress(globalTime) {
    if (filteredChapterIndex === -1) {
        const duration = mediaEngine ? mediaEngine.getDuration() : 1;
        return (globalTime / duration) * 100;
    } else {
        if (!chapterEndTime || chapterEndTime <= chapterStartTime) {
            const duration = mediaEngine ? mediaEngine.getDuration() : 1;
            return (globalTime / duration) * 100;
        }
        const chapterDuration = chapterEndTime - chapterStartTime;
        const offsetTime = globalTime - chapterStartTime;
        let percent = (offsetTime / chapterDuration) * 100;
        percent = Math.max(0, Math.min(100, percent));
        return percent;
    }
}

function mapFilteredToGlobalTime(percent) {
    percent = parseFloat(percent);
    if (isNaN(percent)) return 0;

    if (filteredChapterIndex === -1) {
        const duration = mediaEngine ? mediaEngine.getDuration() : 0;
        return (percent / 100) * duration;
    } else {
        if (!chapterEndTime || chapterEndTime <= chapterStartTime) {
            const duration = mediaEngine ? mediaEngine.getDuration() : 0;
            return (percent / 100) * duration;
        }
        const chapterDuration = chapterEndTime - chapterStartTime;
        percent = Math.max(0, Math.min(100, percent));
        return chapterStartTime + (percent / 100) * chapterDuration;
    }
}

function isInFilteredChapter(cardStartTime, cardEndTime) {
    if (filteredChapterIndex === -1) return true;
    return cardStartTime < chapterEndTime && cardEndTime > chapterStartTime;
}

// ============================================================
// DOMAIN: CC Overlay (via postMessage)
// ============================================================
let ccActive = false;
let ccFontSize = 18;

async function activateCC() {
    if (!mediaEngine._tabId) return;

    try {
        await chrome.scripting.executeScript({
            target: { tabId: mediaEngine._tabId },
            files: ['src/pageScript.js'],
            world: 'MAIN'
        });
        await new Promise(r => setTimeout(r, 200));
    } catch (e) {
        console.warn('[LRC Toolkit] Page script injection skipped:', e.message);
    }

    if (subtitlesData.length > 0) {
        const ccData = subtitlesData.map((line, lineIdx) => {
            const nextLine = subtitlesData[lineIdx + 1];
            const lineEndMs = nextLine ? nextLine.timestamp : (line.timestamp + 5000);
            return {
                tStartMs: line.timestamp,
                durationMs: line.durationMs || (lineEndMs - line.timestamp),
                text: line.text,
                translation: line.translation || '',
                words: (line.words || []).map((w, wIdx) => {
                    const nextWord = line.words[wIdx + 1];
                    return {
                        surface: w.surface,
                        readingForm: w.reading || '',
                        dictionaryForm: w.vocab_prototype || w.surface,
                        partOfSpeech: [w.pos || 'その他'],
                        isVocab: w.is_vocab || false,
                        vocabLevel: w.vocab_level || '',
                        vocabMeaning: w.vocab_meaning || '',
                        tStartMs: w.timestamp,
                        tEndMs: nextWord ? nextWord.timestamp : lineEndMs,
                    };
                })
            };
        });

        try {
            await chrome.scripting.executeScript({
                target: { tabId: mediaEngine._tabId },
                world: 'MAIN',
                func: (data) => {
                    window.__lrcCCSubtitleData = { lines: data };
                    window.postMessage({ type: 'LRC_CC_ACTIVATE' }, '*');
                },
                args: [ccData]
            });
        } catch (e) {
            console.error('[LRC Toolkit] CC activate script failed:', e.message);
        }
    } else {
        try {
            await chrome.scripting.executeScript({
                target: { tabId: mediaEngine._tabId },
                world: 'MAIN',
                func: () => {
                    window.postMessage({ type: 'LRC_CC_ACTIVATE' }, '*');
                }
            });
        } catch (e) {
            console.error('[LRC Toolkit] CC activate script failed:', e.message);
        }
    }

    ccActive = true;
    const ccBtn = document.getElementById('cc-btn');
    if (ccBtn) ccBtn.classList.add('active');
}

function deactivateCC() {
    if (!mediaEngine._tabId) return;
    console.log('[LRC Toolkit] deactivateCC called, ccActive was:', ccActive);
    executeInMainWorld(mediaEngine._tabId, () => {
        window.postMessage({ type: 'LRC_CC_DEACTIVATE' }, '*');
    });
    ccActive = false;
    const ccBtn = document.getElementById('cc-btn');
    if (ccBtn) ccBtn.classList.remove('active');
}

function toggleCC() {
    if (ccActive) deactivateCC();
    else activateCC();
}

function updateCCSettings() {
    if (!mediaEngine._tabId) return;
    const showRubyCheckbox = document.getElementById('show-ruby-checkbox');
    const showPosColorCheckbox = document.getElementById('show-pos-color-checkbox');
    const settings = {
        showReading: showRubyCheckbox?.checked ?? true,
        showPosColor: showPosColorCheckbox?.checked ?? true,
        fontSize: ccFontSize,
    };
    executeInMainWorld(mediaEngine._tabId, (s) => {
        window.postMessage({ type: 'LRC_CC_UPDATE_SETTINGS', settings: s }, '*');
    }, [settings]);
}

function updateCCOverlayContent(time) {
    if (!ccActive || !mediaEngine._tabId) return;
}

function bindGlobalCCSettings() {
    const ccSizeValue = document.getElementById('cc-font-size-value');
    if (ccSizeValue) {
        const min = parseInt(ccSizeValue.dataset.min) || 12;
        const max = parseInt(ccSizeValue.dataset.max) || 36;
        const step = parseInt(ccSizeValue.dataset.step) || 1;
        const unit = ccSizeValue.dataset.unit || 'px';

        const updateValue = (value) => {
            ccSizeValue.textContent = `[${value}${unit}]`;
            ccFontSize = value;
            updateCCSettings();
        };

        ccSizeValue.addEventListener('wheel', (e) => {
            if (ccSizeValue.querySelector('.cc-value-menu')) return;
            e.preventDefault();
            const delta = e.deltaY > 0 ? -step : step;
            let newValue = ccFontSize + delta;
            newValue = Math.max(min, Math.min(max, newValue));
            if (newValue !== ccFontSize) updateValue(newValue);
        });

        ccSizeValue.addEventListener('click', (e) => {
            e.stopPropagation();
            const existingMenu = ccSizeValue.querySelector('.cc-value-menu');
            if (existingMenu) { existingMenu.remove(); return; }

            const menu = document.createElement('div');
            menu.className = 'cc-value-menu';
            menu.style.cssText = 'position: absolute; right: 0; top: 100%; margin-top: 4px; background: white; border: 1px solid #ddd; border-radius: 6px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); max-height: 200px; overflow-y: auto; z-index: 1000;';
            menu.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });

            for (let i = min; i <= max; i += step) {
                const item = document.createElement('div');
                item.textContent = `${i}${unit}`;
                item.style.cssText = `padding: 8px 16px; cursor: pointer; font-family: monospace; font-size: 14px; ${i === ccFontSize ? 'background: #F5F2EB; color: #5E5A56;' : ''} ${i !== max ? 'border-bottom: 1px solid #f0f0f0;' : ''}`;
                item.addEventListener('click', (e) => { e.stopPropagation(); ccFontSize = i; updateValue(ccFontSize); menu.remove(); });
                item.addEventListener('mouseenter', () => { item.style.background = '#F5F2EB'; item.style.color = '#5E5A56'; });
                item.addEventListener('mouseleave', () => { if (i !== ccFontSize) { item.style.background = ''; item.style.color = ''; } });
                menu.appendChild(item);
            }

            ccSizeValue.style.position = 'relative';
            ccSizeValue.appendChild(menu);

            setTimeout(() => {
                const currentItem = Array.from(menu.children).find(item => item.textContent === `${ccFontSize}${unit}`);
                if (currentItem) currentItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }, 0);

            const closeMenu = (e) => { if (!ccSizeValue.contains(e.target)) { menu.remove(); document.removeEventListener('click', closeMenu); } };
            setTimeout(() => document.addEventListener('click', closeMenu), 0);
        });

        updateValue(ccFontSize);
    }

    const ccFsSizeValue = document.getElementById('cc-fs-font-size-value');
    if (ccFsSizeValue) {
        let ccFullscreenSize = 36;
        const min = parseInt(ccFsSizeValue.dataset.min) || 24;
        const max = parseInt(ccFsSizeValue.dataset.max) || 72;
        const step = parseInt(ccFsSizeValue.dataset.step) || 2;
        const unit = ccFsSizeValue.dataset.unit || 'px';

        const updateValue = (value) => {
            ccFsSizeValue.textContent = `[${value}${unit}]`;
            document.documentElement.style.setProperty('--cc-fullscreen-size', value + unit);
        };

        ccFsSizeValue.addEventListener('wheel', (e) => {
            if (ccFsSizeValue.querySelector('.cc-value-menu')) return;
            e.preventDefault();
            const delta = e.deltaY > 0 ? -step : step;
            let newValue = ccFullscreenSize + delta;
            newValue = Math.max(min, Math.min(max, newValue));
            if (newValue !== ccFullscreenSize) { ccFullscreenSize = newValue; updateValue(ccFullscreenSize); }
        });

        ccFsSizeValue.addEventListener('click', (e) => {
            e.stopPropagation();
            const existingMenu = ccFsSizeValue.querySelector('.cc-value-menu');
            if (existingMenu) { existingMenu.remove(); return; }

            const menu = document.createElement('div');
            menu.className = 'cc-value-menu';
            menu.style.cssText = 'position: absolute; right: 0; top: 100%; margin-top: 4px; background: white; border: 1px solid #ddd; border-radius: 6px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); max-height: 200px; overflow-y: auto; z-index: 1000;';
            menu.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });

            for (let i = min; i <= max; i += step) {
                const item = document.createElement('div');
                item.textContent = `${i}${unit}`;
                item.style.cssText = `padding: 8px 16px; cursor: pointer; font-family: monospace; font-size: 14px; ${i === ccFullscreenSize ? 'background: #F5F2EB; color: #5E5A56;' : ''} ${i !== max ? 'border-bottom: 1px solid #f0f0f0;' : ''}`;
                item.addEventListener('click', (e) => { e.stopPropagation(); ccFullscreenSize = i; updateValue(ccFullscreenSize); menu.remove(); });
                item.addEventListener('mouseenter', () => { item.style.background = '#F5F2EB'; item.style.color = '#5E5A56'; });
                item.addEventListener('mouseleave', () => { if (i !== ccFullscreenSize) { item.style.background = ''; item.style.color = ''; } });
                menu.appendChild(item);
            }

            ccFsSizeValue.style.position = 'relative';
            ccFsSizeValue.appendChild(menu);

            setTimeout(() => {
                const currentItem = Array.from(menu.children).find(item => item.textContent === `${ccFullscreenSize}${unit}`);
                if (currentItem) currentItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }, 0);

            const closeMenu = (e) => { if (!ccFsSizeValue.contains(e.target)) { menu.remove(); document.removeEventListener('click', closeMenu); } };
            setTimeout(() => document.addEventListener('click', closeMenu), 0);
        });

        updateValue(ccFullscreenSize);
    }
}

// ============================================================
// DOMAIN: Export
// ============================================================
function millisecondsToASS(milliseconds) {
    const totalSeconds = milliseconds / 1000;
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = Math.floor(totalSeconds % 60);
    const cs = Math.floor((milliseconds % 1000) / 10);
    return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
}

function millisecondsToSRT(milliseconds) {
    const totalSeconds = milliseconds / 1000;
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = Math.floor(totalSeconds % 60);
    const ms = Math.floor(milliseconds % 1000);
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')},${ms.toString().padStart(3, '0')}`;
}

function millisecondsToLRC(milliseconds) {
    const totalSeconds = milliseconds / 1000;
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = Math.floor(totalSeconds % 60);
    const cs = Math.floor((totalSeconds % 1) * 100);
    return `[${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}]`;
}

function showSubtitleExportMenu() {
    const existingMenu = document.getElementById('export-modal-dialog');
    const existingOverlay = document.getElementById('export-modal-overlay');
    if (existingMenu) existingMenu.remove();
    if (existingOverlay) existingOverlay.remove();

    const menuContent = `
        <h3 class="export-menu-header">导出字幕</h3>
        <div class="export-section-title">1. 选择格式</div>
        <div class="export-format-grid" style="grid-template-columns: repeat(4, 1fr);">
            <label class="format-option">
                <input type="radio" name="sub-format" value="srt" checked>
                <div class="format-card">SRT</div>
            </label>
            <label class="format-option">
                <input type="radio" name="sub-format" value="ass">
                <div class="format-card">ASS</div>
            </label>
            <label class="format-option">
                <input type="radio" name="sub-format" value="lrc">
                <div class="format-card">LRC</div>
            </label>
            <label class="format-option">
                <input type="radio" name="sub-format" value="txt">
                <div class="format-card">TXT</div>
            </label>
        </div>
        <div class="export-section-title">2. 内容选项</div>
        <div class="export-content-options">
            <label class="checkbox-label">
                <input type="checkbox" id="opt-original" checked> 包含原文
            </label>
            <label class="checkbox-label">
                <input type="checkbox" id="opt-translation" checked> 包含翻译
            </label>
        </div>
        <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 20px;">
            <button id="export-cancel" style="padding: 8px 16px; border: 1px solid var(--border-subtle, #ddd); border-radius: 6px; background: transparent; cursor: pointer; color: inherit;">取消</button>
            <button id="export-confirm-btn" style="padding: 8px 20px; border: none; border-radius: 6px; background: var(--accent, #5E5A56); color: white; cursor: pointer; font-weight: 500;">导出</button>
        </div>
    `;

    const overlay = document.createElement('div');
    overlay.id = 'export-modal-overlay';
    overlay.className = 'modal-overlay';

    const dialog = document.createElement('div');
    dialog.id = 'export-modal-dialog';
    dialog.className = 'modal-dialog';
    dialog.innerHTML = menuContent;

    document.body.appendChild(overlay);
    document.body.appendChild(dialog);

    document.getElementById('export-cancel').addEventListener('click', closeSubtitleMenu);
    overlay.addEventListener('click', closeSubtitleMenu);

    document.getElementById('export-confirm-btn').addEventListener('click', () => {
        const format = document.querySelector('input[name="sub-format"]:checked').value;
        const incOriginal = document.getElementById('opt-original').checked;
        const incTrans = document.getElementById('opt-translation').checked;

        if (!incOriginal && !incTrans) {
            alert("请至少选择一项内容");
            return;
        }
        exportGenericSubtitles(format, incOriginal, incTrans);
        closeSubtitleMenu();
    });
}

function closeSubtitleMenu() {
    const menu = document.getElementById('export-modal-dialog');
    const overlay = document.getElementById('export-modal-overlay');
    if (menu) menu.remove();
    if (overlay) overlay.remove();
}

function showQuickExportMenu() {
    const existingMenu = document.getElementById('quick-export-modal-dialog');
    const existingOverlay = document.getElementById('quick-export-modal-overlay');
    if (existingMenu) existingMenu.remove();
    if (existingOverlay) existingOverlay.remove();

    const exportOptions = [
        { id: 'ruby', label: '假名标注', description: 'Ruby 格式：单词[读音]' },
        { id: 'studylist', label: 'Studylist', description: '完整生词列表，每行一个词' },
        { id: 'notes', label: '学习笔记', description: '包含时间戳、原文和翻译笔记' }
    ];

    const checkboxesHtml = exportOptions.map(opt => `
        <label class="csv-checkbox-label" title="${opt.description}">
            <input type="checkbox" class="quick-export-checkbox" value="${opt.id}" checked>
            <div class="csv-checkbox-text">
                <span class="csv-column-name">${opt.label}</span>
                <span class="csv-column-desc">${opt.description}</span>
            </div>
        </label>
    `).join('');

    const menuContent = `
        <h3 class="export-menu-header">快速导出</h3>
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;">
            <div class="export-section-title" style="margin-bottom: 0;">选择导出内容</div>
            <button id="quick-export-select-all" style="padding: 4px 12px; border: 1px solid var(--border-subtle, #ddd); border-radius: 4px; background: var(--bg-tertiary, white); cursor: pointer; font-size: 12px; color: inherit;">全选</button>
        </div>
        <div class="csv-columns-grid">
            ${checkboxesHtml}
        </div>
        <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 20px;">
            <button id="quick-export-cancel" style="padding: 8px 16px; border: 1px solid var(--border-subtle, #ddd); border-radius: 6px; background: transparent; cursor: pointer; color: inherit;">取消</button>
            <button id="quick-export-confirm" style="padding: 8px 20px; border: none; border-radius: 6px; background: var(--accent, #5E5A56); color: white; cursor: pointer; font-weight: 500;">导出</button>
        </div>
    `;

    const overlay = document.createElement('div');
    overlay.id = 'quick-export-modal-overlay';
    overlay.className = 'modal-overlay';

    const dialog = document.createElement('div');
    dialog.id = 'quick-export-modal-dialog';
    dialog.className = 'modal-dialog';
    dialog.style.maxWidth = '420px';
    dialog.innerHTML = menuContent;

    document.body.appendChild(overlay);
    document.body.appendChild(dialog);

    document.getElementById('quick-export-cancel').addEventListener('click', closeQuickExportMenu);
    overlay.addEventListener('click', closeQuickExportMenu);

    const selectAllBtn = document.getElementById('quick-export-select-all');
    let allSelected = true;
    selectAllBtn.addEventListener('click', () => {
        allSelected = !allSelected;
        const checkboxes = document.querySelectorAll('.quick-export-checkbox');
        checkboxes.forEach(cb => cb.checked = allSelected);
        selectAllBtn.textContent = allSelected ? '全不选' : '全选';
    });

    document.getElementById('quick-export-confirm').addEventListener('click', () => {
        const selectedTypes = Array.from(document.querySelectorAll('.quick-export-checkbox:checked'))
            .map(cb => cb.value);

        closeQuickExportMenu();

        selectedTypes.forEach(type => {
            switch (type) {
                case 'ruby':
                    exportRubyTxt();
                    break;
                case 'studylist':
                    exportStudylist();
                    break;
                case 'notes':
                    exportAsMarkdownNotes();
                    break;
            }
        });
    });
}

function closeQuickExportMenu() {
    const menu = document.getElementById('quick-export-modal-dialog');
    const overlay = document.getElementById('quick-export-modal-overlay');
    if (menu) menu.remove();
    if (overlay) overlay.remove();
}

function showCSVExportMenu() {
    const existingMenu = document.getElementById('csv-export-modal-dialog');
    const existingOverlay = document.getElementById('csv-export-modal-overlay');
    if (existingMenu) existingMenu.remove();
    if (existingOverlay) existingOverlay.remove();

    const availableColumns = [
        { id: 'index', label: '序号', description: '行号' },
        { id: 'timestamp', label: '时间戳', description: '毫秒数' },
        { id: 'time_str', label: '时间', description: '格式化时间 (00:00:00)' },
        { id: 'text', label: '原文', description: '日文原文' },
        { id: 'reading', label: '假名', description: 'Ruby注音标注' },
        { id: 'translation', label: '翻译', description: '中文翻译' },
        { id: 'notes', label: '笔记', description: '学习笔记' },
        { id: 'chapter', label: '章节', description: '章节名称' },
        { id: 'speaker', label: '说话人', description: '说话人名称' },
        { id: 'vocab', label: '生词', description: '生词列表' }
    ];

    const defaultColumns = ['index', 'text', 'reading', 'translation', 'notes'];

    const checkboxesHtml = availableColumns.map(col => `
        <label class="csv-checkbox-label" title="${col.description}">
            <input type="checkbox" class="csv-column-checkbox" value="${col.id}" ${defaultColumns.includes(col.id) ? 'checked' : ''}>
            <div class="csv-checkbox-text">
                <span class="csv-column-name">${col.label}</span>
                <span class="csv-column-desc">${col.description}</span>
            </div>
        </label>
    `).join('');

    const menuContent = `
        <h3 class="export-menu-header">导出 CSV 数据</h3>
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;">
            <div class="export-section-title" style="margin-bottom: 0;">选择列</div>
            <button id="csv-export-select-all" style="padding: 4px 12px; border: 1px solid var(--border-subtle, #ddd); border-radius: 4px; background: var(--bg-tertiary, white); cursor: pointer; font-size: 12px; color: inherit;">全选</button>
        </div>
        <div class="csv-columns-grid">
            ${checkboxesHtml}
        </div>
        <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 20px;">
            <button id="csv-export-cancel" style="padding: 8px 16px; border: 1px solid var(--border-subtle, #ddd); border-radius: 6px; background: transparent; cursor: pointer; color: inherit;">取消</button>
            <button id="csv-export-confirm" style="padding: 8px 20px; border: none; border-radius: 6px; background: var(--accent, #5E5A56); color: white; cursor: pointer; font-weight: 500;">导出 CSV</button>
        </div>
    `;

    const overlay = document.createElement('div');
    overlay.id = 'csv-export-modal-overlay';
    overlay.className = 'modal-overlay';

    const dialog = document.createElement('div');
    dialog.id = 'csv-export-modal-dialog';
    dialog.className = 'modal-dialog';
    dialog.style.maxWidth = '500px';
    dialog.innerHTML = menuContent;

    document.body.appendChild(overlay);
    document.body.appendChild(dialog);

    document.getElementById('csv-export-cancel').addEventListener('click', closeCSVExportMenu);
    overlay.addEventListener('click', closeCSVExportMenu);

    const selectAllBtn = document.getElementById('csv-export-select-all');
    let allSelected = true;
    selectAllBtn.addEventListener('click', () => {
        allSelected = !allSelected;
        const checkboxes = document.querySelectorAll('.csv-column-checkbox');
        checkboxes.forEach(cb => cb.checked = allSelected);
        selectAllBtn.textContent = allSelected ? '全不选' : '全选';
    });

    document.getElementById('csv-export-confirm').addEventListener('click', () => {
        const checkboxes = document.querySelectorAll('.csv-column-checkbox:checked');
        const selectedColumns = Array.from(checkboxes).map(cb => cb.value);

        if (selectedColumns.length === 0) {
            alert("请至少选择一列");
            return;
        }

        exportCSV(selectedColumns);
        closeCSVExportMenu();
    });
}

function closeCSVExportMenu() {
    const menu = document.getElementById('csv-export-modal-dialog');
    const overlay = document.getElementById('csv-export-modal-overlay');
    if (menu) menu.remove();
    if (overlay) overlay.remove();
}

function exportGenericSubtitles(format, includeOriginal, includeTranslation) {
    if (!subtitlesData || subtitlesData.length === 0) return;

    let content = '';

    if (format === 'ass') {
        const textColor = '&H00333333';
        const outlineColor = '&H00FFFFFF';

        content += `[Script Info]
; Script generated by LRC Player
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
Timer: 100.0000

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,60,${textColor},&H000000FF,${outlineColor},&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,20,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
    }

    subtitlesData.forEach((line, index) => {
        let lineContent = '';

        if (format === 'ass') {
            if (includeOriginal) lineContent += line.text;
            if (includeOriginal && includeTranslation && line.translation) lineContent += '\\N';
            if (includeTranslation && line.translation) lineContent += line.translation;
        } else {
            if (includeOriginal) lineContent += line.text;
            if (includeOriginal && includeTranslation && line.translation) lineContent += '\n';
            if (includeTranslation && line.translation) lineContent += line.translation;
        }

        if (!lineContent.trim()) return;

        const nextTimestamp = (index < subtitlesData.length - 1) ? subtitlesData[index + 1].timestamp : (line.timestamp + 2000);

        if (format === 'srt') {
            content += `${index + 1}\n`;
            content += `${millisecondsToSRT(line.timestamp)} --> ${millisecondsToSRT(nextTimestamp)}\n`;
            content += `${lineContent}\n\n`;

        } else if (format === 'ass') {
            const start = millisecondsToASS(line.timestamp);
            const end = millisecondsToASS(nextTimestamp);
            const styleName = line.speaker ? line.speaker : 'Default';
            content += `Dialogue: 0,${start},${end},${styleName},,0,0,0,,${lineContent}\n`;

        } else if (format === 'lrc') {
            const lrcLineContent = lineContent.replace(/\n/g, '  ').replace(/\\N/g, '  ');
            content += `${millisecondsToLRC(line.timestamp)}${lrcLineContent}\n`;

        } else if (format === 'txt') {
            content += lineContent.replace(/\\N/g, '\n') + '\n';
        }
    });

    const filename = `subtitle.${format}`;
    downloadFile(content, filename, 'text/plain;charset=utf-8');
}

function exportCSV(selectedColumns) {
    if (!subtitlesData || subtitlesData.length === 0) {
        alert('没有可导出的数据');
        return;
    }

    let csv = '\uFEFF';

    const columnLabels = {
        'index': '序号',
        'timestamp': '时间戳(ms)',
        'time_str': '时间',
        'text': '原文',
        'reading': '假名',
        'translation': '翻译',
        'notes': '笔记',
        'chapter': '章节',
        'speaker': '说话人',
        'vocab': '生词'
    };

    csv += selectedColumns.map(col => columnLabels[col] || col).join(',') + '\n';

    subtitlesData.forEach((line, index) => {
        const rowData = [];

        selectedColumns.forEach(col => {
            let value = '';

            switch (col) {
                case 'index':
                    value = (index + 1).toString();
                    break;
                case 'timestamp':
                    value = line.timestamp ? line.timestamp.toString() : '';
                    break;
                case 'time_str':
                    value = line.timestamp ? millisecondsToSRT(line.timestamp).split(',')[0] : '';
                    break;
                case 'text':
                    value = line.text || '';
                    break;
                case 'reading':
                    if (line.words && line.words.length > 0) {
                        value = line.words.map(w => {
                            if (w.reading && w.reading.trim() !== '') {
                                return `${w.surface}[${w.reading}]`;
                            }
                            return w.surface;
                        }).join('');
                    }
                    break;
                case 'translation':
                    value = line.translation || '';
                    break;
                case 'notes':
                    value = line.notes || '';
                    break;
                case 'chapter':
                    if (line.chapterIndex !== undefined && line.chapterIndex >= 0 && chaptersData && chaptersData.length > 0) {
                        value = chaptersData[line.chapterIndex].title || '';
                    } else {
                        value = '';
                    }
                    break;
                case 'speaker':
                    value = line.speaker || '';
                    break;
                case 'vocab':
                    if (line.words) {
                        const vocabSet = new Set();
                        line.words.forEach(w => {
                            if (w.is_vocab) {
                                const vocabText = w.vocab_orig_text || w.surface;
                                vocabSet.add(vocabText);
                            }
                        });
                        value = Array.from(vocabSet).join('; ');
                    }
                    break;
            }

            if (value.includes(',') || value.includes('"') || value.includes('\n')) {
                value = '"' + value.replace(/"/g, '""') + '"';
            }

            rowData.push(value);
        });

        csv += rowData.join(',') + '\n';
    });

    const filename = `${state.videoTitle || 'subtitle_data'}.csv`;
    downloadFile(csv, filename, 'text/csv;charset=utf-8');
}

function exportRubyTxt() {
    if (!subtitlesData || subtitlesData.length === 0) return;
    let text = '';
    subtitlesData.forEach(line => {
        if (line.words && line.words.length > 0) {
            line.words.forEach(word => {
                if (word.reading && word.reading.trim() !== '') {
                    text += `${word.surface}[${word.reading}]`;
                } else {
                    text += word.surface;
                }
            });
        } else {
            text += line.text || '';
        }
        text += '\n';
    });
    downloadFile(text, 'ruby.txt', 'text/plain;charset=utf-8');
}

function exportStudylist() {
    if (!subtitlesData || subtitlesData.length === 0) return;
    const vocabMap = new Map();

    subtitlesData.forEach(line => {
        if (line.words) {
            line.words.forEach(word => {
                if (word.is_vocab) {
                    const vocabKey = word.vocab_orig_text || word.surface;

                    if (!vocabMap.has(vocabKey)) {
                        vocabMap.set(vocabKey, {
                            surface: vocabKey,
                            prototype: word.vocab_prototype || '',
                            reading: word.vocab_reading || word.reading || '',
                            level: word.vocab_level || '',
                            type: word.vocab_type || 'word',
                            meaning: word.vocab_meaning || ''
                        });
                    }
                }
            });
        }
    });

    let text = '';
    vocabMap.forEach(vocab => {
        text += `${vocab.surface}|${vocab.prototype}|${vocab.reading}|${vocab.level}|${vocab.type}|${vocab.meaning}\n`;
    });

    downloadFile(text, 'studylist.txt', 'text/plain;charset=utf-8');
}

function exportAsMarkdownNotes() {
    if (!subtitlesData || subtitlesData.length === 0) return;
    let md = '# 学习笔记\n\n';
    subtitlesData.forEach(line => {
        if (!line.translation) return;
        const time = millisecondsToSRT(line.timestamp).split(',')[0];
        md += `## [${time}] ${line.text}\n`;
        md += `> ${line.translation}\n\n`;
    });
    downloadFile(md, 'notes.md', 'text/markdown;charset=utf-8');
}

// ============================================================
// DOMAIN: Dict Lookup
// ============================================================
function lookupWord() {
    const dictInput = document.getElementById('dict-input');
    const dictResult = document.getElementById('dict-result');
    if (!dictInput || !dictResult) return;
    const word = dictInput.value.trim();
    if (!word) { dictResult.innerHTML = ''; return; }

    dictManager.lookup(word, currentLanguage).then(result => {
        if (result) {
            dictResult.innerHTML = `
                <div class="dict-entry">
                    <div class="word-header">
                        <span class="word-surface">${word}</span>
                        ${result.reading ? `<span class="word-reading">${result.reading}</span>` : ''}
                    </div>
                    <div class="word-meaning">${result.meaning || '无释义'}</div>
                    <div class="word-meta">
                        ${result.level ? `<span class="meta-tag">${result.level}</span>` : ''}
                        ${result.pos ? `<span class="meta-tag">${result.pos}</span>` : ''}
                        <span class="meta-tag">${result.source}</span>
                    </div>
                </div>`;
        } else {
            dictResult.innerHTML = `<div style="color:var(--text-muted);padding:8px;">未找到「${word}」</div>`;
        }
    });
}

// ============================================================
// DOMAIN: Time Polling
// ============================================================
function setupTimePolling() {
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

                if (isRepeatMode && mediaEngine.getCurrentTime() * 1000 >= repeatEnd) {
                    mediaEngine.setCurrentTime(repeatStart / 1000);
                    if (mediaEngine.isPaused()) mediaEngine.play();
                }
            }
        } catch (e) { }
        polling = false;
    }, 250);
}

// ============================================================
// DOMAIN: Popup Management
// ============================================================
function setupPopupManagement() {
    document.addEventListener('click', (e) => {
        document.querySelectorAll('.popup-menu').forEach(popup => {
            if (popup.classList.contains('show') && !popup.contains(e.target)) {
                const wrapper = popup.closest('.footer-btn-wrapper');
                const triggerBtn = wrapper ? wrapper.querySelector('.footer-icon-btn') : null;
                if (!triggerBtn || !triggerBtn.contains(e.target)) {
                    popup.classList.remove('show');
                }
            }
        });
    });

    const displaySettingsBtn = document.getElementById('display-settings-btn');
    const displaySettingsPopup = document.getElementById('display-settings-popup');
    if (displaySettingsBtn && displaySettingsPopup) {
        displaySettingsBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const wasVisible = displaySettingsPopup.classList.contains('show');
            document.querySelectorAll('.popup-menu').forEach(p => p.classList.remove('show'));
            if (!wasVisible) displaySettingsPopup.classList.add('show');
        });
    }

    const speedBtn = document.getElementById('speed-btn');
    const speedPopup = document.getElementById('speed-popup');
    if (speedBtn && speedPopup) {
        speedBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const wasVisible = speedPopup.classList.contains('show');
            document.querySelectorAll('.popup-menu').forEach(p => p.classList.remove('show'));
            if (!wasVisible) speedPopup.classList.add('show');
        });
    }

    const ccBtn = document.getElementById('cc-btn');
    const ccPopup = document.getElementById('cc-popup');
    if (ccBtn && ccPopup) {
        const ccFontSizeSlider = document.getElementById('cc-font-size-slider');
        const ccFontSizeVal = document.getElementById('cc-font-size-val');
        if (ccFontSizeSlider) {
            ccFontSizeSlider.addEventListener('input', () => {
                ccFontSize = parseInt(ccFontSizeSlider.value);
                if (ccFontSizeVal) ccFontSizeVal.textContent = ccFontSize + 'px';
                updateCCSettings();
            });
        }
    }

    // Chapter popup
    const chapterBtn = document.getElementById('chapter-btn');
    const chapterPopup = document.getElementById('chapter-popup');
    if (chapterBtn && chapterPopup) {
        chapterBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const wasVisible = chapterPopup.classList.contains('show');
            document.querySelectorAll('.popup-menu').forEach(p => p.classList.remove('show'));
            if (!wasVisible) chapterPopup.classList.add('show');
        });
    }
}

// ============================================================
// DOMAIN: Extension State
// ============================================================
const state = {
    videoTitle: '',
    videoId: '',
    ytTabId: null,
};

// ============================================================
// 最近观看 UI
// ============================================================
function _escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function renderRecentWatchList() {
    const container = document.getElementById('recent-watch-list');
    if (!container) return;
    try {
        await LearningDB.init();
        const records = await LearningDB.listRecords({ limit: 10 });
        if (records.length === 0) {
            container.innerHTML = '<div style="font-size:13px;color:var(--text-secondary);padding:10px 0;">暂无学习记录</div>';
            return;
        }
        const html = await Promise.all(records.map(async (rec) => {
            const pairing = await LearningDB.getPairing(rec.source_id);
            const title = pairing?.source_meta?.title || rec.source_id;
            const position = rec.position || 0;
            const updated = new Date((pairing?.updated_at || rec.last_played_at) * 1000);
            const updatedStr = updated.toLocaleString();
            return `
                <div class="recent-watch-item" data-source-id="${_escapeHtml(rec.source_id)}"
                     style="padding:8px 0;border-bottom:1px solid var(--border-subtle);cursor:pointer;">
                    <div style="font-size:14px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${_escapeHtml(title)}</div>
                    <div style="font-size:12px;color:var(--text-secondary);display:flex;justify-content:space-between;margin-top:4px;">
                        <span>上次看到 ${formatTime(position)}</span>
                        <span>${updatedStr}</span>
                    </div>
                </div>
            `;
        }));
        container.innerHTML = html.join('');
        container.querySelectorAll('.recent-watch-item').forEach(el => {
            el.addEventListener('click', () => openRecentItem(el.dataset.sourceId));
        });
    } catch (e) {
        console.warn('[LearningDB] renderRecentWatchList failed:', e);
    }
}

async function openRecentItem(source_id) {
    try {
        const rec = await LearningDB.getRecord(source_id);
        const pairing = await LearningDB.getPairing(source_id);
        if (!pairing || !pairing.video_ref) {
            console.warn('[LearningDB] No pairing/video_ref for', source_id);
            return;
        }
        const seekTo = rec?.position || 0;
        const videoRef = pairing.video_ref;

        if (pairing.source_type === LearningDB.SOURCE_TYPES.YOUTUBE) {
            const videoId = pairing.source_id.replace(/^yt:/, '');
            chrome.tabs.create({ url: `https://youtu.be/${videoId}` });
            return;
        }

        let mediaUrl = null;
        const fileName = pairing.source_meta?.title || 'Media';

        if (videoRef.type === 'object_url') {
            alert('请重新导入本地文件以恢复配对（句柄自动恢复功能将在 Phase 3 实现）');
            return;
        } else if (videoRef.type === 'url') {
            mediaUrl = videoRef.url;
        } else if (videoRef.type === 'openlist_path') {
            alert('请通过"加载"按钮重新打开 OpenList 文件');
            return;
        }

        if (mediaUrl) {
            chrome.runtime.sendMessage({
                action: 'LOAD_MEDIA',
                data: {
                    mediaUrl,
                    mediaType: 'auto',
                    fileName,
                    sourceInfo: {
                        source_type: pairing.source_type,
                        source_id: pairing.source_id,
                        source_meta: pairing.source_meta,
                        video_ref: pairing.video_ref,
                    },
                    seekTo,
                }
            });
        }
    } catch (e) {
        console.error('[LearningDB] openRecentItem failed:', e);
    }
}

// ============================================================
// DOMContentLoaded - Main Initialization
// ============================================================

// Expose functions to window for inline onclick handlers in sidepanel.html
window.toggleTheme = toggleTheme;
window.toggleFullscreen = toggleFullscreen;
window.toggleDrawer = toggleDrawer;
window.switchTab = switchTab;
window.toggleSearchBox = toggleSearchBox;
window.toggleFocusMode = toggleFocusMode;
window.toggleFilterSection = toggleFilterSection;
window.toggleChapterFilterMode = toggleChapterFilterMode;

// ============================================================
// Phase 3: 配对恢复（OpenList / URL 类型）
// 暴露到 window 供 player.js 的 LOAD_RESTORE 调用
// ============================================================
window.restoreOpenlistPairing = async function(pairing, seekTo = 0) {
    try {
        const result = await chrome.storage.local.get('lrc_toolkit_settings');
        const openlistUrl = result.lrc_toolkit_settings?.localView?.openlistUrl;
        if (!openlistUrl) {
            alert('请先在"设置 → 本地观看"中配置 OpenList 服务地址');
            return false;
        }

        if (!window._openListClient) {
            const { OpenListClient } = await import('./modules/openlist-client.js');
            window._openListClient = new OpenListClient(openlistUrl);
            const username = result.lrc_toolkit_settings?.localView?.openlistUsername || '';
            const password = result.lrc_toolkit_settings?.localView?.openlistPassword || '';
            if (username) {
                try { await window._openListClient.login(username, password); }
                catch (e) { console.warn('[Restore] OpenList login failed:', e); }
            }
        }

        const mediaPath = pairing.video_ref?.path;
        if (!mediaPath) {
            alert('该配对缺少 OpenList 路径信息');
            return false;
        }

        const detail = await window._openListClient.getFileDetail(mediaPath);
        let rawUrl = detail?.data?.raw_url || detail?.data?.url;
        if (!rawUrl) {
            alert('OpenList 获取文件链接失败（文件可能已移动）');
            return false;
        }

        // 百度 CDN / OpenList 重定向解析
        const baiduPatterns = ['baidupcs.com', 'pcs.baidu.com', 'pan.baidu.com'];
        const isOpenListRedirect = rawUrl.includes('127.0.0.1') || rawUrl.includes('localhost');
        if (isOpenListRedirect || baiduPatterns.some(p => rawUrl.includes(p))) {
            try {
                const resolvedUrl = await new Promise((resolve, reject) => {
                    chrome.runtime.sendMessage({
                        type: 'RESOLVE_REDIRECT',
                        url: rawUrl,
                    }, (response) => {
                        if (response?.error) reject(new Error(response.error));
                        else resolve(response?.url || rawUrl);
                    });
                });
                if (resolvedUrl && resolvedUrl !== rawUrl) {
                    rawUrl = resolvedUrl;
                }
            } catch (e) {
                console.warn('[Restore] Failed to resolve redirect:', e);
            }
        }

        if (typeof window.loadMediaWithLearning !== 'function') {
            alert('player.html 未加载完成，请稍后重试');
            return false;
        }

        window.loadMediaWithLearning(rawUrl, pairing.source_meta?.title || 'Media', null, {
            source_type: pairing.source_type,
            source_id: pairing.source_id,
            source_meta: pairing.source_meta,
            video_ref: pairing.video_ref,
        }, false, seekTo);
        return true;
    } catch (e) {
        console.error('[Restore] restoreOpenlistPairing failed:', e);
        alert('OpenList 恢复失败: ' + e.message);
        return false;
    }
};

document.addEventListener('DOMContentLoaded', () => {
    console.log('[LRC Toolkit] Side Panel DOMContentLoaded');

    subtitlesContainer = document.getElementById('subtitles-container');

    // 暴露给 selection-toolbar.js 读取（弹窗需要判断语言以选 TTS voice / 字典 lang）
    Object.defineProperty(window, 'currentLanguage', {
        get: () => currentLanguage,
        configurable: true,
    });

    initTheme();
    setupTimePolling();
    setupPopupManagement();
    _initTranslation();

    // 字幕选词弹窗（仅在 .subtitle-card 内触发）
    initSelectionToolbar();

    // 侧边栏翻译按钮
    const translateBtn = document.getElementById('translate-btn');
    if (translateBtn) {
        translateBtn.addEventListener('click', () => {
            console.log('[LRC Toolkit] Translate button clicked in sidepanel, subtitlesData length:', subtitlesData?.length);
            translateAllSubtitles(true);
        });
    }

    // Drawer: 迁移到新标签页按钮
    const openInTabDrawerBtn = document.getElementById('open-in-tab-drawer-btn');
    if (openInTabDrawerBtn) {
        openInTabDrawerBtn.addEventListener('click', () => {
            migrateToTab();
        });
    }

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (message.type === 'DICT_DOWNLOAD_PROGRESS') {
            const dictProgress = document.getElementById('dict-progress');
            const dictProgressFill = document.getElementById('dict-progress-fill');
            const dictProgressText = document.getElementById('dict-progress-text');
            if (dictProgress) dictProgress.style.display = 'block';
            if (dictProgressFill) dictProgressFill.style.width = message.progress + '%';
            if (dictProgressText) {
                const rMB = (message.receivedBytes / 1024 / 1024).toFixed(1);
                const tMB = (message.totalBytes / 1024 / 1024).toFixed(1);
                dictProgressText.textContent = `${rMB} MB / ${tMB} MB`;
            }
        }

        if (message.type === 'CC_STATE_CHANGED') {
            ccActive = message.active;
            const ccBtn = document.getElementById('cc-btn');
            if (ccBtn) {
                if (ccActive) ccBtn.classList.add('active');
                else ccBtn.classList.remove('active');
            }
        }

        if (message.type === 'CC_ACTIVATE_REQUEST') {
            if (subtitlesData.length > 0 && mediaEngine._tabId) {
                activateCC();
            } else {
                // 还没有字幕数据，自动加载后再激活CC
                loadYouTubeSubtitles().then(() => {
                    if (subtitlesData.length > 0) activateCC();
                });
            }
        }

        if (message.type === 'CC_DEACTIVATE_REQUEST') {
            deactivateCC();
        }

        if (message.type === 'LOOKUP_WORD') {
            (async () => {
                try {
                    const word = message.prototype || message.word;
                    const result = await dictManager.lookup(word, currentLanguage, message.prototype);
                    return result;
                } catch (e) { return null; }
            })().then(sendResponse);
            return true;
        }

        if (message.type === 'AUTO_LOAD_SUBTITLES') {
            if (subtitlesData.length === 0) {
                loadYouTubeSubtitles();
            }
        }
    });

    // Check if sidepanel was opened from "Learn" button (auto-load flag)
    chrome.storage.session.get('autoLoadSubtitles').then((result) => {
        if (result.autoLoadSubtitles && subtitlesData.length === 0) {
            chrome.storage.session.remove('autoLoadSubtitles');
            loadYouTubeSubtitles();
        }
    });

    // Check if sidepanel was opened from player.html migration
    chrome.storage.session.get('lrc_migrated_state').then((result) => {
        const migratedState = result.lrc_migrated_state;
        if (migratedState && migratedState.source === 'player-tab' && subtitlesData.length === 0) {
            chrome.storage.session.remove('lrc_migrated_state');
            deserializeAndApplyState(migratedState);
        }
    });

    const btnLoadSubtitles = document.getElementById('btn-load-subtitles');
    const btnUploadFile = document.getElementById('btn-upload-file');
    const fileInput = document.getElementById('file-input');

    if (btnLoadSubtitles) {
        const title = btnLoadSubtitles.querySelector('.welcome-card-title');
        const desc = btnLoadSubtitles.querySelector('.welcome-card-desc');
        const icon = btnLoadSubtitles.querySelector('.welcome-card-icon');
        if (title) title.textContent = '加载网页字幕';
        if (desc) desc.textContent = '读取当前 YouTube / Bilibili 页面自带字幕';
        if (icon) icon.textContent = 'CC';
    }
    if (btnUploadFile) {
        const title = btnUploadFile.querySelector('.welcome-card-title');
        const desc = btnUploadFile.querySelector('.welcome-card-desc');
        const icon = btnUploadFile.querySelector('.welcome-card-icon');
        if (title) title.textContent = '使用其他字幕';
        if (desc) desc.textContent = '导入 SRT / VTT / ASS / LRC / JSON';
        if (icon) icon.textContent = 'TXT';
    }

    if (btnLoadSubtitles) btnLoadSubtitles.addEventListener('click', loadYouTubeSubtitles);
    if (btnUploadFile) btnUploadFile.addEventListener('click', () => fileInput?.click());
    if (fileInput) fileInput.addEventListener('change', handleFileUpload);

    // 侧边栏：OpenList字幕按钮
    const btnOpenlistSubtitle = document.getElementById('btn-openlist-subtitle');
    if (btnOpenlistSubtitle) {
        btnOpenlistSubtitle.addEventListener('click', () => openSidepanelOpenListBrowser());
    }

    // 侧边栏：音乐平台歌词按钮
    const btnMusicLyric = document.getElementById('btn-music-lyric');
    if (btnMusicLyric) {
        btnMusicLyric.addEventListener('click', () => {
            const overlay = document.getElementById('overlay-music-search-sidepanel');
            if (overlay) overlay.style.display = '';
        });
    }

    // 音乐搜索弹窗（侧边栏）
    const musicCloseBtn = document.getElementById('music-search-sidepanel-close');
    if (musicCloseBtn) {
        musicCloseBtn.addEventListener('click', () => {
            const overlay = document.getElementById('overlay-music-search-sidepanel');
            if (overlay) overlay.style.display = 'none';
        });
    }

    const musicSearchBtn = document.getElementById('music-search-btn-sidepanel');
    const musicSearchInput = document.getElementById('music-search-input-sidepanel');
    if (musicSearchBtn && musicSearchInput) {
        musicSearchBtn.addEventListener('click', () => {
            const keyword = musicSearchInput.value.trim();
            if (!keyword) return;
            performSidepanelMusicSearch(keyword);
        });
        musicSearchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                const keyword = musicSearchInput.value.trim();
                if (!keyword) return;
                performSidepanelMusicSearch(keyword);
            }
        });
    }

    // 音乐平台tab切换
    document.querySelectorAll('#overlay-music-search-sidepanel .music-source-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('#overlay-music-search-sidepanel .music-source-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
        });
    });

    initLocalViewUI();

    // Drawer: 主题切换按钮
    const themeToggleDrawerBtn = document.getElementById('theme-toggle-drawer-btn');
    if (themeToggleDrawerBtn) themeToggleDrawerBtn.addEventListener('click', toggleTheme);

    const btnDrawer = document.getElementById('more-btn');
    if (btnDrawer) btnDrawer.addEventListener('click', () => toggleDrawer(true));

    const btnDrawerClose = document.querySelector('.drawer-close-btn');
    if (btnDrawerClose) btnDrawerClose.addEventListener('click', () => toggleDrawer(false));

    const drawerOverlay = document.getElementById('drawer-overlay');
    if (drawerOverlay) drawerOverlay.addEventListener('click', () => toggleDrawer(false));

    document.querySelectorAll('.tab-btn[data-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
            btn.classList.add('active');
            document.getElementById(`tab-${btn.dataset.tab}`)?.classList.add('active');
        });
    });

    document.querySelectorAll('.tab-btn[onclick*="outline"]').forEach(btn => {
        btn.addEventListener('click', (e) => { e.preventDefault(); switchTab('outline', btn); });
    });
    document.querySelectorAll('.tab-btn[onclick*="study"]').forEach(btn => {
        btn.addEventListener('click', (e) => { e.preventDefault(); switchTab('study', btn); });
    });
    document.querySelectorAll('.tab-btn[onclick*="settings"]').forEach(btn => {
        btn.addEventListener('click', (e) => { e.preventDefault(); switchTab('settings', btn); });
    });

    const dictInput = document.getElementById('dict-input');
    if (dictInput) dictInput.addEventListener('input', debounce(lookupWord, 300));

    const btnDownloadDict = document.getElementById('btn-download-dict');
    const btnClearDict = document.getElementById('btn-clear-dict');
    if (btnDownloadDict) btnDownloadDict.addEventListener('click', downloadDict);
    if (btnClearDict) btnClearDict.addEventListener('click', clearDictCache);

    const ccBtn = document.getElementById('cc-btn');
    if (ccBtn) ccBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleCC();
    });

    const quickExportBtn = document.getElementById('quick-export-btn');
    if (quickExportBtn) quickExportBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (subtitlesData.length === 0) return;
        showQuickExportMenu();
    });

    const exportCsvBtn = document.getElementById('export-csv-btn');
    if (exportCsvBtn) exportCsvBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (subtitlesData.length === 0) return;
        showCSVExportMenu();
    });

    const exportSubsGroupBtn = document.getElementById('export-subs-group-btn');
    if (exportSubsGroupBtn) exportSubsGroupBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (subtitlesData.length === 0) return;
        showSubtitleExportMenu();
    });

    const openOptionsBtn = document.getElementById('open-options-btn');
    if (openOptionsBtn) openOptionsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        chrome.runtime.openOptionsPage();
    });

    const openOptionsHeaderBtn = document.getElementById('open-options-header-btn');
    if (openOptionsHeaderBtn) openOptionsHeaderBtn.addEventListener('click', () => {
        chrome.runtime.openOptionsPage();
    });

    const refreshBtn = document.getElementById('refresh-btn');
    if (refreshBtn) refreshBtn.addEventListener('click', async () => {
        // Clear current subtitle content and reset tab binding
        subtitlesData = [];
        chaptersData = [];
        state.ytTabId = null;
        mediaEngine.setTabId(null);
        const subtitlesContainerEl = document.getElementById('subtitles-container');
        if (subtitlesContainerEl) {
            subtitlesContainerEl.innerHTML = '<div class="keyboard-indicator" id="keyboard-indicator">键盘控制模式</div>';
            subtitlesContainerEl.style.display = 'none';
        }
        const playerFooter = document.getElementById('player-footer');
        if (playerFooter) playerFooter.style.display = 'none';
        const welcomeScreen = document.getElementById('welcome-screen');
        if (welcomeScreen) welcomeScreen.style.display = '';
        const mediaTitle = document.getElementById('media-title');
        if (mediaTitle) mediaTitle.textContent = 'LRC Toolkit';

        // Re-fetch subtitles from YouTube
        await loadYouTubeSubtitles();
    });

    loadAndApplyOptionsSettings();

    renderRecentWatchList();

    const fullscreenBtn = document.getElementById('fullscreen-btn');
    if (fullscreenBtn) fullscreenBtn.addEventListener('click', toggleFullscreen);

    updateDictUI();
});

// ============================================================
// Options Settings Sync
// ============================================================
const OPTIONS_STORAGE_KEY = 'lrc_toolkit_settings';

function syncToggleToStorage(key, value) {
    chrome.storage.local.get(OPTIONS_STORAGE_KEY, (result) => {
        const settings = result[OPTIONS_STORAGE_KEY] || {};
        settings[key] = value;
        chrome.storage.local.set({ [OPTIONS_STORAGE_KEY]: settings });
    });
}

function loadAndApplyOptionsSettings() {
    chrome.storage.local.get(OPTIONS_STORAGE_KEY, (result) => {
        const settings = result[OPTIONS_STORAGE_KEY];
        if (!settings) return;

        if (settings.darkMode !== undefined) {
            document.body.classList.toggle('dark-mode', settings.darkMode);
            const sunIcon = document.getElementById('theme-icon-sun');
            const moonIcon = document.getElementById('theme-icon-moon');
            if (sunIcon) sunIcon.style.display = settings.darkMode ? 'block' : 'none';
            if (moonIcon) moonIcon.style.display = settings.darkMode ? 'none' : 'block';
        }

        if (settings.fontScale !== undefined) {
            document.documentElement.style.setProperty('--card-scale', settings.fontScale);
            const slider = document.getElementById('font-size-slider-display');
            const val = document.getElementById('font-size-value-display');
            if (slider) slider.value = settings.fontScale;
            if (val) val.textContent = settings.fontScale.toFixed(2);
        }

        if (settings.cardWidth !== undefined) {
            document.documentElement.style.setProperty('--card-max-width', settings.cardWidth + 'px');
            const slider = document.getElementById('width-slider-display');
            const val = document.getElementById('width-value-display');
            if (slider) slider.value = settings.cardWidth;
            if (val) val.textContent = settings.cardWidth + 'px';
        }

        if (settings.showRuby !== undefined) {
            document.body.classList.toggle('hide-ruby', !settings.showRuby);
            const cb = document.getElementById('show-ruby-checkbox');
            if (cb) cb.checked = settings.showRuby;
        }
        if (settings.showSpeaker !== undefined) {
            document.body.classList.toggle('hide-speaker', !settings.showSpeaker);
            const cb = document.getElementById('show-speaker-checkbox');
            if (cb) cb.checked = settings.showSpeaker;
        }
        if (settings.showTranslation !== undefined) {
            document.body.classList.toggle('hide-translation', !settings.showTranslation);
            const cb = document.getElementById('show-translation-checkbox');
            if (cb) cb.checked = settings.showTranslation;
        }
        if (settings.showNotes !== undefined) {
            document.body.classList.toggle('hide-notes', !settings.showNotes);
            const cb = document.getElementById('show-notes-checkbox');
            if (cb) cb.checked = settings.showNotes;
        }
        if (settings.showPosColor !== undefined) {
            document.body.classList.toggle('hide-pos-color', !settings.showPosColor);
            const cb = document.getElementById('show-pos-color-checkbox');
            if (cb) cb.checked = settings.showPosColor;
        }
        if (settings.showUnderline !== undefined) {
            document.body.classList.toggle('hide-underline', !settings.showUnderline);
            const cb = document.getElementById('show-underline-checkbox');
            if (cb) cb.checked = settings.showUnderline;
        }
        if (settings.showHighlight !== undefined) {
            document.body.classList.toggle('hide-highlight', !settings.showHighlight);
            const cb = document.getElementById('show-highlight-checkbox');
            if (cb) cb.checked = settings.showHighlight;
        }

        if (settings.maskShowReading !== undefined) {
            document.body.classList.toggle('mask-show-reading', settings.maskShowReading);
        }
        if (settings.speakerMaskMute !== undefined) {
            const cb = document.getElementById('speaker-mask-mute-checkbox');
            if (cb) cb.checked = settings.speakerMaskMute;
            isMuteOnSpeakerMask = settings.speakerMaskMute;
        }
        if (settings.speakerMaskMode !== undefined) {
            const cb = document.getElementById('speaker-mask-mode-checkbox');
            if (cb) cb.checked = settings.speakerMaskMode;
            isSpeakerMaskMode = settings.speakerMaskMode;
        }
    });

    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes[OPTIONS_STORAGE_KEY]) return;
        const newSettings = changes[OPTIONS_STORAGE_KEY].newValue;
        if (!newSettings) return;

        if (newSettings.darkMode !== undefined) {
            document.body.classList.toggle('dark-mode', newSettings.darkMode);
            const sunIcon = document.getElementById('theme-icon-sun');
            const moonIcon = document.getElementById('theme-icon-moon');
            if (sunIcon) sunIcon.style.display = newSettings.darkMode ? 'block' : 'none';
            if (moonIcon) moonIcon.style.display = newSettings.darkMode ? 'none' : 'block';
        }
        if (newSettings.maskShowReading !== undefined) {
            document.body.classList.toggle('mask-show-reading', newSettings.maskShowReading);
        }
        if (newSettings.speakerMaskMute !== undefined) {
            isMuteOnSpeakerMask = newSettings.speakerMaskMute;
        }
        if (newSettings.speakerMaskMode !== undefined) {
            isSpeakerMaskMode = newSettings.speakerMaskMode;
        }
    });
}

// ============================================================
// Web Companion Subtitle Loading (YouTube / Bilibili)
// ============================================================
async function fetchBilibiliSubtitleTracksFromApi(tabId, trackData) {
	    if (!trackData || (!trackData.bvid && !trackData.aid)) return trackData;

	    const normalizeUrl = (url) => { if (!url) return ''; if (url.startsWith('//')) return 'https:' + url; if (url.startsWith('/')) return 'https://api.bilibili.com' + url; return url; };

	    // 如果cid为0，先通过view API获取
	    if (!trackData.cid) {
	        let viewResult = await executeInMainWorld(tabId, (info) => {
	            const params = new URLSearchParams();
	            if (info.bvid) params.set('bvid', info.bvid);
	            else if (info.aid) params.set('aid', String(info.aid));
	            return fetch('https://api.bilibili.com/x/web-interface/view?' + params.toString(), { credentials: 'include' })
	                .then(resp => resp.json())
	                .then(json => ({ cid: json?.data?.cid || 0, aid: json?.data?.aid || '', subtitleList: json?.data?.subtitle?.list || [] }))
	                .catch(err => ({ error: err.message }));
	        }, [{ bvid: trackData.bvid, aid: trackData.aid }]);

	        // Fallback: background SW proxy
	        if ((!viewResult || viewResult.error) && trackData.bvid) {
	            console.log('[LRC Toolkit] View API via MAIN world failed, trying BG proxy');
	            try {
	                const bgResp = await chrome.runtime.sendMessage({
	                    type: 'BILIBILI_FETCH',
	                    url: 'https://api.bilibili.com/x/web-interface/view?bvid=' + trackData.bvid,
	                    credentials: 'include'
	                });
	                if (bgResp && bgResp.ok && bgResp.text) {
	                    const json = JSON.parse(bgResp.text);
	                    viewResult = { cid: json?.data?.cid || 0, aid: json?.data?.aid || '', subtitleList: json?.data?.subtitle?.list || [] };
	                }
	            } catch (e) {
	                console.error('[LRC Toolkit] BG view API failed:', e);
	            }
	        }

	        if (viewResult && !viewResult.error && viewResult.cid) {
	            trackData = { ...trackData, cid: viewResult.cid };
	            if (viewResult.aid) trackData.aid = String(viewResult.aid);
	        }
	        if (viewResult && Array.isArray(viewResult.subtitleList) && viewResult.subtitleList.length > 0) {
	            const tracks = viewResult.subtitleList.map(item => ({
	                languageCode: item.lan || item.languageCode || 'auto',
	                name: item.lan_doc || item.name || item.lan || 'Bilibili subtitle',
	                url: normalizeUrl(item.subtitle_url || item.subtitle_url_v2 || item.url),
	                kind: item.type || '',
	                id: item.id || item.id_str || '',
	            })).filter(item => item.url);
	            if (tracks.length > 0) return { ...trackData, tracks, needsApiFetch: false };
	        }
	    }

	    if (!trackData.cid) return trackData;

	    let result = await executeInMainWorld(tabId, (info) => {
        const params = new URLSearchParams();
        if (info.bvid) params.set('bvid', info.bvid);
        if (info.aid) params.set('aid', info.aid);
        params.set('cid', String(info.cid));
        const normalizeUrlInner = (url) => {
            if (!url) return '';
            if (url.startsWith('//')) return location.protocol + url;
            if (url.startsWith('/')) return location.origin + url;
            return url;
        };
        return fetch('https://api.bilibili.com/x/player/wbi/v2?' + params.toString(), { credentials: 'include' })
            .then(resp => { if (!resp.ok) throw new Error('HTTP ' + resp.status); return resp.json(); })
            .then(json => {
	                console.log('[LRC Toolkit] Bilibili player/v2 code:', json?.code, 'subtitle count:', (json?.data?.subtitle?.subtitles || json?.data?.subtitle?.list || []).length);
	                const list = json?.data?.subtitle?.subtitles || json?.data?.subtitle?.list || [];
	                return list.map(item => ({
                    languageCode: item.lan || item.languageCode || 'auto',
                    name: item.lan_doc || item.name || item.lan || 'Bilibili subtitle',
                    url: normalizeUrlInner(item.subtitle_url || item.subtitle_url_v2 || item.url),
                    kind: item.type || '',
                    id: item.id || item.id_str || '',
                })).filter(item => item.url);
            })
            .catch(err => ({ error: err.message }));
    }, [{ bvid: trackData.bvid, aid: trackData.aid, cid: trackData.cid }]);

    // Fallback: background SW proxy for player/wbi/v2
    if ((!result || result.error) && trackData.cid) {
        console.log('[LRC Toolkit] player/wbi/v2 via MAIN world failed, trying BG proxy');
        try {
            const wbiParams = new URLSearchParams();
            if (trackData.aid) wbiParams.set('aid', String(trackData.aid));
            if (trackData.bvid) wbiParams.set('bvid', trackData.bvid);
            wbiParams.set('cid', String(trackData.cid));
            const bgResp = await chrome.runtime.sendMessage({
                type: 'BILIBILI_FETCH',
                url: 'https://api.bilibili.com/x/player/wbi/v2?' + wbiParams.toString(),
                credentials: 'include'
            });
            if (bgResp && bgResp.ok && bgResp.text) {
                const json = JSON.parse(bgResp.text);
                console.log('[LRC Toolkit] BG Bilibili player/wbi/v2 code:', json?.code, 'subtitle count:', (json?.data?.subtitle?.subtitles || json?.data?.subtitle?.list || []).length);
                const list = json?.data?.subtitle?.subtitles || json?.data?.subtitle?.list || [];
                result = list.map(item => ({
                    languageCode: item.lan || item.languageCode || 'auto',
                    name: item.lan_doc || item.name || item.lan || 'Bilibili subtitle',
                    url: normalizeUrl(item.subtitle_url || item.subtitle_url_v2 || item.url),
                    kind: item.type || '',
                    id: item.id || item.id_str || '',
                })).filter(item => item.url);
            }
        } catch (e) {
            console.error('[LRC Toolkit] BG player/wbi/v2 failed:', e);
        }
    }

    if (Array.isArray(result) && result.length > 0) {
        return { ...trackData, tracks: result, needsApiFetch: false };
    }
    return trackData;
}

// ============================================================
// Sidepanel: OpenList Subtitle Browser
// ============================================================
let _sidepanelOpenListClient = null;
let _sidepanelOpenListPath = '/';
let _sidepanelOpenListSelectedFile = null;

async function getSidepanelOpenListSettings() {
    return new Promise(resolve => {
        chrome.storage.local.get('lrc_toolkit_settings', res => {
            const s = res.lrc_toolkit_settings || {};
            const lv = s.localView || {};
            resolve({
                baseUrl: lv.openlistUrl || 'http://127.0.0.1:5244',
                username: lv.openlistUsername || '',
                password: lv.openlistPassword || '',
                token: lv.openlistToken || '',
            });
        });
    });
}

function isOpenListSubtitleFile(name) {
    const ext = name.split('.').pop().toLowerCase();
    return ['srt', 'vtt', 'ass', 'lrc', 'json3', 'json'].includes(ext);
}

async function openSidepanelOpenListBrowser() {
    const existing = document.getElementById('sidepanel-openlist-modal');
    if (existing) existing.remove();

    _sidepanelOpenListSelectedFile = null;
    _sidepanelOpenListPath = '/';

    const overlay = document.createElement('div');
    overlay.id = 'sidepanel-openlist-modal';
    overlay.className = 'openlist-modal-overlay';
    overlay.innerHTML = `
        <div class="openlist-modal">
            <div class="openlist-modal-header">
                <span class="openlist-modal-title">选择字幕文件</span>
                <button class="openlist-modal-close" id="sidepanel-openlist-close-btn">&times;</button>
            </div>
            <div class="openlist-nav" id="sidepanel-openlist-nav"></div>
            <div class="openlist-file-list" id="sidepanel-openlist-file-list">
                <div class="openlist-loading">加载中...</div>
            </div>
            <div class="openlist-modal-footer">
                <div class="openlist-selection-info" id="sidepanel-openlist-selection-info">点击选择字幕文件</div>
                <button class="openlist-load-btn" id="sidepanel-openlist-load-btn" disabled>选择</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    document.getElementById('sidepanel-openlist-close-btn').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    document.getElementById('sidepanel-openlist-load-btn').addEventListener('click', () => loadSidepanelOpenListFile());

    // 初始化OpenList客户端
    const settings = await getSidepanelOpenListSettings();
    _sidepanelOpenListClient = new OpenListClient(settings.baseUrl, settings.token);
    if (!settings.token && settings.username) {
        try {
            const result = await _sidepanelOpenListClient.login(settings.username, settings.password);
            const token = result?.data?.token || result?.token || '';
            if (token) {
                _sidepanelOpenListClient = new OpenListClient(settings.baseUrl, token);
            }
        } catch (e) {
            console.warn('[LRC Toolkit] OpenList login failed:', e);
        }
    }

    navigateSidepanelOpenList('/');
}

async function navigateSidepanelOpenList(path) {
    _sidepanelOpenListPath = path;
    const listEl = document.getElementById('sidepanel-openlist-file-list');
    const navEl = document.getElementById('sidepanel-openlist-nav');
    if (!listEl) return;

    listEl.innerHTML = '<div class="openlist-loading">加载中...</div>';

    const parts = path.split('/').filter(Boolean);
    let navHtml = `<span class="openlist-nav-path" data-path="/">/</span>`;
    let accumulated = '';
    for (const part of parts) {
        accumulated += '/' + part;
        navHtml += `<span class="openlist-nav-separator">/</span><span class="openlist-nav-path" data-path="${accumulated}">${part}</span>`;
    }
    navEl.innerHTML = navHtml;
    navEl.querySelectorAll('.openlist-nav-path').forEach(el => {
        el.addEventListener('click', () => navigateSidepanelOpenList(el.dataset.path));
    });

    try {
        if (!_sidepanelOpenListClient) return;
        const result = await _sidepanelOpenListClient.listFiles(path);

        let items = [];
        if (result?.data?.content && Array.isArray(result.data.content)) items = result.data.content;
        else if (result?.content && Array.isArray(result.content)) items = result.content;
        else if (Array.isArray(result?.data)) items = result.data;

        if (items.length === 0) {
            listEl.innerHTML = '<div style="text-align:center;color:#6b7280;padding:40px 0;">此目录为空</div>';
            return;
        }

        items.sort((a, b) => {
            if (a.is_dir && !b.is_dir) return -1;
            if (!a.is_dir && b.is_dir) return 1;
            return (a.name || '').localeCompare(b.name || '');
        });

        listEl.innerHTML = '';
        for (const item of items) {
            if (!item.path) item.path = _sidepanelOpenListPath.replace(/\/$/, '') + '/' + item.name;

            const el = document.createElement('div');
            el.className = 'openlist-file-item';
            const icon = item.is_dir ? '\u{1F4C1}' : (isOpenListSubtitleFile(item.name) ? '\u{1F4C4}' : '\u{1F4CE}');
            const sizeStr = item.size ? formatFileSizeSidepanel(item.size) : '';
            el.innerHTML = `<span class="openlist-file-icon">${icon}</span><span class="openlist-file-name">${item.name}</span>${sizeStr ? `<span class="openlist-file-size">${sizeStr}</span>` : ''}`;

            if (item.is_dir) {
                el.addEventListener('click', () => navigateSidepanelOpenList(item.path));
            } else {
                el.addEventListener('click', () => {
                    listEl.querySelectorAll('.openlist-file-item').forEach(e => e.classList.remove('selected'));
                    el.classList.add('selected');
                    _sidepanelOpenListSelectedFile = item;
                    const info = document.getElementById('sidepanel-openlist-selection-info');
                    const loadBtn = document.getElementById('sidepanel-openlist-load-btn');
                    if (info) info.textContent = '已选择: ' + item.name;
                    if (loadBtn) loadBtn.disabled = false;
                });
            }
            listEl.appendChild(el);
        }
    } catch (e) {
        listEl.innerHTML = `<div class="openlist-error">加载失败: ${e.message}<br><small>请确认 OpenList 正在运行且设置中已连接</small></div>`;
    }
}

function formatFileSizeSidepanel(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
}

async function loadSidepanelOpenListFile() {
    if (!_sidepanelOpenListSelectedFile || !_sidepanelOpenListClient) return;

    const loadBtn = document.getElementById('sidepanel-openlist-load-btn');
    if (loadBtn) { loadBtn.disabled = true; loadBtn.textContent = '加载中...'; }

    try {
        const file = _sidepanelOpenListSelectedFile;
        const detail = await _sidepanelOpenListClient.getFileDetail(file.path || (_sidepanelOpenListPath + '/' + file.name));
        const rawUrl = detail?.data?.raw_url || detail?.raw_url || '';
        if (!rawUrl) throw new Error('无法获取文件URL');

        const fetchUrl = rawUrl.startsWith('//') ? 'https:' + rawUrl : rawUrl;
        const resp = await fetch(fetchUrl);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const text = await resp.text();

        // 关闭弹窗
        const modal = document.getElementById('sidepanel-openlist-modal');
        if (modal) modal.remove();

        // 尝试解析为LRC格式
        await loadSubtitleFromLrcText(text, file.name);

    } catch (e) {
        console.error('[LRC Toolkit] OpenList subtitle load error:', e);
        alert('加载失败: ' + e.message);
        if (loadBtn) { loadBtn.disabled = false; loadBtn.textContent = '选择'; }
    }
}

// ============================================================
// Sidepanel: Music Platform Search (Lyric-Only)
// ============================================================
let _sidepanelMusicSource = 'netease';

async function performSidepanelMusicSearch(keyword) {
    const resultsContainer = document.getElementById('music-search-results-sidepanel');
    if (!resultsContainer) return;

    // 获取当前选中的平台
    const activeTab = document.querySelector('#overlay-music-search-sidepanel .music-source-tab.active');
    _sidepanelMusicSource = activeTab?.dataset.source || 'netease';

    resultsContainer.innerHTML = '<div class="music-search-loading">搜索中...</div>';

    try {
        let songs = [];
        if (_sidepanelMusicSource === 'netease') {
            songs = await NetEaseAPI.searchSongs(keyword, 1, 20);
        } else if (_sidepanelMusicSource === 'qq') {
            songs = await QQMusicAPI.searchSongs(keyword, 0, 1);
        } else if (_sidepanelMusicSource === 'kugou') {
            songs = await KugouAPI.searchSongs(keyword, 1, 20);
        }

        if (songs.length === 0) {
            resultsContainer.innerHTML = '<div class="music-search-empty">未找到相关歌曲</div>';
            return;
        }

        // 渲染搜索结果（只有"仅歌词"按钮）
        const html = songs.map(song => {
            const thumbUrl = song.albumPic || '';
            const fallback = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
            return `
            <div class="music-search-item" data-song-id="${song.id}" data-song-mid="${song.mid || ''}">
                <img class="music-search-item-thumb" src="${thumbUrl || fallback}" alt="" onerror="this.src='${fallback}'">
                <div class="music-search-item-info">
                    <div class="music-search-item-title">${escapeHtmlSidepanel(song.name)}</div>
                    <div class="music-search-item-artist">${escapeHtmlSidepanel(song.artists)}</div>
                    <div class="music-search-item-album">${escapeHtmlSidepanel(song.album)}</div>
                </div>
                <button class="music-search-item-btn" data-action="load-lyric-only">仅歌词</button>
            </div>
        `}).join('');

        resultsContainer.innerHTML = html;

        // 点击"仅歌词"按钮
        resultsContainer.querySelectorAll('[data-action="load-lyric-only"]').forEach((btn, index) => {
            btn.addEventListener('click', () => loadMusicLyricOnlyInSidepanel(songs[index], btn));
        });
    } catch (error) {
        console.error('Sidepanel music search error:', error);
        resultsContainer.innerHTML = `<div class="music-search-error">搜索失败: ${error.message}</div>`;
    }
}

function escapeHtmlSidepanel(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function loadMusicLyricOnlyInSidepanel(song, btn) {
    if (btn) { btn.textContent = '加载中...'; btn.disabled = true; }

    try {
        let lrcText = '';
        let verbatimLines = null;
        let translationText = '';

        if (song.source === 'netease') {
            const lyricResult = await NetEaseAPI.getLyric(song.id);
            const yrcLines = NetEaseAPI.parseYRC(lyricResult.yrc);
            if (yrcLines.length > 0) {
                verbatimLines = yrcLines;
            } else {
                lrcText = lyricResult.lyric;
            }
            translationText = lyricResult.translation || '';
        } else if (song.source === 'qq') {
            const lyricResult = await QQMusicAPI.getLyric(song.id, song.mid);
            const qrcLines = QQMusicAPI.parseQRC(lyricResult.qrc || lyricResult.lyric);
            if (qrcLines.length > 0) {
                verbatimLines = qrcLines;
            } else {
                lrcText = lyricResult.lyric || '';
            }
            translationText = lyricResult.translation || '';
        } else if (song.source === 'kugou') {
            const lyricResult = await KugouAPI.getLyric(song.hash || song.id, song.duration);
            const krcLines = KugouAPI.parseKRC ? KugouAPI.parseKRC(lyricResult.krc || lyricResult.raw) : [];
            if (krcLines.length > 0) {
                verbatimLines = krcLines;
            } else {
                lrcText = lyricResult.lyric || '';
            }
            translationText = lyricResult.translation || '';
        }

        if (!lrcText && !verbatimLines) {
            if (btn) { btn.textContent = '无歌词'; btn.disabled = true; }
            return;
        }

        // 关闭搜索弹窗
        const overlay = document.getElementById('overlay-music-search-sidepanel');
        if (overlay) overlay.style.display = 'none';

        if (verbatimLines && verbatimLines.length > 0) {
            // Verbatim (逐字) path: same as player.js applyVerbatimLines
            await _applyVerbatimLinesInSidepanel(verbatimLines, translationText);
        } else {
            // Plain LRC path: parse + segment
            await loadSubtitleFromLrcText(lrcText, song.name + ' - ' + song.artists, translationText);
        }

        const mediaTitle = document.getElementById('media-title');
        if (mediaTitle) mediaTitle.textContent = song.name + ' - ' + song.artists;

    } catch (error) {
        console.error('Load lyric only error:', error);
        if (btn) { btn.textContent = '失败'; btn.disabled = true; }
    }
}

async function _applyVerbatimLinesInSidepanel(verbatimLines, translation) {
    // Same logic as player.js applyVerbatimLines
    const allText = verbatimLines.map(l => l.text).join(' ');
    const detectedLang = _detectLangSimple(allText);

    const segmentedLines = [];
    for (const line of verbatimLines) {
        const tStartMs = line.startTime;
        const tEndMs = line.endTime || (tStartMs + line.duration);
        const durationMs = Math.max(tEndMs - tStartMs, 100);
        const text = line.text || '';

        let words;
        if (detectedLang === 'ja') {
            // Japanese: kuromoji tokenization, map to verbatim timestamps
            try {
                const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE_HYBRID', text });
                if (resp?.tokens && resp.tokens.length > 0) {
                    const charMap = _buildCharToVerbatimMap(line.words, tStartMs);
                    let charIdx = 0;
                    words = resp.tokens.map(t => {
                        const surface = t.surface || t;
                        const surfaceChars = [...surface];
                        const startIdx = charIdx;
                        const endIdx = charIdx + surfaceChars.length;
                        const wordStartMs = charMap[Math.min(startIdx, charMap.length - 1)]?.startMs || tStartMs;
                        const wordEndMs = charMap[Math.min(endIdx - 1, charMap.length - 1)]?.endMs || (wordStartMs + 500);
                        charIdx = endIdx;
                        const pos = t.pos || (t.partOfSpeech && t.partOfSpeech[0]) || '';
                        const reading = t.reading || '';
                        let readingForm = '';
                        const skipPosSet = new Set(['助詞', '補助記号', '記号', '空白', '接尾辞']);
                        if (reading && /[\u4E00-\u9FFF]/.test(surface) && !skipPosSet.has(pos)) {
                            readingForm = _kataToHira(reading);
                            if (readingForm === surface) readingForm = '';
                        }
                        return {
                            surface, readingForm, partOfSpeech: t.pos ? [t.pos] : (t.partOfSpeech || []),
                            tStartMs: wordStartMs, dDurationMs: wordEndMs - wordStartMs,
                            dictionaryForm: t.dictionaryForm || t.basic_form || surface,
                            isVocab: false, vocabMeaning: '', vocabLevel: '', vocabReading: '',
                        };
                    });
                }
            } catch (e) {
                console.warn('[Sidepanel] Kuromoji failed, using verbatim words:', e);
            }
            if (!words) {
                words = (line.words || []).map(w => ({
                    surface: w.text || w.surface, readingForm: '', partOfSpeech: [],
                    tStartMs: w.startTime, dDurationMs: w.duration,
                    dictionaryForm: w.text || w.surface, isVocab: false, vocabMeaning: '', vocabLevel: '', vocabReading: '',
                }));
            }
        } else if (detectedLang === 'en') {
            // English: map space-split words to verbatim timestamps
            const surfaces = text.split(/\s+/).filter(w => w);
            const charMap = _buildCharToVerbatimMap(line.words, tStartMs);
            let charIdx = 0;
            words = surfaces.map(w => {
                const chars = [...w];
                const startIdx = charIdx;
                const endIdx = charIdx + chars.length;
                const wordStartMs = charMap[Math.min(startIdx, charMap.length - 1)]?.startMs || tStartMs;
                const wordEndMs = charMap[Math.min(endIdx - 1, charMap.length - 1)]?.endMs || (wordStartMs + 500);
                charIdx = endIdx + 1;
                return {
                    surface: w, readingForm: '', partOfSpeech: ['EN'],
                    tStartMs: wordStartMs, dDurationMs: wordEndMs - wordStartMs,
                    dictionaryForm: w.toLowerCase().replace(/[.,!?;:'"()\[\]{}]+$/, ''),
                    isVocab: false, vocabMeaning: '', vocabLevel: '', vocabReading: '',
                };
            });
        } else {
            // Chinese/other: use verbatim words directly
            words = (line.words || []).map(w => ({
                surface: w.text || w.surface, readingForm: '', partOfSpeech: [],
                tStartMs: w.startTime, dDurationMs: w.duration,
                dictionaryForm: w.text || w.surface, isVocab: false, vocabMeaning: '', vocabLevel: '', vocabReading: '',
            }));
        }

        segmentedLines.push({ tStartMs, durationMs, text, words });
    }

    if (detectedLang === 'ja') {
        await annotateVocab(segmentedLines);
    }

    subtitlesData = convertLinesToSubtitlesData(segmentedLines);

    if (translation) {
        _applyTranslationContent(subtitlesData, translation);
    }

    _renderSubtitleCards();
    _initAfterDataLoaded();
    showPlayer();

    if (mediaEngine._tabId && ccActive) {
        activateCC();
    }
}

function _buildCharToVerbatimMap(verbatimWords, lineStartMs) {
    const charMap = [];
    for (const w of (verbatimWords || [])) {
        const surface = w.text || w.surface || '';
        const chars = [...surface];
        const startMs = w.startTime != null ? w.startTime : lineStartMs;
        const endMs = w.endTime != null ? w.endTime : (startMs + (w.duration || 500));
        const perCharMs = chars.length > 0 ? (endMs - startMs) / chars.length : 0;
        for (let i = 0; i < chars.length; i++) {
            charMap.push({ char: chars[i], startMs: Math.round(startMs + perCharMs * i), endMs: Math.round(startMs + perCharMs * (i + 1)) });
        }
    }
    return charMap;
}

function _kataToHira(str) {
    return str.replace(/[\u30A1-\u30F6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

function _applyTranslationContent(lines, translationText) {
    if (!translationText) return;
    const transLines = translationText.split('\n');
    const timeRegex = /\[(\d{2}):(\d{2})\.(\d{2,3})\]/;
    const transEntries = [];
    for (const line of transLines) {
        const m = line.match(timeRegex);
        if (!m) continue;
        const ms = parseInt(m[1]) * 60000 + parseInt(m[2]) * 1000 + parseInt(m[3].padEnd(3, '0'));
        const text = line.replace(/\[\d{2}:\d{2}\.\d{2,3}\]/g, '').trim();
        if (text) transEntries.push({ timestamp: ms, text });
    }
    if (transEntries.length === 0) return;
    for (let i = 0; i < lines.length; i++) {
        const subTime = lines[i].timestamp;
        let closestIdx = 0;
        let closestDiff = Infinity;
        for (let j = 0; j < transEntries.length; j++) {
            const diff = Math.abs(transEntries[j].timestamp - subTime);
            if (diff < closestDiff) { closestDiff = diff; closestIdx = j; }
        }
        if (closestDiff < 3000) lines[i].translation = transEntries[closestIdx].text;
    }
}

async function loadSubtitleFromLrcText(text, title, translationText) {
    // 根据内容检测格式并解析
    let cues = [];
    const trimmed = text.trim();

    // 尝试JSON3格式（YouTube json3）
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
            const json = JSON.parse(trimmed);
            if (json.events || json.ws_res) {
                await processSubtitles(json, 'auto');
                const mediaTitle = document.getElementById('media-title');
                if (mediaTitle && title) mediaTitle.textContent = title;
                return;
            }
        } catch (e) { /* not JSON3 */ }
    }

    // 尝试SRT格式
    if (/\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(trimmed)) {
        const srtBlocks = trimmed.split(/\n\s*\n/);
        for (const block of srtBlocks) {
            const lines = block.split('\n').filter(l => l.trim());
            const timeLine = lines.find(l => /-->/.test(l));
            if (!timeLine) continue;
            const match = timeLine.match(/(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/);
            if (!match) continue;
            const startMs = parseInt(match[1])*3600000 + parseInt(match[2])*60000 + parseInt(match[3])*1000 + parseInt(match[4]);
            const endMs = parseInt(match[5])*3600000 + parseInt(match[6])*60000 + parseInt(match[7])*1000 + parseInt(match[8]);
            const textLines = lines.slice(lines.indexOf(timeLine) + 1);
            const text = textLines.join(' ').replace(/<[^>]+>/g, '').trim();
            if (text) cues.push({ startMs, endMs, text });
        }
    }
    // 尝试VTT格式
    else if (trimmed.startsWith('WEBVTT')) {
        const vttText = trimmed.replace(/^WEBVTT[^\n]*\n/, '');
        const vttBlocks = vttText.split(/\n\s*\n/);
        for (const block of vttBlocks) {
            const lines = block.split('\n').filter(l => l.trim());
            const timeLine = lines.find(l => /-->/.test(l));
            if (!timeLine) continue;
            const match = timeLine.match(/(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/);
            if (!match) continue;
            const startMs = parseInt(match[1])*3600000 + parseInt(match[2])*60000 + parseInt(match[3])*1000 + parseInt(match[4]);
            const endMs = parseInt(match[5])*3600000 + parseInt(match[6])*60000 + parseInt(match[7])*1000 + parseInt(match[8]);
            const textLines = lines.slice(lines.indexOf(timeLine) + 1);
            const text = textLines.join(' ').replace(/<[^>]+>/g, '').trim();
            if (text) cues.push({ startMs, endMs, text });
        }
    }
    // 尝试ASS格式
    else if (/\[Script Info\]/.test(trimmed) || /^Dialogue:/m.test(trimmed)) {
        const assLines = parseAss(text);
        if (assLines.length > 0) {
            for (const al of assLines) {
                cues.push({ startMs: al.timestamp, endMs: al.timestamp + al.durationMs, text: al.text });
            }
        }
    }
    // 尝试LRC格式
    else {
        const lines = text.split('\n');
        const timeRegex = /\[(\d{2}):(\d{2})\.(\d{2,3})\]/g;
        for (const line of lines) {
            const matches = [...line.matchAll(timeRegex)];
            if (matches.length === 0) continue;
            const lrcText = line.replace(/\[\d{2}:\d{2}\.\d{2,3}\]/g, '').trim();
            if (!lrcText) continue;
            for (const m of matches) {
                const startMs = parseInt(m[1]) * 60000 + parseInt(m[2]) * 1000 + parseInt(m[3].padEnd(3, '0'));
                cues.push({ startMs, endMs: startMs + 3000, text: lrcText });
            }
        }
        cues.sort((a, b) => a.startMs - b.startMs);
    }

    if (cues.length === 0) return;

    // Filter empty cues
    const validCues = cues.filter(cue => cue.text && cue.text.trim());
    if (validCues.length === 0) return;

    // Detect language from content
    let hasHiraganaKatakana = false;
    let hasCJK = false;
    for (const cue of validCues) {
        if (/[\u3040-\u309F\u30A0-\u30FF]/.test(cue.text)) hasHiraganaKatakana = true;
        if (/[\u4E00-\u9FFF]/.test(cue.text)) hasCJK = true;
    }
    let lang = 'en';
    if (hasHiraganaKatakana) lang = 'ja';
    else if (hasCJK) lang = 'zh';
    currentLanguage = lang;

    // Process each cue: word segmentation + timestamp assignment (same as processBilibiliSubtitles)
    const lines = [];
    for (const cue of validCues) {
        const startMs = cue.startMs;
        const endMs = cue.endMs || startMs + 3000;
        const durMs = Math.max(endMs - startMs, 100);
        const cueText = cue.text.trim();

        let wordSegments = [];
        if (lang === 'ja') {
            try {
                const kuromojiReady = await new Promise(resolve => {
                    chrome.runtime.sendMessage({ type: 'CHECK_STATUS' }, resp => {
                        resolve(resp?.ready);
                    });
                });
                if (kuromojiReady) {
                    const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE_HYBRID', text: cueText });
                    const tokens = resp?.tokens || [];
                    const skipPosSet = new Set(['助詞', '補助記号', '記号', '空白', '接尾辞']);
                    wordSegments = tokens
                        .filter(t => {
                            const surface = t.surface || t;
                            return surface && surface.trim();
                        })
                        .map(t => {
                            const surface = t.surface || t;
                            const pos = t.pos || (t.partOfSpeech && t.partOfSpeech[0]) || '';
                            const reading = t.reading || '';
                            let readingForm = '';
                            if (reading && /[\u4E00-\u9FFF]/.test(surface) && !skipPosSet.has(pos)) {
                                readingForm = _kataToHira(reading);
                                if (readingForm === surface) readingForm = '';
                            }
                            return {
                                surface,
                                reading: readingForm,
                                pos: pos || 'Unknown',
                                is_vocab: false
                            };
                        });
                } else {
                    wordSegments = [...cueText].filter(c => c.trim()).map(c => ({
                        surface: c, reading: '', pos: 'Unknown', is_vocab: false
                    }));
                }
            } catch (e) {
                wordSegments = [...cueText].filter(c => c.trim()).map(c => ({
                    surface: c, reading: '', pos: 'Unknown', is_vocab: false
                }));
            }
        } else if (lang === 'zh') {
            try {
                const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
                wordSegments = Array.from(segmenter.segment(cueText))
                    .filter(s => s.segment && s.segment.trim())
                    .map(s => ({
                        surface: s.segment, reading: '', pos: 'Unknown', is_vocab: false
                    }));
            } catch (e) {
                wordSegments = [...cueText].filter(c => c.trim()).map(c => ({
                    surface: c, reading: '', pos: 'Unknown', is_vocab: false
                }));
            }
        } else {
            wordSegments = cueText.split(/\s+/).filter(w => w).map(w => ({
                surface: w, reading: '', pos: 'EN', is_vocab: false
            }));
        }

        const wordCount = wordSegments.length;
        const msPerWord = wordCount > 0 ? durMs / wordCount : durMs;
        for (let j = 0; j < wordSegments.length; j++) {
            wordSegments[j].timestamp = Math.round(startMs + j * msPerWord);
        }

        lines.push({
            text: cueText,
            tStartMs: startMs,
            durationMs: durMs,
            words: wordSegments,
            translation: '',
            notes: '',
            speaker: '-'
        });
    }

    if (lang === 'ja') {
        await annotateVocab(lines);
    }

    subtitlesData = convertLinesToSubtitlesData(lines);

    if (translationText) {
        _applyTranslationContent(subtitlesData, translationText);
    }

    // 更新标题
    const mediaTitle = document.getElementById('media-title');
    if (mediaTitle && title) mediaTitle.textContent = title;

    _renderSubtitleCards();
    _initAfterDataLoaded();
    showPlayer();

    if (mediaEngine._tabId && ccActive) {
        activateCC();
    }
}

// ============================================================
// Subtitle Track Selector
// ============================================================
const LANG_FLAGS = { ja: '🇯🇵', en: '🇬🇧', zh: '🇨🇵', ko: '🇰🇷', fr: '🇫🇷', de: '🇩🇪', es: '🇪🇸', ru: '🇷🇺', yue: '🇭🇰' };

function _normalizeLang(code) {
    const lower = (code || '').toLowerCase();
    if (lower.startsWith('ja')) return 'ja';
    if (lower.startsWith('zh') || lower.startsWith('yue')) return 'zh';
    if (lower.startsWith('en')) return 'en';
    if (lower.startsWith('ko')) return 'ko';
    if (lower.startsWith('fr')) return 'fr';
    if (lower.startsWith('de')) return 'de';
    if (lower.startsWith('es')) return 'es';
    if (lower.startsWith('ru')) return 'ru';
    return 'other';
}

function _isChineseLang(code, name) {
    const lower = (code || '').toLowerCase();
    if (lower.startsWith('zh') || lower.startsWith('yue') || lower.startsWith('ai-zh')) return true;
    // B站 lan_doc (stored in name) may contain Chinese characters even if lan code is unusual
    if (name && /中文|簡體|繁體|简体|繁体/.test(name)) return true;
    return false;
}

function _trackLabel(t) {
    const norm = _normalizeLang(t.languageCode);
    const flag = LANG_FLAGS[norm] || '📝';
    const isAI = t.kind === 1 || (t.name && t.name.includes('AI')) || (t.name && t.name.includes('自动'));
    const label = t.name || t.languageCode || 'Unknown';
    const suffix = isAI ? ' (AI)' : '';
    return `${flag} ${label}${suffix}`;
}

function showTrackSelector(tracks, site) {
    return new Promise((resolve) => {
        // Sort: foreign languages first, Chinese last; within same group, preserve original order
        const sorted = tracks.map((t, i) => ({ ...t, _origIndex: i }));
        sorted.sort((a, b) => {
            const aZh = _isChineseLang(a.languageCode, a.name);
            const bZh = _isChineseLang(b.languageCode, b.name);
            if (aZh !== bZh) return aZh ? 1 : -1;
            return a._origIndex - b._origIndex;
        });

        // Default main: first non-Chinese, or first track
        let defaultMain = 0;
        for (let i = 0; i < sorted.length; i++) {
            if (!_isChineseLang(sorted[i].languageCode, sorted[i].name)) { defaultMain = i; break; }
        }

        // Default translation: 'track:<idx>' for Chinese track, or 'none'
        let defaultTransValue = 'none';
        if (sorted.length > 1) {
            if (!_isChineseLang(sorted[defaultMain].languageCode, sorted[defaultMain].name)) {
                const zhIdx = sorted.findIndex(t => _isChineseLang(t.languageCode, t.name));
                if (zhIdx >= 0) defaultTransValue = 'track:' + zhIdx;
            } else {
                const foreignIdx = sorted.findIndex(t => !_isChineseLang(t.languageCode, t.name));
                if (foreignIdx >= 0) defaultTransValue = 'track:' + foreignIdx;
            }
        }

        // Build modal with dropdown selects
        const overlay = document.createElement('div');
        overlay.id = 'track-selector-overlay';
        overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:10000;display:flex;align-items:center;justify-content:center;';

        const isDark = document.body.classList.contains('dark-mode');
        const bg = isDark ? '#1e1e2e' : '#fff';
        const fg = isDark ? '#cdd6f4' : '#1e1e2e';
        const border = isDark ? '#45475a' : '#e5e7eb';
        const mutedFg = isDark ? '#a6adc8' : '#6b7280';
        const accentBorder = '#4f86f7';
        const selectBg = isDark ? '#313244' : '#f3f4f6';

        const modal = document.createElement('div');
        modal.style.cssText = `background:${bg};color:${fg};border-radius:12px;padding:20px;min-width:260px;max-width:360px;box-shadow:0 8px 32px rgba(0,0,0,0.3);`;

        // Main track select
        let html = `<div style="font-size:15px;font-weight:600;margin-bottom:14px;">选择字幕轨道</div>`;

        html += `<div style="font-size:12px;font-weight:500;color:${mutedFg};margin-bottom:4px;">原文轨道</div>`;
        html += `<select id="track-selector-main" style="width:100%;padding:8px 10px;border-radius:8px;border:1px solid ${border};background:${selectBg};color:${fg};font-size:13px;cursor:pointer;margin-bottom:12px;appearance:auto;">`;
        for (let i = 0; i < sorted.length; i++) {
            html += `<option value="${i}"${i === defaultMain ? ' selected' : ''}>${_trackLabel(sorted[i])}</option>`;
        }
        html += `</select>`;

        // Translation select: track options + special options (none, machine)
        html += `<div style="font-size:12px;font-weight:500;color:${mutedFg};margin-bottom:4px;">翻译轨道</div>`;
        html += `<select id="track-selector-trans" style="width:100%;padding:8px 10px;border-radius:8px;border:1px solid ${border};background:${selectBg};color:${fg};font-size:13px;cursor:pointer;margin-bottom:14px;appearance:auto;">`;
        html += `<option value="none"${defaultTransValue === 'none' ? ' selected' : ''}>无</option>`;
        html += `<option value="machine">机翻（Google / 微软）</option>`;
        html += `<optgroup label="字幕轨道">`;
        for (let i = 0; i < sorted.length; i++) {
            const v = 'track:' + i;
            html += `<option value="${v}"${defaultTransValue === v ? ' selected' : ''}>${_trackLabel(sorted[i])}</option>`;
        }
        html += `</optgroup>`;
        html += `</select>`;

        html += `<div style="display:flex;gap:8px;justify-content:flex-end;">`;
        html += `<button id="track-selector-cancel" style="padding:6px 16px;border-radius:6px;border:1px solid ${border};background:transparent;color:${fg};font-size:13px;cursor:pointer;">取消</button>`;
        html += `<button id="track-selector-ok" style="padding:6px 16px;border-radius:6px;border:none;background:${accentBorder};color:#fff;font-size:13px;cursor:pointer;font-weight:500;">加载</button>`;
        html += `</div>`;

        modal.innerHTML = html;
        overlay.appendChild(modal);
        document.body.appendChild(overlay);

        modal.querySelector('#track-selector-ok').addEventListener('click', () => {
            const mainIdx = parseInt(modal.querySelector('#track-selector-main').value);
            const transVal = modal.querySelector('#track-selector-trans').value;
            overlay.remove();

            const result = { trackIndex: sorted[mainIdx]._origIndex };
            if (transVal === 'machine') {
                result.useMachineTranslation = true;
            } else if (transVal.startsWith('track:')) {
                result.translationTrackIndex = sorted[parseInt(transVal.split(':')[1])]._origIndex;
            }
            // else: 'none' → no translation
            resolve(result);
        });

        const cancel = () => { overlay.remove(); resolve(null); };
        modal.querySelector('#track-selector-cancel').addEventListener('click', cancel);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) cancel(); });
    });
}

async function loadWebSubtitles() {
    const btnLoadSubtitles = document.getElementById('btn-load-subtitles');
    if (btnLoadSubtitles) {
        btnLoadSubtitles.disabled = true;
        btnLoadSubtitles.textContent = '加载中...';
    }
    setStatus('正在查找 YouTube 视频页面...', 'info');

    try {
        const tab = await findCompanionVideoTab();
        if (!tab) {
            setStatus('请先打开 YouTube 视频页面', 'error');
            alert('请先打开 YouTube 视频页面（如 https://www.youtube.com/watch?v=...）');
            return;
        }

        if (tab.noVideoId) {
            setStatus('请先打开一个 YouTube 视频', 'error');
            alert('当前 YouTube 页面不是视频页面。\n\n请打开一个具体的视频（URL 包含 /watch?v= 或 /shorts/），然后再试。');
            return;
        }

        state.ytTabId = tab.id;
        mediaEngine.setTabId(tab.id);
        mediaEngine.setPlatform(tab.platform || 'youtube');
        switchToYouTubeEngine();

        setStatus('正在注入页面脚本...');
        try {
            await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                files: ['src/pageScript.js'],
                world: 'MAIN'
            });
        } catch (e) {
            console.warn('[LRC Toolkit] Page script injection skipped:', e.message);
        }

        // 自动开启CC字幕，确保YouTube加载字幕数据（类似read-frog的做法）
        // 开启CC后YouTube会发起timedtext API请求，XHR拦截器可以捕获到带pot参数的URL
        setStatus('正在确保CC字幕已开启...');
        try {
            await executeInMainWorld(tab.id, () => {
                if (location.hostname.includes('bilibili.com')) return;
                try {
                    var ccBtn = document.querySelector('.ytp-subtitles-button');
                    if (ccBtn && ccBtn.getAttribute('aria-pressed') !== 'true') {
                        ccBtn.click();
                    }
                } catch (e) { /* skip */ }
            });
            // 等待YouTube发起timedtext请求（XHR拦截器需要时间捕获）
            await new Promise(r => setTimeout(r, 1500));
        } catch (e) {
            console.warn('[LRC Toolkit] Ensure subtitles on failed:', e.message);
        }

        setStatus('正在从页面提取字幕轨道...');
        let trackData = await getCaptionTracks(tab.id);
        if (trackData && trackData.site === 'bilibili' && (trackData.needsApiFetch || !trackData.tracks || trackData.tracks.length === 0)) {
            trackData = await fetchBilibiliSubtitleTracksFromApi(tab.id, trackData);
        }

        if (!trackData) {
            setStatus('无法获取页面数据', 'error');
            alert('无法获取页面数据。\n\n请尝试：\n1. 刷新 YouTube 页面（F5）\n2. 确认扩展有 youtube.com 的权限\n3. 重新加载扩展\n4. 右键Side Panel→检查，查看控制台日志');
            return;
        }

        if (trackData.error) {
            setStatus(trackData.error, 'error');
            const debugStr = trackData.debugInfo ? '\n\n调试信息:\n' + JSON.stringify(trackData.debugInfo, null, 2) : '';
            alert('字幕轨道提取失败: ' + trackData.error + debugStr + '\n\n请右键Side Panel→检查，查看控制台日志');
            return;
        }

        state.videoId = trackData.videoId;
        state.videoTitle = trackData.title;
        const mediaTitle = document.getElementById('media-title');
        if (mediaTitle) mediaTitle.textContent = trackData.title;

        if (trackData.tracks.length === 0) {
            setStatus('该视频没有可用字幕', 'error');
            return;
        }

        // Track selection: if multiple tracks, show selector; if single, auto-select
        let selectedTrackIndex = 0;
        let translationTrack = null; // Track to use as translation source
        let useMachineTranslation = false; // Use Google/Microsoft machine translation

        if (trackData.tracks.length > 1) {
            const selection = await showTrackSelector(trackData.tracks, trackData.site);
            if (selection === null) {
                setStatus('已取消', 'info');
                return;
            }
            selectedTrackIndex = selection.trackIndex;
            translationTrack = selection.translationTrackIndex !== undefined ? trackData.tracks[selection.translationTrackIndex] : null;
            useMachineTranslation = !!selection.useMachineTranslation;
        } else if (trackData.tracks.length === 1) {
            // Single track: auto-select, no dialog needed
        }

        const selectedTrack = trackData.tracks[selectedTrackIndex];
        const isBilibiliJson = selectedTrack.url && (selectedTrack.url.includes('bilibili.com') || selectedTrack.url.includes('hdslb.com'));

        setStatus(`正在获取字幕: ${selectedTrack.languageCode} (${selectedTrack.name || selectedTrack.kind || ''})`);

        let subtitleLoaded = false;
        const timedtextUrls = trackData.timedtextUrls || {};

        try {
            const result = await fetchJson3(tab.id, selectedTrack.url, timedtextUrls, trackData.videoId, selectedTrack.languageCode);
            if (result && result.data) {
                if (result.format === 'bilibili-json') {
                    await processBilibiliSubtitles(result.data, selectedTrack.languageCode);
                } else if (result.format === 'xml') {
                    await processXmlSubtitles(result.data, selectedTrack.languageCode);
                } else {
                    await processSubtitles(result.data, selectedTrack.languageCode);
                }
                subtitleLoaded = true;
                setStatus('');
            }
        } catch (e) {
            console.warn(`[LRC Toolkit] Track ${selectedTrack.languageCode} error:`, e);
        }

        // Load translation track (any language)
        if (subtitleLoaded && translationTrack && subtitlesData.length > 0) {
            setStatus('正在加载翻译轨道...');
            try {
                const transResult = await fetchJson3(tab.id, translationTrack.url, timedtextUrls, trackData.videoId, translationTrack.languageCode);
                if (transResult && transResult.data) {
                    // Build array of {timestamp, text} from translation track
                    let transEntries = [];
                    if (transResult.format === 'bilibili-json') {
                        const transBody = Array.isArray(transResult.data?.body) ? transResult.data.body : [];
                        transEntries = transBody.map(item => ({
                            timestamp: Math.round(Number(item.from || 0) * 1000),
                            endTime: Math.round(Number(item.to || 0) * 1000),
                            text: String(item.content || '').trim()
                        })).filter(e => e.text);
                    } else if (transResult.format === 'xml') {
                        const parser = new DOMParser();
                        const doc = parser.parseFromString(transResult.data, 'text/xml');
                        const textNodes = doc.querySelectorAll('text');
                        textNodes.forEach(node => {
                            const t = (node.textContent || '').replace(/<[^>]+>/g, '').trim();
                            if (t) transEntries.push({ timestamp: Math.round(parseFloat(node.getAttribute('start')) * 1000), text: t });
                        });
                    } else if (transResult.format === 'json3') {
                        const events = transResult.data.events || [];
                        for (const event of events) {
                            if (!event.segs) continue;
                            const text = event.segs.filter(s => s.utf8).map(s => s.utf8 === '\n' ? ' ' : s.utf8).join('').trim();
                            if (text) transEntries.push({ timestamp: Math.round((event.tStartMs || 0)), text });
                        }
                    }

                    if (transEntries.length > 0) {
                        // Use start timestamp proximity for matching (works for both Bilibili and YouTube)
                        // Bilibili translation tracks often have fewer lines (merged), so index-based matching fails
                        for (let i = 0; i < subtitlesData.length; i++) {
                            const subStart = subtitlesData[i].timestamp;
                            let closestIdx = -1;
                            let closestDiff = Infinity;

                            for (let j = 0; j < transEntries.length; j++) {
                                const diff = Math.abs(transEntries[j].timestamp - subStart);
                                if (diff < closestDiff) {
                                    closestDiff = diff;
                                    closestIdx = j;
                                }
                            }

                            // Only match if within 3 seconds
                            if (closestIdx >= 0 && closestDiff < 3000) {
                                subtitlesData[i].translation = transEntries[closestIdx].text;
                            }
                        }
                        _renderSubtitleCards();
                        _initAfterDataLoaded();
                        console.log('[LRC Toolkit] Translation track loaded:', subtitlesData.filter(s => s.translation).length, '/', subtitlesData.length, 'lines have translation');
                        setStatus('已加载翻译轨道');
                    }
                }
            } catch (e) {
                console.warn('[LRC Toolkit] Translation track failed:', e);
            }
        }

        // Machine translation (user chose "机翻" in track selector)
        if (subtitleLoaded && useMachineTranslation && subtitlesData.length > 0) {
            translateAllSubtitles(false);
        }

        if (!subtitleLoaded) {
            setStatus('字幕获取失败', 'error');
            alert('所有字幕轨道获取失败。\n\n请右键Side Panel→检查，查看控制台日志');
            return;
        }

        setStatus('正在获取章节信息...');
        try {
            // Method 1: executeInMainWorld (direct script injection)
            let chapters = await executeInMainWorld(tab.id, () => {
                try {
                    var playerResponse = null;
                    try { var player = document.querySelector('#movie_player'); if (player && player.getPlayerResponse) playerResponse = player.getPlayerResponse(); } catch (e) {}
                    if (!playerResponse) { try { if (typeof ytInitialPlayerResponse !== 'undefined') playerResponse = ytInitialPlayerResponse; } catch (e) {} }
                    if (!playerResponse) return [];
                    var markersMap = playerResponse.playerMarkersRenderer && playerResponse.playerMarkersRenderer.decoratedPlayerBarRenderer && playerResponse.playerMarkersRenderer.decoratedPlayerBarRenderer.decoratedPlayerBar && playerResponse.playerMarkersRenderer.decoratedPlayerBarRenderer.decoratedPlayerBar.markersMap;
                    if (!markersMap || !markersMap.perMarkerMap) return [];
                    var chapters = [];
                    for (var i = 0; i < markersMap.perMarkerMap.length; i++) {
                        var entry = markersMap.perMarkerMap[i];
                        var cr = entry.value && entry.value.chaptersRenderer;
                        if (!cr || !cr.chapters) continue;
                        for (var j = 0; j < cr.chapters.length; j++) {
                            var renderer = cr.chapters[j] && cr.chapters[j].chapterRenderer;
                            if (renderer) chapters.push({ title: (renderer.title && renderer.title.simpleText) || '', timeRangeStartMillis: renderer.timeRangeStartMillis || 0 });
                        }
                    }
                    chapters.sort(function(a, b) { return a.timeRangeStartMillis - b.timeRangeStartMillis; });
                    return chapters;
                } catch (e) { return []; }
            });

            // Method 2: fallback via content-bridge message
            if (!chapters || chapters.length === 0) {
                try {
                    const bridgeResult = await chrome.tabs.sendMessage(tab.id, { type: 'GET_CHAPTERS' });
                    if (bridgeResult && Array.isArray(bridgeResult) && bridgeResult.length > 0) {
                        chapters = bridgeResult;
                    }
                } catch (e) {
                    console.warn('[LRC Toolkit] Content-bridge chapters fallback failed:', e);
                }
            }

            if (chapters && chapters.length > 0) {
                chaptersData = chapters.map((ch, idx) => ({
                    title: ch.title,
                    time: ch.timeRangeStartMillis / 1000,
                    _parsedTime: ch.timeRangeStartMillis / 1000,
                    endTime: idx < chapters.length - 1 ? chapters[idx + 1].timeRangeStartMillis / 1000 : Infinity,
                }));
                initChapters();
            } else {
                console.log('[LRC Toolkit] No chapters found for this video');
            }
        } catch (e) {
            console.warn('[LRC Toolkit] Chapters fetch failed:', e);
        }

        setStatus('');

    } catch (e) {
        console.error('[LRC Toolkit] Load failed:', e);
        setStatus('加载失败: ' + e.message, 'error');
        alert('加载失败: ' + e.message);
    } finally {
        if (btnLoadSubtitles) {
            btnLoadSubtitles.disabled = false;
            setTimeout(() => {
                const title = btnLoadSubtitles.querySelector('.welcome-card-title');
                if (!title) btnLoadSubtitles.innerHTML = '<div class="welcome-card-icon" style="background: linear-gradient(135deg, #FF6B35, #FF8F5E);">CC</div><div class="welcome-card-body"><div class="welcome-card-title">加载网页字幕</div><div class="welcome-card-desc">读取当前 YouTube / Bilibili 页面自带字幕</div></div><svg class="welcome-card-arrow" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>';
                if (title) title.textContent = '加载网页字幕';
            }, 0);
            btnLoadSubtitles.textContent = '加载网页字幕';
        }
    }
}

async function loadYouTubeSubtitles() {
    return loadWebSubtitles();
}

async function handleFileUpload(e) {
    const file = e.target.files[0];
    if (!file) return;

    const text = await file.text();
    const ext = file.name.split('.').pop().toLowerCase();

    try {
        if (ext === 'json3' || ext === 'json') {
            const jsonData = JSON.parse(text);
            await processSubtitles(jsonData, 'auto');
        } else if (ext === 'srt' || ext === 'vtt') {
            const lines = parseSrtOrVtt(text, ext);
            if (lines.length === 0) {
                alert('未找到字幕内容');
                return;
            }
            await _tokenizeSubtitleLines(lines);
            subtitlesData = convertLinesToSubtitlesData(lines);
            _renderSubtitleCards();
            _initAfterDataLoaded();
            showPlayer();
        } else if (ext === 'lrc') {
            const lines = parseLrc(text);
            if (lines.length === 0) {
                alert('未找到字幕内容');
                return;
            }
            await _tokenizeSubtitleLines(lines);
            subtitlesData = convertLinesToSubtitlesData(lines);
            _renderSubtitleCards();
            _initAfterDataLoaded();
            showPlayer();
        } else if (ext === 'ass') {
            const lines = parseAss(text);
            if (lines.length === 0) {
                alert('未找到字幕内容');
                return;
            }
            await _tokenizeSubtitleLines(lines);
            subtitlesData = convertLinesToSubtitlesData(lines);
            _renderSubtitleCards();
            _initAfterDataLoaded();
            showPlayer();
        } else {
            alert('不支持的文件格式: .' + ext);
        }
    } catch (err) {
        console.error('[LRC Toolkit] File parse error:', err);
        alert('文件解析失败: ' + err.message);
    }

    e.target.value = '';
}

// ============================================================
// Local File Import Handler
// ============================================================
const MEDIA_EXTENSIONS = new Set([
    'mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a', 'wma', 'opus',
    'mp4', 'webm', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'm4v',
]);
const SUBTITLE_EXTENSIONS = new Set(['srt', 'vtt', 'ass', 'lrc', 'json3', 'json']);

function getFileExt(filename) {
    return filename.split('.').pop().toLowerCase();
}

function isMediaFile(filename) {
    return MEDIA_EXTENSIONS.has(getFileExt(filename));
}

function isSubtitleFile(filename) {
    return SUBTITLE_EXTENSIONS.has(getFileExt(filename));
}

function isVideoFile(filename) {
    const ext = getFileExt(filename);
    return ['mp4', 'webm', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'm4v'].includes(ext);
}

async function handleLocalFileImport(e) {
    const files = Array.from(e.target.files);
    if (!files || files.length === 0) return;

    const mediaFiles = files.filter(f => isMediaFile(f.name));
    const subtitleFiles = files.filter(f => isSubtitleFile(f.name));

    if (mediaFiles.length === 0 && subtitleFiles.length === 0) {
        alert('未检测到有效的媒体或字幕文件');
        return;
    }

    // 本地文件无法跨标签页传递（Object URL 不跨页面，Data URL 太大）
    // 方案：将文件暂存到 IndexedDB，然后在 player.html 中读取
    const fileStore = await openFileStore();
    const fileIds = [];
    for (const f of [...mediaFiles, ...subtitleFiles]) {
        const id = `file_${Date.now()}_${Math.random().toString(36).slice(2)}`;
        await fileStore.put(id, f);
        fileIds.push({ id, name: f.name, type: isMediaFile(f.name) ? 'media' : 'subtitle' });
    }

    // 打开 player.html，通过 URL 参数传递文件 ID
    const params = new URLSearchParams();
    params.set('files', JSON.stringify(fileIds));
    chrome.tabs.create({
        url: chrome.runtime.getURL('src/player.html') + '?' + params.toString()
    });
}

/**
 * 简易 IndexedDB 文件暂存（用于跨标签页传递本地文件）
 */
const FILE_STORE_DB = 'LrcToolkitFileStore';
const FILE_STORE_OBJ = 'files';

async function openFileStore() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(FILE_STORE_DB, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(FILE_STORE_OBJ)) {
                db.createObjectStore(FILE_STORE_OBJ);
            }
        };
        req.onsuccess = () => {
            const db = req.result;
            resolve({
                async put(key, value) {
                    return new Promise((res, rej) => {
                        const tx = db.transaction(FILE_STORE_OBJ, 'readwrite');
                        tx.objectStore(FILE_STORE_OBJ).put(value, key);
                        tx.oncomplete = res;
                        tx.onerror = rej;
                    });
                },
                async get(key) {
                    return new Promise((res, rej) => {
                        const tx = db.transaction(FILE_STORE_OBJ, 'readonly');
                        const req2 = tx.objectStore(FILE_STORE_OBJ).get(key);
                        req2.onsuccess = () => res(req2.result);
                        req2.onerror = rej;
                    });
                },
                async delete(key) {
                    return new Promise((res, rej) => {
                        const tx = db.transaction(FILE_STORE_OBJ, 'readwrite');
                        tx.objectStore(FILE_STORE_OBJ).delete(key);
                        tx.oncomplete = res;
                        tx.onerror = rej;
                    });
                },
            });
        };
        req.onerror = reject;
    });
}

// ============================================================
// OpenList File Browser
// ============================================================
let _openListClient = null;
let _openListCurrentPath = '/';
let _openListSelectedFiles = [];

/**
 * 解析字幕文本（统一入口）
 */
function parseSubtitleText(text, ext) {
    // 兼容带点号和不带点号的扩展名
    const e = ext.startsWith('.') ? ext : '.' + ext;
    try {
        if (e === '.json3' || e === '.json') {
            const jsonData = JSON.parse(text);
            return { _rawJson: jsonData, _type: 'json3' };
        } else if (e === '.srt' || e === '.vtt') {
            return parseSrtOrVtt(text, e);
        } else if (e === '.lrc') {
            return parseLrc(text);
        } else if (e === '.ass') {
            return parseAss(text);
        }
    } catch (err) {
        console.error('[LRC Toolkit] Subtitle parse error:', err);
    }
    return null;
}

async function getOpenListSettings() {
    return new Promise((resolve) => {
        chrome.storage.local.get('lrc_toolkit_settings', (result) => {
            const settings = result.lrc_toolkit_settings || {};
            const lv = settings.localView || {};
            resolve({
                baseUrl: lv.openlistUrl || 'http://127.0.0.1:5244',
                username: lv.openlistUsername || '',
                password: lv.openlistPassword || '',
                token: lv.openlistToken || '',
            });
        });
    });
}

async function saveOpenListSettings(openlistSettings) {
    return new Promise((resolve) => {
        chrome.storage.local.get('lrc_toolkit_settings', (result) => {
            const settings = result.lrc_toolkit_settings || {};
            if (!settings.localView) settings.localView = {};
            settings.localView.openlistToken = openlistSettings.token;
            settings.localView.openlistConnected = !!openlistSettings.token;
            chrome.storage.local.set({ lrc_toolkit_settings: settings }, resolve);
        });
    });
}

async function initOpenListClient() {
    const settings = await getOpenListSettings();
    _openListClient = new OpenListClient(settings.baseUrl, settings.token);
    if (!settings.token && settings.username) {
        try {
            const result = await _openListClient.login(settings.username, settings.password);
            // AList/OpenList API: { code: 200, data: { token: "xxx" }, message: "ok" }
            const token = result?.data?.token || result?.token || '';
            if (token) {
                settings.token = token;
                await saveOpenListSettings(settings);
            }
        } catch (e) {
            console.warn('[LRC Toolkit] OpenList login failed:', e);
        }
    }
    return _openListClient;
}

function createOpenListBrowserModal() {
    // Remove existing modal if any
    const existing = document.getElementById('openlist-browser-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'openlist-browser-modal';
    modal.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:10000;display:flex;align-items:center;justify-content:center;';

    modal.innerHTML = `
        <div style="background:var(--bg-primary,#fff);border-radius:12px;width:90%;max-width:500px;max-height:80vh;display:flex;flex-direction:column;box-shadow:0 8px 32px rgba(0,0,0,0.2);">
            <div style="padding:16px;border-bottom:1px solid var(--border-color,#e5e7eb);display:flex;align-items:center;justify-content:space-between;">
                <h3 style="margin:0;font-size:16px;">浏览云盘文件</h3>
                <button id="openlist-close-btn" style="background:none;border:none;font-size:20px;cursor:pointer;color:var(--text-secondary,#6b7280);">✕</button>
            </div>
            <div style="padding:8px 16px;border-bottom:1px solid var(--border-color,#e5e7eb);display:flex;align-items:center;gap:8px;">
                <button id="openlist-back-btn" style="background:none;border:1px solid var(--border-color,#e5e7eb);border-radius:6px;padding:4px 10px;cursor:pointer;font-size:13px;">⬆ 上级</button>
                <span id="openlist-path" style="font-size:13px;color:var(--text-secondary,#6b7280);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">/</span>
                <button id="openlist-refresh-btn" style="background:none;border:1px solid var(--border-color,#e5e7eb);border-radius:6px;padding:4px 10px;cursor:pointer;font-size:13px;">🔄</button>
            </div>
            <div id="openlist-file-list" style="flex:1;overflow-y:auto;padding:8px 16px;min-height:200px;">
                <div style="text-align:center;color:var(--text-secondary,#6b7280);padding:40px 0;">加载中...</div>
            </div>
            <div style="padding:12px 16px;border-top:1px solid var(--border-color,#e5e7eb);display:flex;align-items:center;justify-content:space-between;">
                <span id="openlist-selection-info" style="font-size:12px;color:var(--text-secondary,#6b7280);">未选择文件</span>
                <button id="openlist-load-btn" style="background:var(--accent-color,#C4A77D);color:#fff;border:none;border-radius:8px;padding:8px 20px;cursor:pointer;font-size:14px;" disabled>加载选中文件</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    // Close button
    document.getElementById('openlist-close-btn').addEventListener('click', () => {
        modal.remove();
    });
    modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.remove();
    });

    // Back button
    document.getElementById('openlist-back-btn').addEventListener('click', () => {
        const parentPath = _openListCurrentPath === '/' ? '/' : _openListCurrentPath.split('/').slice(0, -1).join('/') || '/';
        openListNavigate(parentPath);
    });

    // Refresh button
    document.getElementById('openlist-refresh-btn').addEventListener('click', () => {
        openListNavigate(_openListCurrentPath);
    });

    // Load button
    document.getElementById('openlist-load-btn').addEventListener('click', () => {
        loadOpenListSelectedFiles();
    });

    return modal;
}

async function openListNavigate(path) {
    _openListCurrentPath = path;
    _openListSelectedFiles = [];
    const pathEl = document.getElementById('openlist-path');
    if (pathEl) pathEl.textContent = path;

    const listEl = document.getElementById('openlist-file-list');
    if (!listEl) return;
    listEl.innerHTML = '<div style="text-align:center;color:var(--text-secondary,#6b7280);padding:40px 0;">加载中...</div>';

    try {
        if (!_openListClient) await initOpenListClient();
        console.log('[LRC Toolkit] OpenList client ready, token:', _openListClient.token ? 'yes' : 'no');
        const result = await _openListClient.listFiles(path);
        console.log('[LRC Toolkit] OpenList raw response:', JSON.stringify(result).slice(0, 500));

        // OpenList/AList API 返回: { code: 200, data: { content: [...], total, ... }, message }
        // 也可能直接返回: { content: [...], total: ... }（某些版本）
        let items = [];
        if (result?.data?.content && Array.isArray(result.data.content)) {
            items = result.data.content;
        } else if (result?.content && Array.isArray(result.content)) {
            items = result.content;
        } else if (Array.isArray(result?.data)) {
            items = result.data;
        } else if (Array.isArray(result)) {
            items = result;
        }
        console.log('[LRC Toolkit] OpenList items count:', items.length, 'path:', path);

        if (items.length === 0) {
            // 显示 API 返回的原始数据以便调试
            const debugInfo = result?.message ? `<br><span style="font-size:11px;color:#999;">API: ${result.message}, code: ${result.code}</span>` : '';
            listEl.innerHTML = `<div style="text-align:center;color:var(--text-secondary,#6b7280);padding:40px 0;">此目录为空${debugInfo}</div>`;
            return;
        }

        // Sort: folders first, then files
        items.sort((a, b) => {
            if (a.is_dir && !b.is_dir) return -1;
            if (!a.is_dir && b.is_dir) return 1;
            return (a.name || '').localeCompare(b.name || '');
        });

        listEl.innerHTML = '';
        for (const item of items) {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex;align-items:center;padding:8px 12px;border-radius:6px;cursor:pointer;gap:10px;';
            row.addEventListener('mouseenter', () => { row.style.background = 'var(--hover-bg,rgba(0,0,0,0.05))'; });
            row.addEventListener('mouseleave', () => { row.style.background = ''; });

            const icon = item.is_dir ? '📁' : (isMediaFile(item.name) ? '🎵' : (isSubtitleFile(item.name) ? '📄' : '📄'));
            const sizeStr = item.size ? ` (${(item.size / 1024 / 1024).toFixed(1)} MB)` : '';

            row.innerHTML = `
                <span style="font-size:18px;">${icon}</span>
                <span style="flex:1;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${item.name}</span>
                ${!item.is_dir ? `<span style="font-size:11px;color:var(--text-secondary,#6b7280);">${sizeStr}</span>` : ''}
            `;

            if (item.is_dir) {
                row.addEventListener('click', () => {
                    const newPath = path === '/' ? '/' + item.name : path + '/' + item.name;
                    openListNavigate(newPath);
                });
            } else {
                row.addEventListener('click', () => {
                    // Toggle selection
                    const idx = _openListSelectedFiles.findIndex(f => f.name === item.name);
                    if (idx >= 0) {
                        _openListSelectedFiles.splice(idx, 1);
                        row.style.background = '';
                    } else {
                        // Only allow one media + one subtitle
                        const isMedia = isMediaFile(item.name);
                        const isSub = isSubtitleFile(item.name);
                        // Remove existing same-type selection
                        _openListSelectedFiles = _openListSelectedFiles.filter(f => {
                            if (isMedia && isMediaFile(f.name)) return false;
                            if (isSub && isSubtitleFile(f.name)) return false;
                            return true;
                        });
                        _openListSelectedFiles.push({ name: item.name, path: path === '/' ? '/' + item.name : path + '/' + item.name, is_dir: false });
                        row.style.background = 'var(--accent-bg,rgba(196,167,125,0.15))';
                    }
                    updateOpenListSelectionInfo();
                });
            }

            listEl.appendChild(row);
        }
    } catch (e) {
        console.error('[LRC Toolkit] OpenList navigate error:', e);
        listEl.innerHTML = `<div style="text-align:center;color:#ef4444;padding:40px 0;">加载失败: ${e.message}<br><br>请检查 OpenList 设置（地址、用户名、密码）</div>`;
    }
}

function updateOpenListSelectionInfo() {
    const infoEl = document.getElementById('openlist-selection-info');
    const loadBtn = document.getElementById('openlist-load-btn');
    if (!infoEl || !loadBtn) return;

    if (_openListSelectedFiles.length === 0) {
        infoEl.textContent = '未选择文件';
        loadBtn.disabled = true;
    } else {
        const names = _openListSelectedFiles.map(f => f.name).join(', ');
        infoEl.textContent = `已选: ${names}`;
        loadBtn.disabled = false;
    }
}

async function loadOpenListSelectedFiles() {
    if (_openListSelectedFiles.length === 0) return;

    const loadBtn = document.getElementById('openlist-load-btn');
    if (loadBtn) {
        loadBtn.disabled = true;
        loadBtn.textContent = '加载中...';
    }

    try {
        if (!_openListClient) await initOpenListClient();

        let mediaUrl = null;
        let mediaType = 'video';
        let fileName = '';
        let subtitleData = null;

        // 获取媒体文件 URL
        for (const file of _openListSelectedFiles) {
            if (isMediaFile(file.name)) {
                const detail = await _openListClient.getFileDetail(file.path);
                const rawUrl = detail.data?.raw_url || detail.data?.url;
                if (!rawUrl) {
                    alert('无法获取文件播放链接: ' + file.name);
                    continue;
                }
                mediaUrl = rawUrl;
                mediaType = isVideoFile(file.name) ? 'video' : 'audio';
                fileName = file.name;
                break;
            }
        }

        // 获取字幕文件内容
        for (const file of _openListSelectedFiles) {
            if (isSubtitleFile(file.name)) {
                const detail = await _openListClient.getFileDetail(file.path);
                const rawUrl = detail.data?.raw_url || detail.data?.url;
                if (!rawUrl) {
                    alert('无法获取字幕文件链接: ' + file.name);
                    continue;
                }

                const resp = await fetch(rawUrl);
                const text = await resp.text();
                const ext = getFileExt(file.name);
                subtitleData = parseSubtitleText(text, ext);
                break;
            }
        }

        // 打开 player.html 标签页播放
        if (mediaUrl || subtitleData) {
            const tab = await chrome.tabs.create({
                url: chrome.runtime.getURL('src/player.html')
            });

            await new Promise(resolve => setTimeout(resolve, 500));

            if (mediaUrl) {
                chrome.tabs.sendMessage(tab.id, {
                    action: 'LOAD_MEDIA',
                    data: { mediaUrl, mediaType, fileName }
                });
            }

            if (subtitleData) {
                chrome.tabs.sendMessage(tab.id, {
                    action: 'LOAD_SUBTITLE',
                    data: subtitleData
                });
            }
        }

        // Close modal
        const modal = document.getElementById('openlist-browser-modal');
        if (modal) modal.remove();

    } catch (e) {
        console.error('[LRC Toolkit] OpenList load error:', e);
        alert('加载失败: ' + e.message);
    } finally {
        if (loadBtn) {
            loadBtn.disabled = false;
            loadBtn.textContent = '加载选中文件';
        }
    }
}

async function openOpenListBrowser() {
    try {
        await initOpenListClient();
        const pingResult = await _openListClient.ping();
        if (!pingResult.ok) {
            alert('无法连接到 OpenList 服务。\n\n请检查：\n1. OpenList 服务是否运行\n2. 设置中的地址是否正确\n3. 网络是否可达');
            return;
        }
    } catch (e) {
        alert('无法连接到 OpenList 服务: ' + e.message);
        return;
    }

    _openListCurrentPath = '/';
    _openListSelectedFiles = [];
    createOpenListBrowserModal();
    openListNavigate('/');
}

// ============================================================
// Local View UI Initialization
// ============================================================
function initLocalViewUI() {
    const btnImportLocal = document.getElementById('btn-import-local');
    const localFileInput = document.getElementById('local-file-input');

    if (btnImportLocal && localFileInput) {
        btnImportLocal.addEventListener('click', () => localFileInput.click());
        localFileInput.addEventListener('change', handleLocalFileImport);
    }

    const btnOpenList = document.getElementById('btn-openlist');
    if (btnOpenList) {
        btnOpenList.addEventListener('click', openOpenListBrowser);
    }

    // 侧边栏设置 Tab 中的快捷入口
    const sidebarBrowseOpenlist = document.getElementById('sidebar-browse-openlist');
    if (sidebarBrowseOpenlist) {
        sidebarBrowseOpenlist.addEventListener('click', openOpenListBrowser);
    }

    const sidebarImportLocal = document.getElementById('sidebar-import-local');
    if (sidebarImportLocal && localFileInput) {
        sidebarImportLocal.addEventListener('click', () => localFileInput.click());
    }
}

/**
 * 对 SRT/VTT/LRC/ASS 解析后的字幕行进行分词
 * 修复 words:[] 导致整行文本被当成一个词的问题
 * 英文按空格分词，日文用 Intl.Segmenter，其他语言用 Intl.Segmenter
 */
async function _tokenizeSubtitleLines(lines) {
    if (!lines || !lines.length) return;

    // 检测语言
    const allText = lines.map(l => l.text || '').join(' ');
    const lang = _detectLangSimple(allText);

    // 日文：优先使用 kuromoji（提供读音/词性/词汇标注）
    if (lang === 'ja') {
        let kuromojiReady = false;
        try {
            kuromojiReady = await new Promise(resolve => {
                chrome.runtime.sendMessage({ type: 'CHECK_STATUS' }, resp => {
                    resolve(resp?.ready);
                });
            });
        } catch (e) {}

        if (kuromojiReady) {
            const skipPosSet = new Set(['助詞', '補助記号', '記号', '空白', '接尾辞']);
            for (const line of lines) {
                if (line.words && line.words.length > 0) continue;
                const text = line.text || '';
                const tStartMs = line.timestamp || line.tStartMs || 0;
                const durationMs = line.durationMs || 3000;
                if (!text.trim()) continue;

                try {
                    const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE_HYBRID', text });
                    const tokens = (resp?.tokens || []).filter(t => {
                        const surface = t.surface || t;
                        return surface && surface.trim();
                    });
                    const wordCount = tokens.length;
                    const msPerWord = wordCount > 0 ? durationMs / wordCount : durationMs;
                    line.words = tokens.map((t, i) => {
                        const surface = t.surface || t;
                        const pos = t.pos || (t.partOfSpeech && t.partOfSpeech[0]) || '';
                        const reading = t.reading || '';
                        let readingForm = '';
                        if (reading && /[\u4E00-\u9FFF]/.test(surface) && !skipPosSet.has(pos)) {
                            readingForm = _kataToHira(reading);
                            if (readingForm === surface) readingForm = '';
                        }
                        return {
                            surface,
                            readingForm,
                            partOfSpeech: t.pos ? [t.pos] : (t.partOfSpeech || []),
                            tStartMs: Math.round(tStartMs + i * msPerWord),
                            tEndMs: Math.round(tStartMs + (i + 1) * msPerWord),
                            dictionaryForm: t.dictionaryForm || t.basic_form || surface,
                            isOov: false,
                        };
                    });
                } catch (e) {
                    // kuromoji 失败，按字符拆分
                    const chars = [...text].filter(c => c.trim());
                    const charDuration = chars.length > 0 ? durationMs / chars.length : durationMs;
                    line.words = chars.map((c, i) => ({
                        surface: c,
                        readingForm: '',
                        partOfSpeech: ['Other', '*', '*', '*'],
                        tStartMs: tStartMs + i * charDuration,
                        tEndMs: tStartMs + (i + 1) * charDuration,
                        dictionaryForm: c,
                        isOov: false,
                    }));
                }
            }
            await annotateVocab(lines);
            return;
        }
    }

    for (const line of lines) {
        if (line.words && line.words.length > 0) continue;

        const text = line.text || '';
        const tStartMs = line.timestamp || line.tStartMs || 0;
        const durationMs = line.durationMs || 3000;

        if (lang === 'en') {
            const surfaces = text.split(/\s+/).filter(w => w);
            const totalChars = surfaces.reduce((sum, w) => sum + w.length, 0);
            let currentMs = tStartMs;
            line.words = surfaces.map(w => {
                const charCount = w.length;
                const wordDuration = totalChars > 0 ? (charCount / totalChars) * durationMs : durationMs / surfaces.length;
                const wordStart = currentMs;
                currentMs += Math.round(wordDuration);
                const isPunct = w.length <= 2 && /^[.,!?;:'"()\[\]{}\-–—…]+$/.test(w);
                return {
                    surface: w,
                    readingForm: '',
                    partOfSpeech: [isPunct ? 'Punctuation' : 'EN', '*', '*', '*'],
                    tStartMs: wordStart,
                    tEndMs: currentMs,
                    dictionaryForm: w.toLowerCase().replace(/[.,!?;:'"()\[\]{}]+$/, ''),
                    isOov: false,
                };
            });
        } else {
            // 日文（kuromoji不可用）/中文：用 Intl.Segmenter
            try {
                const segmenter = new Intl.Segmenter(lang === 'ja' ? 'ja' : (lang === 'zh' ? 'zh' : undefined), { granularity: 'word' });
                const segments = [...segmenter.segment(text)].filter(s => s.isWordLike);
                const totalChars = segments.reduce((sum, s) => sum + [...s.segment].length, 0);
                let currentMs = tStartMs;
                line.words = segments.map(seg => {
                    const charCount = [...seg.segment].length;
                    const wordDuration = totalChars > 0 ? (charCount / totalChars) * durationMs : durationMs / segments.length;
                    const wordStart = currentMs;
                    currentMs += Math.round(wordDuration);
                    return {
                        surface: seg.segment,
                        readingForm: '',
                        partOfSpeech: [lang === 'ja' ? '名詞' : 'Other', '*', '*', '*'],
                        tStartMs: wordStart,
                        tEndMs: currentMs,
                        dictionaryForm: seg.segment,
                        isOov: false,
                    };
                });
            } catch (e) {
                const chars = [...text].filter(c => c.trim());
                const charDuration = chars.length > 0 ? durationMs / chars.length : durationMs;
                line.words = chars.map((c, i) => ({
                    surface: c,
                    readingForm: '',
                    partOfSpeech: ['Other', '*', '*', '*'],
                    tStartMs: tStartMs + i * charDuration,
                    tEndMs: tStartMs + (i + 1) * charDuration,
                    dictionaryForm: c,
                    isOov: false,
                }));
            }
        }
    }
}

/**
 * 简单语言检测（用于 SRT/VTT/LRC/ASS 分词）
 */
function _detectLangSimple(text) {
    const sample = text.substring(0, 500);
    const hiragana = (sample.match(/[\u3040-\u309F]/g) || []).length;
    const katakana = (sample.match(/[\u30A0-\u30FF]/g) || []).length;
    const kanji = (sample.match(/[\u4E00-\u9FFF]/g) || []).length;
    const latinCount = (sample.match(/[a-zA-Z]/g) || []).length;
    // 日文：有平假名或片假名（假名是日文独有标志）
    if (hiragana + katakana > 0) return 'ja';
    // 纯汉字（无假名）：中文
    if (kanji > latinCount * 0.5) return 'zh';
    return 'en';
}

function parseSrtOrVtt(text, format) {
    const lines = [];
    let cleaned = text;
    if (format === 'vtt') {
        const headerEnd = cleaned.indexOf('\n\n');
        if (headerEnd !== -1) cleaned = cleaned.substring(headerEnd + 2);
    }

    const blocks = cleaned.split(/\n\s*\n/);
    for (const block of blocks) {
        const blockLines = block.trim().split('\n');
        let timeLineIdx = -1;
        for (let i = 0; i < blockLines.length; i++) {
            if (blockLines[i].includes('-->')) { timeLineIdx = i; break; }
        }
        if (timeLineIdx === -1) continue;

        const timeParts = blockLines[timeLineIdx].split('-->');
        if (timeParts.length < 2) continue;

        const startMs = parseTimeString(timeParts[0].trim());
        const endMs = parseTimeString(timeParts[1].trim());
        const content = blockLines.slice(timeLineIdx + 1).join('\n').replace(/<[^>]+>/g, '').trim();
        if (!content) continue;

        lines.push({
            timestamp: startMs,
            durationMs: endMs - startMs,
            text: content,
            translation: '',
            notes: '',
            speaker: '-',
            words: [],
        });
    }
    return lines;
}

function parseLrc(text) {
    const lines = [];
    const timeTagRegex = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
    const lrcLines = text.split('\n');

    for (const line of lrcLines) {
        const timestamps = [];
        let match;
        timeTagRegex.lastIndex = 0;
        while ((match = timeTagRegex.exec(line)) !== null) {
            const min = parseInt(match[1]);
            const sec = parseInt(match[2]);
            const ms = match[3] ? parseInt(match[3].padEnd(3, '0')) : 0;
            timestamps.push((min * 60 + sec) * 1000 + ms);
        }
        const content = line.replace(/\[\d{1,3}:\d{2}(?:\.\d{1,3})?\]/g, '').trim();
        if (!content || content.startsWith('[')) continue;

        for (const ts of timestamps) {
            lines.push({
                timestamp: ts,
                durationMs: 3000,
                text: content,
                translation: '',
                notes: '',
                speaker: '-',
                words: [],
            });
        }
    }

    lines.sort((a, b) => a.timestamp - b.timestamp);
    for (let i = 0; i < lines.length; i++) {
        if (i + 1 < lines.length) {
            lines[i].durationMs = lines[i + 1].timestamp - lines[i].timestamp;
        }
    }
    return lines;
}

function parseAss(text) {
    const lines = [];
    const dialogueRegex = /^Dialogue:\s*\d+,([^,]+),([^,]+),([^,]*),([^,]*),([^,]*),([^,]*),([^,]*),(.+)$/;

    for (const line of text.split('\n')) {
        const match = dialogueRegex.exec(line.trim());
        if (!match) continue;

        const startMs = parseAssTime(match[1].trim());
        const endMs = parseAssTime(match[2].trim());
        const content = match[8].replace(/\{[^}]*\}/g, '').replace(/\\N/g, '\n').replace(/\\n/g, '\n').trim();
        if (!content) continue;

        lines.push({
            timestamp: startMs,
            durationMs: endMs - startMs,
            text: content,
            translation: '',
            notes: '',
            speaker: '-',
            words: [],
        });
    }
    return lines;
}

function parseTimeString(str) {
    const parts = str.split(':');
    let h = 0, m = 0, s = 0, ms = 0;
    if (parts.length === 3) {
        h = parseInt(parts[0]) || 0;
        m = parseInt(parts[1]) || 0;
        const secParts = parts[2].replace(',', '.').split('.');
        s = parseInt(secParts[0]) || 0;
        ms = secParts[1] ? parseInt(secParts[1].padEnd(3, '0').substring(0, 3)) : 0;
    } else if (parts.length === 2) {
        m = parseInt(parts[0]) || 0;
        const secParts = parts[1].replace(',', '.').split('.');
        s = parseInt(secParts[0]) || 0;
        ms = secParts[1] ? parseInt(secParts[1].padEnd(3, '0').substring(0, 3)) : 0;
    }
    return (h * 3600 + m * 60 + s) * 1000 + ms;
}

function parseAssTime(str) {
    const parts = str.split(':');
    if (parts.length !== 3) return 0;
    const h = parseInt(parts[0]) || 0;
    const m = parseInt(parts[1]) || 0;
    const secParts = parts[2].split('.');
    const s = parseInt(secParts[0]) || 0;
    const cs = secParts[1] ? parseInt(secParts[1].padEnd(2, '0')) : 0;
    return (h * 3600 + m * 60 + s) * 1000 + cs * 10;
}

// ============================================================
// DOMAIN: Utility Functions
// ============================================================
function setStatus(msg, type) {
    const el = document.getElementById('load-status');
    if (!el) return;
    if (msg) {
        el.style.display = 'block';
        el.textContent = msg;
        el.className = 'load-status' + (type === 'error' ? ' error' : type === 'info' ? ' info' : '');
    } else {
        el.style.display = 'none';
    }
}

async function downloadDict() {
    const btn = document.getElementById('btn-download-dict');
    if (btn) {
        btn.disabled = true;
        btn.textContent = '下载中...';
    }
    try {
        await chrome.runtime.sendMessage({ type: 'INIT_DICT' });
        await updateDictUI();
    } catch (e) {
        console.error('[LRC Toolkit] Dict download failed:', e);
        if (btn) {
            btn.disabled = false;
            btn.textContent = '重试下载';
        }
    }
}

async function clearDictCache() {
    if (!confirm('确定要清理字典缓存吗？清理后需要重新下载才能使用分词功能。')) return;
    try {
        await chrome.runtime.sendMessage({ type: 'CLEAR_CACHE' });
        await updateDictUI();
    } catch (e) {
        console.error('[LRC Toolkit] Clear cache failed:', e);
    }
}

async function updateDictUI() {
    const dictStatus = document.getElementById('dict-status');
    const btnDownloadDict = document.getElementById('btn-download-dict');
    const btnClearDict = document.getElementById('btn-clear-dict');
    const dictCacheInfo = document.getElementById('dict-cache-info');
    const dictCacheSize = document.getElementById('dict-cache-size');

    try {
        const [statusResp, cacheResp] = await Promise.all([
            chrome.runtime.sendMessage({ type: 'CHECK_STATUS' }),
            chrome.runtime.sendMessage({ type: 'GET_CACHE_INFO' })
        ]);

        if (statusResp && statusResp.ready) {
            const sourceMap = {
                'indexeddb_cache': 'IndexedDB 缓存',
                'extension_bundle': '插件内置',
                'downloaded_and_cached': '已下载并缓存',
                'fallback': '简易分词（无字典）'
            };
            const sourceText = sourceMap[statusResp.source] || statusResp.source || '未知';
            if (dictStatus) dictStatus.innerHTML = `<span style="color:#00c853;">✅ 分词引擎就绪</span> <span style="color:#aaa;font-size:12px;">(${sourceText})</span>`;
            if (btnDownloadDict) btnDownloadDict.style.display = 'none';
            if (btnClearDict) btnClearDict.style.display = 'inline-block';
        } else {
            if (dictStatus) dictStatus.innerHTML = `<span style="color:#ff9100;">⏳ 字典未加载</span> <span style="color:#aaa;font-size:12px;">点击下方按钮下载</span>`;
            if (btnDownloadDict) btnDownloadDict.style.display = 'inline-block';
            if (btnClearDict) btnClearDict.style.display = 'none';
        }

        if (cacheResp && cacheResp.cached) {
            if (dictCacheInfo) dictCacheInfo.style.display = 'flex';
            if (dictCacheSize) dictCacheSize.textContent = `缓存: ${cacheResp.sizeMB} MB`;
        } else {
            if (dictCacheInfo) dictCacheInfo.style.display = 'none';
        }
    } catch (e) {
        if (dictStatus) dictStatus.innerHTML = `<span style="color:#ff1744;">❌ 状态检查失败</span>`;
    }
}
