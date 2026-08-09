// ============================================================
// sidepanel-translate.js - Phase 6 extracted module
// ============================================================

import { AppState, AppConstants, _log, _warn } from '../../modules/state.js';

import { _renderSubtitleCards } from '../../player/modules/subtitle-render.js';

import { mediaEngine } from './sidepanel-media-engine.js';
import { _initAfterDataLoaded } from './sidepanel-subtitle-fetch.js';
import { state } from './sidepanel-shared.js';;

let isTranslating = false;
export let translationSettings = { provider: 'google', targetLang: 'zh-CN', autoTranslateYouTube: true };

export function _showTranslationStatus(status, detail) {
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

export async function translateAllSubtitles(forceRetranslate) {
    if (!AppState.subtitlesData || AppState.subtitlesData.length === 0) {
        console.warn('[LRC Toolkit] translateAllSubtitles: no subtitles data');
        return;
    }
    if (isTranslating) {
        console.warn('[LRC Toolkit] translateAllSubtitles: already translating');
        return;
    }
    isTranslating = true;
    console.log('[LRC Toolkit] Starting translation, forceRetranslate=', forceRetranslate, 'totalLines=', AppState.subtitlesData.length);

    // 显示翻译状态
    _showTranslationStatus('translating');

    try {
        // 加载翻译设置
        const result = await chrome.storage.local.get('lrc_translation_settings');
        const settings = result.lrc_translation_settings || {};
        const provider = settings.provider || 'google';
        const targetLang = settings.targetLang || 'zh-CN';
        const sourceLang = AppState.currentLanguage === 'ja' ? 'ja' : 'auto';
        console.log('[LRC Toolkit] Translation settings:', { provider, targetLang, sourceLang });

        // 收集需要翻译的文本
        const texts = [];
        const indices = [];
        for (let i = 0; i < AppState.subtitlesData.length; i++) {
            if (forceRetranslate || !AppState.subtitlesData[i].translation) {
                texts.push(AppState.subtitlesData[i].text);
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
        for (let i = 0; i < AppState.subtitlesData.length; i++) {
            if (AppState.subtitlesData[i].timestamp <= currentTimeMs) centerIndex = i;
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
                                AppState.subtitlesData[batchIndices[j]].translation = translation;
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
                                AppState.subtitlesData[batchIndices[j]].translation = translation;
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

export function _initTranslation() {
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
                for (const line of AppState.subtitlesData) {
                    line.translation = '';
                }
                translateAllSubtitles(true);
            }
        }
    });
}
