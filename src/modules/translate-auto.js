// ============================================================
// translate-auto.js - 自动翻译判定共享层（三态判定）
// ============================================================

import { loadTranslateBehavior } from './translate-behavior.js';

export function hasAnyTranslation(subtitlesData) {
    if (!Array.isArray(subtitlesData) || subtitlesData.length === 0) {
        return false;
    }
    return subtitlesData.some(line => line.translation && line.translation.trim() !== '');
}

export async function maybeAutoTranslateOnLoad(scope, subtitlesData, translateFn) {
    if (!Array.isArray(subtitlesData) || subtitlesData.length === 0) {
        console.info(`[AutoTranslate] ${scope}: subtitles empty, skip`);
        return;
    }

    let autoTranslateOnLoad;
    try {
        autoTranslateOnLoad = await loadTranslateBehavior(scope);
    } catch (e) {
        console.warn(`[AutoTranslate] ${scope}: failed to load behavior, skip`, e);
        return;
    }

    if (!autoTranslateOnLoad) {
        console.info(`[AutoTranslate] ${scope}: autoTranslateOnLoad=false, skip`);
        return;
    }

    if (hasAnyTranslation(subtitlesData)) {
        console.info(`[AutoTranslate] ${scope}: translations exist, skip`);
        return;
    }

    console.info(`[AutoTranslate] ${scope}: no translation, triggering auto translate`);
    try {
        await translateFn(false);
    } catch (e) {
        console.warn(`[AutoTranslate] ${scope}: translateFn failed`, e);
    }
}