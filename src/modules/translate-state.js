// ============================================================
// translate-state.js - 翻译状态机（按需翻译与全量翻译共享）
// 纯逻辑模块，不依赖 DOM/chrome.runtime/chrome.storage
// 以字幕 startTime（毫秒）为唯一标识，维护三态互斥 Set
// ============================================================

export function createTranslateState() {
    const translatingStarts = new Set();
    const translatedStarts = new Set();
    const failedStarts = new Set();

    function markTranslating(startTime) {
        if (
            translatingStarts.has(startTime) ||
            translatedStarts.has(startTime) ||
            failedStarts.has(startTime)
        ) {
            return false;
        }
        translatingStarts.add(startTime);
        return true;
    }

    function markTranslated(startTime) {
        translatingStarts.delete(startTime);
        translatedStarts.add(startTime);
        failedStarts.delete(startTime);
    }

    function markFailed(startTime) {
        translatingStarts.delete(startTime);
        failedStarts.add(startTime);
    }

    function isTranslating(startTime) {
        return translatingStarts.has(startTime);
    }

    function isTranslated(startTime) {
        return translatedStarts.has(startTime);
    }

    function isFailed(startTime) {
        return failedStarts.has(startTime);
    }

    function isProcessed(startTime) {
        return (
            translatingStarts.has(startTime) ||
            translatedStarts.has(startTime) ||
            failedStarts.has(startTime)
        );
    }

    function resetAll() {
        translatingStarts.clear();
        translatedStarts.clear();
        failedStarts.clear();
    }

    function clearTranslated() {
        translatedStarts.clear();
    }

    function clearFailed() {
        failedStarts.clear();
    }

    function getStats(total) {
        return {
            total,
            translated: translatedStarts.size,
            translating: translatingStarts.size,
            failed: failedStarts.size,
            pending: Math.max(0, total - translatedStarts.size - translatingStarts.size - failedStarts.size),
        };
    }

    return {
        markTranslating,
        markTranslated,
        markFailed,
        isTranslating,
        isTranslated,
        isFailed,
        isProcessed,
        resetAll,
        clearTranslated,
        clearFailed,
        getStats,
    };
}