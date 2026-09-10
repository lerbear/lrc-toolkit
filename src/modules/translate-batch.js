// ============================================================
// translate-batch.js - 全量翻译批量调度
// 从字幕轨道第 1 条开始顺序遍历，跳过 translatedStarts（除非 forceRetranslate），
// 分批 50 条/5000 字符翻译，与按需翻译共享状态机去重，提供进度回调。
// ============================================================

import {
    BATCH_SIZE,
    TRANSLATE_CHAR_LIMIT,
    translateApiCaller,
} from './translate-core.js';

function splitBatches(items, batchSize, charLimit) {
    const batches = [];
    let currentBatch = [];
    let currentChars = 0;

    for (const item of items) {
        const textChars = (item.text || '').length;
        if (
            currentBatch.length >= batchSize ||
            (currentBatch.length > 0 && currentChars + textChars > charLimit)
        ) {
            batches.push(currentBatch);
            currentBatch = [];
            currentChars = 0;
        }
        currentBatch.push(item);
        currentChars += textChars;
    }

    if (currentBatch.length > 0) {
        batches.push(currentBatch);
    }

    return batches;
}

export async function translateAllBatch(options) {
    const {
        subtitlesData,
        state,
        settings,
        forceRetranslate = false,
        onProgress,
        signal,
    } = options;

    if (!Array.isArray(subtitlesData) || subtitlesData.length === 0) {
        return { translated: 0, failed: 0 };
    }

    if (forceRetranslate) {
        state.clearTranslated();
        for (const line of subtitlesData) {
            if (line.translation != null) {
                line.translation = '';
            }
        }
    }

    const pending = [];
    for (let i = 0; i < subtitlesData.length; i++) {
        const line = subtitlesData[i];
        const startTime = line.timestamp;
        if (startTime == null) continue;

        if (state.isTranslating(startTime)) continue;
        if (!forceRetranslate && state.isTranslated(startTime)) continue;

        pending.push({ idx: i, startTime, text: line.text || '' });
    }

    if (pending.length === 0) {
        onProgress?.(0, 0);
        return { translated: 0, failed: 0 };
    }

    const batches = splitBatches(pending, BATCH_SIZE, TRANSLATE_CHAR_LIMIT);
    let translated = 0;
    let failed = 0;
    const total = pending.length;

    for (const batch of batches) {
        if (signal?.aborted) break;

        const markedBatch = [];
        for (const item of batch) {
            if (state.markTranslating(item.startTime)) {
                markedBatch.push(item);
            }
        }

        if (markedBatch.length === 0) continue;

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

            if (signal?.aborted) {
                for (const item of markedBatch) {
                    state.markFailed(item.startTime);
                }
                failed += markedBatch.length;
                break;
            }

            const translations = resp?.translations || [];
            for (let i = 0; i < markedBatch.length; i++) {
                const item = markedBatch[i];
                const translation = translations[i] || '';
                if (translation) {
                    state.markTranslated(item.startTime);
                    if (subtitlesData[item.idx]) {
                        subtitlesData[item.idx].translation = translation;
                    }
                    translated++;
                } else {
                    state.markFailed(item.startTime);
                    failed++;
                }
            }

            onProgress?.(translated + failed, total);
        } catch (err) {
            for (const item of markedBatch) {
                state.markFailed(item.startTime);
            }
            failed += markedBatch.length;
            onProgress?.(translated + failed, total);
            console.warn('[translate-batch] 批次翻译失败:', err?.message || err);
        }
    }

    return { translated, failed };
}

export async function translateForExport(options) {
    const exportOptions = {
        ...options,
        forceRetranslate: false,
    };
    return translateAllBatch(exportOptions);
}