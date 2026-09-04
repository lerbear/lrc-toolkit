// ============================================================
// player-translate.js - player 翻译 UI 层（委托 translate-core 共享逻辑）
// ============================================================

import { AppState, AppConstants, _log, _warn } from '../../modules/state.js';
import { renderMarkdown } from '../../modules/utils.js';
import { mediaEngine } from './media-engine.js';
import { subtitlesContainer } from './app-state.js';
import {
    BATCH_SIZE, PRIORITY_RADIUS, STATUS_VALIDITY_MS, SCROLL_RESTORE_TOLERANCE_PX, GESTURE_EVENTS,
    isBatchAllEmpty, sortIndicesByPriority, translateTextsBatch, translateApiCaller,
    createAbortController, abortTranslation, createTranslateFlowState,
} from '../../modules/translate-core.js';

let flowState = createTranslateFlowState();
let progressBarEl = null;
let progressTextEl = null;
let gestureHandler = null;

export let translationSettings = { provider: 'google', targetLang: 'zh-CN', autoTranslateYouTube: true };

// ============================================================
// 位置快照与用户手势监听
// ============================================================

function captureScrollSnapshot() {
    const container = subtitlesContainer;
    if (!container) return null;

    const scrollTop = container.scrollTop;
    let centerIndex = 0;
    try {
        const currentTimeMs = mediaEngine.getCurrentTime() * 1000;
        for (let i = 0; i < AppState.subtitlesData.length; i++) {
            if (AppState.subtitlesData[i].timestamp <= currentTimeMs) centerIndex = i;
            else break;
        }
    } catch {
        centerIndex = 0;
    }

    return { scrollTop, centerIndex, userScrolled: false };
}

function registerUserScrollGesture(snapshot) {
    const container = subtitlesContainer;
    if (!container || !snapshot) return;

    gestureHandler = () => { snapshot.userScrolled = true; };
    for (const evt of GESTURE_EVENTS) {
        container.addEventListener(evt, gestureHandler, { passive: true });
    }
}

function unregisterUserScrollGesture() {
    const container = subtitlesContainer;
    if (!container || !gestureHandler) return;

    for (const evt of GESTURE_EVENTS) {
        container.removeEventListener(evt, gestureHandler);
    }
    gestureHandler = null;
}

function restoreScrollSnapshot(snapshot) {
    const container = subtitlesContainer;
    if (!snapshot || !container) return;

    if (snapshot.userScrolled) {
        console.log('[Player] Scroll restore skipped: user scrolled during translation');
        return;
    }

    requestAnimationFrame(() => {
        const anchorCard = container.querySelector(`[data-line-index="${snapshot.centerIndex}"]`);
        if (anchorCard) {
            container.scrollTop = anchorCard.offsetTop - container.clientHeight / 2;
        } else {
            container.scrollTop = snapshot.scrollTop;
        }
    });
}

// ============================================================
// 增量更新器
// ============================================================

function updateSingleCardTranslation(cardEl, lineIndex) {
    const line = AppState.subtitlesData[lineIndex];
    if (!line) return;

    const translation = line.translation || '';
    if (!translation) return;

    let translationBox = cardEl.querySelector('.subtitle-translation-box');
    if (!translationBox) {
        translationBox = document.createElement('div');
        translationBox.className = 'subtitle-translation-box';
        cardEl.appendChild(translationBox);
    }

    let translationEl = translationBox.querySelector('.subtitle-translation');
    if (!translationEl) {
        translationEl = document.createElement('div');
        translationEl.className = 'subtitle-translation';
        translationBox.appendChild(translationEl);
    }

    translationEl.innerHTML = renderMarkdown(translation);
}

function updateCardTranslation(indices) {
    const container = subtitlesContainer;
    if (!container) return;

    for (const lineIndex of indices) {
        const translation = AppState.subtitlesData[lineIndex]?.translation || '';
        if (!translation) continue;

        const cardEl = container.querySelector(`[data-line-index="${lineIndex}"]`);
        if (!cardEl) continue;

        updateSingleCardTranslation(cardEl, lineIndex);
    }
}

function refreshAllRenderedTranslations() {
    const container = subtitlesContainer;
    if (!container) return;

    const cards = container.querySelectorAll('.subtitle-card');
    for (const cardEl of cards) {
        const lineIndex = cardEl.dataset?.lineIndex;
        if (lineIndex === undefined || lineIndex === null) continue;
        const idx = parseInt(lineIndex, 10);
        if (Number.isNaN(idx)) continue;
        updateSingleCardTranslation(cardEl, idx);
    }
}

// ============================================================
// Player 进度条 UI
// ============================================================

function setupTranslateProgressBar() {
    const translateBtn = document.getElementById('translate-btn');
    if (!translateBtn?.parentElement) return;
    if (progressBarEl) return;

    progressBarEl = document.createElement('div');
    progressBarEl.className = 'translate-progress';
    progressBarEl.style.display = 'none';

    progressTextEl = document.createElement('span');
    progressTextEl.className = 'progress-text';
    progressBarEl.appendChild(progressTextEl);

    translateBtn.parentElement.insertBefore(progressBarEl, translateBtn.nextSibling);
}

function updateTranslateProgressBar(detail) {
    if (!progressBarEl || !progressTextEl) return;
    progressTextEl.textContent = detail || '翻译中...';
    progressBarEl.style.display = 'block';
}

function hideTranslateProgressBar() {
    if (!progressBarEl) return;
    progressBarEl.style.display = 'none';
}

// ============================================================
// 状态信号与 translate-btn 双态
// ============================================================

export function _showTranslationStatus(status, detail) {
    const storageStatus = {
        status: status,
        detail: detail || '',
        timestamp: Date.now(),
    };
    chrome.storage.local.set({ lrc_translate_status: storageStatus });

    const translateBtn = document.getElementById('translate-btn');
    if (translateBtn) {
        if (status === 'translating') {
            translateBtn.style.opacity = '0.6';
            translateBtn.textContent = '取消翻译';
            updateTranslateProgressBar(detail || '翻译中...');
        } else {
            translateBtn.style.opacity = '1';
            translateBtn.textContent = '翻译字幕';
            hideTranslateProgressBar();
        }
    }
}

// ============================================================
// 翻译主流程
// ============================================================

export async function translateAllSubtitles(forceRetranslate) {
    if (!AppState.subtitlesData || AppState.subtitlesData.length === 0) {
        console.warn('[Player] translateAllSubtitles: no subtitles data');
        return;
    }
    if (flowState.isTranslating) {
        console.warn('[Player] translateAllSubtitles: already translating');
        return;
    }
    flowState.isTranslating = true;
    flowState.failedBatchCount = 0;
    flowState.totalBatchCount = 0;
    console.log('[Player] Starting translation, forceRetranslate=', forceRetranslate, 'totalLines=', AppState.subtitlesData.length);

    const snapshot = captureScrollSnapshot();
    flowState.scrollSnapshot = snapshot;
    registerUserScrollGesture(snapshot);
    createAbortController(flowState);
    setupTranslateProgressBar();

    _showTranslationStatus('translating');

    try {
        const result = await chrome.storage.local.get('lrc_translation_settings');
        const settings = result.lrc_translation_settings || {};
        const provider = settings.provider || 'google';
        const targetLang = settings.targetLang || 'zh-CN';
        const sourceLang = AppState.currentLanguage === 'ja' ? 'ja' : 'auto';
        console.log('[Player] Translation settings:', { provider, targetLang, sourceLang });

        const texts = [];
        const indices = [];
        for (let i = 0; i < AppState.subtitlesData.length; i++) {
            if (forceRetranslate || !AppState.subtitlesData[i].translation) {
                texts.push(AppState.subtitlesData[i].text);
                indices.push(i);
            }
        }

        if (texts.length === 0) {
            console.log('[Player] No texts to translate');
            _showTranslationStatus('done');
            return;
        }

        console.log('[Player] Translating', texts.length, 'lines...');

        const currentTimeMs = mediaEngine.getCurrentTime() * 1000;
        let centerIndex = 0;
        for (let i = 0; i < AppState.subtitlesData.length; i++) {
            if (AppState.subtitlesData[i].timestamp <= currentTimeMs) centerIndex = i;
            else break;
        }

        const { priorityIndices, restIndices } = sortIndicesByPriority(indices, centerIndex, PRIORITY_RADIUS);
        const priorityTexts = priorityIndices.map(idx => texts[indices.indexOf(idx)]);
        const restTexts = restIndices.map(idx => texts[indices.indexOf(idx)]);

        flowState.totalBatchCount =
            Math.ceil(priorityTexts.length / BATCH_SIZE) + Math.ceil(restTexts.length / BATCH_SIZE);

        const translateSettings = { sourceLang, targetLang, provider };

        // 优先批次翻译
        if (priorityTexts.length > 0) {
            const priorityBatches = Math.ceil(priorityTexts.length / BATCH_SIZE);
            for (let batch = 0; batch < priorityTexts.length; batch += BATCH_SIZE) {
                if (flowState.signal?.aborted) break;

                const batchNum = Math.floor(batch / BATCH_SIZE) + 1;
                const batchTexts = priorityTexts.slice(batch, batch + BATCH_SIZE);
                const batchIndices = priorityIndices.slice(batch, batch + BATCH_SIZE);

                try {
                    const { translations, isAllEmpty } = await translateTextsBatch(
                        translateApiCaller, batchTexts, batchIndices, translateSettings
                    );

                    for (let j = 0; j < batchIndices.length; j++) {
                        const translation = translations[j];
                        if (translation !== undefined && translation !== null) {
                            AppState.subtitlesData[batchIndices[j]].translation = translation;
                        }
                    }

                    if (isAllEmpty) {
                        flowState.failedBatchCount++;
                        _showTranslationStatus('translating', `第${batchNum}批失败，已跳过`);
                    } else {
                        updateCardTranslation(batchIndices);
                        _showTranslationStatus('translating', `附近 ${batchNum}/${priorityBatches}`);
                    }
                } catch (e) {
                    console.warn('[Player] Translation batch failed:', e);
                    flowState.failedBatchCount++;
                    _showTranslationStatus('translating', `第${batchNum}批失败，已跳过`);
                }
            }
        }

        // 后台批次翻译
        if (restTexts.length > 0 && !flowState.signal?.aborted) {
            const restBatches = Math.ceil(restTexts.length / BATCH_SIZE);
            for (let batch = 0; batch < restTexts.length; batch += BATCH_SIZE) {
                if (flowState.signal?.aborted) break;

                const batchNum = Math.floor(batch / BATCH_SIZE) + 1;
                const batchTexts = restTexts.slice(batch, batch + BATCH_SIZE);
                const batchIndices = restIndices.slice(batch, batch + BATCH_SIZE);

                try {
                    const { translations, isAllEmpty } = await translateTextsBatch(
                        translateApiCaller, batchTexts, batchIndices, translateSettings
                    );

                    for (let j = 0; j < batchIndices.length; j++) {
                        const translation = translations[j];
                        if (translation !== undefined && translation !== null) {
                            AppState.subtitlesData[batchIndices[j]].translation = translation;
                        }
                    }

                    if (isAllEmpty) {
                        flowState.failedBatchCount++;
                        _showTranslationStatus('translating', `第${batchNum}批失败，已跳过`);
                    } else {
                        updateCardTranslation(batchIndices);
                        _showTranslationStatus('translating', `后台 ${batchNum}/${restBatches}`);
                    }
                } catch (e) {
                    console.warn('[Player] Translation batch failed:', e);
                    flowState.failedBatchCount++;
                    _showTranslationStatus('translating', `第${batchNum}批失败，已跳过`);
                }
            }
        }

        console.log('[Player] Translation complete, refreshing rendered cards...');
        refreshAllRenderedTranslations();

        const aborted = flowState.signal?.aborted;
        const failed = flowState.failedBatchCount;
        const total = flowState.totalBatchCount;

        if (aborted) {
            _showTranslationStatus('done', failed > 0 ? `已取消，${failed}批失败` : '已取消');
        } else if (failed === 0) {
            _showTranslationStatus('done');
        } else if (failed < total) {
            _showTranslationStatus('done', `完成，${failed}批失败`);
        } else {
            _showTranslationStatus('error', '翻译服务不可用');
        }
    } catch (e) {
        console.error('[Player] Translation failed:', e);
        _showTranslationStatus('error', '翻译服务不可用');
    } finally {
        restoreScrollSnapshot(flowState.scrollSnapshot);
        unregisterUserScrollGesture();
        hideTranslateProgressBar();
        flowState.controller = null;
        flowState.signal = null;
        flowState.scrollSnapshot = null;
        flowState.isTranslating = false;
    }
}

export function handleTranslateButtonClick() {
    if (flowState.isTranslating) {
        abortTranslation(flowState);
    } else {
        translateAllSubtitles(true);
    }
}

export function _initPlayerTranslation() {
    console.log('[Player] _initPlayerTranslation() called');
    chrome.storage.local.get('lrc_translation_settings', (result) => {
        const settings = result.lrc_translation_settings || {};
        translationSettings.provider = settings.provider || 'google';
        translationSettings.targetLang = settings.targetLang || 'zh-CN';
        translationSettings.autoTranslateYouTube = settings.autoTranslateYouTube !== false;
        console.log('[Player] Translation settings loaded:', translationSettings);
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && changes.lrc_translate_request) {
            const request = changes.lrc_translate_request.newValue;
            console.log('[Player] storage change detected: lrc_translate_request', request);
            if (request?.timestamp) {
                console.log('[Player] Received translate request, forceRetranslate=', request.forceRetranslate);
                chrome.storage.local.remove('lrc_translate_request');
                translateAllSubtitles(request.forceRetranslate || false);
            }
        }
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && changes.lrc_translation_settings) {
            const newSettings = changes.lrc_translation_settings.newValue || {};
            const oldProvider = translationSettings.provider;
            const oldTargetLang = translationSettings.targetLang;
            translationSettings.provider = newSettings.provider || 'google';
            translationSettings.targetLang = newSettings.targetLang || 'zh-CN';
            translationSettings.autoTranslateYouTube = newSettings.autoTranslateYouTube !== false;

            if (oldProvider !== translationSettings.provider || oldTargetLang !== translationSettings.targetLang) {
                for (const line of AppState.subtitlesData) {
                    line.translation = '';
                }
                translateAllSubtitles(true);
            }
        }
    });

    const translateBtn = document.getElementById('translate-btn');
    if (translateBtn) {
        translateBtn.addEventListener('click', () => {
            console.log('[Player] Translate button clicked, subtitlesData length:', AppState.subtitlesData?.length);
            handleTranslateButtonClick();
        });
    } else {
        console.warn('[Player] translate-btn not found, translation init skipped button binding');
    }
}