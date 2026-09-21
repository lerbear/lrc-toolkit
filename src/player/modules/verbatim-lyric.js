// ============================================================
// verbatim-lyric.js — 逐字歌词
// ============================================================
// 源自: player.js C6 批3提取
// 函数: applyVerbatimLines/tokenizeVerbatimLine/buildCharToVerbatimMap/mapVerbatimWords
// ============================================================

import { detectLanguageFromText, convertLinesToSubtitlesData, applyTranslationContent } from './subtitle-parser.js';
import { annotateVocab, hasKanji, kataToHira, mergePunctuationTokens, SKIP_POS_JA } from './subtitle-annotator.js';
import { _setSubtitlesData, _renderSubtitleCards, _initAfterDataLoaded } from './subtitle-render.js';

/**
 * Apply verbatim (word-level timestamp) lyrics to the player.
 * Extracted from loadMusicSong so the cross-lyric flow (鎷兼嫾涔? can reuse it.
 * @param {Array} verbatimLines - parsed verbatim lines (YRC/QRC/KRC)
 * @param {string} translation - optional translation text
 */
export async function applyVerbatimLines(verbatimLines, translation, dictManager) {
    const allText = verbatimLines.map(l => l.text).join(' ');
    const detectedLang = detectLanguageFromText(allText);

    const segmentedLines = [];
    for (const line of verbatimLines) {
        const tStartMs = line.startTime;
        const tEndMs = line.endTime || (tStartMs + line.duration);
        const durationMs = Math.max(tEndMs - tStartMs, 100);
        const text = line.text || '';

        let words;
        if (detectedLang === 'ja') {
            words = await tokenizeVerbatimLine(text, line.words, tStartMs, detectedLang);
        } else if (detectedLang === 'en') {
            words = mapVerbatimWords(text, line.words, tStartMs);
        } else {
            words = line.words.map(w => ({
                surface: w.text || w.surface,
                readingForm: '',
                partOfSpeech: [],
                tStartMs: w.startTime,
                dDurationMs: w.duration,
                dictionaryForm: w.text || w.surface,
                isVocab: false,
                vocabMeaning: '',
                vocabLevel: '',
                vocabReading: '',
            }));
        }

        segmentedLines.push({
            tStartMs: tStartMs,
            durationMs: durationMs,
            text: text,
            words: words,
        });
    }

    if (detectedLang === 'ja') {
        await annotateVocab(segmentedLines, dictManager);
    }

    const lines = convertLinesToSubtitlesData(segmentedLines);

    if (translation) {
        applyTranslationContent(lines, translation);
    }

    if (typeof _setSubtitlesData === 'function') {
        _setSubtitlesData(lines);
    }
    window.subtitlesData = lines;
    if (typeof _renderSubtitleCards === 'function') _renderSubtitleCards();
    if (typeof _initAfterDataLoaded === 'function') _initAfterDataLoaded();
}


/**
 * Tokenize a verbatim line using kuromoji, then merge with word-level timestamps
 * Kuromoji gives us proper word segmentation + readings
 * Verbatim timestamps give us precise timing per character/word
 */
export async function tokenizeVerbatimLine(text, verbatimWords, lineStartMs, lang) {
    if (!text || !text.trim()) return [];

    // Try kuromoji first
    try {
        const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE_HYBRID', text: text });
        if (resp?.tokens && resp.tokens.length > 0) {
            const rawTokens = resp.tokens;

            // Build character-to-verbatim mapping
            const charMap = buildCharToVerbatimMap(verbatimWords, lineStartMs);

            // Map kuromoji tokens to verbatim timestamps
            let charIdx = 0;
            const words = rawTokens.map(t => {
                const surface = t.surface || t;
                const surfaceChars = [...surface];
                const startIdx = charIdx;
                const endIdx = charIdx + surfaceChars.length;

                // Get timestamp from verbatim data
                const wordStartMs = charMap[Math.min(startIdx, charMap.length - 1)]?.startMs || lineStartMs;
                const wordEndMs = charMap[Math.min(endIdx - 1, charMap.length - 1)]?.endMs || (wordStartMs + 500);

                charIdx = endIdx;

                const pos = t.pos || (t.partOfSpeech && t.partOfSpeech[0]) || '';
                const reading = t.reading || '';
                let readingForm = '';
                if (reading && hasKanji(surface) && !SKIP_POS_JA.has(pos)) {
                    readingForm = kataToHira(reading);
                    if (readingForm === surface) readingForm = '';
                }

                return {
                    surface: surface,
                    readingForm: readingForm,
                    partOfSpeech: t.pos ? [t.pos] : (t.partOfSpeech || []),
                    tStartMs: wordStartMs,
                    dDurationMs: wordEndMs - wordStartMs,
                    dictionaryForm: t.dictionaryForm || t.basic_form || surface,
                    isVocab: false,
                    vocabMeaning: '',
                    vocabLevel: '',
                    vocabReading: '',
                };
            });

            return mergePunctuationTokens(words);
        }
    } catch (e) {
        console.warn('[Player] Kuromoji tokenization failed for verbatim line, using verbatim words:', e);
    }

    // Fallback: use verbatim words directly
    return verbatimWords.map(w => ({
        surface: w.text || w.surface,
        readingForm: '',
        partOfSpeech: [],
        tStartMs: w.startTime,
        dDurationMs: w.duration,
        dictionaryForm: w.text || w.surface,
        isVocab: false,
        vocabMeaning: '',
        vocabLevel: '',
        vocabReading: '',
    }));
}

/**
 * Build a mapping from character index to verbatim timestamp
 */
export function buildCharToVerbatimMap(verbatimWords, lineStartMs) {
    const charMap = [];
    for (const w of verbatimWords) {
        const surface = w.text || w.surface || '';
        const chars = [...surface];
        const startMs = w.startTime != null ? w.startTime : lineStartMs;
        const endMs = w.endTime != null ? w.endTime : (startMs + (w.duration || 500));
        const perCharMs = chars.length > 0 ? (endMs - startMs) / chars.length : 0;

        for (let i = 0; i < chars.length; i++) {
            charMap.push({
                char: chars[i],
                startMs: Math.round(startMs + perCharMs * i),
                endMs: Math.round(startMs + perCharMs * (i + 1)),
            });
        }
    }
    return charMap;
}

/**
 * Map space-split words to verbatim timestamps (for English)
 */
export function mapVerbatimWords(text, verbatimWords, lineStartMs) {
    const surfaces = text.split(/\s+/).filter(w => w);
    const charMap = buildCharToVerbatimMap(verbatimWords, lineStartMs);

    let charIdx = 0;
    return surfaces.map(w => {
        const chars = [...w];
        const startIdx = charIdx;
        const endIdx = charIdx + chars.length;

        const wordStartMs = charMap[Math.min(startIdx, charMap.length - 1)]?.startMs || lineStartMs;
        const wordEndMs = charMap[Math.min(endIdx - 1, charMap.length - 1)]?.endMs || (wordStartMs + 500);

        charIdx = endIdx + 1; // +1 for the space

        return {
            surface: w,
            readingForm: '',
            partOfSpeech: ['EN'],
            tStartMs: wordStartMs,
            dDurationMs: wordEndMs - wordStartMs,
            dictionaryForm: w.toLowerCase().replace(/[.,!?;:'"()\[\]{}]+$/, ''),
            isVocab: false,
            vocabMeaning: '',
            vocabLevel: '',
            vocabReading: '',
        };
    });
}

