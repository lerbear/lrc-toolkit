/**
 * player.js - Extension player page entry point
 *
 * Strategy: Import the non-extension version's JS files directly,
 * then intercept the backend API calls (fetch) to use pure frontend
 * parsing instead. This way, all of app.js's internal logic
 * (_renderSubtitleCards, _initAfterDataLoaded, etc.) works unchanged.
 */

// ============================================================
// 1. Import extension-specific modules FIRST
//    (needed before app.js calls loadSubtitlesFromAPI)
// ============================================================
import { parseJson3, detectLanguage, segmentJapaneseSubtitlesAsync, segmentEnglishSubtitles, segmentSubtitlesUnified } from '../modules/subtitle-processor.js';
import { subtitleSegmenter } from '../modules/subtitle-segmenter.js';
import { DictManager } from '../modules/dict-manager.js';
import { initSelectionToolbar } from '../modules/selection-toolbar.js';
import { _initPlayerTranslation } from './modules/player-translate.js';
import { OpenListClient } from '../modules/openlist-client.js';
import * as NetEaseAPI from '../modules/netease-api.js';
import * as QQMusicAPI from '../modules/qqmusic-api.js';
import * as KugouAPI from '../modules/kugou-api.js';
import * as LearningDB from '../modules/learning-db.js';
import { toggleFilterSection, toggleFocusMode, toggleSearchBox } from '../modules/study-list.js';

// ============================================================
// 0b. Media loading wrapper with LearningDB integration
//     Calls the original mediaEngine.loadMedia(url, title, file, autoplay)
//     then attaches LearningDB listeners to the native element.
//     Optional seekTo (default null) auto-seeks after metadata loaded;
//     if null, will query last record.position for auto-restore.
// ============================================================
function loadMediaWithLearning(url, title, file, sourceInfo, autoplay = true, seekTo = null) {
    // MV3 CSP blocks loading https://www.youtube.com/iframe_api in extension pages.
    // Redirect YouTube URLs to remote-bridge mode (iframe + postMessage, no iframe_api needed).
    const ytMatch = url?.match?.(/^.*(youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/);
    const ytId = (ytMatch && ytMatch[2].length === 11) ? ytMatch[2] : null;
    if (ytId) {
        console.log('[Player] YouTube URL detected, redirecting to remote-bridge mode: videoId=' + ytId);
        const params = new URLSearchParams({ platform: 'youtube', videoRef: ytId });
        initRemoteMode(params);
        return;
    }

    // Call original loadMedia first (synchronous, creates nativeEl)
    mediaEngine.loadMedia(url, title, file, autoplay);

    if (!sourceInfo) return;

    // Sync-set sourceId for immediate access (subtitle save in setupLoadButton needs it before async pairing resolves)
    if (sourceInfo.source_id) {
        mediaEngine._currentSourceId = sourceInfo.source_id;
    }

    // Async: resolve source_id and attach listeners
    (async () => {
        let sourceId = null;
        try {
            await LearningDB.init();
            const pairing = await LearningDB.findOrCreatePairing(sourceInfo);
            sourceId = pairing.source_id;
            mediaEngine._currentSourceId = sourceId;
        } catch (e) {
            console.warn('[LearningDB] findOrCreatePairing failed:', e);
            return;
        }

        // Auto-restore last position if seekTo not provided
        let actualSeekTo = seekTo;
        if (actualSeekTo == null) {
            try {
                const rec = await LearningDB.getRecord(sourceId);
                actualSeekTo = rec?.position || 0;
            } catch (e) {
                console.warn('[LearningDB] getRecord for restore failed:', e);
                actualSeekTo = 0;
            }
        }

        const el = mediaEngine.nativeEl;
        if (!el || !sourceId) return;

        let lastFlush = 0;
        el.addEventListener('loadedmetadata', () => {
            LearningDB.putRecord({
                source_id: sourceId,
                duration: el.duration || 0,
                increment_play: true,
            }).catch(e => console.warn('[LearningDB] putRecord failed:', e));

            // Auto-seek to last position (or explicit seekTo)
            if (actualSeekTo > 0 && typeof mediaEngine.seekTo === 'function') {
                try { mediaEngine.seekTo(actualSeekTo); }
                catch (e) { console.warn('[LearningDB] seekTo restore failed:', e); }
            }

            if (typeof renderRecentWatchList === 'function') {
                setTimeout(renderRecentWatchList, 1500);
            }
        }, { once: true });
        el.addEventListener('timeupdate', () => {
            const now = Date.now();
            if (now - lastFlush >= 5000) {
                lastFlush = now;
                LearningDB.putRecord({
                    source_id: sourceId,
                    position: el.currentTime || 0,
                    duration: el.duration || 0,
                }).catch(e => console.warn('[LearningDB] putRecord failed:', e));
            }
        });
    })();
}

// Expose to window for app.js restoreOpenlistPairing and options.js LOAD_RESTORE flow
window.loadMediaWithLearning = loadMediaWithLearning;

// Restore subtitles from parsed_cues cache (called by LOAD_RESTORE after media loads)
async function restoreCachedSubtitles(pairing) {
    try {
        const subRef = pairing?.subtitle_ref;
        if (!subRef?.cue_cache_id) return false;
        const cached = await LearningDB.getParsedCues(subRef.cue_cache_id);
        if (!cached?.cues?.lines?.length) return false;
        if (typeof _setSubtitlesData === 'function') {
            _setSubtitlesData(cached.cues.lines);
        }
        if (cached.cues.language) window.currentLanguage = cached.cues.language;
        if (typeof _renderSubtitleCards === 'function') _renderSubtitleCards();
        if (typeof _initAfterDataLoaded === 'function') _initAfterDataLoaded();
        const ws = document.getElementById('welcome-screen');
        if (ws) ws.style.display = 'none';
        console.log('[Restore] Subtitles restored from cache:', cached.cues.lines.length, 'lines');
        return true;
    } catch (e) {
        console.warn('[Restore] Subtitle restore failed:', e);
        return false;
    }
}
window.restoreCachedSubtitles = restoreCachedSubtitles;

// Flush final position when page is hidden/closed
window.addEventListener('pagehide', () => {
    const sid = mediaEngine?._currentSourceId;
    const el = mediaEngine?.nativeEl;
    if (sid && el && el.currentTime > 0) {
        LearningDB.putRecord({
            source_id: sid,
            position: el.currentTime || 0,
            duration: el.duration || 0,
        }).catch(() => {});
    }
});

const dictManager = new DictManager();

// ============================================================
// 2. Subtitle File Parsing — moved to ./modules/subtitle-parser.js (C6 batch 1)

// ============================================================
// 2c. Line-level Word Tokenization (for SRT/VTT/ASS/LRC)
//     Preserves original line breaks, only splits words within each line
//     Includes: katakana鈫抙iragana conversion, punctuation merging,
//     and reading filtering (only show for kanji words, skip particles/symbols)
// ============================================================

// Katakana 鈫?Hiragana conversion
function kataToHira(str) {
    if (!str) return '';
    return str.replace(/[\u30A1-\u30F6]/g, ch => {
        const code = ch.charCodeAt(0) - 0x60;
        return String.fromCharCode(code);
    });
}

// Check if a string contains kanji
function hasKanji(str) {
    return /[\u4E00-\u9FAF]/.test(str);
}

// Check if a string is only kana/symbols (no kanji)
function isKanaOrSymbol(str) {
    if (!str) return true;
    for (const ch of str) {
        const code = ch.charCodeAt(0);
        if (0x4E00 <= code && code <= 0x9FAF) return false;
    }
    return true;
}

// Punctuation that should merge with previous word
const PUNCTUATION_MERGE = new Set([
    '銆?, '銆?, '锛?, '锛?, '锛?, '锛?, '鈥?, '鈰?, '锝?, '锛?, '銆?, '銆?, '銆?,
    '!', '?', ',', '.', ';', ':', ')', ']', '}', '\u3001', '\u3002',
]);

// Punctuation that should attach to next word as prefix
const PUNCTUATION_PREFIX = new Set([
    '锝?, '锛?, '銆?, '銆?, '銆?, '(', '[', '{',
]);

// Helper: get POS tag (first level) from token, compatible with array or string format
function getPosTag(token) {
    const pos = token.partOfSpeech;
    if (Array.isArray(pos)) return pos[0] || '';
    if (typeof pos === 'string') return pos;
    return '';
}

// Helper: get POS detail (second level) from token, compatible with array or string format
function getPosDetail(token) {
    const pos = token.partOfSpeech;
    if (Array.isArray(pos)) return pos[1] || '';
    return '';
}

function mergePunctuationTokens(tokens) {
    if (tokens.length <= 1) return tokens;
    const result = [];
    let pendingPrefix = null;

    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        const surface = token.surface || '';
        const pos = getPosTag(token);

        // Skip pure whitespace tokens
        if (/^\s+$/.test(surface)) continue;

        // If this is a closing punctuation, merge with previous word
        if (PUNCTUATION_MERGE.has(surface) || pos === '瑁滃姪瑷樺彿' || pos === '瑷樺彿') {
            if (result.length > 0) {
                const prev = result[result.length - 1];
                prev.surface += surface;
                // Don't propagate reading for punctuation
                prev.tStartMs = Math.min(prev.tStartMs, token.tStartMs);
                // Clean dictionaryForm: strip trailing punctuation
                if (prev.dictionaryForm) {
                    prev.dictionaryForm = prev.dictionaryForm.replace(/[銆傘€侊紝锛庯紒锛熲€︹嫰锝ｏ級銆戙€嶃€??,.;:)\]}\u3001\u3002]+$/, '');
                }
            } else {
                result.push(token);
            }
            continue;
        }

        // If this is an opening bracket, save as prefix for next word
        if (PUNCTUATION_PREFIX.has(surface)) {
            pendingPrefix = token;
            continue;
        }

        // Normal word: attach pending prefix if any
        if (pendingPrefix) {
            token.surface = pendingPrefix.surface + token.surface;
            token.tStartMs = Math.min(pendingPrefix.tStartMs, token.tStartMs);
            pendingPrefix = null;
        }

        // POS-based merge rules (reference: subtitle-processor.js lines 797-816)
        if (result.length > 0) {
            const prevToken = result[result.length - 1];
            const prevPos = getPosTag(prevToken);
            const prevDetail = getPosDetail(prevToken);
            const curPos = getPosTag(token);
            const curDetail = getPosDetail(token);

            const prevIsKeiyoudoushiGokan = prevPos === '鍚嶈' && (prevDetail === '褰㈠鍕曡瑾炲构' || prevDetail === '銉娿偆褰㈠瑭炶獮骞?);

            // Rule 1: 鍔╁嫊瑭?after 鍕曡/褰㈠瑭?褰㈠鍕曡 (or 褰㈠鍕曡瑾炲构) 鈫?merge
            if (curPos === '鍔╁嫊瑭? && (['鍕曡', '褰㈠瑭?, '褰㈠鍕曡'].includes(prevPos) || prevIsKeiyoudoushiGokan)) {
                prevToken.surface += surface;
                prevToken.tStartMs = Math.min(prevToken.tStartMs, token.tStartMs);
                continue;
            }

            // Rule 3: 鍕曡 + 銇?銇?銇?(鎺ョ稓鍔╄) 鈫?merge
            const isTeParticle = curPos === '鍔╄' && curDetail === '鎺ョ稓鍔╄' && ['銇?, '銇?, '銇?].includes(surface);
            if (prevPos === '鍕曡' && isTeParticle) {
                prevToken.surface += surface;
                prevToken.tStartMs = Math.min(prevToken.tStartMs, token.tStartMs);
                continue;
            }

            // Rule 4: 鎺ュ熬杈?after 鍚嶈/鎺ラ牠杈?鈫?merge
            const isSuffix = curPos === '鎺ュ熬杈? || (curPos === '鍚嶈' && curDetail === '鎺ュ熬');
            if (isSuffix && ['鍚嶈', '鎺ラ牠杈?].includes(prevPos)) {
                prevToken.surface += surface;
                prevToken.tStartMs = Math.min(prevToken.tStartMs, token.tStartMs);
                continue;
            }

            // Rule 5: 鍔╁嫊瑭?after 鍔╁嫊瑭?鈫?merge
            if (curPos === '鍔╁嫊瑭? && prevPos === '鍔╁嫊瑭?) {
                prevToken.surface += surface;
                prevToken.tStartMs = Math.min(prevToken.tStartMs, token.tStartMs);
                continue;
            }
        }

        result.push(token);
    }

    // If there's a leftover prefix, attach to last word
    if (pendingPrefix && result.length > 0) {
        result[result.length - 1].surface += pendingPrefix.surface;
    }

    return result;
}

function tokenizeLineWords(text, lang, segmenter) {
    if (!text || !text.trim()) return [];

    const segments = segmenter.getWords(text, lang);
    const words = segments
        .filter(s => s.isWordLike || /[\u4E00-\u9FAF\u3040-\u309F\u30A0-\u30FF]/.test(s.segment))
        .map(s => s.segment);

    if (words.length > 0) return words;

    // Fallback: split by character for CJK, by space for others
    if (lang === 'ja' || lang === 'zh' || lang === 'zh-hans' || lang === 'yue') {
        return [...text].filter(c => c.trim());
    }
    return text.split(/\s+/).filter(w => w);
}

async function tokenizeLineWordsWithDetails(text, lang, segmenter, tStartMs, durationMs) {
    if (!text || !text.trim()) return [];

    // Priority 1: kuromoji tokenizer (gives POS, dictionaryForm, readingForm)
    try {
        const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE_HYBRID', text: text });
        if (resp?.tokens && resp.tokens.length > 0) {
            const rawTokens = resp.tokens;
            const totalChars = rawTokens.reduce((sum, t) => sum + [...(t.surface || t)].length, 0);
            let currentMs = tStartMs;

            let tokens = rawTokens.map(t => {
                const surface = t.surface || t;
                const charCount = [...surface].length;
                const wordDuration = totalChars > 0 ? (charCount / totalChars) * durationMs : durationMs / rawTokens.length;
                const wordStart = currentMs;
                currentMs += Math.round(wordDuration);
                const pos = t.pos || (t.partOfSpeech && t.partOfSpeech[0]) || '';
                const reading = t.reading || '';

                // Only set readingForm for kanji words that are not particles/symbols
                // Convert katakana reading to hiragana
                let readingForm = '';
                if (reading && hasKanji(surface) && !SKIP_POS_JA.has(pos)) {
                    readingForm = kataToHira(reading);
                    // Don't show reading if it's the same as surface (already hiragana)
                    if (readingForm === surface) readingForm = '';
                }

                return {
                    surface: surface,
                    readingForm: readingForm,
                    partOfSpeech: t.pos ? [t.pos] : (t.partOfSpeech || []),
                    tStartMs: wordStart,
                    dictionaryForm: t.dictionaryForm || t.basicForm || t.basic_form || t.base_form || surface,
                    isVocab: false,
                    vocabMeaning: '',
                    vocabLevel: '',
                    vocabReading: '',
                };
            });

            // Merge punctuation with adjacent words
            tokens = mergePunctuationTokens(tokens);

            return tokens;
        }
    } catch (e) {
        console.warn('[Player] Kuromoji tokenization failed, using Intl.Segmenter:', e);
    }

    // Priority 2: Intl.Segmenter (gives word boundaries, no POS/dictionaryForm)
    const surfaces = tokenizeLineWords(text, lang, segmenter);
    const totalChars = surfaces.reduce((sum, w) => sum + [...w].length, 0);
    let currentMs = tStartMs;
    let tokens = surfaces.map(w => {
        const charCount = [...w].length;
        const wordDuration = totalChars > 0 ? (charCount / totalChars) * durationMs : durationMs / surfaces.length;
        const wordStart = currentMs;
        currentMs += Math.round(wordDuration);
        return {
            surface: w,
            readingForm: '',
            partOfSpeech: [],
            tStartMs: wordStart,
            dictionaryForm: w,
            isVocab: false,
            vocabMeaning: '',
            vocabLevel: '',
            vocabReading: '',
        };
    });

    // Merge punctuation with adjacent words
    tokens = mergePunctuationTokens(tokens);

    return tokens;
}
const SKIP_POS_JA = new Set(['鍔╄', '瑁滃姪瑷樺彿', '瑷樺彿', '绌虹櫧', '鎺ュ熬杈?]);

const SKIP_WORDS_JA = new Set([
    '銇欍倠', '銇勩倠', '銇傘倠', '銇倠', '銇с亶銈?, '銇忋倠', '銇勩亸', '銇裤倠', '銇勩亞',
    '銇撱倢', '銇濄倢', '銇傘倢', '銇撱亾', '銇濄亾', '銇傘仢銇?, '銇撱仭銈?, '銇濄仭銈?, '銇傘仭銈?,
    '銇撱伄', '銇濄伄', '銇傘伄', '銇┿伄', '銇撱倱銇?, '銇濄倱銇?, '銇傘倱銇?,
    '銈忋仧銇?, '绉?, '銇傘仾銇?, '褰?, '褰煎コ',
    '銈傘伄', '銇撱仺', '銇ㄣ亾銈?, '銇ㄣ亶', '銇层仺', '銇俱亪', '銇亱', '銇嗐亪', '銇椼仧', '銇濄仺', '銈堛亾',
    '銇层仺銇?, '銇点仧銇?, '銇裤仯銇?, '銈堛仯銇?, '銇勩仱銇?, '銈€銇ｃ仱', '銇仾銇?, '銈勩仯銇?, '銇撱亾銇仱', '銇ㄣ亰',
    '涓€', '浜?, '涓?, '鍥?, '浜?, '鍏?, '涓?, '鍏?, '涔?, '鍗?,
    '鐧?, '鍗?, '涓?,
    '澶с亶銇?, '灏忋仌銇?, '闀枫亜', '鐭亜', '楂樸亜', '浣庛亜', '澶氥亜', '灏戙仾銇?, '鏂般仐銇?, '鍙ゃ亜',
    '鑹亜', '鎮亜', '鏃┿亜', '閬呫亜', '杩戙亜', '閬犮亜', '搴冦亜', '鐙亜', '鍘氥亜', '钖勩亜',
    '鏆戙亜', '瀵掋亜', '鏆栥亱銇?, '娑笺仐銇?, '鐢樸亜', '杈涖亜', '鑻︺亜', '閰搞仯銇便亜', '缇庡懗銇椼亜',
    '琛屻亸', '鏉ャ倠', '甯般倠', '瑕嬨倠', '鑱炪亸', '瑾個', '鏇搞亸', '瑭便仚', '椋熴伖銈?, '椋层個',
    '璨枫亞', '澹层倠', '浣溿倠', '浣裤亞', '鎸併仱', '寰呫仱', '绔嬨仱', '搴с倠', '姝┿亸', '璧般倠',
    '瀵濄倠', '璧枫亶銈?, '鍏ャ倠', '鍑恒倠', '闁嬨亼銈?, '闁夈倎銈?, '濮嬨伨銈?, '绲傘倧銈?,
    '鎬濄亞', '鐭ャ倠', '鏁欍亪銈?, '瀛︺伓', '缈掋亞', '鑰冦亪銈?, '鍒嗐亱銈?, '蹇樸倢銈?,
    '濂姐亶', '瀚屻亜', '涓婃墜', '涓嬫墜', '鍏冩皸', '澶т笀澶?, '缍洪簵',
    '浠婃棩', '鏄庢棩', '鏄ㄦ棩', '姣庢棩', '姣庨€?, '姣庢湀', '浠婂勾', '鍘诲勾', '鏉ュ勾',
    '鏈?, '鏄?, '澶?, '鍗堝墠', '鍗堝緦',
    '浜?, '鏃?, '鏈?, '骞?, '鏅?, '鍒?, '绉?,
    '澶?, '灏?, '涓?, '涓?, '涓?, '澶?, '鍓?, '寰?, '宸?, '鍙?,
    '浣?, '銇犮倢', '銇┿亾', '銇勩仱', '銇仠', '銇┿亞',
    '銇亜', '銇勩亜銇?, '銇濄亞銇с仚', '銇勩亜',
    '銇亜', '銇傘倠', '銇勩倠', '銇欍倠', '銇倠', '銇с亶銈?,
    '銇с仚', '銇俱仚', '銇с仐銇?, '銇俱仐銇?, '銇с伅銇亜', '銇俱仜銈?,
]);

async function annotateVocab(lines) {
    const levelSettings = await new Promise((resolve) => {
        chrome.storage.local.get('lrc_toolkit_settings', (result) => {
            resolve(result['lrc_toolkit_settings'] || {});
        });
    });

    const PUNCT_RE = /[銆傘€侊紝锛庯紒锛熲€︹嫰锝ｏ級銆戙€嶃€??,.;:)\]}\u3001\u3002銆屻€庯舰锛堛€?\[{]+/g;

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
            let result = await dictManager.lookup(lookupKey, 'ja', dictForm);
            if (!result && cleanSurface !== dictForm) {
                result = await dictManager.lookup(cleanSurface, 'ja', dictForm);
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
    console.log(`[Player] annotateVocab: totalWords=${totalWords}, lookups=${lookupCount}, vocabFound=${vocabCount}`);
}

// ============================================================
// 3. Intercept fetch() to handle backend API calls locally
//    When app.js calls fetch('/api/subtitles/process', ...),
//    we intercept it and return pure frontend parsed data.
// ============================================================
const originalFetch = window.fetch;
window.fetch = async function(url, options = {}) {
    const urlStr = typeof url === 'string' ? url : url.url;

    console.log('[Player fetch intercept]', urlStr, options.method);

    // Intercept: POST /api/subtitles/process
    if (urlStr.includes('/api/subtitles/process') && options.method?.toUpperCase() === 'POST') {
        console.log('[Player] Intercepted /api/subtitles/process, format:', typeof options.body === 'string' ? JSON.parse(options.body).format : options.body?.format);
        try {
            const body = typeof options.body === 'string' ? JSON.parse(options.body) : options.body;
            const { content, format, language, ...extras } = body;

            // Parse subtitle content
            let lines; // Final output lines (in subtitlesData format)
            let detectedLang = language;

            if (format === 'json3') {
                // JSON3 (YouTube): needs re-segmentation from character-level timestamps
                const parsedData = parseJson3(JSON.parse(content));
                if (!detectedLang || detectedLang === 'auto') {
                    detectedLang = detectLanguage(parsedData);
                }

                let segmentedData;
                try {
                    if (detectedLang === 'ja') {
                        // 鏂规A: kuromoji浼樺厛锛堟彁渚涜瘝鎬?鍘熷舰/璇婚煶锛夛紝鏃爇uromoji鏃跺洖閫€BudouX
                        let kuromojiReady = false;
                        try {
                            const statusResp = await chrome.runtime.sendMessage({ type: 'CHECK_STATUS' });
                            kuromojiReady = statusResp?.ready;
                        } catch (e) {}

                        if (kuromojiReady) {
                            try {
                                segmentedData = await segmentJapaneseSubtitlesAsync(parsedData, async (text) => {
                                    const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE_HYBRID', text: text });
                                    return resp?.tokens || null;
                                });
                            } catch (e) {
                                console.warn('[Player] Kuromoji segmentation failed, falling back to BudouX:', e);
                                try {
                                    segmentedData = segmentSubtitlesUnified(parsedData, detectedLang, subtitleSegmenter);
                                } catch (e2) {
                                    segmentedData = segmentJapaneseSubtitles(parsedData, null);
                                }
                            }
                        } else {
                            try {
                                segmentedData = segmentSubtitlesUnified(parsedData, detectedLang, subtitleSegmenter);
                            } catch (e) {
                                console.warn('[Player] BudouX segmentation failed, falling back:', e);
                                segmentedData = segmentJapaneseSubtitles(parsedData, null);
                            }
                        }
                    } else if (detectedLang === 'en') {
                        try {
                            segmentedData = segmentSubtitlesUnified(parsedData, detectedLang, subtitleSegmenter);
                        } catch (e) {
                            console.warn('[Player] Unified segmentation failed, falling back:', e);
                            segmentedData = segmentEnglishSubtitles(parsedData);
                        }
                    } else {
                        segmentedData = segmentSubtitlesUnified(parsedData, detectedLang, subtitleSegmenter);
                    }
                } catch (e) {
                    console.warn('[Player] All segmentation failed, using raw data:', e);
                    segmentedData = [];
                }

                // Add durationMs
                for (let i = 0; i < segmentedData.length; i++) {
                    if (i + 1 < segmentedData.length) {
                        segmentedData[i].durationMs = segmentedData[i + 1].tStartMs - segmentedData[i].tStartMs;
                    } else {
                        segmentedData[i].durationMs = 3000;
                    }
                }

                // Annotate vocab for Japanese (dictionary lookup)
                if (detectedLang === 'ja') {
                    await annotateVocab(segmentedData);
                }

                lines = convertLinesToSubtitlesData(segmentedData);
            } else {
                // SRT/VTT/ASS/LRC: already has proper line breaks and timing
                // Do NOT re-segment into lines 鈥?only tokenize words within each line
                let simpleParsed;
                if (format === 'srt') simpleParsed = parseSrt(content);
                else if (format === 'vtt') simpleParsed = parseVtt(content);
                else if (format === 'ass') simpleParsed = parseAss(content);
                else if (format === 'lrc') simpleParsed = parseLrc(content);
                else simpleParsed = parseSrt(content);

                if (!simpleParsed || simpleParsed.length === 0) {
                    return new Response(JSON.stringify({ detail: 'No subtitle data parsed' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
                }

                // Detect language from text content
                const allText = simpleParsed.map(l => l.text).join(' ');
                if (!detectedLang || detectedLang === 'auto') {
                    detectedLang = detectLanguageFromText(allText);
                }

                // Tokenize words within each line (preserve original line breaks & timing)
                const segmentedLines = [];
                for (const parsed of simpleParsed) {
                    const tStartMs = Math.round((parsed.startTime || 0) * 1000);
                    const tEndMs = Math.round((parsed.endTime || 0) * 1000);
                    const durationMs = Math.max(tEndMs - tStartMs, 100);
                    const text = parsed.text || '';

                    let words;
                    if (detectedLang === 'ja') {
                        // Japanese: try kuromoji first (gives POS, dictionaryForm), then Intl.Segmenter
                        words = await tokenizeLineWordsWithDetails(text, detectedLang, subtitleSegmenter, tStartMs, durationMs);
                    } else if (detectedLang === 'en') {
                        // English: split by spaces
                        const surfaces = text.split(/\s+/).filter(w => w);
                        const totalChars = surfaces.reduce((sum, w) => sum + w.length, 0);
                        let currentMs = tStartMs;
                        words = surfaces.map(w => {
                            const charCount = w.length;
                            const wordDuration = totalChars > 0 ? (charCount / totalChars) * durationMs : durationMs / surfaces.length;
                            const wordStart = currentMs;
                            currentMs += Math.round(wordDuration);
                            return {
                                surface: w,
                                readingForm: '',
                                partOfSpeech: ['EN'],
                                tStartMs: wordStart,
                                dictionaryForm: w.toLowerCase().replace(/[.,!?;:'"()\[\]{}]+$/, ''),
                                isVocab: false,
                                vocabMeaning: '',
                                vocabLevel: '',
                                vocabReading: '',
                            };
                        });
                    } else {
                        // Other: use Intl.Segmenter
                        const surfaces = tokenizeLineWords(text, detectedLang, subtitleSegmenter);
                        const totalChars = surfaces.reduce((sum, w) => sum + [...w].length, 0);
                        let currentMs = tStartMs;
                        words = surfaces.map(w => {
                            const charCount = [...w].length;
                            const wordDuration = totalChars > 0 ? (charCount / totalChars) * durationMs : durationMs / surfaces.length;
                            const wordStart = currentMs;
                            currentMs += Math.round(wordDuration);
                            return {
                                surface: w,
                                readingForm: '',
                                partOfSpeech: [],
                                tStartMs: wordStart,
                                dictionaryForm: w,
                                isVocab: false,
                                vocabMeaning: '',
                                vocabLevel: '',
                                vocabReading: '',
                            };
                        });
                    }

                    segmentedLines.push({
                        tStartMs: tStartMs,
                        durationMs: durationMs,
                        text: text,
                        words: words,
                    });
                }

                // Annotate vocab for Japanese (dictionary lookup)
                if (detectedLang === 'ja') {
                    await annotateVocab(segmentedLines);
                }

                lines = convertLinesToSubtitlesData(segmentedLines);
            }

            // Apply extras (translation, ruby, speaker, etc.)
            if (extras.translation_content) applyTranslationContent(lines, extras.translation_content);
            if (extras.ruby_content) applyRubyContent(lines, extras.ruby_content);
            if (extras.speaker_content) applySpeakerContent(lines, extras.speaker_content);
            if (extras.vocab_content) applyVocabContent(lines, extras.vocab_content);

            // Parse chapters
            let chapters = [];
            if (extras.chapter_content) chapters = parseChapterContent(extras.chapter_content);

            // Return in the same format as the backend API
            const responseData = {
                lines: lines,
                chapters: chapters,
                detected_language: detectedLang,
            };

            console.log('[Player] Returning', lines.length, 'lines, lang:', detectedLang, 'format:', format);
            return new Response(JSON.stringify(responseData), {
                status: 200,
                headers: { 'Content-Type': 'application/json' }
            });
        } catch (e) {
            console.error('[Player] Frontend subtitle processing failed:', e);
            return new Response(JSON.stringify({ detail: e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
        }
    }

    // Intercept: GET /api/ping (for OpenList connection test)
    if (urlStr.includes('/api/ping')) {
        return new Response(JSON.stringify({ data: { message: 'ok' } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
        });
    }

    // All other requests: pass through to original fetch
    return originalFetch.call(this, url, options);
};

// ============================================================
// 4. Import shared modules from the non-extension version
//    These scripts set globals on window (state, functions, etc.)
//    IMPORTANT: Import AFTER fetch intercept is set up, so that
//    any fetch calls during initialization are intercepted.
// ============================================================
import '../modules/state.js';
import '../modules/wordbook.js';

import { escapeRegExp } from '../modules/utils.js';
import { mediaEngine, setMediaEngine, setPlaybackRate, updateUI, updateVolumeIcon, setupSidebarScrollListeners, initPiPSettings, volumeSlider, muteBtn } from './modules/media-engine.js';
import { createMediaEngineAdapter } from './adapters/media-engine-adapter.js';
import { RemoteBridgeCoordinator } from '../modules/remote-bridge/hosting/remote-bridge-coordinator.js';
import { adapt as adaptRemoteRuntime } from '../modules/remote-bridge/hosting/remote-media-engine-adapter.js';
import { showTooltip, hideTooltip, highlightSameWords, toggleTooltipBookmark } from './modules/tooltip-bookmark.js';
import { _renderSubtitleCards, _initAfterDataLoaded, _setSubtitlesData, loadSubtitlesFromAPI, toggleEditMode, mediaUrlInput, repeatBtn, initSubtitleRender } from './modules/subtitle-render.js';
import { initSpeakerFilter } from './modules/speaker-filter.js';
import { initApp, setLayout, updateResizeHandleVisibility, stageElement, subtitlesContainer } from './modules/app-state.js';
import { initCards, initSubtitles, updateCardDOM, initGlobalScrollListeners, toggleRepeatMode, setRepeatInterval, initCardManagement } from './modules/card-management.js';
import { toggleDrawer, switchTab, setRepeatFromToolbar, clearAllHighlights, updateMediaInfo, handleMediaEnded, updateSubtitleHighlight, scrollToCard, initSubtitleNavigate } from './modules/subtitle-navigate.js';
import { applySearchFilter, generateOutline, updateMediaUrlDisplay, syncPiPBodyClasses, toggleChapterFilterMode, toggleChapterFilter, initSearchOutline } from './modules/search-outline.js';
import { toggleDocumentPiP, renderCCOverlay, setCCOverlayPosition, updateCCPositionForControls, bindGlobalCCSettings, updateCCOverlayContent, initCCOverlay } from './modules/cc-overlay.js';
import { toggleTheme, initTheme, toggleFullscreen } from './modules/theme-fullscreen.js';
import { parseSrt, parseVtt, parseAss, parseAssTime, parseLrc, parseChapterContent, parseLrcStyleContent, applyTranslationContent, applyRubyContent, applySpeakerContent, applyVocabContent, detectLanguageFromText, convertLinesToSubtitlesData, escapeHtml, detectSubtitleFormat, getFormat } from './modules/subtitle-parser.js';

// shared/study-list.js 鍏煎鎸傝浇锛坰tudy-list.js 閫氳繃 window 璁块棶杩欎簺鎺ュ彛锛?window.escapeRegExp = escapeRegExp;
window.applySearchFilter = applySearchFilter;
window.scrollToCard = scrollToCard;
Object.defineProperty(window, 'mediaEngine', { get: () => mediaEngine, configurable: true });

// 搴旂敤鍒濆鍖栵紙鎵€鏈夋ā鍧楀凡姹傚€煎畬姣曪紝DOM 宸插氨缁級
const playbackPort = createMediaEngineAdapter(mediaEngine);
initSubtitleRender({ playbackPort, initPiPSettingsFn: initPiPSettings });
initApp({ playbackPort });
initSubtitleNavigate({ playbackPort, muteBtn, volumeSlider, updateVolumeIcon, setupSidebarScrollListeners });
initSearchOutline({ playbackPort, setPlaybackRate, updateUI });
initCardManagement({ playbackPort });
initCCOverlay({ playbackPort });

// ============================================================
// 5. Extension-specific: Settings, OpenList, File Import
// ============================================================

// ============================================================
// 6. Settings
// ============================================================
async function loadAndApplySettings() {
    const result = await chrome.storage.local.get('lrc_toolkit_settings');
    const settings = result.lrc_toolkit_settings;
    if (!settings) return;
    if (settings.darkMode) {
        document.body.classList.add('dark-mode');
    }
    // Restore mask settings to global state (used by non-extension app.js)
    if (settings.speakerMaskMode !== undefined) {
        window.isSpeakerMaskMode = settings.speakerMaskMode;
        const cb = document.getElementById('speaker-mask-mode-checkbox');
        if (cb) cb.checked = settings.speakerMaskMode;
    }
    if (settings.speakerMaskMute !== undefined) {
        window.isMuteOnSpeakerMask = settings.speakerMaskMute;
        const cb = document.getElementById('speaker-mask-mute-checkbox');
        if (cb) cb.checked = settings.speakerMaskMute;
    }
    if (settings.maskShowReading !== undefined) {
        document.body.classList.toggle('mask-show-reading', settings.maskShowReading);
    }
}

// ============================================================
// 7. OpenList File Browser
// ============================================================
let _openListClient = null;
let _openListCurrentPath = '/';
let _openListSelectedFiles = [];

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

async function initOpenListClient() {
    const settings = await getOpenListSettings();
    _openListClient = new OpenListClient(settings.baseUrl, settings.token);
    if (!settings.token && settings.username) {
        try {
            const result = await _openListClient.login(settings.username, settings.password);
            const token = result?.data?.token || result?.token || '';
            if (token) {
                settings.token = token;
                chrome.storage.local.get('lrc_toolkit_settings', (res) => {
                    const s = res.lrc_toolkit_settings || {};
                    if (!s.localView) s.localView = {};
                    s.localView.openlistToken = token;
                    s.localView.openlistConnected = true;
                    chrome.storage.local.set({ lrc_toolkit_settings: s });
                });
            }
        } catch (e) {
            console.warn('[Player] OpenList login failed:', e);
        }
    }
    return _openListClient;
}

function isMediaFile(name) {
    const ext = name.split('.').pop().toLowerCase();
    return ['mp4', 'mkv', 'webm', 'avi', 'mov', 'mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'opus'].includes(ext);
}

function isSubtitleFile(name) {
    const ext = name.split('.').pop().toLowerCase();
    return ['srt', 'vtt', 'ass', 'lrc', 'json3', 'json'].includes(ext);
}

function isVideoFile(name) {
    const ext = name.split('.').pop().toLowerCase();
    return ['mp4', 'mkv', 'webm', 'avi', 'mov'].includes(ext);
}

function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
}

let _openListMode = 'media'; // 'media' or 'subtitle'

function openOpenListBrowser(mode = 'media') {
    _openListMode = mode;
    const existing = document.getElementById('openlist-browser-modal');
    if (existing) existing.remove();

    const modeLabel = mode === 'media' ? '濯掍綋鏂囦欢' : '瀛楀箷鏂囦欢';
    const overlay = document.createElement('div');
    overlay.id = 'openlist-browser-modal';
    overlay.className = 'openlist-modal-overlay';
    overlay.innerHTML = `
        <div class="openlist-modal">
            <div class="openlist-modal-header">
                <span class="openlist-modal-title">\u9009\u62e9${modeLabel}</span>
                <button class="openlist-modal-close" id="openlist-close-btn">\u00d7</button>
            </div>
            <div class="openlist-nav" id="openlist-nav"></div>
            <div class="openlist-file-list" id="openlist-file-list">
                <div class="openlist-loading">\u52a0\u8f7d\u4e2d...</div>
            </div>
            <div class="openlist-modal-footer">
                <div class="openlist-selection-info" id="openlist-selection-info">\u70b9\u51fb\u9009\u62e9\u6587\u4ef6</div>
                <button class="openlist-load-btn" id="openlist-load-btn" disabled>\u9009\u62e9</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    document.getElementById('openlist-close-btn').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

    _openListSelectedFiles = [];
    _openListCurrentPath = '/';
    openListNavigate('/');
}

async function openListNavigate(path) {
    _openListCurrentPath = path;
    const listEl = document.getElementById('openlist-file-list');
    const navEl = document.getElementById('openlist-nav');
    if (!listEl) return;

    listEl.innerHTML = '<div class="openlist-loading">\u52a0\u8f7d\u4e2d...</div>';

    const parts = path.split('/').filter(Boolean);
    let navHtml = `<span class="openlist-nav-path" data-path="/">/</span>`;
    let accumulated = '';
    for (const part of parts) {
        accumulated += '/' + part;
        navHtml += `<span class="openlist-nav-separator">/</span><span class="openlist-nav-path" data-path="${accumulated}">${part}</span>`;
    }
    navEl.innerHTML = navHtml;
    navEl.querySelectorAll('.openlist-nav-path').forEach(el => {
        el.addEventListener('click', () => openListNavigate(el.dataset.path));
    });

    try {
        if (!_openListClient) await initOpenListClient();
        const result = await _openListClient.listFiles(path);

        let items = [];
        if (result?.data?.content && Array.isArray(result.data.content)) {
            items = result.data.content;
        } else if (result?.content && Array.isArray(result.content)) {
            items = result.content;
        } else if (Array.isArray(result?.data)) {
            items = result.data;
        }

        if (items.length === 0) {
            listEl.innerHTML = `<div style="text-align:center;color:#6b7280;padding:40px 0;">姝ょ洰褰曚负锟?/div>`;
            return;
        }

        items.sort((a, b) => {
            if (a.is_dir && !b.is_dir) return -1;
            if (!a.is_dir && b.is_dir) return 1;
            return (a.name || '').localeCompare(b.name || '');
        });

        listEl.innerHTML = '';
        for (const item of items) {
            // Ensure item has a full path for getFileDetail
            if (!item.path) {
                item.path = _openListCurrentPath.replace(/\/$/, '') + '/' + item.name;
            }
            item.parentPath = _openListCurrentPath;

            const el = document.createElement('div');
            el.className = 'openlist-file-item';
            const icon = item.is_dir ? '馃搧' : (isMediaFile(item.name) ? '馃幀' : (isSubtitleFile(item.name) ? '馃搫' : '馃搸'));
            const sizeStr = item.size ? formatFileSize(item.size) : '';
            el.innerHTML = `
                <span class="openlist-file-icon">${icon}</span>
                <span class="openlist-file-name">${item.name}</span>
                ${sizeStr ? `<span class="openlist-file-size">${sizeStr}</span>` : ''}
            `;

            if (item.is_dir) {
                el.addEventListener('click', () => openListNavigate(item.path || (_openListCurrentPath + '/' + item.name)));
            } else {
                el.addEventListener('click', (evt) => {
                    if (evt.ctrlKey || evt.metaKey) {
                        // Multi-select: toggle this item
                        const idx = _openListSelectedFiles.findIndex(f => f.path === item.path);
                        if (idx >= 0) {
                            _openListSelectedFiles.splice(idx, 1);
                            el.classList.remove('selected');
                        } else {
                            _openListSelectedFiles.push(item);
                            el.classList.add('selected');
                        }
                    } else {
                        // Single select
                        listEl.querySelectorAll('.openlist-file-item').forEach(e => e.classList.remove('selected'));
                        el.classList.add('selected');
                        _openListSelectedFiles = [item];
                    }
                    updateOpenListSelectionInfo();
                });
            }
            listEl.appendChild(el);
        }
    } catch (e) {
        listEl.innerHTML = `<div class="openlist-error">鍔犺浇澶辫触: ${e.message}<br><small>璇风‘锟?OpenList 姝ｅ湪杩愯涓旇缃腑宸茶繛锟?/small></div>`;
    }
}

function updateOpenListSelectionInfo() {
    const info = document.getElementById('openlist-selection-info');
    const loadBtn = document.getElementById('openlist-load-btn');
    if (_openListSelectedFiles.length > 0) {
        const mediaCount = _openListSelectedFiles.filter(f => isMediaFile(f.name)).length;
        const subCount = _openListSelectedFiles.filter(f => isSubtitleFile(f.name)).length;
        const parts = [];
        if (mediaCount > 0) parts.push(`${mediaCount} 涓獟浣揱);
        if (subCount > 0) parts.push(`${subCount} 涓瓧骞昤);
        info.textContent = `宸查€夋嫨: ${parts.join(' + ')} (Ctrl+鐐瑰嚮澶氶€?`;
        loadBtn.disabled = false;
    } else {
        info.textContent = '鐐瑰嚮閫夋嫨鏂囦欢 (Ctrl+鐐瑰嚮澶氶€?';
        loadBtn.disabled = true;
    }
}

async function loadOpenListSelectedFiles() {
    if (_openListSelectedFiles.length === 0) return;

    const loadBtn = document.getElementById('openlist-load-btn');
    if (loadBtn) { loadBtn.disabled = true; loadBtn.textContent = '閫夋嫨涓?..'; }

    try {
        // Store selected files in state variables based on mode
        console.log('[Player] loadOpenListSelectedFiles, mode:', _openListMode, 'files:', JSON.stringify(_openListSelectedFiles.map(f => ({name: f.name, path: f.path, is_dir: f.is_dir}))));
        if (_openListMode === 'media') {
            const mediaFiles = _openListSelectedFiles.filter(f => isMediaFile(f.name));
            if (mediaFiles.length > 0) {
                _cloudMediaFile = mediaFiles[0];
            } else if (_openListSelectedFiles.length > 0) {
                // If no media file detected by extension, use the first selected file anyway
                _cloudMediaFile = _openListSelectedFiles[0];
            }
            if (_cloudMediaFile) {
                const statusEl = document.getElementById('media-cloud-status');
                if (statusEl) statusEl.textContent = _cloudMediaFile.name;
            }
        } else if (_openListMode === 'subtitle') {
            const subFiles = _openListSelectedFiles.filter(f => isSubtitleFile(f.name));
            if (subFiles.length > 0) {
                _cloudSubFile = subFiles[0];
            } else if (_openListSelectedFiles.length > 0) {
                _cloudSubFile = _openListSelectedFiles[0];
            }
            if (_cloudSubFile) {
                const statusEl = document.getElementById('sub-cloud-status');
                if (statusEl) statusEl.textContent = _cloudSubFile.name;
            }
        }

        // Close modal
        const modal = document.getElementById('openlist-browser-modal');
        if (modal) modal.remove();

    } catch (e) {
        console.error('[Player] OpenList selection error:', e);
        alert('閫夋嫨澶辫触: ' + e.message);
    } finally {
        if (loadBtn) { loadBtn.disabled = false; loadBtn.textContent = '閫夋嫨'; }
    }
}

// ============================================================
// 8. IndexedDB File Store (for receiving files from sidebar)
// ============================================================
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
                async get(key) {
                    return new Promise((res, rej) => {
                        const tx = db.transaction(FILE_STORE_OBJ, 'readonly');
                        const r = tx.objectStore(FILE_STORE_OBJ).get(key);
                        r.onsuccess = () => res(r.result);
                        r.onerror = rej;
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

async function loadFilesFromUrlParams() {
    const params = new URLSearchParams(window.location.search);
    const filesParam = params.get('files');
    if (!filesParam) return;

    try {
        const fileIds = JSON.parse(filesParam);
        const store = await openFileStore();

        for (const fileInfo of fileIds) {
            const file = await store.get(fileInfo.id);
            if (!file) {
                console.warn('[Player] File not found in IndexedDB:', fileInfo.id);
                continue;
            }

            if (fileInfo.type === 'media') {
                const objectUrl = URL.createObjectURL(file);
                const mediaType = isVideoFile(file.name) ? 'video' : 'audio';
                if (mediaEngine) {
                    let sourceInfo = null;
                    try {
                        const fileHash = await LearningDB.computeFileHash(file);
                        sourceInfo = {
                            source_type: LearningDB.SOURCE_TYPES.LOCAL,
                            source_id: fileHash,
                            source_meta: { title: file.name },
                            video_ref: { type: 'object_url' },
                        };
                    } catch (e) { console.warn('[LearningDB] computeFileHash failed:', e); }
                    loadMediaWithLearning(objectUrl, file.name, file, sourceInfo, false);
                }
                // 鏇存柊 #media-title 涓烘枃浠跺悕锛堝幓鎵╁睍鍚嶏級
                const titleEl = document.getElementById('media-title');
                if (titleEl) titleEl.textContent = file.name.replace(/\.[^/.]+$/, '');
            } else if (fileInfo.type === 'subtitle') {
                const text = await file.text();
                const ext = '.' + file.name.split('.').pop().toLowerCase();
                const format = { srt: 'srt', vtt: 'vtt', ass: 'ass', lrc: 'lrc', json3: 'json3', json: 'json3' }[ext.replace('.', '')] || 'srt';
                if (loadSubtitlesFromAPI) {
                    await loadSubtitlesFromAPI(text, format, 'auto', {});
                }
            }

            await store.delete(fileInfo.id);
        }
    } catch (e) {
        console.error('[Player] Failed to load files from URL params:', e);
    }
}

// ============================================================
// 9. Message Handler (receiving data from sidebar)
// ============================================================
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'LOAD_MEDIA') {
        const { mediaUrl, mediaType, fileName, sourceInfo, seekTo } = message.data;
        if (mediaUrl && mediaEngine) {
            loadMediaWithLearning(mediaUrl, fileName || 'Media', null, sourceInfo, false, seekTo);
            // 鏇存柊 #media-title
            if (fileName) {
                const titleEl = document.getElementById('media-title');
                if (titleEl) titleEl.textContent = fileName.replace(/\.[^/.]+$/, '');
            }
        }
        sendResponse({ success: true });
    }

    if (message.action === 'LOAD_RESTORE') {
        const { source_id } = message.data;
        (async () => {
            try {
                await LearningDB.init();
                const rec = await LearningDB.getRecord(source_id);
                const pairing = await LearningDB.getPairing(source_id);
                if (!pairing) {
                    sendResponse({ error: '閰嶅涓嶅瓨鍦? });
                    return;
                }
                const seekTo = rec?.position || 0;
                const videoRef = pairing.video_ref || {};

                if (pairing.source_type === LearningDB.SOURCE_TYPES.YOUTUBE) {
                    const videoId = pairing.source_id.replace(/^yt:/, '');
                    chrome.tabs.create({ url: `https://youtu.be/${videoId}` });
                    sendResponse({ success: true });
                    return;
                }

                if (videoRef.type === 'openlist_path') {
                    if (typeof window.restoreOpenlistPairing !== 'function') {
                        sendResponse({ error: 'OpenList 鎭㈠鍑芥暟鏈姞杞? });
                        return;
                    }
                    const ok = await window.restoreOpenlistPairing(pairing, seekTo);
                    if (ok) {
                        if (pairing.source_meta?.title) {
                            const titleEl = document.getElementById('media-title');
                            if (titleEl) titleEl.textContent = pairing.source_meta.title.replace(/\.[^/.]+$/, '');
                        }
                        await restoreCachedSubtitles(pairing);
                    }
                    sendResponse({ success: ok });
                    return;
                }

                if (videoRef.type === 'url') {
                    window.loadMediaWithLearning(
                        videoRef.url,
                        pairing.source_meta?.title || 'Media',
                        null,
                        {
                            source_type: pairing.source_type,
                            source_id: pairing.source_id,
                            source_meta: pairing.source_meta,
                            video_ref: pairing.video_ref,
                        },
                        false, seekTo
                    );
                    await restoreCachedSubtitles(pairing);
                    sendResponse({ success: true });
                    return;
                }

                if (videoRef.type === 'object_url') {
                    // Try to restore via FileSystemFileHandle
                    const fileHash = pairing.source_id; // local: source_id = file_hash
                    try {
                        const handleRecord = await LearningDB.getHandleByHash(fileHash);
                        if (handleRecord?.handle) {
                            const handle = handleRecord.handle;
                            // Check permission
                            const perm = await handle.queryPermission({ mode: 'read' });
                            if (perm !== 'granted') {
                                const reqPerm = await handle.requestPermission({ mode: 'read' });
                                if (reqPerm !== 'granted') {
                                    alert('宸叉嫆缁濇枃浠惰闂巿鏉冦€傝鐐瑰嚮"鍔犺浇"鎸夐挳閲嶆柊閫夋嫨鏈湴鏂囦欢銆?);
                                    sendResponse({ success: false });
                                    return;
                                }
                            }
                            const file = await handle.getFile();
                            const objectUrl = URL.createObjectURL(file);

                            // Update #media-title
                            if (pairing.source_meta?.title) {
                                const titleEl = document.getElementById('media-title');
                                if (titleEl) titleEl.textContent = pairing.source_meta.title.replace(/\.[^/.]+$/, '');
                                const statusEl = document.getElementById('media-local-status');
                                if (statusEl) { statusEl.textContent = file.name; statusEl.classList.add('has-file'); }
                            }

                            window.loadMediaWithLearning(objectUrl, pairing.source_meta?.title || file.name, file, {
                                source_type: pairing.source_type,
                                source_id: pairing.source_id,
                                source_meta: pairing.source_meta,
                                video_ref: pairing.video_ref,
                            }, false, seekTo);
                            await restoreCachedSubtitles(pairing);
                            sendResponse({ success: true });
                            return;
                        }
                    } catch (err) {
                        console.warn('[Player] Handle restore failed, fallback to manual:', err);
                    }
                    // Fallback: prompt user to re-select file
                    // loadMediaWithLearning will auto-restore position by matching source_id
                    alert('璇风偣鍑?鍔犺浇"鎸夐挳閲嶆柊閫夋嫨鏈湴鏂囦欢锛岀郴缁熶細鑷姩鎭㈠鍒颁笂娆℃挱鏀句綅缃?);
                    sendResponse({ success: true });
                    return;
                }

                sendResponse({ error: '涓嶆敮鎸佺殑瑙嗛寮曠敤绫诲瀷: ' + videoRef.type });
            } catch (e) {
                console.error('[Player] LOAD_RESTORE failed:', e);
                sendResponse({ error: e.message });
            }
        })();
        return true; // async sendResponse
    }
    if (message.action === 'LOAD_SUBTITLE') {
        if (message.data && loadSubtitlesFromAPI) {
            const data = message.data;
            // 鍏煎 startTime 鍜?timestamp 涓ょ灞炴€у悕
            if (Array.isArray(data) && data.length > 0 && (data[0].startTime !== undefined || data[0].timestamp !== undefined)) {
                const text = data.map(d => d.text).join('\n');
                loadSubtitlesFromAPI(text, 'srt', 'auto', {});
            }
        }
        sendResponse({ success: true });
    }
    return true;
});

// ============================================================
// 10. Bind data-action attributes (replacing inline onclick)
// ============================================================
function bindDataActions() {
    document.querySelectorAll('[data-action]').forEach(el => {
        const action = el.dataset.action;
        switch (action) {
            case 'toggle-theme':
                el.addEventListener('click', () => { if (toggleTheme) toggleTheme(); });
                break;
            case 'layout-top-bottom':
                el.addEventListener('click', () => { if (setLayout) setLayout('top-bottom'); });
                break;
            case 'layout-left-right':
                el.addEventListener('click', () => { if (setLayout) setLayout('left-right'); });
                break;
            case 'toggle-pip':
                el.addEventListener('click', () => { if (toggleDocumentPiP) toggleDocumentPiP(); });
                break;
            case 'toggle-drawer':
                el.addEventListener('click', () => { if (toggleDrawer) toggleDrawer(false); });
                break;
            case 'toggle-fullscreen':
                el.addEventListener('click', () => { if (toggleFullscreen) toggleFullscreen(); });
                break;
            case 'toggle-chapter-filter':
                el.addEventListener('click', () => { if (toggleChapterFilterMode) toggleChapterFilterMode(); });
                break;
            case 'toggle-filter':
                el.addEventListener('click', () => { toggleFilterSection(); });
                break;
            case 'switch-tab': {
                const tab = el.dataset.tab;
                el.addEventListener('click', () => { if (switchTab) switchTab(tab, el); });
                break;
            }
            case 'toggle-focus': {
                const target = el.dataset.target;
                el.addEventListener('click', () => { toggleFocusMode(el, target); });
                break;
            }
            case 'toggle-search': {
                const target = el.dataset.target;
                el.addEventListener('click', () => { toggleSearchBox(target); });
                break;
            }
        }
    });
}


// ============================================================
// 11a. Welcome Screen Setup
// ============================================================


// State for cloud-selected files
let _cloudMediaFile = null;
let _cloudSubFile = null;
let _mediaUrlValue = '';
let _pastedSubContent = '';

function setupWelcomeScreen() {
    const welcomeScreen = document.getElementById('welcome-screen');
    if (!welcomeScreen) return;

    // Media: cloud button -> open OpenList browser
    document.getElementById('media-cloud-btn')?.addEventListener('click', () => {
        openOpenListBrowser('media');
    });

    // Media: URL button -> show URL input overlay
    document.getElementById('media-url-btn')?.addEventListener('click', () => {
        document.getElementById('overlay-media-url').style.display = '';
        const input = document.getElementById('media-url-input');
        if (input) { input.value = _mediaUrlValue; input.focus(); }
    });

    // Subtitle: cloud button -> open OpenList browser
    document.getElementById('sub-cloud-btn')?.addEventListener('click', () => {
        openOpenListBrowser('subtitle');
    });

    // Subtitle: paste button -> show paste overlay
    document.getElementById('sub-paste-btn')?.addEventListener('click', () => {
        document.getElementById('overlay-sub-paste').style.display = '';
        const textarea = document.getElementById('subtitle-input');
        if (textarea) { textarea.value = _pastedSubContent; textarea.focus(); }
    });

    // Subtitle: music platform button -> show music search overlay
    document.getElementById('sub-music-btn')?.addEventListener('click', () => {
        document.getElementById('overlay-music-search').style.display = '';
    });

    // Music platform search functionality
    initMusicPlatformSearch();
    initCrossLyricOverlay();

    // Overlay close buttons
    welcomeScreen.querySelectorAll('[data-overlay-close]').forEach(btn => {
        btn.addEventListener('click', () => {
            btn.closest('.welcome-overlay').style.display = 'none';
        });
    });

    // Click overlay backdrop to close
    welcomeScreen.querySelectorAll('.welcome-overlay').forEach(overlay => {
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) overlay.style.display = 'none';
        });
    });

    // Media URL confirm
    document.getElementById('media-url-confirm')?.addEventListener('click', () => {
        _mediaUrlValue = document.getElementById('media-url-input')?.value?.trim() || '';
        const statusEl = document.getElementById('media-url-status');
        if (statusEl) statusEl.textContent = _mediaUrlValue ? '鉁? : '';
        document.getElementById('overlay-media-url').style.display = 'none';
    });

    // Subtitle paste confirm
    document.getElementById('sub-paste-confirm')?.addEventListener('click', () => {
        _pastedSubContent = document.getElementById('subtitle-input')?.value?.trim() || '';
        const statusEl = document.getElementById('sub-paste-status');
        if (statusEl) statusEl.textContent = _pastedSubContent ? '鉁? : '';
        document.getElementById('overlay-sub-paste').style.display = 'none';
    });

    // Auto-detect paste format hint
    const subTextarea = document.getElementById('subtitle-input');
    if (subTextarea) {
        subTextarea.addEventListener('input', () => {
            const hint = document.getElementById('paste-format-hint');
            if (hint) {
                const fmt = detectSubtitleFormat(subTextarea.value);
                hint.textContent = fmt ? `妫€娴嬪埌鏍煎紡: ${fmt.toUpperCase()}` : '';
            }
        });
    }

    // File input change -> display file name
    const fileInputs = {
        'file-lrc': 'sub-local-status',
        'file-media': 'media-local-status',
        'file-translation': 'file-translation-name',
        'file-ruby': 'file-ruby-name',
        'file-speaker': 'file-speaker-name',
        'file-chapter': 'file-chapter-name',
        'file-studylist': 'file-studylist-name',
    };
    for (const [inputId, nameId] of Object.entries(fileInputs)) {
        const input = document.getElementById(inputId);
        const nameEl = document.getElementById(nameId);
        if (input && nameEl) {
            input.addEventListener('change', () => {
                if (input.files.length > 0) {
                    nameEl.textContent = input.files[0].name;
                    nameEl.classList.add('has-file');
                } else {
                    nameEl.textContent = inputId === 'file-lrc' || inputId === 'file-media' ? '鏈€夋嫨' : '';
                    nameEl.classList.remove('has-file');
                }
            });
        }
    }

    // Drag & Drop on the whole welcome screen
    setupDragAndDrop();
}

// ============================================================
// 11b. Music Platform Search Integration
// ============================================================
let _currentMusicSource = 'netease';
let _isSearchingMusic = false;
let _searchAbortController = null; // 鐢ㄤ簬鍙栨秷姝ｅ湪杩涜鐨勬悳绱?let _pendingCrossLyricSong = null; // 鎷兼嫾涔? 缃戞槗浜戠己閫愬瓧鏃舵殏瀛樻瓕鏇蹭俊鎭?let _crossLyricCandidates = { qq: [], kugou: [] }; // 璺ㄥ钩鍙版悳绱㈢粨鏋滅紦瀛?
function initMusicPlatformSearch() {
    const searchInput = document.getElementById('music-search-input');
    const searchBtn = document.getElementById('music-search-btn');
    const resultsContainer = document.getElementById('music-search-results');
    const sourceTabs = document.querySelectorAll('.music-source-tab');

    // Source tab switching 鈥?鍙栨秷姝ｅ湪杩涜鐨勬悳绱?    sourceTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            if (_searchAbortController) {
                _searchAbortController.abort();
                _searchAbortController = null;
                _isSearchingMusic = false;
            }
            sourceTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            _currentMusicSource = tab.dataset.source;
            resultsContainer.innerHTML = '<div class="music-search-placeholder">杈撳叆鍏抽敭璇嶆悳绱㈡瓕鏇?/div>';
        });
    });

    // Search button click
    searchBtn?.addEventListener('click', performMusicSearch);

    // Enter key in search input
    searchInput?.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            performMusicSearch();
        }
    });
}

async function performMusicSearch() {
    const searchInput = document.getElementById('music-search-input');
    const resultsContainer = document.getElementById('music-search-results');
    const keyword = searchInput?.value?.trim();

    if (!keyword) return;

    if (_isSearchingMusic) return;
    _isSearchingMusic = true;

    // 鍒涘缓鏂扮殑 AbortController
    _searchAbortController = new AbortController();
    const signal = _searchAbortController.signal;

    resultsContainer.innerHTML = '<div class="music-search-loading">鎼滅储涓?..</div>';

    try {
        let songs = [];
        if (_currentMusicSource === 'netease') {
            songs = await NetEaseAPI.searchSongs(keyword, 1, 20, signal);
        } else if (_currentMusicSource === 'qq') {
            songs = await QQMusicAPI.searchSongs(keyword, 0, 1, signal);
        } else if (_currentMusicSource === 'kugou') {
            songs = await KugouAPI.searchSongs(keyword, 1, 20, signal);
        }

        console.log(`[Player] ${_currentMusicSource} search for "${keyword}": ${songs.length} results`, songs.slice(0, 2));

        if (signal.aborted) return;

        if (songs.length === 0) {
            resultsContainer.innerHTML = '<div class="music-search-empty">鏈壘鍒扮浉鍏虫瓕鏇?/div>';
            return;
        }

        renderMusicSearchResults(songs);
    } catch (error) {
        if (error.name === 'AbortError' || signal.aborted) return;
        console.error('Music search error:', error);
        resultsContainer.innerHTML = `<div class="music-search-error">鎼滅储澶辫触: ${error.message}</div>`;
    } finally {
        if (_searchAbortController === signal) {
            _searchAbortController = null;
        }
        _isSearchingMusic = false;
    }
}

function renderMusicSearchResults(songs) {
    const resultsContainer = document.getElementById('music-search-results');

    const html = songs.map(song => {
        const thumbUrl = song.albumPic || '';
        const fallback = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
        return `
        <div class="music-search-item" data-song-id="${song.id}" data-song-mid="${song.mid || ''}">
            <img class="music-search-item-thumb" src="${thumbUrl || fallback}" alt="" onerror="this.src='${fallback}'">
            <div class="music-search-item-info">
                <div class="music-search-item-title">${escapeHtml(song.name)}</div>
                <div class="music-search-item-artist">${escapeHtml(song.artists)}</div>
                <div class="music-search-item-album">${escapeHtml(song.album)}</div>
            </div>
            <button class="music-search-item-btn" data-action="load-song">鍔犺浇</button>
        </div>
    `}).join('');

    resultsContainer.innerHTML = html;

    // Add click handlers for load buttons
    resultsContainer.querySelectorAll('[data-action="load-song"]').forEach((btn, index) => {
        btn.addEventListener('click', () => loadMusicSong(songs[index]));
    });
}

async function loadMusicSong(song) {
    const loadBtn = document.querySelector(`[data-song-id="${song.id}"] .music-search-item-btn`);
    if (loadBtn) {
        loadBtn.textContent = '鍔犺浇涓?..';
        loadBtn.disabled = true;
    }

    try {
        let lyricData;
        let audioUrl = '';
        let lrcText = '';
        let verbatimLines = null; // YRC/QRC parsed lines with word-level timestamps

        if (song.source === 'netease') {
            // Get lyric and audio URL from NetEase
            const lyricResult = await NetEaseAPI.getLyric(song.id);
            lyricData = lyricResult;
            try {
                const audioUrls = await NetEaseAPI.getSongUrl([song.id]);
                audioUrl = audioUrls[song.id] || '';
            } catch (e) {
                console.warn('[Player] NetEase getSongUrl failed:', e.message);
            }

            // Try YRC first, then fall back to LRC
            const yrcLines = NetEaseAPI.parseYRC(lyricData.yrc);
            if (yrcLines.length > 0) {
                verbatimLines = yrcLines;
                // Also generate LRC text as fallback
                lrcText = yrcLines.map(line => {
                    const totalMs = line.startTime;
                    const min = Math.floor(totalMs / 60000);
                    const sec = Math.floor((totalMs % 60000) / 1000);
                    const ms = Math.round(totalMs % 1000);
                    return `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(ms).padStart(3, '0')}]${line.text}`;
                }).join('\n');
                console.log('[Player] Using YRC lyrics, lines:', yrcLines.length);
            } else {
                // Use raw LRC text directly
                lrcText = lyricData.lyric;
                console.log('[Player] Using LRC lyrics (no YRC), will prompt for cross-lyric');
                _pendingCrossLyricSong = song;
            }
        } else if (song.source === 'qq') {
            // Get lyric from QQ Music
            lyricData = await QQMusicAPI.getLyric(song.id, song.mid);

            // Try to get audio URL using mid (鐙珛 try-catch)
            try {
                if (song.mid) {
                    audioUrl = await QQMusicAPI.getSongUrl(song.mid);
                }
            } catch (e) {
                console.warn('[Player] QQ Music getSongUrl failed:', e.message);
            }

            // Try QRC first, then fall back to LRC
            const qrcLines = QQMusicAPI.parseQRC(lyricData.qrc);
            if (qrcLines.length > 0) {
                verbatimLines = qrcLines;
                lrcText = qrcLines.map(line => {
                    const totalMs = line.startTime;
                    const min = Math.floor(totalMs / 60000);
                    const sec = Math.floor((totalMs % 60000) / 1000);
                    const ms = Math.round(totalMs % 1000);
                    return `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(ms).padStart(3, '0')}]${line.text}`;
                }).join('\n');
                console.log('[Player] Using QRC lyrics, lines:', qrcLines.length);
            } else {
                lrcText = lyricData.lyric;
                console.log('[Player] Using LRC lyrics (no QRC)');
            }
        } else if (song.source === 'kugou') {
            // Get lyric from Kugou Music
            lyricData = await KugouAPI.getLyric(song.hash || song.id, song.duration);

            // Get audio URL (鐙珛 try-catch锛屾挱鏀鹃摼鎺ュけ璐ヤ笉闃绘姝岃瘝鍔犺浇)
            try {
                audioUrl = await KugouAPI.getSongUrl(song.hash || song.id, song.extra?.album_id);
            } catch (e) {
                console.warn('[Player] Kugou getSongUrl failed:', e.message);
            }

            // KRC is already decoded to plain text by getLyric
            if (lyricData.isKRC && lyricData.krc) {
                const krcLines = KugouAPI.parseKRC(lyricData.krc);
                if (krcLines.length > 0) {
                    verbatimLines = krcLines;
                    lrcText = krcLines.map(line => {
                        const totalMs = line.startTime;
                        const min = Math.floor(totalMs / 60000);
                        const sec = Math.floor((totalMs % 60000) / 1000);
                        const ms = Math.round(totalMs % 1000);
                        return `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(ms).padStart(3, '0')}]${line.text}`;
                    }).join('\n');
                } else {
                    lrcText = lyricData.lyric;
                }
            } else {
                lrcText = lyricData.lyric;
            }
        }

        if (!lrcText || lrcText.trim().length === 0) {
            throw new Error('No lyrics available for this song');
        }

        // Set media URL if available
        if (audioUrl) {
            window._mediaUrlValue = audioUrl;
            // Load media
            if (mediaEngine) {
                const sourceType = song.source === 'qq' ? LearningDB.SOURCE_TYPES.QQMUSIC
                    : song.source === 'kugou' ? LearningDB.SOURCE_TYPES.KUGOU
                    : LearningDB.SOURCE_TYPES.NETEASE;
                const sourceInfo = {
                    source_type: sourceType,
                    source_id: LearningDB.makeSourceId(sourceType, song.id),
                    source_meta: { title: song.name, artist: song.artists },
                    video_ref: { type: 'url', url: audioUrl },
                };
                loadMediaWithLearning(audioUrl, song.name, null, sourceInfo, false);
            }
        }

        // Update status
        const statusEl = document.getElementById('sub-music-status');
        if (statusEl) statusEl.textContent = '鉁?;

        // Close overlay
        document.getElementById('overlay-music-search').style.display = 'none';

        // Hide welcome screen
        const welcomeScreen = document.getElementById('welcome-screen');
        if (welcomeScreen) welcomeScreen.style.display = 'none';

        if (verbatimLines) {
            await applyVerbatimLines(verbatimLines, lyricData.translation);
        } else {
            // Regular LRC: go through the standard pipeline
            const extras = {};
            if (lyricData.translation) {
                console.log('[Player] QQ Music translation available, length:', lyricData.translation.length, 'preview:', lyricData.translation.slice(0, 200));
                extras.translation_content = lyricData.translation;
            }
            if (lyricData.transliteration) {
                extras.ruby_content = lyricData.transliteration;
            }
            await loadSubtitlesFromAPI(lrcText, 'lrc', 'auto', extras);

            // 鎷兼嫾涔? 缃戞槗浜戠己閫愬瓧鏃讹紝LRC 娓叉煋瀹屾垚鍚庢彁绀轰粠鍏朵粬骞冲彴鑾峰彇閫愬瓧姝岃瘝
            if (_pendingCrossLyricSong) {
                const pendingSong = _pendingCrossLyricSong;
                _pendingCrossLyricSong = null;
                openCrossLyricOverlay(pendingSong);
            }
        }

    } catch (error) {
        console.error('Failed to load music song:', error);
        alert(`鍔犺浇澶辫触: ${error.message}`);
    } finally {
        if (loadBtn) {
            loadBtn.textContent = '鍔犺浇';
            loadBtn.disabled = false;
        }
    }
}

/**
 * Apply verbatim (word-level timestamp) lyrics to the player.
 * Extracted from loadMusicSong so the cross-lyric flow (鎷兼嫾涔? can reuse it.
 * @param {Array} verbatimLines - parsed verbatim lines (YRC/QRC/KRC)
 * @param {string} translation - optional translation text
 */
async function applyVerbatimLines(verbatimLines, translation) {
    const allText = verbatimLines.map(l => l.text).join(' ');
    const detectedLang = detectLanguageFromText(allText);

    const segmentedLines = [];
    for (const line of verbatimLines) {
        const tStartMs = line.startTime;
        const tEndMs = line.endTime || (tStartMs + line.duration);
        const durationMs = Math.max(tEndMs - tStartMs, 100);
        const text = line.text || '';

        let words;
        if (detectedLang === 'ja') {
            words = await tokenizeVerbatimLine(text, line.words, tStartMs, detectedLang);
        } else if (detectedLang === 'en') {
            words = mapVerbatimWords(text, line.words, tStartMs);
        } else {
            words = line.words.map(w => ({
                surface: w.text || w.surface,
                readingForm: '',
                partOfSpeech: [],
                tStartMs: w.startTime,
                dDurationMs: w.duration,
                dictionaryForm: w.text || w.surface,
                isVocab: false,
                vocabMeaning: '',
                vocabLevel: '',
                vocabReading: '',
            }));
        }

        segmentedLines.push({
            tStartMs: tStartMs,
            durationMs: durationMs,
            text: text,
            words: words,
        });
    }

    if (detectedLang === 'ja') {
        await annotateVocab(segmentedLines);
    }

    const lines = convertLinesToSubtitlesData(segmentedLines);

    if (translation) {
        applyTranslationContent(lines, translation);
    }

    if (typeof _setSubtitlesData === 'function') {
        _setSubtitlesData(lines);
    }
    window.subtitlesData = lines;
    if (typeof _renderSubtitleCards === 'function') _renderSubtitleCards();
    if (typeof _initAfterDataLoaded === 'function') _initAfterDataLoaded();
}

// ============================================================
// 11d. 鎷兼嫾涔? 璺ㄥ钩鍙伴€愬瓧姝岃瘝鑾峰彇
// 鍦烘櫙: 缃戞槗浜戣兘鎾粯璐归煶棰戜絾甯哥己閫愬瓧(YRC) 鈫?浠?QQ/閰风嫍鑾峰彇 QRC/KRC 鏇挎崲
// 绗竴姝? 涓嶅仛鏃堕棿杞村榻愶紝鐩存帴鐢ㄥ鏂瑰钩鍙扮殑閫愬瓧鏃堕棿鎴?// ============================================================

/**
 * 鎵撳紑璺ㄥ钩鍙伴€愬瓧姝岃瘝寮圭獥骞惰嚜鍔ㄦ悳绱? * @param {Object} netEaseSong - 缃戞槗浜戞瓕鏇插璞?(鍚?name/artists)
 */
async function openCrossLyricOverlay(netEaseSong) {
    const overlay = document.getElementById('overlay-cross-lyric');
    if (!overlay) return;

    const keyword = `${netEaseSong.name} ${netEaseSong.artists || ''}`.trim();
    const keywordInput = document.getElementById('cross-lyric-keyword');
    if (keywordInput) keywordInput.value = keyword;

    overlay.style.display = '';
    await performCrossLyricSearch(keyword);
}

/**
 * 骞惰鎼滅储 QQ 闊充箰鍜岄叿鐙楋紝缂撳瓨缁撴灉
 */
async function performCrossLyricSearch(keyword) {
    const resultsEl = document.getElementById('cross-lyric-results');
    if (!resultsEl) return;

    resultsEl.innerHTML = '<div class="music-search-placeholder">姝ｅ湪鎼滅储 QQ 闊充箰鍜岄叿鐙?..</div>';

    try {
        const [qqResults, kugouResults] = await Promise.all([
            QQMusicAPI.searchSongs(keyword, 0, 3).catch(e => {
                console.warn('[CrossLyric] QQ search failed:', e);
                return [];
            }),
            KugouAPI.searchSongs(keyword, 1, 3).catch(e => {
                console.warn('[CrossLyric] Kugou search failed:', e);
                return [];
            })
        ]);

        _crossLyricCandidates = {
            qq: (qqResults || []).slice(0, 3),
            kugou: (kugouResults || []).slice(0, 3)
        };

        renderCrossLyricResults(_crossLyricCandidates);
    } catch (e) {
        console.error('[CrossLyric] search failed:', e);
        resultsEl.innerHTML = '<div class="music-search-placeholder">鎼滅储澶辫触锛岃閲嶈瘯</div>';
    }
}

/**
 * 娓叉煋璺ㄥ钩鍙伴€愬瓧姝岃瘝鍊欓€夌粨鏋? */
function renderCrossLyricResults(candidates) {
    const resultsEl = document.getElementById('cross-lyric-results');
    if (!resultsEl) return;

    const fallback = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';


    const renderSection = (label, color, songs, sourceKey) => {
        if (!songs || songs.length === 0) {
            return `<div class="cross-lyric-section">
                <div class="cross-lyric-section-header" style="color:${color}">${label}锛堟棤鍖归厤锛?/div>
            </div>`;
        }
        const items = songs.map(song => `
            <div class="music-search-item" data-cross-source="${sourceKey}" data-cross-id="${escapeHtml(String(song.id))}">
                <img class="music-search-item-thumb" src="${song.albumPic || fallback}" alt="" onerror="this.src='${fallback}'">
                <div class="music-search-item-info">
                    <div class="music-search-item-title">${escapeHtml(song.name)}</div>
                    <div class="music-search-item-artist">${escapeHtml(song.artists)}</div>
                    <div class="music-search-item-album">${escapeHtml(song.album)}</div>
                </div>
                <button class="music-search-item-btn" data-action="use-cross-lyric">鐢ㄦ閫愬瓧</button>
            </div>
        `).join('');
        return `<div class="cross-lyric-section">
            <div class="cross-lyric-section-header" style="color:${color}">${label}</div>
            ${items}
        </div>`;
    };

    const html =
        renderSection('QQ闊充箰', '#4dd0e1', candidates.qq, 'qq') +
        renderSection('閰风嫍闊充箰', '#ffb347', candidates.kugou, 'kugou');
    resultsEl.innerHTML = html;

    // 缁戝畾"鐢ㄦ閫愬瓧"鎸夐挳
    resultsEl.querySelectorAll('[data-action="use-cross-lyric"]').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const item = e.target.closest('.music-search-item');
            if (!item) return;
            const sourceKey = item.dataset.crossSource;
            const songId = item.dataset.crossId;
            const song = _crossLyricCandidates[sourceKey].find(s => String(s.id) === songId);
            if (!song) return;

            btn.textContent = '鑾峰彇涓?..';
            btn.disabled = true;
            try {
                const ok = await applyCrossVerbatim(song);
                if (ok) {
                    document.getElementById('overlay-cross-lyric').style.display = 'none';
                } else {
                    alert('鏈兘鑾峰彇璇ユ瓕鏇茬殑閫愬瓧姝岃瘝');
                }
            } catch (err) {
                console.error('[CrossLyric] apply failed:', err);
                alert(`鑾峰彇澶辫触: ${err.message}`);
            } finally {
                btn.textContent = '鐢ㄦ閫愬瓧';
                btn.disabled = false;
            }
        });
    });
}

/**
 * 鑾峰彇鎸囧畾骞冲彴姝屾洸鐨勯€愬瓧姝岃瘝骞跺簲鐢ㄥ埌鎾斁鍣? * @param {Object} song - 璺ㄥ钩鍙版瓕鏇插璞?(source: 'qq'|'kugou')
 * @returns {Promise<boolean>} 鏄惁鎴愬姛
 */
async function applyCrossVerbatim(song) {
    let crossVerbatim = null;
    let crossTranslation = '';

    if (song.source === 'qq') {
        const lyricData = await QQMusicAPI.getLyric(song.id, song.mid);
        const qrcLines = QQMusicAPI.parseQRC(lyricData.qrc);
        if (qrcLines.length > 0) {
            crossVerbatim = qrcLines;
            crossTranslation = lyricData.translation || '';
        }
    } else if (song.source === 'kugou') {
        const lyricData = await KugouAPI.getLyric(song.hash || song.id, song.duration);
        if (lyricData.isKRC && lyricData.krc) {
            const krcLines = KugouAPI.parseKRC(lyricData.krc);
            if (krcLines.length > 0) {
                crossVerbatim = krcLines;
            }
        }
    }

    if (!crossVerbatim || crossVerbatim.length === 0) {
        console.warn('[CrossLyric] no verbatim lyrics from', song.source, song.name);
        return false;
    }

    console.log(`[CrossLyric] applying verbatim from ${song.source}: ${song.name} (${crossVerbatim.length} lines)`);
    await applyVerbatimLines(crossVerbatim, crossTranslation);
    return true;
}

function initCrossLyricOverlay() {
    const overlay = document.getElementById('overlay-cross-lyric');
    if (!overlay) return;

    const closeBtn = overlay.querySelector('[data-overlay-close]');
    if (closeBtn) {
        closeBtn.addEventListener('click', () => { overlay.style.display = 'none'; });
    }

    const searchBtn = document.getElementById('cross-lyric-search-btn');
    const keywordInput = document.getElementById('cross-lyric-keyword');
    if (searchBtn && keywordInput) {
        const trigger = () => {
            const kw = keywordInput.value.trim();
            if (kw) performCrossLyricSearch(kw);
        };
        searchBtn.addEventListener('click', trigger);
        keywordInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') trigger();
        });
    }
}

/**
 * Tokenize a verbatim line using kuromoji, then merge with word-level timestamps
 * Kuromoji gives us proper word segmentation + readings
 * Verbatim timestamps give us precise timing per character/word
 */
async function tokenizeVerbatimLine(text, verbatimWords, lineStartMs, lang) {
    if (!text || !text.trim()) return [];

    // Try kuromoji first
    try {
        const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE_HYBRID', text: text });
        if (resp?.tokens && resp.tokens.length > 0) {
            const rawTokens = resp.tokens;

            // Build character-to-verbatim mapping
            const charMap = buildCharToVerbatimMap(verbatimWords, lineStartMs);

            // Map kuromoji tokens to verbatim timestamps
            let charIdx = 0;
            const words = rawTokens.map(t => {
                const surface = t.surface || t;
                const surfaceChars = [...surface];
                const startIdx = charIdx;
                const endIdx = charIdx + surfaceChars.length;

                // Get timestamp from verbatim data
                const wordStartMs = charMap[Math.min(startIdx, charMap.length - 1)]?.startMs || lineStartMs;
                const wordEndMs = charMap[Math.min(endIdx - 1, charMap.length - 1)]?.endMs || (wordStartMs + 500);

                charIdx = endIdx;

                const pos = t.pos || (t.partOfSpeech && t.partOfSpeech[0]) || '';
                const reading = t.reading || '';
                let readingForm = '';
                if (reading && hasKanji(surface) && !SKIP_POS_JA.has(pos)) {
                    readingForm = kataToHira(reading);
                    if (readingForm === surface) readingForm = '';
                }

                return {
                    surface: surface,
                    readingForm: readingForm,
                    partOfSpeech: t.pos ? [t.pos] : (t.partOfSpeech || []),
                    tStartMs: wordStartMs,
                    dDurationMs: wordEndMs - wordStartMs,
                    dictionaryForm: t.dictionaryForm || t.basic_form || surface,
                    isVocab: false,
                    vocabMeaning: '',
                    vocabLevel: '',
                    vocabReading: '',
                };
            });

            return mergePunctuationTokens(words);
        }
    } catch (e) {
        console.warn('[Player] Kuromoji tokenization failed for verbatim line, using verbatim words:', e);
    }

    // Fallback: use verbatim words directly
    return verbatimWords.map(w => ({
        surface: w.text || w.surface,
        readingForm: '',
        partOfSpeech: [],
        tStartMs: w.startTime,
        dDurationMs: w.duration,
        dictionaryForm: w.text || w.surface,
        isVocab: false,
        vocabMeaning: '',
        vocabLevel: '',
        vocabReading: '',
    }));
}

/**
 * Build a mapping from character index to verbatim timestamp
 */
function buildCharToVerbatimMap(verbatimWords, lineStartMs) {
    const charMap = [];
    for (const w of verbatimWords) {
        const surface = w.text || w.surface || '';
        const chars = [...surface];
        const startMs = w.startTime != null ? w.startTime : lineStartMs;
        const endMs = w.endTime != null ? w.endTime : (startMs + (w.duration || 500));
        const perCharMs = chars.length > 0 ? (endMs - startMs) / chars.length : 0;

        for (let i = 0; i < chars.length; i++) {
            charMap.push({
                char: chars[i],
                startMs: Math.round(startMs + perCharMs * i),
                endMs: Math.round(startMs + perCharMs * (i + 1)),
            });
        }
    }
    return charMap;
}

/**
 * Map space-split words to verbatim timestamps (for English)
 */
function mapVerbatimWords(text, verbatimWords, lineStartMs) {
    const surfaces = text.split(/\s+/).filter(w => w);
    const charMap = buildCharToVerbatimMap(verbatimWords, lineStartMs);

    let charIdx = 0;
    return surfaces.map(w => {
        const chars = [...w];
        const startIdx = charIdx;
        const endIdx = charIdx + chars.length;

        const wordStartMs = charMap[Math.min(startIdx, charMap.length - 1)]?.startMs || lineStartMs;
        const wordEndMs = charMap[Math.min(endIdx - 1, charMap.length - 1)]?.endMs || (wordStartMs + 500);

        charIdx = endIdx + 1; // +1 for the space

        return {
            surface: w,
            readingForm: '',
            partOfSpeech: ['EN'],
            tStartMs: wordStartMs,
            dDurationMs: wordEndMs - wordStartMs,
            dictionaryForm: w.toLowerCase().replace(/[.,!?;:'"()\[\]{}]+$/, ''),
            isVocab: false,
            vocabMeaning: '',
            vocabLevel: '',
            vocabReading: '',
        };
    });
}

// escapeHtml — moved to ./modules/subtitle-parser.js

// detectSubtitleFormat — moved to ./modules/subtitle-parser.js

// ============================================================
// 11c. Drag & Drop
// ============================================================

function setupDragAndDrop() {
    const welcomeScreen = document.getElementById('welcome-screen');
    if (!welcomeScreen) return;

    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(evt => {
        welcomeScreen.addEventListener(evt, (e) => { e.preventDefault(); e.stopPropagation(); });
    });

    welcomeScreen.addEventListener('dragenter', () => welcomeScreen.classList.add('drag-over'));
    welcomeScreen.addEventListener('dragover', () => welcomeScreen.classList.add('drag-over'));
    welcomeScreen.addEventListener('dragleave', (e) => {
        if (!welcomeScreen.contains(e.relatedTarget)) welcomeScreen.classList.remove('drag-over');
    });
    welcomeScreen.addEventListener('drop', (e) => {
        welcomeScreen.classList.remove('drag-over');
        handleDroppedFiles(e.dataTransfer.files);
    });
}

function handleDroppedFiles(fileList) {
    if (!fileList || fileList.length === 0) return;

    for (const file of fileList) {
        const name = file.name.toLowerCase();
        const ext = name.split('.').pop();

        if (isSubtitleFile(name)) {
            assignFileToInput(document.getElementById('file-lrc'), file);
            const nameEl = document.getElementById('sub-local-status');
            if (nameEl) { nameEl.textContent = file.name; nameEl.classList.add('has-file'); }
        } else if (isMediaFile(name)) {
            assignFileToInput(document.getElementById('file-media'), file);
            const nameEl = document.getElementById('media-local-status');
            if (nameEl) { nameEl.textContent = file.name; nameEl.classList.add('has-file'); }
        } else if (ext === 'txt') {
            if (name.includes('trans')) {
                assignFileToInput(document.getElementById('file-translation'), file);
                const el = document.getElementById('file-translation-name');
                if (el) { el.textContent = file.name; el.classList.add('has-file'); }
            } else if (name.includes('ruby') || name.includes('kana')) {
                assignFileToInput(document.getElementById('file-ruby'), file);
                const el = document.getElementById('file-ruby-name');
                if (el) { el.textContent = file.name; el.classList.add('has-file'); }
            } else if (name.includes('speaker')) {
                assignFileToInput(document.getElementById('file-speaker'), file);
                const el = document.getElementById('file-speaker-name');
                if (el) { el.textContent = file.name; el.classList.add('has-file'); }
            } else if (name.includes('chapter')) {
                assignFileToInput(document.getElementById('file-chapter'), file);
                const el = document.getElementById('file-chapter-name');
                if (el) { el.textContent = file.name; el.classList.add('has-file'); }
            } else if (name.includes('study') || name.includes('vocab')) {
                assignFileToInput(document.getElementById('file-studylist'), file);
                const el = document.getElementById('file-studylist-name');
                if (el) { el.textContent = file.name; el.classList.add('has-file'); }
            }
        }
    }
}

function assignFileToInput(input, file) {
    if (!input) return;
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
}

// ============================================================
// 11d. Load Button
// ============================================================
function setupLoadButton() {
    const loadBtn = document.getElementById('load-btn');
    if (!loadBtn) return;

    loadBtn.addEventListener('click', async () => {
        loadBtn.textContent = '鍔犺浇涓?..';
        loadBtn.disabled = true;

        try {
            const language = document.getElementById('lang-select')?.value || 'auto';

            // ---- Media source (priority: local > cloud > URL) ----
            const fileMedia = document.getElementById('file-media')?.files?.[0];
            if (fileMedia) {
                const mediaUrl = URL.createObjectURL(fileMedia);
                if (mediaEngine) {
                    let sourceInfo = null;
                    try {
                        const fileHash = await LearningDB.computeFileHash(fileMedia);
                        sourceInfo = {
                            source_type: LearningDB.SOURCE_TYPES.LOCAL,
                            source_id: fileHash,
                            source_meta: { title: fileMedia.name },
                            video_ref: { type: 'object_url' },
                        };
                    } catch (e) { console.warn('[LearningDB] computeFileHash failed:', e); }
                    loadMediaWithLearning(mediaUrl, fileMedia.name, fileMedia, sourceInfo, false);
                }
                // 鏇存柊 #media-title 涓烘枃浠跺悕锛堝幓鎵╁睍鍚嶏級锛屼緵鏀惰棌鏃朵娇鐢?                const titleEl = document.getElementById('media-title');
                if (titleEl) titleEl.textContent = fileMedia.name.replace(/\.[^/.]+$/, '');
            } else if (_cloudMediaFile) {
                if (!_openListClient) await initOpenListClient();
                // Build the full path: use item.path if available, otherwise construct from parent + name
                const mediaPath = _cloudMediaFile.path || (_cloudMediaFile.parentPath + '/' + _cloudMediaFile.name);
                console.log('[Player] Cloud media file:', _cloudMediaFile, 'resolved path:', mediaPath);
                const detail = await _openListClient.getFileDetail(mediaPath);
                let rawUrl = detail?.data?.raw_url || detail?.data?.url;
                console.log('[Player] Cloud media detail:', mediaPath, 'rawUrl:', rawUrl);

                if (rawUrl) {
                    // For Baidu CDN URLs, we need to resolve the 302 redirect first
                    // because declarativeNetRequest may not work for <video> element requests
                    const baiduPatterns = ['baidupcs.com', 'pcs.baidu.com', 'pan.baidu.com'];
                    const isOpenListRedirect = rawUrl.includes('127.0.0.1') || rawUrl.includes('localhost');

                    if (isOpenListRedirect || baiduPatterns.some(p => rawUrl.includes(p))) {
                        // Try to resolve the redirect via background proxy to get the real CDN URL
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
                                console.log('[Player] Resolved redirect:', rawUrl, '->', resolvedUrl);
                                rawUrl = resolvedUrl;
                            }
                        } catch (e) {
                            console.warn('[Player] Failed to resolve redirect, using original URL:', e);
                        }
                    }

                    if (rawUrl && mediaEngine) {
                        const sourceInfo = {
                            source_type: LearningDB.SOURCE_TYPES.OPENLIST,
                            source_id: LearningDB.makeSourceId(LearningDB.SOURCE_TYPES.OPENLIST, mediaPath),
                            source_meta: { title: _cloudMediaFile.name, path: mediaPath },
                            video_ref: { type: 'openlist_path', path: mediaPath },
                        };
                        loadMediaWithLearning(rawUrl, _cloudMediaFile.name, null, sourceInfo, false);
                    }
                }
            } else if (_mediaUrlValue) {
                const lowerUrl = _mediaUrlValue.toLowerCase();
                if (lowerUrl.includes('youtube.com') || lowerUrl.includes('youtu.be') ||
                    lowerUrl.includes('bilibili.com') || lowerUrl.includes('b23.tv')) {
                    chrome.runtime.sendMessage({ type: 'OPEN_REMOTE_VIDEO', url: _mediaUrlValue });
                    loadBtn.textContent = '鍔犺浇';
                    loadBtn.disabled = false;
                    return;
                }
                if (mediaEngine) {
                    const sourceInfo = {
                        source_type: LearningDB.SOURCE_TYPES.OPENLIST,
                        source_id: LearningDB.makeSourceId(LearningDB.SOURCE_TYPES.OPENLIST, _mediaUrlValue),
                        source_meta: { title: 'Media' },
                        video_ref: { type: 'url', url: _mediaUrlValue },
                    };
                    loadMediaWithLearning(_mediaUrlValue, 'Media', null, sourceInfo, false);
                }
            }

            // ---- Subtitle source (priority: local > cloud > paste) ----
            const fileLrc = document.getElementById('file-lrc')?.files?.[0];
            let lrcContent = null;
            let lrcFormat = null;

            if (fileLrc) {
                lrcContent = await fileLrc.text();
                lrcFormat = getFormat(fileLrc.name);
            } else if (_cloudSubFile) {
                if (!_openListClient) await initOpenListClient();
                const subPath = _cloudSubFile.path || (_cloudSubFile.parentPath + '/' + _cloudSubFile.name);
                console.log('[Player] Cloud subtitle file:', _cloudSubFile, 'resolved path:', subPath);
                const detail = await _openListClient.getFileDetail(subPath);
                const rawUrl = detail?.data?.raw_url || detail?.data?.url;
                if (rawUrl) {
                    // Try direct fetch first, then fall back to background proxy
                    try {
                        const resp = await fetch(rawUrl);
                        if (resp.ok) {
                            lrcContent = await resp.text();
                        } else {
                            throw new Error(`HTTP ${resp.status}`);
                        }
                    } catch (e) {
                        // Use background proxy - pass full URL as path with empty baseUrl
                        // background.js will use path directly if it starts with http
                        const resp = await new Promise((resolve, reject) => {
                            chrome.runtime.sendMessage({
                                type: 'OPENLIST_API', method: 'GET', path: rawUrl, baseUrl: 'DIRECT', token: '',
                            }, (response) => {
                                if (response?.error) reject(new Error(response.error));
                                else resolve(response);
                            });
                        });
                        lrcContent = resp?.data || '';
                    }
                    lrcFormat = getFormat(_cloudSubFile.name);
                }
            } else if (_pastedSubContent) {
                lrcContent = _pastedSubContent;
                lrcFormat = detectSubtitleFormat(lrcContent) || 'lrc';
            }

            if (lrcContent && lrcFormat) {
                // Read optional files
                const extras = {};
                const optFiles = {
                    translation_content: 'file-translation',
                    ruby_content: 'file-ruby',
                    speaker_content: 'file-speaker',
                    chapter_content: 'file-chapter',
                    vocab_content: 'file-studylist',
                };
                for (const [key, inputId] of Object.entries(optFiles)) {
                    const f = document.getElementById(inputId)?.files?.[0];
                    if (f) extras[key] = await f.text();
                }

                await loadSubtitlesFromAPI(lrcContent, lrcFormat, language, extras);

                // Persist parsed cues for future restore
                const _sid = mediaEngine?._currentSourceId;
                if (_sid && window.subtitlesData?.length > 0) {
                    try {
                        await LearningDB.init();
                        const cueCacheId = 'cues:' + _sid;
                        await LearningDB.putParsedCues(cueCacheId, lrcFormat, {
                            lines: window.subtitlesData,
                            language: window.currentLanguage,
                        });
                        const pairing = await LearningDB.getPairing(_sid);
                        if (pairing) {
                            await LearningDB.putPairing({
                                ...pairing,
                                subtitle_ref: { cue_cache_id: cueCacheId, format: lrcFormat },
                            });
                        }
                    } catch (e) { console.warn('[LearningDB] save cues failed:', e); }
                }
            }

            // Hide welcome screen if anything was loaded
            const hasMedia = fileMedia || _cloudMediaFile || _mediaUrlValue;
            const hasSub = (lrcContent && lrcFormat) || window.subtitlesData?.length > 0;
            if (hasMedia || hasSub) {
                const welcomeScreen = document.getElementById('welcome-screen');
                if (welcomeScreen) welcomeScreen.style.display = 'none';
            }
        } catch (e) {
            alert('鍔犺浇澶辫触: ' + e.message);
            console.error(e);
        } finally {
            loadBtn.textContent = '鍔犺浇';
            loadBtn.disabled = false;
        }
    });

    setupLocalFilePickerWithHandle();
}

// ============================================================
// 11d-bis. Local file picker with FileSystemFileHandle
//     Intercepts #file-media click to use showOpenFilePicker()
//     (Chrome 93+). Stores handle to IndexedDB for later restore.
//     Falls back to default <input type="file"> if API unavailable.
// ============================================================
async function setupLocalFilePickerWithHandle() {
    const fileMediaInput = document.getElementById('file-media');
    if (!fileMediaInput) return;

    if (typeof window.showOpenFilePicker !== 'function') {
        return; // API not supported, use default <input type="file">
    }

    fileMediaInput.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
            const [handle] = await window.showOpenFilePicker({
                types: [
                    {
                        description: 'Media',
                        accept: { 'video/*': ['.mp4', '.webm', '.mkv', '.avi', '.mov'], 'audio/*': ['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac'] },
                    },
                ],
                multiple: false,
            });
            const file = await handle.getFile();
            assignFileToInput(fileMediaInput, file);

            // Persist handle for future restore (keyed by file_hash)
            try {
                const fileHash = await LearningDB.computeFileHash(file);
                await LearningDB.putHandle({
                    handle_id: fileHash,
                    file_hash: fileHash,
                    handle,
                    file_name: file.name,
                    file_size: file.size,
                });
                console.log('[LRC Toolkit] Stored file handle for', file.name);
            } catch (err) {
                console.warn('[LRC Toolkit] Failed to store handle:', err);
            }

            // Update UI status
            const statusEl = document.getElementById('media-local-status');
            if (statusEl) { statusEl.textContent = file.name; statusEl.classList.add('has-file'); }
        } catch (err) {
            if (err.name === 'AbortError') return; // user cancelled
            console.error('[LRC Toolkit] showOpenFilePicker failed:', err);
            // Fallback: trigger default input behavior
            const newInput = fileMediaInput.cloneNode(true);
            fileMediaInput.parentNode.replaceChild(newInput, fileMediaInput);
            newInput.click();
        }
    });
}

// getFormat — moved to ./modules/subtitle-parser.js

// ============================================================
// Popup Menu Management for player.html
// ============================================================
function setupPlayerPopups() {
    // Close popups when clicking outside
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

    // Display Settings popup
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

    // Speed popup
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

    // CC popup
    const ccBtn = document.getElementById('cc-btn');
    const ccPopup = document.getElementById('cc-popup');
    if (ccBtn && ccPopup) {
        ccBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const wasVisible = ccPopup.classList.contains('show');
            document.querySelectorAll('.popup-menu').forEach(p => p.classList.remove('show'));
            if (!wasVisible) ccPopup.classList.add('show');
        });
    }

    // Speed slider
    const speedSlider = document.getElementById('speed-slider');
    const speedVal = document.getElementById('speed-val');
    if (speedSlider && mediaEngine) {
        speedSlider.addEventListener('input', () => {
            const speed = parseFloat(speedSlider.value);
            if (speedVal) speedVal.textContent = speed.toFixed(1) + 'x';
            if (mediaEngine && mediaEngine.setPlaybackRate) {
                mediaEngine.setPlaybackRate(speed);
            }
        });
    }

    // Reset speed button
    const resetSpeedBtn = document.getElementById('reset-speed-btn');
    if (resetSpeedBtn && speedSlider) {
        resetSpeedBtn.addEventListener('click', () => {
            speedSlider.value = 1;
            if (speedVal) speedVal.textContent = '1.0x';
            if (mediaEngine && mediaEngine.setPlaybackRate) {
                mediaEngine.setPlaybackRate(1);
            }
        });
    }

    // CC font size slider
    const ccFontSizeSlider = document.getElementById('cc-font-size-slider');
    const ccFontSizeVal = document.getElementById('cc-font-size-val');
    if (ccFontSizeSlider) {
        ccFontSizeSlider.addEventListener('input', () => {
            const size = parseInt(ccFontSizeSlider.value);
            if (ccFontSizeVal) ccFontSizeVal.textContent = size + 'px';
            // Apply CC font size
            document.documentElement.style.setProperty('--cc-font-size', size + 'px');
        });
    }
}

// ============================================================
// 11b. YouTube Mode (Migrated from Sidebar)
// ============================================================
async function initRemoteMode(urlParams) {
    const platform = urlParams.get('platform');
    const videoRefRaw = urlParams.get('videoRef');
    if (!platform || !videoRefRaw) {
        console.warn('[Player] Remote mode requires platform and videoRef params');
        return;
    }

    console.log(`[Player] Initializing remote mode: platform=${platform}`);

    const videoRef = {};
    if (platform === 'youtube') {
        videoRef.videoId = videoRefRaw;
    } else if (platform === 'bilibili') {
        if (videoRefRaw.startsWith('BV')) videoRef.bvid = videoRefRaw;
        else if (videoRefRaw.startsWith('av')) videoRef.avid = videoRefRaw.slice(2);
        else videoRef.bvid = videoRefRaw;
    }

    const coordinator = new RemoteBridgeCoordinator();
    const offState = coordinator.onState((state) => {
        console.log('[Player] Remote bridge state:', state.phase);
        if (state.phase === 'degraded') {
            console.warn('[Player] Remote bridge degraded:', state.mode, state.reason);
        }
    });

    const result = await coordinator.host({ platform, videoRef });
    if (result.status !== 'ok' && result.status !== 'degraded') {
        console.error('[Player] Remote bridge failed:', result.reason);
        offState();
        return;
    }

    const runtime = coordinator.getRuntime();
    if (!runtime) {
        console.error('[Player] No runtime available after host');
        offState();
        return;
    }

    const remoteMediaEngine = adaptRemoteRuntime(runtime);
    setMediaEngine(remoteMediaEngine);

    try {
        const transcriptRes = await runtime.getTranscript();
        console.log('[Player] Remote transcript result:', transcriptRes.status, transcriptRes.reason || '');
        if (transcriptRes.status === 'ok' && !transcriptRes.result.noSubtitle) {
            const transcript = transcriptRes.result;
            const firstVersion = transcript.versions?.[0];
            console.log('[Player] Remote subtitle versions:', transcript.versions?.length, 'cues:', firstVersion?.cues?.length);
            if (firstVersion?.cues?.length > 0) {
                const subtitlesData = firstVersion.cues.map((cue) => ({
                    start: cue.start,
                    end: cue.end,
                    text: cue.text,
                    language: firstVersion.language,
                }));
                if (typeof _setSubtitlesData === 'function') {
                    _setSubtitlesData(subtitlesData);
                }
                if (typeof _renderSubtitleCards === 'function') {
                    _renderSubtitleCards();
                }
            }
        }
    } catch (err) {
        console.warn('[Player] Failed to load remote subtitles:', err);
    }

    window.__remoteBridgeCoordinator = coordinator;
}

async function initYouTubeMode() {
    console.log('[Player] Initializing YouTube mode...');

    try {
        // Read migrated state from session storage
        const result = await chrome.storage.session.get('lrc_migrated_state');
        const migratedState = result.lrc_migrated_state;

        if (!migratedState || !migratedState.subtitlesData || migratedState.subtitlesData.length === 0) {
            console.warn('[Player] No migrated state found, falling back to normal mode');
            return;
        }

        // Clear the session storage to prevent stale data
        await chrome.storage.session.remove('lrc_migrated_state');

        // Create YouTube mediaEngine (similar to app.js)
        const ytTabId = migratedState.ytTabId;
        const ytMediaEngine = {
            type: 'youtube',
            _tabId: ytTabId,
            _currentTime: migratedState.currentTime || 0,
            _duration: 0,
            _paused: true,
            _volume: 1,
            _muted: false,
            _playbackRate: 1,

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
                    const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
                    if (player && player.playVideo) player.playVideo();
                });
                this._paused = false;
            },
            async pause() {
                await this._executeInMainWorld(() => {
                    const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
                    if (player && player.pauseVideo) player.pauseVideo();
                });
                this._paused = true;
            },
            async togglePlay() {
                if (this._paused) await this.play(); else await this.pause();
            },
            getCurrentTime() { return this._currentTime; },
            getDuration() { return this._duration; },
            isPaused() { return this._paused; },
            hasMedia() { return this._tabId !== null; },
            getVolume() { return this._volume; },
            getMuted() { return this._muted; },
            async setCurrentTime(time) {
                await this._executeInMainWorld((t) => {
                    const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
                    if (player && player.seekTo) player.seekTo(t, true);
                }, [time]);
                this._currentTime = time;
            },
            async seekTo(time) { await this.setCurrentTime(time); },
            async setVolume(vol) {
                await this._executeInMainWorld((v) => {
                    const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
                    if (player && player.setVolume) player.setVolume(Math.round(v * 100));
                }, [vol]);
                this._volume = vol;
            },
            async setMuted(muted) {
                await this._executeInMainWorld((m) => {
                    const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
                    if (player) { m ? player.mute() : player.unMute(); }
                }, [muted]);
                this._muted = muted;
            },
            async setPlaybackRate(rate) {
                await this._executeInMainWorld((r) => {
                    const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
                    if (player && player.setPlaybackRate) player.setPlaybackRate(r);
                }, [rate]);
                this._playbackRate = rate;
            },
            async refreshState() {
                const result = await this._executeInMainWorld(() => {
                    try {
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
                    this._currentTime = result.currentTime || 0;
                    this._duration = result.duration || 0;
                    this._paused = result.state !== 1;
                    this._volume = result.volume || 1;
                    this._muted = result.muted || false;
                }
            },
        };

        // Replace mediaEngine with YouTube engine via setter (ESM live binding)
        setMediaEngine(ytMediaEngine);
        // 鏍囪 YouTube 妯″紡锛屼緵 _detectMediaTypeForTooltip 璇嗗埆
        document.body.classList.add('youtube-mode');

        // Apply migrated subtitle data
        window.subtitlesData = migratedState.subtitlesData;
        if (typeof _setSubtitlesData === 'function') {
            _setSubtitlesData(migratedState.subtitlesData);
        }

        // Hide welcome screen, show subtitles
        const welcomeScreen = document.getElementById('welcome-screen');
        if (welcomeScreen) welcomeScreen.style.display = 'none';

        // Render subtitles
        if (typeof _renderSubtitleCards === 'function') _renderSubtitleCards();
        if (typeof _initAfterDataLoaded === 'function') _initAfterDataLoaded();

        // Update title
        const mediaTitle = document.getElementById('media-title');
        if (mediaTitle && migratedState.videoTitle) {
            mediaTitle.textContent = migratedState.videoTitle;
        }

        // Show the "move to sidebar" button
        const moveToSidebarBtn = document.getElementById('move-to-sidebar-btn');
        if (moveToSidebarBtn) moveToSidebarBtn.style.display = '';

        // Start time polling for YouTube
        setupYouTubeTimePolling(ytMediaEngine);

        // YouTube 鍐?pairing锛堜笉鍐?position锛孻ouTube 鍘熺敓"缁х画瑙傜湅"宸插鐞嗭級
        try {
            const videoId = migratedState.videoId;
            if (videoId) {
                const sourceId = LearningDB.makeSourceId(LearningDB.SOURCE_TYPES.YOUTUBE, videoId);
                const pairing = await LearningDB.findOrCreatePairing({
                    source_type: LearningDB.SOURCE_TYPES.YOUTUBE,
                    source_id: sourceId,
                    source_meta: { title: migratedState.videoTitle || document.title },
                    video_ref: { type: 'youtube', video_id: videoId, tab_id: ytTabId },
                });
                ytMediaEngine._currentSourceId = pairing.source_id;
                await LearningDB.putRecord({
                    source_id: pairing.source_id,
                    duration: ytMediaEngine._duration,
                    increment_play: true,
                });
            }
        } catch (e) {
            console.warn('[LearningDB] YouTube pairing failed:', e);
        }

        // Seek to saved position
        if (migratedState.currentTime && ytMediaEngine.hasMedia()) {
            ytMediaEngine.setCurrentTime(migratedState.currentTime);
        }

        // Apply CC state
        if (migratedState.ccActive && typeof window.activateCC === 'function') {
            window.activateCC();
        }

        console.log('[Player] YouTube mode initialized, lines:', migratedState.subtitlesData.length);
    } catch (e) {
        console.error('[Player] Failed to initialize YouTube mode:', e);
    }
}

function setupYouTubeTimePolling(ytEngine) {
    let lastActiveLineIndex = -1;

    async function poll() {
        if (!ytEngine.hasMedia()) return;

        await ytEngine.refreshState();

        const currentTime = ytEngine.getCurrentTime();
        const duration = ytEngine.getDuration();

        // Update seek bar
        const seekBar = document.getElementById('seek-bar');
        if (seekBar && duration > 0) {
            seekBar.value = (currentTime / duration) * 100;
        }

        // Update time display
        const timeDisplay = document.getElementById('time-display');
        if (timeDisplay) {
            const formatTime = (s) => {
                const m = Math.floor(s / 60);
                const sec = Math.floor(s % 60);
                return `${m}:${sec.toString().padStart(2, '0')}`;
            };
            timeDisplay.textContent = `${formatTime(currentTime)} / ${formatTime(duration)}`;
        }

        // Update active subtitle line
        if (window.subtitlesData && window.subtitlesData.length > 0) {
            const currentTimeMs = currentTime * 1000;
            let cardIndex = -1;
            for (let i = 0; i < window.subtitlesData.length; i++) {
                const line = window.subtitlesData[i];
                const start = line.timestamp != null ? line.timestamp : (line.startTime || 0) * 1000;
                const end = line.endTimestamp != null ? line.endTimestamp : (line.endTime || start + 5000) * 1000;
                if (currentTimeMs >= start && currentTimeMs <= end) {
                    cardIndex = i;
                    break;
                }
            }

            if (cardIndex !== lastActiveLineIndex) {
                lastActiveLineIndex = cardIndex;
                // Update active card styling
                document.querySelectorAll('.subtitle-card').forEach((card, idx) => {
                    card.classList.toggle('active', idx === cardIndex);
                });
                // Scroll to active card
                if (cardIndex >= 0) {
                    const activeCard = document.querySelectorAll('.subtitle-card')[cardIndex];
                    if (activeCard) {
                        activeCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }
                }
                // Update CC overlay
                if (typeof window._updateCC === 'function' && cardIndex >= 0) {
                    window._updateCC(window.subtitlesData[cardIndex]);
                }
            }
        }

        // Update play/pause button
        const playPauseBtn = document.getElementById('custom-play-btn');
        if (playPauseBtn) {
            const isPaused = ytEngine.isPaused();
            const icon = playPauseBtn.querySelector('.btn-icon');
            if (icon) {
                icon.textContent = isPaused ? '鈻? : '鈴?;
            }
        }
    }

    // Poll every 500ms
    setInterval(poll, 500);
    poll(); // Initial poll
}

// ============================================================
// 12. Initialization
// ============================================================
document.addEventListener('DOMContentLoaded', async () => {
    // Load settings
    await loadAndApplySettings();

    try { initSelectionToolbar(); } catch(e) { console.warn('[Player] selection toolbar init failed:', e); }
    try { _initPlayerTranslation({ playbackPort }); } catch(e) { console.warn('[Player] translate init failed:', e); }

    // Check for YouTube mode (migrated from sidebar)
    const urlParams = new URLSearchParams(window.location.search);
    const isYouTubeMode = urlParams.get('mode') === 'youtube';

    if (isYouTubeMode) {
        await initYouTubeMode();
    }

    // Check for remote bridge mode (remote-source-bridge)
    const isRemoteMode = urlParams.get('mode') === 'remote';
    if (isRemoteMode) {
        await initRemoteMode(urlParams);
    }

    // Load files from URL params (IndexedDB staging)
    await loadFilesFromUrlParams();

    // Bind data-action attributes
    bindDataActions();

    // Setup welcome screen (cards, drag & drop, file display)
    setupWelcomeScreen();

    // Setup Load button (local files panel)
    setupLoadButton();

    // Setup popup menus (speed, display settings, chapters, CC)
    setupPlayerPopups();

    // Setup recitation mask
    const recitationMaskCheckbox = document.getElementById('recitation-mask-checkbox');
    if (recitationMaskCheckbox) {
        recitationMaskCheckbox.addEventListener('change', function () {
            document.body.classList.toggle('recitation-mode', this.checked);
        });
    }

    // Setup mask-show-reading
    const maskReadingCheckbox = document.getElementById('mask-show-reading-checkbox');
    if (maskReadingCheckbox) {
        if (maskReadingCheckbox.checked) document.body.classList.add('mask-show-reading');
        else document.body.classList.remove('mask-show-reading');
        maskReadingCheckbox.addEventListener('change', (e) => {
            if (e.target.checked) document.body.classList.add('mask-show-reading');
            else document.body.classList.remove('mask-show-reading');
        });
    }

    // OpenList load button (event delegation for modal)
    document.addEventListener('click', (e) => {
        if (e.target.id === 'openlist-load-btn') {
            loadOpenListSelectedFiles();
        }
    });

    // Listen for settings changes
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && changes.lrc_toolkit_settings) {
            loadAndApplySettings();
        }
    });

    // "Move to sidebar" button (only visible in YouTube mode)
    const moveToSidebarBtn = document.getElementById('move-to-sidebar-btn');
    if (moveToSidebarBtn) {
        moveToSidebarBtn.addEventListener('click', async () => {
            // Serialize current state and save to session storage
            const exportState = {
                subtitlesData: window.subtitlesData || [],
                currentLanguage: window.currentLanguage || 'ja',
                videoId: window._ytVideoId || '',
                videoTitle: document.getElementById('media-title')?.textContent || '',
                ytTabId: mediaEngine?._tabId || null,
                currentTime: mediaEngine?.getCurrentTime?.() || 0,
                translationSettings: window.translationSettings || {},
                ccActive: document.body.classList.contains('cc-active') || false,
                chaptersData: window.chaptersData || [],
                isRubyVisible: window.isRubyVisible !== false,
                isTranslationVisible: window.isTranslationVisible !== false,
                source: 'player-tab',
                timestamp: Date.now()
            };

            await chrome.storage.session.set({ lrc_migrated_state: exportState });

            // Open sidepanel
            try {
                // Get the YouTube tab to open its sidepanel
                const ytTabId = mediaEngine?._tabId;
                if (ytTabId) {
                    await chrome.sidePanel.open({ tabId: ytTabId });
                }
                // Close this tab
                window.close();
            } catch (e) {
                console.error('[Player] Failed to move to sidebar:', e);
                alert('鏃犳硶鎵撳紑渚ц竟鏍忥紝璇锋墜鍔ㄦ墦寮€渚ц竟鏍忓悗鍒锋柊');
            }
        });
    }

    console.log('[Player] Extension player initialized');
});
