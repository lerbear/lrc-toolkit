// ============================================================
// player-translate.js - player 翻译 UI 层（时间驱动协调器 + 全量批量调度）
// ============================================================

import { AppState, AppConstants, _log, _warn } from '../../modules/state.js';
import { renderMarkdown } from '../../modules/utils.js';

import { subtitlesContainer } from './app-state.js';
import { loadTranslateBehavior, saveTranslateBehavior } from '../../modules/translate-behavior.js';
import { createTranslateCoordinator } from '../../modules/translate-coordinator.js';
import { translateAllBatch } from '../../modules/translate-batch.js';
import { setTranslateStateProvider, setTranslateSettingsProvider } from '../../modules/subtitle-export.js';
import {
    BATCH_SIZE, STATUS_VALIDITY_MS,
    isBatchAllEmpty, translateTextsBatch, translateApiCaller,
    createAbortController, abortTranslation, createTranslateFlowState, createAbortId,
} from '../../modules/translate-core.js';

let _playbackPort = null;

let flowState = createTranslateFlowState();
export function getFlowState() { return flowState; }
let progressBarEl = null;
let progressTextEl = null;
let coordinator = null;

export function getCoordinator() { return coordinator; }

export let translationSettings = { provider: 'google', targetLang: 'zh-CN', autoTranslateYouTube: true };

function getTranslateSettings() {
    const provider = translationSettings.provider || 'google';
    const targetLang = translationSettings.targetLang || 'zh-CN';
    const sourceLang = AppState.currentLanguage === 'ja' ? 'ja' : 'auto';
    return { sourceLang, targetLang, provider, abortId: flowState.abortId };
}

// ============================================================
// 协调器初始化（替代 initLazyTranslate）
// ============================================================

export function initTranslateCoordinator(container) {
    if (coordinator) {
        coordinator.stop();
    }
    coordinator = createTranslateCoordinator({
        getVideoElement: () => _playbackPort?.getVideoElement?.() ?? null,
        getMediaEngine: () => _playbackPort,
        getSubtitlesData: () => AppState.subtitlesData,
        getSettings: () => getTranslateSettings(),
        onTranslated: (indices, translations) => updateCardTranslation(indices),
        onFailed: (indices) => console.warn('[Player] 翻译失败:', indices),
        onStatsChange: (stats) => console.debug('[Player] 翻译统计:', stats),
    });
    coordinator.start();

    setTranslateStateProvider(() => coordinator?.getState());
    setTranslateSettingsProvider(() => getTranslateSettings());

    return coordinator;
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

export function updateCardTranslation(indices) {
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
            translateBtn.textContent = '全文翻译';
            hideTranslateProgressBar();
        }
    }
}

// ============================================================
// 全量翻译主流程（委托 translateAllBatch，与按需翻译并存）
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
    console.log('[Player] Starting full translation, forceRetranslate=', forceRetranslate, 'totalLines=', AppState.subtitlesData.length);

    createAbortController(flowState);
    flowState.abortId = createAbortId();
    setupTranslateProgressBar();
    _showTranslationStatus('translating');

    try {
        const result = await chrome.storage.local.get('lrc_translation_settings');
        const settings = result.lrc_translation_settings || {};
        translationSettings.provider = settings.translateProvider || 'google';
        translationSettings.targetLang = settings.targetLang || 'zh-CN';

        const translateSettings = {
            sourceLang: AppState.currentLanguage === 'ja' ? 'ja' : 'auto',
            targetLang: translationSettings.targetLang,
            provider: translationSettings.provider,
            abortId: flowState.abortId,
        };

        const coordState = coordinator?.getState();
        const { translated, failed } = await translateAllBatch({
            subtitlesData: AppState.subtitlesData,
            state: coordState,
            settings: translateSettings,
            forceRetranslate: forceRetranslate === true,
            onProgress: (done, total) => {
                _showTranslationStatus('translating', `${done}/${total}`);
            },
            signal: flowState.signal,
        });

        refreshAllRenderedTranslations();

        const aborted = flowState.signal?.aborted;
        if (aborted) {
            _showTranslationStatus('done', '已取消');
        } else if (failed === 0) {
            _showTranslationStatus('done');
        } else if (failed < translated + failed) {
            _showTranslationStatus('done', `完成，${failed}条失败`);
        } else {
            _showTranslationStatus('error', '翻译服务不可用');
        }
    } catch (e) {
        console.error('[Player] Full translation failed:', e);
        _showTranslationStatus('error', '翻译服务不可用');
    } finally {
        hideTranslateProgressBar();
        flowState.controller = null;
        flowState.signal = null;
        flowState.isTranslating = false;
    }
}

export function handleTranslateButtonClick() {
    if (flowState.isTranslating) {
        _showTranslationStatus('done', '已取消');
        abortTranslation(flowState);
    } else {
        translateAllSubtitles(true);
    }
}

export function _initPlayerTranslation({ playbackPort } = {}) {
    _playbackPort = playbackPort;
    console.log('[Player] _initPlayerTranslation() called');
    chrome.storage.local.get('lrc_translation_settings', (result) => {
        const settings = result.lrc_translation_settings || {};
        translationSettings.provider = settings.translateProvider || 'google';
        translationSettings.targetLang = settings.targetLang || 'zh-CN';
        translationSettings.autoTranslateYouTube = settings.autoTranslateYouTube !== false;
        console.log('[Player] Translation settings loaded:', translationSettings);
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && changes.lrc_translation_settings) {
            const newSettings = changes.lrc_translation_settings.newValue || {};
            const oldProvider = translationSettings.provider;
            const oldTargetLang = translationSettings.targetLang;
            translationSettings.provider = newSettings.translateProvider || 'google';
            translationSettings.targetLang = newSettings.targetLang || 'zh-CN';
            translationSettings.autoTranslateYouTube = newSettings.autoTranslateYouTube !== false;

            if (oldProvider !== translationSettings.provider || oldTargetLang !== translationSettings.targetLang) {
                for (const line of AppState.subtitlesData) {
                    line.translation = '';
                }
                refreshAllRenderedTranslations();
                coordinator?.reset();
                initTranslateCoordinator(subtitlesContainer);
                coordinator?.requestTick();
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

    bindDrawerAutoTranslateToggle();
    bindEngineSelector();
}

function bindEngineSelector() {
    const selector = document.getElementById('translate-engine-selector');
    if (!selector) {
        console.warn('[Player] translate-engine-selector not found');
        return;
    }

    chrome.storage.local.get('lrc_translation_settings', (result) => {
        const settings = result.lrc_translation_settings || {};
        const current = settings.translateProvider || 'google';
        selector.querySelectorAll('.engine-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.engine === current);
        });
    });

    selector.addEventListener('click', async (e) => {
        const btn = e.target.closest('.engine-btn');
        if (!btn) return;
        const engine = btn.dataset.engine;
        const result = await chrome.storage.local.get('lrc_translation_settings');
        const ts = result.lrc_translation_settings || {};
        if (ts.translateProvider === engine) return;
        ts.translateProvider = engine;
        await chrome.storage.local.set({ lrc_translation_settings: ts });
        selector.querySelectorAll('.engine-btn').forEach(b => {
            b.classList.toggle('active', b === btn);
        });
        console.log('[Player] Engine switched to:', engine);
    });
}

async function bindDrawerAutoTranslateToggle() {
    const toggle = document.getElementById('auto-translate-toggle');
    if (!toggle) {
        console.warn('[Player] auto-translate-toggle not found');
        return;
    }
    try {
        toggle.checked = await loadTranslateBehavior('player');
    } catch (e) {
        console.warn('[Player] Failed to init auto-translate toggle:', e);
    }
    toggle.addEventListener('change', async (e) => {
        try {
            await saveTranslateBehavior('player', { autoTranslateOnLoad: e.target.checked });
            console.log('[Player] auto-translate-toggle saved:', e.target.checked);
        } catch (e) {
            console.warn('[Player] Failed to save auto-translate toggle:', e);
        }
    });
}
