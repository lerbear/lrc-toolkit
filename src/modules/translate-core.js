// ============================================================
// translate-core.js - 翻译核心逻辑共享层（纯逻辑，不依赖 DOM/chrome.runtime/chrome.storage）
// 被 sidepanel-translate.js 与 player-translate.js 共同复用
// ============================================================

export const BATCH_SIZE = 50;
export const PRIORITY_RADIUS = 50;
export const STATUS_VALIDITY_MS = 120000;
export const SCROLL_RESTORE_TOLERANCE_PX = 2;
export const GESTURE_EVENTS = ['wheel', 'touchmove'];

export function createTranslateFlowState() {
    return {
        isTranslating: false,
        failedBatchCount: 0,
        totalBatchCount: 0,
        scrollSnapshot: null,
        controller: null,
        signal: null,
    };
}

export function createAbortController(flowState) {
    const controller = new AbortController();
    flowState.controller = controller;
    flowState.signal = controller.signal;
    return { controller, signal: controller.signal };
}

export function abortTranslation(flowState) {
    flowState.controller?.abort();
}

export function isBatchAllEmpty(translations) {
    if (!Array.isArray(translations) || translations.length === 0) return false;
    return translations.every(t => t === '');
}

export function sortIndicesByPriority(indices, centerIndex, priorityRadius) {
    if (indices.length === 0) {
        return { priorityIndices: [], restIndices: [] };
    }

    const indicesWithDistance = indices.map(idx => ({
        idx,
        distance: Math.abs(idx - centerIndex),
    }));
    indicesWithDistance.sort((a, b) => a.distance - b.distance);

    const priorityCount = Math.min(priorityRadius * 2, indicesWithDistance.length);
    const priorityItems = indicesWithDistance.slice(0, priorityCount);
    const restItems = indicesWithDistance.slice(priorityCount);

    priorityItems.sort((a, b) => a.idx - b.idx);
    restItems.sort((a, b) => a.idx - b.idx);

    return {
        priorityIndices: priorityItems.map(item => item.idx),
        restIndices: restItems.map(item => item.idx),
    };
}

export async function translateApiCaller(request) {
    return chrome.runtime.sendMessage({
        type: 'TRANSLATE',
        texts: request.texts,
        sourceLang: request.sourceLang,
        targetLang: request.targetLang,
        provider: request.provider,
    });
}

export async function translateTextsBatch(apiCaller, batchTexts, batchIndices, settings) {
    const resp = await apiCaller({
        texts: batchTexts,
        sourceLang: settings.sourceLang,
        targetLang: settings.targetLang,
        provider: settings.provider,
    });
    const translations = resp?.translations || [];
    return { translations, isAllEmpty: isBatchAllEmpty(translations) };
}