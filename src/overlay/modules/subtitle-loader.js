// ============================================================
// subtitle-loader.js — 字幕加载与归一化（overlay 专用）
// ============================================================
// design.md §2.2.2 E 节
// 职责：经 content-bridge 获取字幕轨道 → fetch JSON3 → 
//       shared 层 parseJson3 归一化 → 日语异步分词。
// ============================================================

import { parseJson3, segmentJapaneseSubtitles, segmentJapaneseSubtitlesAsync, detectLanguage } from '../../modules/subtitle-processor.js';
import { bilibiliJsonToJson3 } from '../../modules/subtitle-processor.js';
import { SubFetchLogger } from './sub-fetch-logger.js';

const FETCH_TIMEOUT = 15000;

export { SubFetchLogger };

export class SubtitleLoader {
    constructor() {
        this._tokenizeFn = null;
        this._logger = new SubFetchLogger();
    }

    get logger() {
        return this._logger;
    }

    setTokenizeFn(fn) {
        this._tokenizeFn = fn;
    }

    async pingMainWorld() {
        try {
            const result = await chrome.runtime.sendMessage({ type: 'OVERLAY_PING' });
            return result;
        } catch (e) {
            console.error('[SubtitleLoader] PING failed:', e);
            return null;
        }
    }

    async load(videoId, options = {}) {
        try {
            const tracks = await this._getCaptionTracks(videoId, options.site);
            if (!tracks || tracks.length === 0) {
                console.warn('[SubtitleLoader] 无可用字幕轨道');
                return [];
            }

            const track = this._selectTrack(tracks, options.language);
            if (!track) {
                console.warn('[SubtitleLoader] 未找到匹配的字幕轨道');
                return [];
            }

            const subtitleData = await this._fetchJson3(track, videoId);
            if (!subtitleData) {
                console.warn('[SubtitleLoader] 字幕数据获取失败');
                return [];
            }

            // 格式检测与归一化（design §2.1.3 A 状态机）
            this._logger.start('format-convert');
            let lines;

            if (subtitleData.body && !subtitleData.events) {
                // bilibili-json: 经 bilibiliJsonToJson3 归一化为 json3 → parseJson3 → segmentJapaneseSubtitles
                const json3Data = bilibiliJsonToJson3(subtitleData);
                const parseResult = parseJson3(json3Data, options.language || track.languageCode);
                if (!parseResult?.wordsWithTime?.length) {
                    this._logger.fail('format-convert', 'PARSE_EMPTY');
                    console.warn('[SubtitleLoader] 字幕解析结果为空');
                    return [];
                }
                const segmentedLines = segmentJapaneseSubtitles(parseResult, null);
                lines = (segmentedLines || []).map(line => ({
                    timestamp: line.tStartMs || 0,
                    text: line.text || '',
                    words: (line.words || []).map(w => ({ timestamp: w.tStartMs || 0, surface: w.surface || '', reading: w.readingForm || w.reading || '' })),
                }));
                this._logger.ok('format-convert', { from: 'bilibili-json', lines: lines.length });
            } else if (subtitleData.events) {
                // json3: 经 parseJson3 → segmentJapaneseSubtitles 分段
                const parseResult = parseJson3(subtitleData, options.language || track.languageCode);
                if (!parseResult?.wordsWithTime?.length) {
                    this._logger.fail('format-convert', 'PARSE_EMPTY');
                    console.warn('[SubtitleLoader] 字幕解析结果为空');
                    return [];
                }
                const lang = detectLanguage(parseResult);
                const segmentedLines = segmentJapaneseSubtitles(parseResult, null);
                lines = (segmentedLines || []).map(line => ({
                    timestamp: line.tStartMs || 0,
                    text: line.text || '',
                    words: (line.words || []).map(w => ({ timestamp: w.tStartMs || 0, surface: w.surface || '', reading: w.readingForm || w.reading || '' })),
                }));
                this._logger.ok('format-convert', { from: 'json3', lines: lines.length, lang });
                if (lang === 'ja' && this._tokenizeFn) this._segmentAsync(parseResult, lang);
            } else {
                this._logger.fail('format-convert', 'OVERLAY_CONTENT_FORMAT_UNKNOWN');
                console.warn('[SubtitleLoader] 未知字幕格式');
                return [];
            }

            if (!lines || lines.length === 0) {
                console.warn('[SubtitleLoader] 字幕分段结果为空');
                return [];
            }

            console.log(`[SubtitleLoader] 解析完成: ${lines.length} 行`);
            return lines;
        } catch (e) {
            console.error('[SubtitleLoader] 加载失败:', e);
            return [];
        }
    }

    async _getCaptionTracks(videoId, site) {
        console.log(`[SubtitleLoader] 请求字幕轨道 via BG: videoId=${videoId}, site=${site}`);
        const response = await this.getCaptionTracksDebug(videoId, site);
        console.log('[SubtitleLoader] 完整响应:', JSON.stringify(response));
        return response?.tracks || [];
    }

    async getCaptionTracksDebug(videoId, site) {
        const response = await chrome.runtime.sendMessage({ type: 'OVERLAY_GET_CAPTION_TRACKS' });
        const tracks = response?.tracks || [];

        // 轨道为空且有 bvid/aid → 经 BG SW 代理补全（content.js MAIN world fetch CORS 失败场景）
        if (tracks.length === 0 && (response?.bvid || response?.aid)) {
            console.log('[SubtitleLoader] content.js 返回空轨道，尝试 BG SW 代理补全');
            const fallbackTracks = await this._fetchTracksViaBgSw({
                bvid: response?.bvid,
                aid: response?.aid,
                cid: response?.cid || 0,
            });
            if (fallbackTracks.length > 0) {
                return {
                    ...response,
                    tracks: fallbackTracks,
                    debugInfo: { ...response?.debugInfo, fallbackUsed: true, fallbackTrackCount: fallbackTracks.length },
                };
            }
        }

        return response;
    }

    _normalizeBilibiliUrl(url) {
        if (!url) return '';
        if (url.startsWith('//')) return 'https:' + url;
        if (url.startsWith('/')) return 'https://api.bilibili.com' + url;
        return url;
    }

    _mapBilibiliSubtitleList(list) {
        if (!Array.isArray(list)) return [];
        return list.map(item => ({
            languageCode: item.lan || item.languageCode || 'auto',
            name: item.lan_doc || item.name || item.lan || 'Bilibili subtitle',
            url: this._normalizeBilibiliUrl(item.subtitle_url || item.subtitle_url_v2 || item.url),
            kind: item.type || '',
            id: item.id || item.id_str || '',
        })).filter(item => item.url);
    }

    async _fetchTracksViaBgSw(trackMeta) {
        const { bvid, aid, cid } = trackMeta;
        if (!bvid && !aid) return [];

        let currentCid = cid || 0;

        // 第一级：view API（cid 为 0 时获取 cid 与 subtitle.list）
        if (!currentCid) {
            this._logger.start('track-fetch-view');
            try {
                const viewParams = new URLSearchParams();
                if (bvid) viewParams.set('bvid', bvid);
                else if (aid) viewParams.set('aid', String(aid));
                const viewUrl = 'https://api.bilibili.com/x/web-interface/view?' + viewParams.toString();
                const bgResp = await chrome.runtime.sendMessage({
                    type: 'BILIBILI_FETCH',
                    url: viewUrl,
                    credentials: 'include',
                });
                if (bgResp?.ok && bgResp?.text) {
                    const json = JSON.parse(bgResp.text);
                    currentCid = json?.data?.cid || 0;
                    const subtitleList = json?.data?.subtitle?.list || [];
                    const tracks = this._mapBilibiliSubtitleList(subtitleList);
                    if (tracks.length > 0) {
                        this._logger.ok('track-fetch-view', { cid: currentCid, trackCount: tracks.length });
                        return tracks;
                    }
                    this._logger.fail('track-fetch-view', 'NO_TRACKS_IN_VIEW', { cid: currentCid });
                } else {
                    this._logger.fail('track-fetch-view', 'VIEW_API_FAILED', { error: bgResp?.error });
                }
            } catch (e) {
                this._logger.fail('track-fetch-view', 'OVERLAY_TRACK_PARSE_FAILED', { error: e.message });
            }
        }

        // 第二级：player/wbi/v2
        if (currentCid) {
            this._logger.start('track-fetch-wbi');
            try {
                const wbiParams = new URLSearchParams();
                if (aid) wbiParams.set('aid', String(aid));
                if (bvid) wbiParams.set('bvid', bvid);
                wbiParams.set('cid', String(currentCid));
                const wbiUrl = 'https://api.bilibili.com/x/player/wbi/v2?' + wbiParams.toString();
                const bgResp = await chrome.runtime.sendMessage({
                    type: 'BILIBILI_FETCH',
                    url: wbiUrl,
                    credentials: 'include',
                });
                if (bgResp?.ok && bgResp?.text) {
                    const json = JSON.parse(bgResp.text);
                    const list = json?.data?.subtitle?.subtitles || json?.data?.subtitle?.list || [];
                    const tracks = this._mapBilibiliSubtitleList(list);
                    if (tracks.length > 0) {
                        this._logger.ok('track-fetch-wbi', { trackCount: tracks.length });
                        return tracks;
                    }
                    this._logger.fail('track-fetch-wbi', 'NO_TRACKS_IN_WBI');
                } else {
                    this._logger.fail('track-fetch-wbi', 'WBI_API_FAILED', { error: bgResp?.error });
                }
            } catch (e) {
                this._logger.fail('track-fetch-wbi', 'OVERLAY_TRACK_PARSE_FAILED', { error: e.message });
            }
        }

        this._logger.fail('track-fetch-all', 'OVERLAY_TRACK_FETCH_ALL_FAILED');
        return [];
    }

    _selectTrack(tracks, language) {
        if (!tracks || tracks.length === 0) return null;
        if (language) {
            const match = tracks.find(t => 
                t.languageCode?.startsWith(language) || t.languageCode?.includes(language)
            );
            if (match) return match;
        }
        return tracks[0];
    }

    async _fetchJson3(track, videoId) {
        const url = track.url || track.baseUrl;
        if (!url) {
            console.warn('[SubtitleLoader] track.url 为空，跳过 fetch');
            return null;
        }

        const isBilibili = url.includes('bilibili.com') || url.includes('hdslb.com');
        const isHdslb = url.includes('hdslb.com');

        this._logger.start('content-fetch');

        // 第一优先：MAIN world fetch（经 content-bridge）
        try {
            const response = await Promise.race([
                chrome.runtime.sendMessage({ type: 'OVERLAY_FETCH_JSON3', baseUrl: url }),
                new Promise((_, reject) => setTimeout(() => reject(new Error('fetch_timeout')), FETCH_TIMEOUT)),
            ]);
            if (response && response.data) {
                this._logger.ok('content-fetch', { via: 'main-world' });
                return response.data;
            }
            console.log('[SubtitleLoader] MAIN world fetch 失败, 尝试 BG SW 代理:', response?.error);
        } catch (e) {
            console.log('[SubtitleLoader] MAIN world fetch 异常, 尝试 BG SW 代理:', e.message);
        }

        // 降级：BILIBILI_FETCH BG SW 代理（与 sidepanel fetchJson3 L201-232 一致）
        if (isBilibili) {
            try {
                const bgResult = await Promise.race([
                    chrome.runtime.sendMessage({
                        type: 'BILIBILI_FETCH',
                        url: url,
                        credentials: isHdslb ? undefined : 'include',
                    }),
                    new Promise((_, reject) => setTimeout(() => reject(new Error('bg_timeout')), 10000)),
                ]);
                if (bgResult && bgResult.ok && bgResult.text) {
                    this._logger.ok('content-fetch', { via: 'bg-sw' });
                    return JSON.parse(bgResult.text);
                }
                this._logger.fail('content-fetch', 'OVERLAY_CONTENT_FETCH_ALL_FAILED', { error: bgResult?.error });
                console.error('[SubtitleLoader] BG SW 代理也失败:', bgResult?.error || bgResult);
            } catch (e) {
                if (e.message === 'bg_timeout') {
                    this._logger.fail('content-fetch', 'OVERLAY_CONTENT_FETCH_TIMEOUT');
                } else {
                    this._logger.fail('content-fetch', 'OVERLAY_CONTENT_FETCH_ALL_FAILED', { error: e.message });
                }
                console.error('[SubtitleLoader] BG SW 代理异常:', e);
            }
        } else {
            this._logger.fail('content-fetch', 'OVERLAY_CONTENT_FETCH_ALL_FAILED', { reason: 'non-bilibili-no-fallback' });
        }

        return null;
    }

    async _segmentAsync(parseResult, lang) {
        try {
            console.log('[SubtitleLoader] 开始异步日语分词...');
            await segmentJapaneseSubtitlesAsync(parseResult, this._tokenizeFn);
            console.log('[SubtitleLoader] 日语分词完成');
        } catch (e) {
            console.warn('[SubtitleLoader] 日语分词失败，保留原文:', e);
        }
    }
}