// ============================================================
// subtitle-loader.js — 字幕加载与归一化（overlay 专用）
// ============================================================
// design.md §2.2.2 E 节
// 职责：经 content-bridge 获取字幕轨道 → fetch JSON3 → 
//       shared 层 parseJson3 归一化 → 日语异步分词。
// ============================================================

import { parseJson3, segmentJapaneseSubtitlesAsync, detectLanguage } from '../../modules/subtitle-processor.js';

const FETCH_TIMEOUT = 15000;

export class SubtitleLoader {
    constructor() {
        this._tokenizeFn = null;
    }

    /**
     * 设置分词函数（由外部注入，避免直接依赖 offscreen）。
     * @param {Function} fn - tokenize function
     */
    setTokenizeFn(fn) {
        this._tokenizeFn = fn;
    }

    /**
     * 加载字幕。
     * @param {string} videoId - 视频 ID
     * @param {{ language?: string, site?: string }} [options] - 加载选项
     * @returns {Promise<Array>} 字幕行数组
     */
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

            const json3 = await this._fetchJson3(track, videoId);
            if (!json3) {
                console.warn('[SubtitleLoader] 字幕数据获取失败');
                return [];
            }

            const parseResult = parseJson3(json3, options.language || track.languageCode);
            if (!parseResult || !parseResult.lines || parseResult.lines.length === 0) {
                console.warn('[SubtitleLoader] 字幕解析结果为空');
                return [];
            }

            const lang = detectLanguage(parseResult);
            console.log(`[SubtitleLoader] 解析完成: ${parseResult.lines.length} 行, 语言=${lang}`);

            if (lang === 'ja' && this._tokenizeFn) {
                this._segmentAsync(parseResult, lang);
            }

            return parseResult.lines;
        } catch (e) {
            console.error('[SubtitleLoader] 加载失败:', e);
            return [];
        }
    }

    /**
     * 获取字幕轨道列表。
     * @param {string} videoId
     * @param {string} [site]
     * @returns {Promise<Array>}
     */
    async _getCaptionTracks(videoId, site) {
        const response = await chrome.runtime.sendMessage({
            type: 'GET_CAPTION_TRACKS',
            videoId,
            site,
        });
        return response?.tracks || [];
    }

    /**
     * 选择目标轨道。
     * @param {Array} tracks - 轨道列表
     * @param {string} [language] - 语言偏好
     * @returns {Object|null}
     */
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

    /**
     * 获取 JSON3 字幕数据。
     * @param {Object} track - 轨道信息
     * @param {string} videoId
     * @returns {Promise<Object|null>}
     */
    async _fetchJson3(track, videoId) {
        try {
            const response = await Promise.race([
                chrome.runtime.sendMessage({
                    type: 'FETCH_JSON3',
                    track,
                    videoId,
                }),
                new Promise((_, reject) => setTimeout(() => reject(new Error('fetch_timeout')), FETCH_TIMEOUT)),
            ]);
            return response?.json3 || null;
        } catch (e) {
            console.error('[SubtitleLoader] fetch JSON3 失败:', e);
            return null;
        }
    }

    /**
     * 异步分词（不阻塞，分词完成后更新 lines）。
     * @param {Object} parseResult - parseJson3 结果
     * @param {string} lang - 语言
     */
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