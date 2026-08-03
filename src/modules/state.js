var AppState = {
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
    filterState: {
        type: new Set(),
        level: new Set(),
        selectedSpeakers: null,
        bookmarked: false,
    },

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

    focusState: { outline: false, study: false },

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

var AppConstants = {
    BATCH_SIZE: 50,
    MAX_CARDS: 200,
    SCROLL_LOCK_TIME: 2000,
    SCROLL_THROTTLE: 100,
    RERENDER_COOLDOWN: 500,
    MAX_STUDYLIST_ITEMS: 500,
    STUDYLIST_BATCH_SIZE: 50,
    TIMING: {
        YT_POLL_INTERVAL: 50,
        IMMEDIATE: 0,
        FOCUS_DELAY: 150,
        AUTO_EXPAND_DELAY: 0,
        FULLSCREEN_HIDE: 3000,
    },
    posColors: {
        '名詞': '#D1F2EB', '動詞': '#D6EAF8', '形容詞': '#FCF3CF',
        '形容動詞': '#EBDEF0', '助詞': '#FAE5D3', '助動詞': '#D6EAF8',
        '副詞': '#E6D6D0', '連体詞': '#EBEDEF', '接続詞': '#FFF0D0',
        '感動詞': '#E8F8F5', '補助記号': '#F2F3F4', '記号': '#F2F3F4',
        '接頭詞': '#E8DAEF', '接尾詞': '#D2B4DE', 'その他': '#FAFAFA',
        'EN': 'transparent', 'Punctuation': 'transparent',
    },
    COLOR_PALETTE: [
        '#ffccd5', '#ffe0b2', '#fff9c4', '#bbdefb', '#b2ebf2',
        '#d1c4e9', '#f8bbd0', '#c8e6c9', '#ffecb3', '#cfd8dc',
        '#d7ccc8', '#f0f4c3',
    ],
};

var DEBUG = false;
function _log(...args) { if (DEBUG) console.log('[LRC]', ...args); }
function _warn(...args) { console.warn('[LRC]', ...args); }

// === 过渡期 window 挂载（Phase 1-6 保留，Phase 7 删除 shared/ 后移除）===
// 原因：shared/ 下的 player-app.js / export.js / study-list.js 仍以裸变量名
// (subtitlesData / AppConstants / _log …) 依赖 window 全局代理。
// 待 Phase 2-5 将这些文件逐一迁移为 ES module 后，此处 window 挂载方可删除。
const _proxiedKeys = Object.keys(AppState);
for (const key of _proxiedKeys) {
    Object.defineProperty(window, key, {
        get() { return AppState[key]; },
        set(v) { AppState[key] = v; },
        configurable: true,
        enumerable: true,
    });
}
window.AppState = AppState;
window.AppConstants = AppConstants;
window._log = _log;
window._warn = _warn;