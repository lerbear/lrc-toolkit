// ============================================================
// subtitle-segment-annotate.js - 分词、词汇标注、数据转换、分词主流程
// ============================================================

import { AppState, AppConstants, _log, _warn } from '../../modules/state.js';
import { Wordbook } from '../../modules/wordbook.js';
import { detectLanguage, segmentJapaneseSubtitles, segmentJapaneseSubtitlesAsync, segmentEnglishSubtitles, segmentSubtitlesUnified } from '../../modules/subtitle-processor.js';
import { createSubtitleCard, formatTime, POS_COLORS, JLPT_COLORS } from '../../modules/ui-utils.js';
import { subtitleSegmenter } from '../../modules/subtitle-segmenter.js';
import * as LearningDB from '../../modules/learning-db.js';
import { BATCH_SIZE, MAX_CARDS, COLOR_PALETTE, SCROLL_LOCK_TIME, SCROLL_THROTTLE, TIMING, RERENDER_COOLDOWN, filterState, posColors } from '../../modules/constants.js';
import { escapeRegExp } from '../../modules/utils.js';
import { _renderSubtitleCards, toggleEditMode } from '../../player/modules/subtitle-render.js';
import { initCards, setRepeatInterval, toggleRepeatMode, updateCardDOM } from '../../player/modules/card-management.js';
import { clearAllHighlights, scrollToCard, setRepeatFromToolbar, switchTab, toggleDrawer, updateSubtitleHighlight } from '../../player/modules/subtitle-navigate.js';
import { isInFilteredChapter, mapFilteredToGlobalTime, mapGlobalToFilteredProgress, toggleChapterFilter, toggleChapterFilterMode, updateChapterStatus } from '../../player/modules/search-outline.js';
import { hideTooltip, highlightSameWords, showTooltip, toggleTooltipBookmark } from '../../player/modules/tooltip-bookmark.js';
import { setStatus, dictManager } from './sidepanel-chrome-bridge.js';
import { state, OPTIONS_STORAGE_KEY, LANG_FLAGS, SKIP_POS_JA, SKIP_WORDS_JA } from './sidepanel-shared.js';
import { _detectLangSimple, _kataToHira } from './subtitle-text-utils.js';

export async function segmentWithTokenizer(parseResult) {
    try {
        return await segmentJapaneseSubtitlesAsync(parseResult, async (text) => {
            const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE_HYBRID', text: text });
            return resp?.tokens || null;
        });
    } catch (e) {
        console.warn('[LRC Toolkit] Hybrid tokenizer failed, falling back to pure kuromoji:', e);
        try {
            return await segmentJapaneseSubtitlesAsync(parseResult, async (text) => {
                const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE', text: text });
                return resp?.tokens || null;
            });
        } catch (e2) {
            console.warn('[LRC Toolkit] Kuromoji tokenizer also failed:', e2);
        }
    }
    return segmentJapaneseSubtitles(parseResult, null);
}

export async function annotateVocab(lines) {
    const levelSettings = await new Promise((resolve) => {
        chrome.storage.local.get(OPTIONS_STORAGE_KEY, (result) => {
            resolve(result[OPTIONS_STORAGE_KEY] || {});
        });
    });

    const PUNCT_RE = /[。、，．！？…⋯｣）】」』!?,.;:)\]}\u3001\u3002「『｢（【(\[{]+/g;

    const enabledLevels = new Set();
    if (levelSettings.levelN5 !== false) enabledLevels.add('N5');
    if (levelSettings.levelN4 !== false) enabledLevels.add('N4');
    if (levelSettings.levelN3 !== false) enabledLevels.add('N3');
    if (levelSettings.levelN2 !== false) enabledLevels.add('N2');
    if (levelSettings.levelN1 !== false) enabledLevels.add('N1');
    const allowUnknown = levelSettings.levelUnknown !== false;

    let vocabCount = 0;
    let totalWords = 0;
    let lookupCount = 0;

    for (const line of lines) {
        for (const word of line.words || []) {
            totalWords++;
            const pos = Array.isArray(word.partOfSpeech) ? word.partOfSpeech[0] : (word.partOfSpeech || '');
            if (SKIP_POS_JA.has(pos)) continue;

            const surface = word.surface || '';
            // Strip punctuation for lookup
            const cleanSurface = surface.replace(PUNCT_RE, '');
            if (!cleanSurface) continue;
            const dictForm = (word.dictionaryForm || surface).replace(PUNCT_RE, '') || cleanSurface;
            if (SKIP_WORDS_JA.has(cleanSurface) || SKIP_WORDS_JA.has(dictForm)) continue;

            lookupCount++;
            const lookupKey = dictForm;
            let result = await dictManager.lookup(lookupKey, AppState.currentLanguage, dictForm);
            if (!result && cleanSurface !== dictForm) {
                result = await dictManager.lookup(cleanSurface, AppState.currentLanguage, dictForm);
            }
            if (result) {
                const wordLevel = result.level || '';
                if (wordLevel) {
                    if (!enabledLevels.has(wordLevel)) continue;
                } else {
                    if (!allowUnknown) continue;
                }
                word.isVocab = true;
                word.vocabMeaning = result.meaning;
                word.vocabLevel = result.level;
                word.vocabReading = result.reading;
                vocabCount++;
            }
        }
    }
    console.log(`[LRC Toolkit] annotateVocab: totalWords=${totalWords}, lookups=${lookupCount}, vocabFound=${vocabCount}`);
}

export function convertLinesToSubtitlesData(lines) {
    return lines.map(line => ({
        timestamp: line.tStartMs || line.timestamp || 0,
        text: line.text,
        translation: line.translation || '',
        notes: line.notes || '',
        speaker: line.speaker || '-',
        words: (line.words || []).map(w => ({
            surface: w.surface,
            reading: w.readingForm || w.reading || '',
            pos: Array.isArray(w.partOfSpeech) ? (w.partOfSpeech[0] || 'Unknown') : (w.partOfSpeech || w.pos || 'Unknown'),
            timestamp: w.tStartMs || w.timestamp || 0,
            is_vocab: w.isVocab || w.is_vocab || false,
            vocab_meaning: w.vocabMeaning || '',
            vocab_level: w.vocabLevel || '',
            vocab_prototype: w.dictionaryForm || '',
            vocab_reading: w.vocabReading || '',
            vocab_orig_text: w.surface,
            is_grammar: w.isGrammar || false,
            jlpt: w.vocabLevel || '',
            need_annotation: /[\u4E00-\u9FAF]/.test(w.surface) && !!((w.readingForm || w.reading) && (w.readingForm || w.reading) !== w.surface),
        })),
    }));
}


export async function _tokenizeSubtitleLines(lines) {
    if (!lines || !lines.length) return;

    // 检测语言
    const allText = lines.map(l => l.text || '').join(' ');
    const lang = _detectLangSimple(allText);

    // 日文：优先使用 kuromoji（提供读音/词性/词汇标注）
    if (lang === 'ja') {
        let kuromojiReady = false;
        try {
            kuromojiReady = await new Promise(resolve => {
                chrome.runtime.sendMessage({ type: 'CHECK_STATUS' }, resp => {
                    resolve(resp?.ready);
                });
            });
        } catch (e) {}

        if (kuromojiReady) {
            const skipPosSet = new Set(['助詞', '補助記号', '記号', '空白', '接尾辞']);
            for (const line of lines) {
                if (line.words && line.words.length > 0) continue;
                const text = line.text || '';
                const tStartMs = line.timestamp || line.tStartMs || 0;
                const durationMs = line.durationMs || 3000;
                if (!text.trim()) continue;

                try {
                    const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE_HYBRID', text });
                    const tokens = (resp?.tokens || []).filter(t => {
                        const surface = t.surface || t;
                        return surface && surface.trim();
                    });
                    const wordCount = tokens.length;
                    const msPerWord = wordCount > 0 ? durationMs / wordCount : durationMs;
                    line.words = tokens.map((t, i) => {
                        const surface = t.surface || t;
                        const pos = t.pos || (t.partOfSpeech && t.partOfSpeech[0]) || '';
                        const reading = t.reading || '';
                        let readingForm = '';
                        if (reading && /[\u4E00-\u9FFF]/.test(surface) && !skipPosSet.has(pos)) {
                            readingForm = _kataToHira(reading);
                            if (readingForm === surface) readingForm = '';
                        }
                        return {
                            surface,
                            readingForm,
                            partOfSpeech: t.pos ? [t.pos] : (t.partOfSpeech || []),
                            tStartMs: Math.round(tStartMs + i * msPerWord),
                            tEndMs: Math.round(tStartMs + (i + 1) * msPerWord),
                            dictionaryForm: t.dictionaryForm || t.basic_form || surface,
                            isOov: false,
                        };
                    });
                } catch (e) {
                    // kuromoji 失败，按字符拆分
                    const chars = [...text].filter(c => c.trim());
                    const charDuration = chars.length > 0 ? durationMs / chars.length : durationMs;
                    line.words = chars.map((c, i) => ({
                        surface: c,
                        readingForm: '',
                        partOfSpeech: ['Other', '*', '*', '*'],
                        tStartMs: tStartMs + i * charDuration,
                        tEndMs: tStartMs + (i + 1) * charDuration,
                        dictionaryForm: c,
                        isOov: false,
                    }));
                }
            }
            await annotateVocab(lines);
            return;
        }
    }

    for (const line of lines) {
        if (line.words && line.words.length > 0) continue;

        const text = line.text || '';
        const tStartMs = line.timestamp || line.tStartMs || 0;
        const durationMs = line.durationMs || 3000;

        if (lang === 'en') {
            const surfaces = text.split(/\s+/).filter(w => w);
            const totalChars = surfaces.reduce((sum, w) => sum + w.length, 0);
            let currentMs = tStartMs;
            line.words = surfaces.map(w => {
                const charCount = w.length;
                const wordDuration = totalChars > 0 ? (charCount / totalChars) * durationMs : durationMs / surfaces.length;
                const wordStart = currentMs;
                currentMs += Math.round(wordDuration);
                const isPunct = w.length <= 2 && /^[.,!?;:'"()\[\]{}\-–—…]+$/.test(w);
                return {
                    surface: w,
                    readingForm: '',
                    partOfSpeech: [isPunct ? 'Punctuation' : 'EN', '*', '*', '*'],
                    tStartMs: wordStart,
                    tEndMs: currentMs,
                    dictionaryForm: w.toLowerCase().replace(/[.,!?;:'"()\[\]{}]+$/, ''),
                    isOov: false,
                };
            });
        } else {
            // 日文（kuromoji不可用）/中文：用 Intl.Segmenter
            try {
                const segmenter = new Intl.Segmenter(lang === 'ja' ? 'ja' : (lang === 'zh' ? 'zh' : undefined), { granularity: 'word' });
                const segments = [...segmenter.segment(text)].filter(s => s.isWordLike);
                const totalChars = segments.reduce((sum, s) => sum + [...s.segment].length, 0);
                let currentMs = tStartMs;
                line.words = segments.map(seg => {
                    const charCount = [...seg.segment].length;
                    const wordDuration = totalChars > 0 ? (charCount / totalChars) * durationMs : durationMs / segments.length;
                    const wordStart = currentMs;
                    currentMs += Math.round(wordDuration);
                    return {
                        surface: seg.segment,
                        readingForm: '',
                        partOfSpeech: [lang === 'ja' ? '名詞' : 'Other', '*', '*', '*'],
                        tStartMs: wordStart,
                        tEndMs: currentMs,
                        dictionaryForm: seg.segment,
                        isOov: false,
                    };
                });
            } catch (e) {
                const chars = [...text].filter(c => c.trim());
                const charDuration = chars.length > 0 ? durationMs / chars.length : durationMs;
                line.words = chars.map((c, i) => ({
                    surface: c,
                    readingForm: '',
                    partOfSpeech: ['Other', '*', '*', '*'],
                    tStartMs: tStartMs + i * charDuration,
                    tEndMs: tStartMs + (i + 1) * charDuration,
                    dictionaryForm: c,
                    isOov: false,
                }));
            }
        }
    }
}

