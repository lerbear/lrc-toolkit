// ============================================================
// translate-coordinator.js - 时间驱动翻译协调器
// 监听 video timeupdate/seeked/ratechange 事件，节流后计算滑动窗口，
// 取出未翻译字幕（最多 5 条）送入翻译队列，与全量翻译共享状态机去重。
// 支持两种驱动模式：
//   1. 原生事件模式：getVideoElement() 返回 video 元素，直接绑定事件
//   2. 轮询模式：getVideoElement() 返回 null，通过 getMediaEngine() 轮询驱动
// ============================================================

import { createTranslateState } from './translate-state.js';
import { computeWindow } from './translate-window.js';
import {
    TICK_THROTTLE_MS,
    TRANSLATION_BATCH_SIZE,
    translateApiCaller,
} from './translate-core.js';

const POLL_INTERVAL_MS = 250;

export function createTranslateCoordinator(options) {
    const {
        getVideoElement,
        getMediaEngine,
        getSubtitlesData,
        getSettings,
        onTranslated,
        onFailed,
        onStatsChange,
    } = options;

    const state = createTranslateState();
    let active = false;
    let runId = 0;
    let lastTickTime = 0;
    let isTranslating = false;
    let boundVideo = null;
    let pollTimer = null;
    let lastPolledTime = -1;

    const tickHandlers = {
        timeupdate: null,
        seeked: null,
        ratechange: null,
    };

    function attachVideoListeners(video) {
        tickHandlers.timeupdate = () => handleTranslationTick();
        tickHandlers.seeked = () => handleTranslationTick();
        tickHandlers.ratechange = () => handleTranslationTick();
        video.addEventListener('timeupdate', tickHandlers.timeupdate);
        video.addEventListener('seeked', tickHandlers.seeked);
        video.addEventListener('ratechange', tickHandlers.ratechange);
    }

    function detachVideoListeners(video) {
        if (!video || !tickHandlers.timeupdate) return;
        video.removeEventListener('timeupdate', tickHandlers.timeupdate);
        video.removeEventListener('seeked', tickHandlers.seeked);
        video.removeEventListener('ratechange', tickHandlers.ratechange);
        tickHandlers.timeupdate = null;
        tickHandlers.seeked = null;
        tickHandlers.ratechange = null;
    }

    function startPolling() {
        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(() => {
            const mediaEngine = getMediaEngine?.();
            if (!mediaEngine) return;
            const currentTime = mediaEngine.getCurrentTime?.() ?? 0;
            if (currentTime !== lastPolledTime) {
                lastPolledTime = currentTime;
                handleTranslationTick();
            }
        }, POLL_INTERVAL_MS);
    }

    function stopPolling() {
        if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
        lastPolledTime = -1;
    }

    function getCurrentTimeMs() {
        const video = getVideoElement?.();
        if (video) return (video.currentTime || 0) * 1000;
        const mediaEngine = getMediaEngine?.();
        if (mediaEngine) return (mediaEngine.getCurrentTime?.() ?? 0) * 1000;
        return 0;
    }

    function getPlaybackRate() {
        const video = getVideoElement?.();
        if (video) return video.playbackRate || 1;
        const mediaEngine = getMediaEngine?.();
        if (mediaEngine) return mediaEngine.getPlaybackRate?.() ?? 1;
        return 1;
    }

    async function handleTranslationTick() {
        if (!active) return;

        const now = Date.now();
        if (now - lastTickTime < TICK_THROTTLE_MS) return;
        lastTickTime = now;

        const currentTimeMs = getCurrentTimeMs();
        const playbackRate = getPlaybackRate();
        const window = computeWindow(currentTimeMs, playbackRate);

        const fragments = getSubtitlesData?.() || [];
        if (fragments.length === 0) return;

        const candidates = [];
        for (let i = 0; i < fragments.length; i++) {
            const f = fragments[i];
            const ts = f.timestamp;
            if (ts == null) continue;
            if (ts >= window.startMs && ts <= window.endMs && !state.isProcessed(ts)) {
                candidates.push({ idx: i, timestamp: ts, text: f.text });
            }
        }

        const batch = candidates.slice(0, TRANSLATION_BATCH_SIZE);
        if (batch.length === 0) return;

        const currentRunId = runId;
        isTranslating = true;

        const markedBatch = [];
        for (const item of batch) {
            if (state.markTranslating(item.timestamp)) {
                markedBatch.push(item);
            }
        }

        if (markedBatch.length === 0) {
            isTranslating = false;
            return;
        }

        console.debug(
            `[translate-tick] t=${(currentTimeMs / 1000).toFixed(1)}s window=[${(window.startMs / 1000).toFixed(1)},${(window.endMs / 1000).toFixed(1)}] count=${markedBatch.length}`
        );

        const settings = getSettings?.() || {};
        const texts = markedBatch.map(item => item.text);
        const indices = markedBatch.map(item => item.idx);

        try {
            const resp = await translateApiCaller({
                texts,
                sourceLang: settings.sourceLang,
                targetLang: settings.targetLang,
                provider: settings.provider,
                abortId: settings.abortId,
            });

            if (!active || currentRunId !== runId) return;

            const translations = resp?.translations || [];
            const successTranslations = [];
            const successIndices = [];

            for (let i = 0; i < markedBatch.length; i++) {
                const item = markedBatch[i];
                const translation = translations[i] || '';
                if (translation) {
                    state.markTranslated(item.timestamp);
                    const fragmentsNow = getSubtitlesData?.();
                    if (fragmentsNow?.[item.idx]) {
                        fragmentsNow[item.idx].translation = translation;
                    }
                    successTranslations.push(translation);
                    successIndices.push(item.idx);
                } else {
                    state.markFailed(item.timestamp);
                }
            }

            if (successIndices.length > 0) {
                onTranslated?.(successIndices, successTranslations);
            }

            const failedIndices = markedBatch
                .filter((_, i) => !translations[i])
                .map(item => item.idx);
            if (failedIndices.length > 0) {
                onFailed?.(failedIndices);
            }

            onStatsChange?.(state.getStats(getSubtitlesData?.()?.length || 0));
        } catch (err) {
            if (!active || currentRunId !== runId) return;
            for (const item of markedBatch) {
                state.markFailed(item.timestamp);
            }
            onFailed?.(indices);
            console.warn('[translate-tick] 翻译失败:', err?.message || err);
        } finally {
            if (currentRunId === runId) {
                isTranslating = false;
                if (active) {
                    handleTranslationTick();
                }
            }
        }
    }

    function start() {
        if (active) return;
        const video = getVideoElement?.();
        const mediaEngine = getMediaEngine?.();

        if (!video && !mediaEngine) {
            console.warn('[translate-coordinator] video 元素与 mediaEngine 均未就绪，延迟绑定');
            return;
        }

        active = true;
        runId++;

        if (video) {
            boundVideo = video;
            attachVideoListeners(video);
        } else {
            startPolling();
        }
        handleTranslationTick();
    }

    function stop() {
        active = false;
        runId++;
        if (boundVideo) {
            detachVideoListeners(boundVideo);
            boundVideo = null;
        }
        stopPolling();
    }

    function requestTick() {
        const savedLastTick = lastTickTime;
        lastTickTime = 0;
        handleTranslationTick();
        lastTickTime = savedLastTick;
    }

    function reset() {
        stop();
        state.resetAll();
        lastTickTime = 0;
        isTranslating = false;
    }

    function getState() {
        return state;
    }

    function isActive() {
        return active;
    }

    return {
        start,
        stop,
        requestTick,
        reset,
        getState,
        isActive,
    };
}
