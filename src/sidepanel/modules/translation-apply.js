// ============================================================
// translation-apply.js - 逐字对齐、翻译应用、LRC 加载合并
// ============================================================

import { AppState, AppConstants, _log, _warn } from '../../modules/state.js';
import { Wordbook } from '../../modules/wordbook.js';
import { segmentJapaneseSubtitles, segmentJapaneseSubtitlesAsync, segmentEnglishSubtitles, segmentSubtitlesUnified } from '../../modules/subtitle-processor.js';
import { formatTime, downloadFile } from '../../modules/ui-utils.js';
import * as LearningDB from '../../modules/learning-db.js';
import { BATCH_SIZE, MAX_CARDS, COLOR_PALETTE, SCROLL_LOCK_TIME, SCROLL_THROTTLE, TIMING, RERENDER_COOLDOWN, filterState, posColors } from '../../modules/constants.js';
import { _renderSubtitleCards, toggleEditMode } from '../../player/modules/subtitle-render.js';
import { initCards, initGlobalScrollListeners, initSubtitles, setRepeatInterval, toggleRepeatMode, updateCardDOM } from '../../player/modules/card-management.js';
import { clearAllHighlights, scrollToCard, setRepeatFromToolbar, switchTab, toggleDrawer, updateSubtitleHighlight } from '../../player/modules/subtitle-navigate.js';
import { generateOutline, isInFilteredChapter, mapFilteredToGlobalTime, mapGlobalToFilteredProgress, toggleChapterFilter, toggleChapterFilterMode, updateChapterStatus } from '../../player/modules/search-outline.js';
import { hideTooltip, highlightSameWords, showTooltip, toggleTooltipBookmark } from '../../player/modules/tooltip-bookmark.js';
import { translateAllSubtitles, translationSettings } from './sidepanel-translate.js';
import { mediaEngine } from './sidepanel-media-engine.js';
import { ccActive, activateCC } from './sidepanel-cc-inject.js';
import { showPlayer } from '../app.js';
import { state, OPTIONS_STORAGE_KEY, LANG_FLAGS, subtitlesContainer, SKIP_POS_JA, SKIP_WORDS_JA } from './sidepanel-shared.js';
import { processSubtitles, parseAss } from './subtitle-format-parser.js';
import { annotateVocab, convertLinesToSubtitlesData } from '../../modules/subtitle-annotate-core.js';
import { dictManager } from './sidepanel-chrome-bridge.js';
import { _initAfterDataLoaded } from './subtitle-init.js';
import { _detectLangSimple, _kataToHira } from './subtitle-text-utils.js';

export async function _applyVerbatimLinesInSidepanel(verbatimLines, translation) {
    // Same logic as player.js applyVerbatimLines
    const allText = verbatimLines.map(l => l.text).join(' ');
    const detectedLang = _detectLangSimple(allText);

    const segmentedLines = [];
    for (const line of verbatimLines) {
        const tStartMs = line.startTime;
        const tEndMs = line.endTime || (tStartMs + line.duration);
        const durationMs = Math.max(tEndMs - tStartMs, 100);
        const text = line.text || '';

        let words;
        if (detectedLang === 'ja') {
            // Japanese: kuromoji tokenization, map to verbatim timestamps
            try {
                const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE_HYBRID', text });
                if (resp?.tokens && resp.tokens.length > 0) {
                    const charMap = _buildCharToVerbatimMap(line.words, tStartMs);
                    let charIdx = 0;
                    words = resp.tokens.map(t => {
                        const surface = t.surface || t;
                        const surfaceChars = [...surface];
                        const startIdx = charIdx;
                        const endIdx = charIdx + surfaceChars.length;
                        const wordStartMs = charMap[Math.min(startIdx, charMap.length - 1)]?.startMs || tStartMs;
                        const wordEndMs = charMap[Math.min(endIdx - 1, charMap.length - 1)]?.endMs || (wordStartMs + 500);
                        charIdx = endIdx;
                        const pos = t.pos || (t.partOfSpeech && t.partOfSpeech[0]) || '';
                        const reading = t.reading || '';
                        let readingForm = '';
                        const skipPosSet = new Set(['助詞', '補助記号', '記号', '空白', '接尾辞']);
                        if (reading && /[\u4E00-\u9FFF]/.test(surface) && !skipPosSet.has(pos)) {
                            readingForm = _kataToHira(reading);
                            if (readingForm === surface) readingForm = '';
                        }
                        return {
                            surface, readingForm, partOfSpeech: t.pos ? [t.pos] : (t.partOfSpeech || []),
                            tStartMs: wordStartMs, dDurationMs: wordEndMs - wordStartMs,
                            dictionaryForm: t.dictionaryForm || t.basic_form || surface,
                            isVocab: false, vocabMeaning: '', vocabLevel: '', vocabReading: '',
                        };
                    });
                }
            } catch (e) {
                console.warn('[Sidepanel] Kuromoji failed, using verbatim words:', e);
            }
            if (!words) {
                words = (line.words || []).map(w => ({
                    surface: w.text || w.surface, readingForm: '', partOfSpeech: [],
                    tStartMs: w.startTime, dDurationMs: w.duration,
                    dictionaryForm: w.text || w.surface, isVocab: false, vocabMeaning: '', vocabLevel: '', vocabReading: '',
                }));
            }
        } else if (detectedLang === 'en') {
            // English: map space-split words to verbatim timestamps
            const surfaces = text.split(/\s+/).filter(w => w);
            const charMap = _buildCharToVerbatimMap(line.words, tStartMs);
            let charIdx = 0;
            words = surfaces.map(w => {
                const chars = [...w];
                const startIdx = charIdx;
                const endIdx = charIdx + chars.length;
                const wordStartMs = charMap[Math.min(startIdx, charMap.length - 1)]?.startMs || tStartMs;
                const wordEndMs = charMap[Math.min(endIdx - 1, charMap.length - 1)]?.endMs || (wordStartMs + 500);
                charIdx = endIdx + 1;
                return {
                    surface: w, readingForm: '', partOfSpeech: ['EN'],
                    tStartMs: wordStartMs, dDurationMs: wordEndMs - wordStartMs,
                    dictionaryForm: w.toLowerCase().replace(/[.,!?;:'"()\[\]{}]+$/, ''),
                    isVocab: false, vocabMeaning: '', vocabLevel: '', vocabReading: '',
                };
            });
        } else {
            // Chinese/other: use verbatim words directly
            words = (line.words || []).map(w => ({
                surface: w.text || w.surface, readingForm: '', partOfSpeech: [],
                tStartMs: w.startTime, dDurationMs: w.duration,
                dictionaryForm: w.text || w.surface, isVocab: false, vocabMeaning: '', vocabLevel: '', vocabReading: '',
            }));
        }

        segmentedLines.push({ tStartMs, durationMs, text, words });
    }

    if (detectedLang === 'ja') {
        await annotateVocab(segmentedLines, dictManager);
    }

    AppState.subtitlesData = convertLinesToSubtitlesData(segmentedLines);

    if (translation) {
        _applyTranslationContent(AppState.subtitlesData, translation);
    }

    _renderSubtitleCards();
    _initAfterDataLoaded();
    showPlayer();

    if (mediaEngine._tabId && ccActive) {
        activateCC();
    }
}

export function _buildCharToVerbatimMap(verbatimWords, lineStartMs) {
    const charMap = [];
    for (const w of (verbatimWords || [])) {
        const surface = w.text || w.surface || '';
        const chars = [...surface];
        const startMs = w.startTime != null ? w.startTime : lineStartMs;
        const endMs = w.endTime != null ? w.endTime : (startMs + (w.duration || 500));
        const perCharMs = chars.length > 0 ? (endMs - startMs) / chars.length : 0;
        for (let i = 0; i < chars.length; i++) {
            charMap.push({ char: chars[i], startMs: Math.round(startMs + perCharMs * i), endMs: Math.round(startMs + perCharMs * (i + 1)) });
        }
    }
    return charMap;
}


export function _applyTranslationContent(lines, translationText) {
    if (!translationText) return;
    const transLines = translationText.split('\n');
    const timeRegex = /\[(\d{2}):(\d{2})\.(\d{2,3})\]/;
    const transEntries = [];
    for (const line of transLines) {
        const m = line.match(timeRegex);
        if (!m) continue;
        const ms = parseInt(m[1]) * 60000 + parseInt(m[2]) * 1000 + parseInt(m[3].padEnd(3, '0'));
        const text = line.replace(/\[\d{2}:\d{2}\.\d{2,3}\]/g, '').trim();
        if (text) transEntries.push({ timestamp: ms, text });
    }
    if (transEntries.length === 0) return;
    for (let i = 0; i < lines.length; i++) {
        const subTime = lines[i].timestamp;
        let closestIdx = 0;
        let closestDiff = Infinity;
        for (let j = 0; j < transEntries.length; j++) {
            const diff = Math.abs(transEntries[j].timestamp - subTime);
            if (diff < closestDiff) { closestDiff = diff; closestIdx = j; }
        }
        if (closestDiff < 3000) lines[i].translation = transEntries[closestIdx].text;
    }
}

export async function loadSubtitleFromLrcText(text, title, translationText) {
    // 根据内容检测格式并解析
    let cues = [];
    const trimmed = text.trim();

    // 尝试JSON3格式（YouTube json3）
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
            const json = JSON.parse(trimmed);
            if (json.events || json.ws_res) {
                await processSubtitles(json, 'auto');
                const mediaTitle = document.getElementById('media-title');
                if (mediaTitle && title) mediaTitle.textContent = title;
                return;
            }
        } catch (e) { /* not JSON3 */ }
    }

    // 尝试SRT格式
    if (/\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(trimmed)) {
        const srtBlocks = trimmed.split(/\n\s*\n/);
        for (const block of srtBlocks) {
            const lines = block.split('\n').filter(l => l.trim());
            const timeLine = lines.find(l => /-->/.test(l));
            if (!timeLine) continue;
            const match = timeLine.match(/(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/);
            if (!match) continue;
            const startMs = parseInt(match[1])*3600000 + parseInt(match[2])*60000 + parseInt(match[3])*1000 + parseInt(match[4]);
            const endMs = parseInt(match[5])*3600000 + parseInt(match[6])*60000 + parseInt(match[7])*1000 + parseInt(match[8]);
            const textLines = lines.slice(lines.indexOf(timeLine) + 1);
            const text = textLines.join(' ').replace(/<[^>]+>/g, '').trim();
            if (text) cues.push({ startMs, endMs, text });
        }
    }
    // 尝试VTT格式
    else if (trimmed.startsWith('WEBVTT')) {
        const vttText = trimmed.replace(/^WEBVTT[^\n]*\n/, '');
        const vttBlocks = vttText.split(/\n\s*\n/);
        for (const block of vttBlocks) {
            const lines = block.split('\n').filter(l => l.trim());
            const timeLine = lines.find(l => /-->/.test(l));
            if (!timeLine) continue;
            const match = timeLine.match(/(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/);
            if (!match) continue;
            const startMs = parseInt(match[1])*3600000 + parseInt(match[2])*60000 + parseInt(match[3])*1000 + parseInt(match[4]);
            const endMs = parseInt(match[5])*3600000 + parseInt(match[6])*60000 + parseInt(match[7])*1000 + parseInt(match[8]);
            const textLines = lines.slice(lines.indexOf(timeLine) + 1);
            const text = textLines.join(' ').replace(/<[^>]+>/g, '').trim();
            if (text) cues.push({ startMs, endMs, text });
        }
    }
    // 尝试ASS格式
    else if (/\[Script Info\]/.test(trimmed) || /^Dialogue:/m.test(trimmed)) {
        const assLines = parseAss(text);
        if (assLines.length > 0) {
            for (const al of assLines) {
                cues.push({ startMs: al.timestamp, endMs: al.timestamp + al.durationMs, text: al.text });
            }
        }
    }
    // 尝试LRC格式
    else {
        const lines = text.split('\n');
        const timeRegex = /\[(\d{2}):(\d{2})\.(\d{2,3})\]/g;
        for (const line of lines) {
            const matches = [...line.matchAll(timeRegex)];
            if (matches.length === 0) continue;
            const lrcText = line.replace(/\[\d{2}:\d{2}\.\d{2,3}\]/g, '').trim();
            if (!lrcText) continue;
            for (const m of matches) {
                const startMs = parseInt(m[1]) * 60000 + parseInt(m[2]) * 1000 + parseInt(m[3].padEnd(3, '0'));
                cues.push({ startMs, endMs: startMs + 3000, text: lrcText });
            }
        }
        cues.sort((a, b) => a.startMs - b.startMs);
    }

    if (cues.length === 0) return;

    // Filter empty cues
    const validCues = cues.filter(cue => cue.text && cue.text.trim());
    if (validCues.length === 0) return;

    // Detect language from content
    let hasHiraganaKatakana = false;
    let hasCJK = false;
    for (const cue of validCues) {
        if (/[\u3040-\u309F\u30A0-\u30FF]/.test(cue.text)) hasHiraganaKatakana = true;
        if (/[\u4E00-\u9FFF]/.test(cue.text)) hasCJK = true;
    }
    let lang = 'en';
    if (hasHiraganaKatakana) lang = 'ja';
    else if (hasCJK) lang = 'zh';
    AppState.currentLanguage = lang;

    // Process each cue: word segmentation + timestamp assignment (same as processBilibiliSubtitles)
    const lines = [];
    for (const cue of validCues) {
        const startMs = cue.startMs;
        const endMs = cue.endMs || startMs + 3000;
        const durMs = Math.max(endMs - startMs, 100);
        const cueText = cue.text.trim();

        let wordSegments = [];
        if (lang === 'ja') {
            try {
                const kuromojiReady = await new Promise(resolve => {
                    chrome.runtime.sendMessage({ type: 'CHECK_STATUS' }, resp => {
                        resolve(resp?.ready);
                    });
                });
                if (kuromojiReady) {
                    const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE_HYBRID', text: cueText });
                    const tokens = resp?.tokens || [];
                    const skipPosSet = new Set(['助詞', '補助記号', '記号', '空白', '接尾辞']);
                    wordSegments = tokens
                        .filter(t => {
                            const surface = t.surface || t;
                            return surface && surface.trim();
                        })
                        .map(t => {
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
                                reading: readingForm,
                                pos: pos || 'Unknown',
                                is_vocab: false
                            };
                        });
                } else {
                    wordSegments = [...cueText].filter(c => c.trim()).map(c => ({
                        surface: c, reading: '', pos: 'Unknown', is_vocab: false
                    }));
                }
            } catch (e) {
                wordSegments = [...cueText].filter(c => c.trim()).map(c => ({
                    surface: c, reading: '', pos: 'Unknown', is_vocab: false
                }));
            }
        } else if (lang === 'zh') {
            try {
                const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
                wordSegments = Array.from(segmenter.segment(cueText))
                    .filter(s => s.segment && s.segment.trim())
                    .map(s => ({
                        surface: s.segment, reading: '', pos: 'Unknown', is_vocab: false
                    }));
            } catch (e) {
                wordSegments = [...cueText].filter(c => c.trim()).map(c => ({
                    surface: c, reading: '', pos: 'Unknown', is_vocab: false
                }));
            }
        } else {
            wordSegments = cueText.split(/\s+/).filter(w => w).map(w => ({
                surface: w, reading: '', pos: 'EN', is_vocab: false
            }));
        }

        const wordCount = wordSegments.length;
        const msPerWord = wordCount > 0 ? durMs / wordCount : durMs;
        for (let j = 0; j < wordSegments.length; j++) {
            wordSegments[j].timestamp = Math.round(startMs + j * msPerWord);
        }

        lines.push({
            text: cueText,
            tStartMs: startMs,
            durationMs: durMs,
            words: wordSegments,
            translation: '',
            notes: '',
            speaker: '-'
        });
    }

    if (lang === 'ja') {
        await annotateVocab(lines, dictManager);
    }

    AppState.subtitlesData = convertLinesToSubtitlesData(lines);

    if (translationText) {
        _applyTranslationContent(AppState.subtitlesData, translationText);
    }

    // 更新标题
    const mediaTitle = document.getElementById('media-title');
    if (mediaTitle && title) mediaTitle.textContent = title;

    _renderSubtitleCards();
    _initAfterDataLoaded();
    showPlayer();

    if (mediaEngine._tabId && ccActive) {
        activateCC();
    }
}

