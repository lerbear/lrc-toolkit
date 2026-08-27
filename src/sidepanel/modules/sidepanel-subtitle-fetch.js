// ============================================================
// sidepanel-subtitle-fetch.js - Phase 6 extracted module
// ============================================================

import { AppState, AppConstants, _log, _warn } from '../../modules/state.js';
import { Wordbook } from '../../modules/wordbook.js';

import { parseJson3, detectLanguage, segmentJapaneseSubtitles, segmentJapaneseSubtitlesAsync, segmentEnglishSubtitles, segmentSubtitlesUnified } from '../../modules/subtitle-processor.js';
import { createSubtitleCard, formatTime, downloadFile, POS_COLORS, JLPT_COLORS } from '../../modules/ui-utils.js';
import { subtitleSegmenter } from '../../modules/subtitle-segmenter.js';
import * as LearningDB from '../../modules/learning-db.js';
import * as NetEaseAPI from '../../modules/netease-api.js';
import * as QQMusicAPI from '../../modules/qqmusic-api.js';
import * as KugouAPI from '../../modules/kugou-api.js';
import { BATCH_SIZE, MAX_CARDS, COLOR_PALETTE, SCROLL_LOCK_TIME, SCROLL_THROTTLE, TIMING, RERENDER_COOLDOWN, filterState, posColors } from '../../modules/constants.js';
import { renderMarkdown, insertMarkdownSyntax, simpleMarkdown, escapeRegExp, debounce } from '../../modules/utils.js';
import { _renderSubtitleCards, toggleEditMode } from '../../player/modules/subtitle-render.js';
import { initCards, initGlobalScrollListeners, initSubtitles, setRepeatInterval, toggleRepeatMode, updateCardDOM } from '../../player/modules/card-management.js';
import { clearAllHighlights, scrollToCard, setRepeatFromToolbar, switchTab, toggleDrawer, updateSubtitleHighlight } from '../../player/modules/subtitle-navigate.js';
import { generateOutline, isInFilteredChapter, mapFilteredToGlobalTime, mapGlobalToFilteredProgress, toggleChapterFilter, toggleChapterFilterMode, updateChapterStatus } from '../../player/modules/search-outline.js';
import { hideTooltip, highlightSameWords, showTooltip, toggleTooltipBookmark } from '../../player/modules/tooltip-bookmark.js';
import { initSpeakerFilter } from '../../player/modules/speaker-filter.js';

import { mediaEngine, executeInMainWorld, sendToTab, switchToYouTubeEngine } from './sidepanel-media-engine.js';
import { ccActive, activateCC, bindGlobalCCSettings } from './sidepanel-cc-inject.js';
import { findCompanionVideoTab } from './sidepanel-tab-migration.js';
import { setStatus, dictManager } from './sidepanel-chrome-bridge.js';
import { translateAllSubtitles, translationSettings } from './sidepanel-translate.js';
import { initChapters, initDynamicTags, renderFiltersSidepanel, showPlayer } from '../app.js';
import { state, OPTIONS_STORAGE_KEY, LANG_FLAGS, MEDIA_EXTENSIONS, SUBTITLE_EXTENSIONS, FILE_STORE_DB, FILE_STORE_OBJ, subtitlesContainer, SKIP_POS_JA, SKIP_WORDS_JA } from './sidepanel-shared.js';;

export let _sidepanelMusicSource = 'netease';

export async function getCaptionTracks(tabId) {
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

export async function fetchJson3(tabId, baseUrl, timedtextUrls, videoId, langCode) {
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

export async function processSubtitles(jsonData, lang) {
    // 将 languageCode 传入 parseJson3，避免字符检测误判
    const parseResult = parseJson3(jsonData, lang);
    if (!parseResult.wordsWithTime || parseResult.wordsWithTime.length === 0) {
        alert('未找到字幕内容');
        return;
    }

    if (lang === 'auto') lang = detectLanguage(parseResult);
    AppState.currentLanguage = lang;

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

    AppState.subtitlesData = convertLinesToSubtitlesData(lines);
    _renderSubtitleCards();
    _initAfterDataLoaded();
    showPlayer();

    // 自动翻译（YouTube 字幕，默认开启）
    if (translationSettings.autoTranslateYouTube && mediaEngine._tabId && AppState.subtitlesData.length > 0) {
        translateAllSubtitles(false);
    }

    if (mediaEngine._tabId && ccActive) {
        activateCC();
    }
}

export async function processXmlSubtitles(xmlText, lang) {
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
    AppState.currentLanguage = lang;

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

    AppState.subtitlesData = convertLinesToSubtitlesData(lines);
    _renderSubtitleCards();
    _initAfterDataLoaded();
    showPlayer();

    // 本地字幕不自动翻译，需要用户在 popup 手动点击翻译

    if (mediaEngine._tabId && ccActive) {
        activateCC();
    }
}

export async function processBilibiliSubtitles(jsonData, lang = 'auto') {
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
    AppState.currentLanguage = lang;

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

    // Convert to AppState.subtitlesData format
    AppState.subtitlesData = convertLinesToSubtitlesData(lines);
    _renderSubtitleCards();
    _initAfterDataLoaded();
    showPlayer();

    if (mediaEngine._tabId && ccActive) {
        activateCC();
    }
}

export async function segmentWithTokenizer(parseResult) {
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

export async function annotateVocab(lines) {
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
            let result = await dictManager.lookup(lookupKey, AppState.currentLanguage, dictForm);
            if (!result && cleanSurface !== dictForm) {
                result = await dictManager.lookup(cleanSurface, AppState.currentLanguage, dictForm);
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

export function convertLinesToSubtitlesData(lines) {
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

export function _initAfterDataLoaded() {
    if (!AppState.subtitlesData || AppState.subtitlesData.length === 0) return;

    try {
        initDynamicTags();
        initGlobalScrollListeners();
        generateOutline();
        renderFiltersSidepanel();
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
        if (Wordbook?.updateDashboard) {
            Wordbook?.updateDashboard();
        }
    } catch (e) {
        console.error("Init wordbook dashboard error:", e);
    }
}

export async function fetchBilibiliSubtitleTracksFromApi(tabId, trackData) {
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

export async function performSidepanelMusicSearch(keyword) {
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

export function escapeHtmlSidepanel(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export async function loadMusicLyricOnlyInSidepanel(song, btn) {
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

export async function _applyVerbatimLinesInSidepanel(verbatimLines, translation) {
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

    AppState.subtitlesData = convertLinesToSubtitlesData(segmentedLines);

    if (translation) {
        _applyTranslationContent(AppState.subtitlesData, translation);
    }

    _renderSubtitleCards();
    _initAfterDataLoaded();
    showPlayer();

    if (mediaEngine._tabId && ccActive) {
        activateCC();
    }
}

export function _buildCharToVerbatimMap(verbatimWords, lineStartMs) {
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

export function _kataToHira(str) {
    return str.replace(/[\u30A1-\u30F6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

export function _applyTranslationContent(lines, translationText) {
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

export async function loadSubtitleFromLrcText(text, title, translationText) {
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
    AppState.currentLanguage = lang;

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

    AppState.subtitlesData = convertLinesToSubtitlesData(lines);

    if (translationText) {
        _applyTranslationContent(AppState.subtitlesData, translationText);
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

export function _normalizeLang(code) {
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

export function _isChineseLang(code, name) {
    const lower = (code || '').toLowerCase();
    if (lower.startsWith('zh') || lower.startsWith('yue') || lower.startsWith('ai-zh')) return true;
    // B站 lan_doc (stored in name) may contain Chinese characters even if lan code is unusual
    if (name && /中文|簡體|繁體|简体|繁体/.test(name)) return true;
    return false;
}

export function _trackLabel(t) {
    const norm = _normalizeLang(t.languageCode);
    const flag = LANG_FLAGS[norm] || '📝';
    const isAI = t.kind === 1 || (t.name && t.name.includes('AI')) || (t.name && t.name.includes('自动'));
    const label = t.name || t.languageCode || 'Unknown';
    const suffix = isAI ? ' (AI)' : '';
    return `${flag} ${label}${suffix}`;
}

export function showTrackSelector(tracks, site) {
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

export async function loadWebSubtitles() {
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
        if (subtitleLoaded && translationTrack && AppState.subtitlesData.length > 0) {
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
                        for (let i = 0; i < AppState.subtitlesData.length; i++) {
                            const subStart = AppState.subtitlesData[i].timestamp;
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
                                AppState.subtitlesData[i].translation = transEntries[closestIdx].text;
                            }
                        }
                        _renderSubtitleCards();
                        _initAfterDataLoaded();
                        console.log('[LRC Toolkit] Translation track loaded:', AppState.subtitlesData.filter(s => s.translation).length, '/', AppState.subtitlesData.length, 'lines have translation');
                        setStatus('已加载翻译轨道');
                    }
                }
            } catch (e) {
                console.warn('[LRC Toolkit] Translation track failed:', e);
            }
        }

        // Machine translation (user chose "机翻" in track selector)
        if (subtitleLoaded && useMachineTranslation && AppState.subtitlesData.length > 0) {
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
                AppState.chaptersData = chapters.map((ch, idx) => ({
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

export async function loadYouTubeSubtitles() {
    return loadWebSubtitles();
}

export async function handleFileUpload(e) {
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
            AppState.subtitlesData = convertLinesToSubtitlesData(lines);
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
            AppState.subtitlesData = convertLinesToSubtitlesData(lines);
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
            AppState.subtitlesData = convertLinesToSubtitlesData(lines);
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

export function getFileExt(filename) {
    return filename.split('.').pop().toLowerCase();
}

export function isMediaFile(filename) {
    return MEDIA_EXTENSIONS.has(getFileExt(filename));
}

export function isSubtitleFile(filename) {
    return SUBTITLE_EXTENSIONS.has(getFileExt(filename));
}

export function isVideoFile(filename) {
    const ext = getFileExt(filename);
    return ['mp4', 'webm', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'm4v'].includes(ext);
}

export async function handleLocalFileImport(e) {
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

export async function openFileStore() {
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

export function parseSubtitleText(text, ext) {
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

export async function _tokenizeSubtitleLines(lines) {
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

export function _detectLangSimple(text) {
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

export function parseSrtOrVtt(text, format) {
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

export function parseLrc(text) {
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

export function parseAss(text) {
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

export function parseTimeString(str) {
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

export function parseAssTime(str) {
    const parts = str.split(':');
    if (parts.length !== 3) return 0;
    const h = parseInt(parts[0]) || 0;
    const m = parseInt(parts[1]) || 0;
    const secParts = parts[2].split('.');
    const s = parseInt(secParts[0]) || 0;
    const cs = secParts[1] ? parseInt(secParts[1].padEnd(2, '0')) : 0;
    return (h * 3600 + m * 60 + s) * 1000 + cs * 10;
}
