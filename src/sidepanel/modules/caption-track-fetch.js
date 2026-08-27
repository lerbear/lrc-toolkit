// ============================================================
// caption-track-fetch.js - 轨道获取/抓取/选择 UI/Web/YouTube 加载
// ============================================================

import { AppState, AppConstants, _log, _warn } from '../../modules/state.js';
import { parseJson3, detectLanguage, segmentJapaneseSubtitles, segmentJapaneseSubtitlesAsync, segmentEnglishSubtitles, segmentSubtitlesUnified } from '../../modules/subtitle-processor.js';
import { createSubtitleCard, formatTime, POS_COLORS, JLPT_COLORS } from '../../modules/ui-utils.js';
import { BATCH_SIZE, MAX_CARDS, COLOR_PALETTE, SCROLL_LOCK_TIME, SCROLL_THROTTLE, TIMING, RERENDER_COOLDOWN, filterState, posColors } from '../../modules/constants.js';
import { renderMarkdown, escapeRegExp, debounce } from '../../modules/utils.js';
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
import { state, OPTIONS_STORAGE_KEY, LANG_FLAGS, MEDIA_EXTENSIONS, SUBTITLE_EXTENSIONS, subtitlesContainer, SKIP_POS_JA, SKIP_WORDS_JA } from './sidepanel-shared.js';
import { processSubtitles, processXmlSubtitles, processBilibiliSubtitles } from './subtitle-format-parser.js';
import { _initAfterDataLoaded } from './subtitle-init.js';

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

