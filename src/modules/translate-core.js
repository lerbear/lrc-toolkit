// ============================================================
// translate-core.js - 翻译核心逻辑共享层（纯逻辑，不依赖 DOM/chrome.runtime/chrome.storage）
// 被 sidepanel-translate.js 与 player-translate.js 共同复用
// ============================================================

export const BATCH_SIZE = 50;
export const STATUS_VALIDITY_MS = 120000;

// 时间驱动翻译常量（供 translate-coordinator.js 与 translate-batch.js 引用）
export const TICK_THROTTLE_MS = 250;
export const TRANSLATION_BATCH_SIZE = 5;
export const TRANSLATE_LOOK_AHEAD_MS = 30000;
export const LOOKBACK_MS = 5000;
export const MAX_LOOKAHEAD_RATE = 4;
export const MAX_LOOKAHEAD_MS = 120000;

// LLM 引擎判定（LLM 走 BatchQueue 拼接，传统 MT 走 RequestQueue 令牌桶）
export const LLM_PROVIDERS = ['glm'];
export const TRANSLATE_CHAR_LIMIT = 5000;

export function createAbortId(tabId) {
    let sessionId;
    if (typeof crypto !== 'undefined' && crypto?.randomUUID) {
        sessionId = crypto.randomUUID();
    } else {
        sessionId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
    if (tabId !== undefined && tabId !== null) {
        return `${tabId}:${sessionId}`;
    }
    return sessionId;
}


export function createTranslateFlowState() {
    return {
        isTranslating: false,
        failedBatchCount: 0,
        totalBatchCount: 0,
        scrollSnapshot: null,
        controller: null,
        signal: null,
        abortId: null,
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
    if (flowState.abortId) {
        chrome.runtime.sendMessage({ type: 'TRANSLATE_ABORT', abortId: flowState.abortId }).catch(() => {});
    }
}

export function isBatchAllEmpty(translations) {
    if (!Array.isArray(translations) || translations.length === 0) return false;
    return translations.every(t => t === '');
}


export async function translateApiCaller(request) {
    return chrome.runtime.sendMessage({
        type: 'TRANSLATE',
        texts: request.texts,
        sourceLang: request.sourceLang,
        targetLang: request.targetLang,
        provider: request.provider,
        abortId: request.abortId,
    });
}

export async function translateTextsBatch(apiCaller, batchTexts, batchIndices, settings) {
    const resp = await apiCaller({
        texts: batchTexts,
        sourceLang: settings.sourceLang,
        targetLang: settings.targetLang,
        provider: settings.provider,
        abortId: settings.abortId,
    });
    const translations = resp?.translations || [];
    return { translations, isAllEmpty: isBatchAllEmpty(translations) };
}