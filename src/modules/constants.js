export const BATCH_SIZE = 50;
export const MAX_CARDS = 200;
export const SCROLL_LOCK_TIME = 2000;
export const SCROLL_THROTTLE = 100;
export const RERENDER_COOLDOWN = 500;
export const TIMING = {
    YT_POLL_INTERVAL: 50,
    IMMEDIATE: 0,
    FOCUS_DELAY: 150,
    AUTO_EXPAND_DELAY: 0,
    FULLSCREEN_HIDE: 3000,
};
export const COLOR_PALETTE = [
    '#ffccd5', '#ffe0b2', '#fff9c4', '#bbdefb', '#b2ebf2',
    '#d1c4e9', '#f8bbd0', '#c8e6c9', '#ffecb3', '#cfd8dc',
    '#d7ccc8', '#f0f4c3',
];
export const posColors = {
    '名詞': '#D1F2EB', '動詞': '#D6EAF8', '形容詞': '#FCF3CF',
    '形容動詞': '#EBDEF0', '助詞': '#FAE5D3', '助動詞': '#D6EAF8',
    '副詞': '#E6D6D0', '連体詞': '#EBEDEF', '接続詞': '#FFF0D0',
    '感動詞': '#E8F8F5', '補助記号': '#F2F3F4', '記号': '#F2F3F4',
    '接頭詞': '#E8DAEF', '接尾詞': '#D2B4DE', 'その他': '#FAFAFA',
    'EN': 'transparent', 'Punctuation': 'transparent', 'Unknown': 'transparent',
};
export const filterState = {
    type: new Set(),
    level: new Set(),
    selectedSpeakers: null,
    bookmarked: false,
};
export const focusState = { outline: false, study: false };