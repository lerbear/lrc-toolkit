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
// loadMediaWithLearning — moved to ./modules/media-loader.js (C6 batch 4)

// Expose to window for app.js restoreOpenlistPairing and options.js LOAD_RESTORE flow
window.loadMediaWithLearning = loadMediaWithLearning;

// Restore subtitles from parsed_cues cache (called by LOAD_RESTORE after media loads)
// restoreCachedSubtitles — moved to ./modules/media-loader.js (C6 batch 4)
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
// 2. Subtitle File Parsing (frontend parsers)
// ============================================================
// parseSrt — moved to ./modules/ (C6 extraction)

// parseVtt — moved to ./modules/ (C6 extraction)

// parseAss — moved to ./modules/ (C6 extraction)

// parseAssTime — moved to ./modules/ (C6 extraction)

// parseLrc — moved to ./modules/ (C6 extraction)

// parseChapterContent — moved to ./modules/ (C6 extraction)

// parseLrcStyleContent — moved to ./modules/ (C6 extraction)

// applyTranslationContent — moved to ./modules/ (C6 extraction)

// applyRubyContent — moved to ./modules/ (C6 extraction)

// applySpeakerContent — moved to ./modules/ (C6 extraction)

// applyVocabContent — moved to ./modules/ (C6 extraction)

// ============================================================
// 2b. Helper functions for subtitle format conversion
// ============================================================
// detectLanguageFromText — moved to ./modules/ (C6 extraction)

// Convert segmented lines (from parseJson3 + segmentation) to subtitlesData format
// This mirrors convertLinesToSubtitlesData in app.js
// convertLinesToSubtitlesData — moved to ./modules/ (C6 extraction)

// ============================================================
// 2c. Line-level Word Tokenization (for SRT/VTT/ASS/LRC)
//     Preserves original line breaks, only splits words within each line
//     Includes: katakana→hiragana conversion, punctuation merging,
//     and reading filtering (only show for kanji words, skip particles/symbols)
// ============================================================

// Katakana → Hiragana conversion
// kataToHira — moved to ./modules/ (C6 extraction)

// Check if a string contains kanji
// hasKanji — moved to ./modules/ (C6 extraction)

// Check if a string is only kana/symbols (no kanji)
// isKanaOrSymbol — moved to ./modules/ (C6 extraction)

// Punctuation that should merge with previous word
const PUNCTUATION_MERGE = new Set([
    '、', '。', '，', '．', '！', '？', '…', '⋯', '｣', '）', '】', '」', '』',
    '!', '?', ',', '.', ';', ':', ')', ']', '}', '\u3001', '\u3002',
]);

// Punctuation that should attach to next word as prefix
const PUNCTUATION_PREFIX = new Set([
    '｢', '（', '【', '「', '『', '(', '[', '{',
]);

// Helper: get POS tag (first level) from token, compatible with array or string format
// getPosTag — moved to ./modules/ (C6 extraction)

// Helper: get POS detail (second level) from token, compatible with array or string format
// getPosDetail — moved to ./modules/ (C6 extraction)

// mergePunctuationTokens — moved to ./modules/ (C6 extraction)

// tokenizeLineWords — moved to ./modules/ (C6 extraction)

// tokenizeLineWordsWithDetails — moved to ./modules/ (C6 extraction)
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

// annotateVocab — moved to ./modules/ (C6 extraction)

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
                        // 方案A: kuromoji优先（提供词性/原形/读音），无kuromoji时回退BudouX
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
                    await annotateVocab(segmentedData, dictManager);
                }

                lines = convertLinesToSubtitlesData(segmentedData);
            } else {
                // SRT/VTT/ASS/LRC: already has proper line breaks and timing
                // Do NOT re-segment into lines — only tokenize words within each line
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
                    await annotateVocab(segmentedLines, dictManager);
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
import { kataToHira, hasKanji, isKanaOrSymbol, getPosTag, getPosDetail, mergePunctuationTokens, tokenizeLineWords, tokenizeLineWordsWithDetails, annotateVocab } from './modules/subtitle-annotator.js';
import { applyVerbatimLines, tokenizeVerbatimLine, buildCharToVerbatimMap, mapVerbatimWords } from './modules/verbatim-lyric.js';
import { initMediaLoader, loadMediaWithLearning, restoreCachedSubtitles } from './modules/media-loader.js';
import { initPlayerSetup, loadAndApplySettings, getOpenListSettings, initOpenListClient, openOpenListBrowser, openListNavigate, updateOpenListSelectionInfo, loadOpenListSelectedFiles, openFileStore, loadFilesFromUrlParams, bindDataActions, setupWelcomeScreen, initMusicPlatformSearch, performMusicSearch, renderMusicSearchResults, loadMusicSong, openCrossLyricOverlay, performCrossLyricSearch, renderCrossLyricResults, applyCrossVerbatim, initCrossLyricOverlay, setupDragAndDrop, handleDroppedFiles, setupLoadButton, setupLocalFilePickerWithHandle, setupPlayerPopups, initRemoteMode, initYouTubeMode, setupYouTubeTimePolling } from './modules/player-setup.js';

// shared/study-list.js 兼容挂载（study-list.js 通过 window 访问这些接口）
window.escapeRegExp = escapeRegExp;
window.applySearchFilter = applySearchFilter;
window.scrollToCard = scrollToCard;
Object.defineProperty(window, 'mediaEngine', { get: () => mediaEngine, configurable: true });

// 应用初始化（所有模块已求值完毕，DOM 已就绪）
const playbackPort = createMediaEngineAdapter(() => mediaEngine);
initSubtitleRender({ playbackPort, initPiPSettingsFn: initPiPSettings });
initApp({ playbackPort });
initSubtitleNavigate({ playbackPort, muteBtn, volumeSlider, updateVolumeIcon, setupSidebarScrollListeners });
initSearchOutline({ playbackPort, setPlaybackRate, updateUI });
initCardManagement({ playbackPort });
initCCOverlay({ playbackPort });
initMediaLoader({ initRemoteMode, mediaEngine, LearningDB, _setSubtitlesData, _renderSubtitleCards, _initAfterDataLoaded });

const _state = {};
initPlayerSetup({
    FILE_STORE_DB, FILE_STORE_OBJ, KugouAPI, LearningDB, NetEaseAPI, OpenListClient, QQMusicAPI, RemoteBridgeCoordinator,
    _initAfterDataLoaded, _renderSubtitleCards, _setSubtitlesData, loadSubtitlesFromAPI, adaptRemoteRuntime, applyVerbatimLines, dictManager,
    assignFileToInput, detectSubtitleFormat, escapeHtml, formatFileSize, getFormat,
    isMediaFile, isSubtitleFile, isVideoFile, loadMediaWithLearning, loadSubtitlesFromAPI,
    mediaEngine, setLayout, setMediaEngine, setPlaybackRate, updateUI,
    updateSubtitleHighlight, updateMediaInfo,
    switchTab, toggleChapterFilterMode, toggleDocumentPiP, toggleDrawer, toggleFilterSection,
    toggleFocusMode, toggleFullscreen, toggleSearchBox, toggleTheme,
}, _state);

// ============================================================
// 5. Extension-specific: Settings, OpenList, File Import
// ============================================================

// ============================================================
// 6. Settings
// ============================================================
// loadAndApplySettings — moved to ./modules/player-setup.js (C6 batch 5+6)

// ============================================================
// 7. OpenList File Browser
// ============================================================
_state._openListClient = null;
_state._openListCurrentPath = '/';
_state._openListSelectedFiles = [];

// getOpenListSettings — moved to ./modules/player-setup.js (C6 batch 5+6)

// initOpenListClient — moved to ./modules/player-setup.js (C6 batch 5+6)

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

_state._openListMode = 'media'; // 'media' or 'subtitle'

// openOpenListBrowser — moved to ./modules/player-setup.js (C6 batch 5+6)

// openListNavigate — moved to ./modules/player-setup.js (C6 batch 5+6)

// updateOpenListSelectionInfo — moved to ./modules/player-setup.js (C6 batch 5+6)

// loadOpenListSelectedFiles — moved to ./modules/player-setup.js (C6 batch 5+6)

// ============================================================
// 8. IndexedDB File Store (for receiving files from sidebar)
// ============================================================
const FILE_STORE_DB = 'LrcToolkitFileStore';
const FILE_STORE_OBJ = 'files';

// openFileStore — moved to ./modules/player-setup.js (C6 batch 5+6)

// loadFilesFromUrlParams — moved to ./modules/player-setup.js (C6 batch 5+6)

// ============================================================
// 9. Message Handler (receiving data from sidebar)
// ============================================================
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'LOAD_MEDIA') {
        const { mediaUrl, mediaType, fileName, sourceInfo, seekTo } = message.data;
        if (mediaUrl && mediaEngine) {
            loadMediaWithLearning(mediaUrl, fileName || 'Media', null, sourceInfo, false, seekTo);
            // 更新 #media-title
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
                    sendResponse({ error: '配对不存在' });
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
                        sendResponse({ error: 'OpenList 恢复函数未加载' });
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
                                    alert('已拒绝文件访问授权。请点击"加载"按钮重新选择本地文件。');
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
                    alert('请点击"加载"按钮重新选择本地文件，系统会自动恢复到上次播放位置');
                    sendResponse({ success: true });
                    return;
                }

                sendResponse({ error: '不支持的视频引用类型: ' + videoRef.type });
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
            // 兼容 startTime 和 timestamp 两种属性名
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
// bindDataActions — moved to ./modules/player-setup.js (C6 batch 5+6)


// ============================================================
// 11a. Welcome Screen Setup
// ============================================================


// State for cloud-selected files
_state._cloudMediaFile = null;
_state._cloudSubFile = null;
_state._mediaUrlValue = '';
_state._pastedSubContent = '';

// setupWelcomeScreen — moved to ./modules/player-setup.js (C6 batch 5+6)

// ============================================================
// 11b. Music Platform Search Integration
// ============================================================
_state._currentMusicSource = 'netease';
_state._isSearchingMusic = false;
_state._searchAbortController = null; // 用于取消正在进行的搜索
_state._pendingCrossLyricSong = null; // 拼拼乐: 网易云缺逐字时暂存歌曲信息
_state._crossLyricCandidates = { qq: [], kugou: [] }; // 跨平台搜索结果缓存

// initMusicPlatformSearch — moved to ./modules/player-setup.js (C6 batch 5+6)

// performMusicSearch — moved to ./modules/player-setup.js (C6 batch 5+6)

// renderMusicSearchResults — moved to ./modules/player-setup.js (C6 batch 5+6)

// loadMusicSong — moved to ./modules/player-setup.js (C6 batch 5+6)

/**
 * Apply verbatim (word-level timestamp) lyrics to the player.
 * Extracted from loadMusicSong so the cross-lyric flow (拼拼乐) can reuse it.
 * @param {Array} verbatimLines - parsed verbatim lines (YRC/QRC/KRC)
 * @param {string} translation - optional translation text
 */
// applyVerbatimLines — moved to ./modules/ (C6 extraction)

// ============================================================
// 11d. 拼拼乐: 跨平台逐字歌词获取
// 场景: 网易云能播付费音频但常缺逐字(YRC) → 从 QQ/酷狗获取 QRC/KRC 替换
// 第一步: 不做时间轴对齐，直接用对方平台的逐字时间戳
// ============================================================

/**
 * 打开跨平台逐字歌词弹窗并自动搜索
 * @param {Object} netEaseSong - 网易云歌曲对象 (含 name/artists)
 */
// openCrossLyricOverlay — moved to ./modules/player-setup.js (C6 batch 5+6)

/**
 * 并行搜索 QQ 音乐和酷狗，缓存结果
 */
// performCrossLyricSearch — moved to ./modules/player-setup.js (C6 batch 5+6)

/**
 * 渲染跨平台逐字歌词候选结果
 */
// renderCrossLyricResults — moved to ./modules/player-setup.js (C6 batch 5+6)

/**
 * 获取指定平台歌曲的逐字歌词并应用到播放器
 * @param {Object} song - 跨平台歌曲对象 (source: 'qq'|'kugou')
 * @returns {Promise<boolean>} 是否成功
 */
// applyCrossVerbatim — moved to ./modules/player-setup.js (C6 batch 5+6)

// initCrossLyricOverlay — moved to ./modules/player-setup.js (C6 batch 5+6)

/**
 * Tokenize a verbatim line using kuromoji, then merge with word-level timestamps
 * Kuromoji gives us proper word segmentation + readings
 * Verbatim timestamps give us precise timing per character/word
 */
// tokenizeVerbatimLine — moved to ./modules/ (C6 extraction)

/**
 * Build a mapping from character index to verbatim timestamp
 */
// buildCharToVerbatimMap — moved to ./modules/ (C6 extraction)

/**
 * Map space-split words to verbatim timestamps (for English)
 */
// mapVerbatimWords — moved to ./modules/ (C6 extraction)

// escapeHtml — moved to ./modules/ (C6 extraction)

// ============================================================
// 11c. Subtitle Format Auto-Detection
// ============================================================
// detectSubtitleFormat — moved to ./modules/ (C6 extraction)

// ============================================================
// 11c. Drag & Drop
// ============================================================

// setupDragAndDrop — moved to ./modules/player-setup.js (C6 batch 5+6)

// handleDroppedFiles — moved to ./modules/player-setup.js (C6 batch 5+6)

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
// setupLoadButton — moved to ./modules/player-setup.js (C6 batch 5+6)

// ============================================================
// 11d-bis. Local file picker with FileSystemFileHandle
//     Intercepts #file-media click to use showOpenFilePicker()
//     (Chrome 93+). Stores handle to IndexedDB for later restore.
//     Falls back to default <input type="file"> if API unavailable.
// ============================================================
// setupLocalFilePickerWithHandle — moved to ./modules/player-setup.js (C6 batch 5+6)

// getFormat — moved to ./modules/ (C6 extraction)

// ============================================================
// Popup Menu Management for player.html
// ============================================================
// setupPlayerPopups — moved to ./modules/player-setup.js (C6 batch 5+6)

// ============================================================
// 11b. YouTube Mode (Migrated from Sidebar)
// ============================================================
// initRemoteMode — moved to ./modules/player-setup.js (C6 batch 5+6)

// initYouTubeMode — moved to ./modules/player-setup.js (C6 batch 5+6)

// setupYouTubeTimePolling — moved to ./modules/player-setup.js (C6 batch 5+6)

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
                alert('无法打开侧边栏，请手动打开侧边栏后刷新');
            }
        });
    }

    console.log('[Player] Extension player initialized');
});
