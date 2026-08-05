import { BATCH_SIZE, MAX_CARDS, COLOR_PALETTE, SCROLL_LOCK_TIME, SCROLL_THROTTLE, TIMING, RERENDER_COOLDOWN, filterState, focusState, posColors } from './constants.js';

export const AppState = {
    subtitlesData: [],
    chaptersData: [],
    currentLanguage: 'ja',

    cachedCards: [],
    allCardElements: [],
    renderedEndIndex: 0,
    scrollSentinel: null,
    observer: null,
    lastActiveLineIndex: -1,
    vocabPrototypeMap: new Map(),
    cards: [],

    allTypes: [],
    allLevels: [],
    filterState,

    isRubyVisible: true,
    isTranslationVisible: true,
    showSpeakerTags: true,

    isSpeakerMaskMode: false,
    isMuteOnSpeakerMask: false,
    isMutedByMask: false,

    isRepeatMode: false,
    repeatStart: 0,
    repeatEnd: 0,
    repeatCardIndex: -1,
    lastVolume: 0.5,

    autoScrollEnabled: true,
    userScrolling: false,
    scrollTimeout: null,
    lastScrollTime: 0,
    userScrollingSidebar: false,
    ignoreNextScroll: false,
    lastReRenderTime: 0,
    ignoreSidebarScroll: false,

    focusState,

    isChapterFilterMode: false,
    filteredChapterIndex: -1,
    chapterStartTime: 0,
    chapterEndTime: 0,

    studylistRenderedCount: 0,
    studylistFilteredItems: [],
    isSearching: false,
    studylistObserver: null,
    studylistSentinel: null,
    currentSearchQuery: '',

    currentCardIndex: -1,
    lastPlayedLineIndex: -1,
    keyboardControlActive: false,
    keyboardIndicatorTimeout: null,

    youtubeApiLoaded: false,
    youtubeApiCallbacks: [],

    controlsTimer: null,

    isResizingHorizontal: false,
    horizontalResizeRAF: null,
    isResizing: false,

    pipWindow: null,
};

export const AppConstants = {
    BATCH_SIZE,
    MAX_CARDS,
    SCROLL_LOCK_TIME,
    SCROLL_THROTTLE,
    RERENDER_COOLDOWN,
    MAX_STUDYLIST_ITEMS: 500,
    STUDYLIST_BATCH_SIZE: 50,
    TIMING,
    posColors,
    COLOR_PALETTE,
};

export const DEBUG = false;
export function _log(...args) { if (DEBUG) console.log('[LRC]', ...args); }
export function _warn(...args) { console.warn('[LRC]', ...args); }

// === window 挂载（player bundle IIFE format 下裸引用代理）===
// player/modules/ 中的代码裸引用 AppState 属性（如 isSearching, subtitlesData），
// 在 IIFE format 下通过此 window 代理访问。
// sidepanel bundle（ESM format）不 import state.js，app.js 内联了这些变量，不受影响。
const _proxiedKeys = Object.keys(AppState);
for (const key of _proxiedKeys) {
    Object.defineProperty(window, key, {
        get() { return AppState[key]; },
        set(v) { AppState[key] = v; },
        configurable: true,
        enumerable: true,
    });
}