// ============================================================
// translate-window.js - 滑动窗口纯函数模块
// 计算 [currentTime - 5s, currentTime + min(30s × rate, 120s)] 窗口
// 纯函数，无副作用，无外部依赖
// ============================================================

export const LOOKBACK_MS = 5000;
export const BASE_LOOKAHEAD_MS = 30000;
export const MAX_LOOKAHEAD_RATE = 4;
export const MAX_LOOKAHEAD_MS = 120000;

export function computeWindow(currentTimeMs, playbackRate) {
    const safeRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
    const effectiveRate = Math.min(Math.max(safeRate, 1), MAX_LOOKAHEAD_RATE);
    const lookaheadMs = Math.min(BASE_LOOKAHEAD_MS * effectiveRate, MAX_LOOKAHEAD_MS);
    return {
        startMs: currentTimeMs - LOOKBACK_MS,
        endMs: currentTimeMs + lookaheadMs,
    };
}