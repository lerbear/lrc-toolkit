// ============================================================
// subtitle-format-parser.js - JSON3/XML/Bilibili/SRT/VTT/LRC/ASS 解析
// ============================================================

import { AppState, AppConstants, _log, _warn } from '../../modules/state.js';
import { parseJson3, detectLanguage, segmentJapaneseSubtitles, segmentJapaneseSubtitlesAsync, segmentEnglishSubtitles, segmentSubtitlesUnified } from '../../modules/subtitle-processor.js';
import { formatTime } from '../../modules/ui-utils.js';
import { subtitleSegmenter } from '../../modules/subtitle-segmenter.js';
import { BATCH_SIZE, MAX_CARDS, COLOR_PALETTE, SCROLL_LOCK_TIME, SCROLL_THROTTLE, TIMING, RERENDER_COOLDOWN, filterState, posColors } from '../../modules/constants.js';
import { _renderSubtitleCards } from '../../player/modules/subtitle-render.js';
import { showPlayer } from '../app.js';
import { mediaEngine } from './sidepanel-media-engine.js';
import { ccActive, activateCC } from './sidepanel-cc-inject.js';
import { translateAllSubtitles, translationSettings } from './sidepanel-translate.js';
import { state, OPTIONS_STORAGE_KEY, LANG_FLAGS, subtitlesContainer } from './sidepanel-shared.js';
import { segmentWithTokenizer, annotateVocab, convertLinesToSubtitlesData } from '../../modules/subtitle-annotate-core.js';
import { dictManager } from './sidepanel-chrome-bridge.js';
import { _initAfterDataLoaded } from './subtitle-init.js';

export async function processSubtitles(jsonData, lang) {
    // 将 languageCode 传入 parseJson3，避免字符检测误判
    const parseResult = parseJson3(jsonData, lang);
    if (!parseResult.wordsWithTime || parseResult.wordsWithTime.length === 0) {
        alert('未找到字幕内容');
        return;
    }

    if (lang === 'auto') lang = detectLanguage(parseResult);
    AppState.currentLanguage = lang;

    const totalChars = parseResult.wordsWithTime.length;
    const LARGE_THRESHOLD = 50000;

    let lines;
    if (lang === 'ja') {
        // 方案A: kuromoji优先（提供词性/原形/读音），无kuromoji时回退BudouX+Intl.Segmenter
        let kuromojiReady = false;
        try {
            const statusResp = await chrome.runtime.sendMessage({ type: 'CHECK_STATUS' });
            kuromojiReady = statusResp?.ready;
        } catch (e) {}

        if (kuromojiReady) {
            try {
                lines = await segmentWithTokenizer(parseResult);
            } catch (e) {
                console.warn('[LRC Toolkit] Kuromoji segmentation failed, falling back to BudouX:', e);
                try {
                    lines = segmentSubtitlesUnified(parseResult, lang, subtitleSegmenter);
                } catch (e2) {
                    lines = segmentJapaneseSubtitles(parseResult, null);
                }
            }
        } else {
            try {
                lines = segmentSubtitlesUnified(parseResult, lang, subtitleSegmenter);
            } catch (e) {
                console.warn('[LRC Toolkit] BudouX segmentation failed, falling back:', e);
                lines = segmentJapaneseSubtitles(parseResult, null);
            }
        }
    } else {
        // 英语: 使用 SubtitleSegmenter 统一断句
        try {
            lines = segmentSubtitlesUnified(parseResult, lang, subtitleSegmenter);
        } catch (e) {
            console.warn('[LRC Toolkit] Unified segmentation failed, falling back:', e);
            lines = segmentEnglishSubtitles(parseResult);
        }
    }

    for (let i = 0; i < lines.length; i++) {
        if (!lines[i].durationMs) {
            if (i + 1 < lines.length) {
                lines[i].durationMs = lines[i + 1].tStartMs - lines[i].tStartMs;
            } else {
                lines[i].durationMs = 3000;
            }
        }
    }

    if (lang === 'ja') {
        await annotateVocab(lines, dictManager);
    }

    AppState.subtitlesData = convertLinesToSubtitlesData(lines);
    _renderSubtitleCards();
    _initAfterDataLoaded();
    showPlayer();

    // 自动翻译（YouTube 字幕，默认开启）
    if (translationSettings.autoTranslateYouTube && mediaEngine._tabId && AppState.subtitlesData.length > 0) {
        translateAllSubtitles(false);
    }

    if (mediaEngine._tabId && ccActive) {
        activateCC();
    }
}

export async function processXmlSubtitles(xmlText, lang) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'text/xml');
    const textNodes = doc.querySelectorAll('text');

    var wordsWithTime = [];
    var detectedLang = 'en';

    for (const node of textNodes) {
        const startMs = Math.round(parseFloat(node.getAttribute('start')) * 1000);
        const durMs = Math.round(parseFloat(node.getAttribute('dur') || '3') * 1000);
        const text = (node.textContent || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();
        if (!text) continue;

        var words = text.split(/\s+/).filter(function(w) { return w; });
        if (words.length === 0) continue;

        var isEnglishWord = /^[a-zA-Z]/.test(words[0]);
        if (isEnglishWord) {
            var msPerWord = durMs / words.length;
            for (var j = 0; j < words.length; j++) {
                wordsWithTime.push({ char: words[j], tStart: startMs + Math.round(j * msPerWord), isPrecise: false, isEstimated: true, isSeverelyEstimated: false });
            }
        } else {
            detectedLang = 'ja';
            var charCount = text.replace(/ /g, '').length;
            var msPerChar = charCount > 0 ? durMs / charCount : durMs;
            var charIdx = 0;
            for (var ci = 0; ci < text.length; ci++) {
                var ch = text[ci];
                if (ch !== ' ') {
                    wordsWithTime.push({ char: ch, tStart: startMs + Math.round(charIdx * msPerChar), isPrecise: false, isEstimated: true, isSeverelyEstimated: false });
                    charIdx++;
                }
            }
        }
    }

    const parseResult = { wordsWithTime: wordsWithTime, language: detectedLang };
    if (parseResult.wordsWithTime.length === 0) { alert('未找到字幕内容'); return; }

    if (lang === 'auto') lang = detectLanguage(parseResult);
    AppState.currentLanguage = lang;

    let lines;
    if (lang === 'ja') {
        try {
            lines = segmentSubtitlesUnified(parseResult, lang, subtitleSegmenter);
        } catch (e) {
            console.warn('[LRC Toolkit] BudouX segmentation failed, falling back:', e);
            const statusResp = await chrome.runtime.sendMessage({ type: 'CHECK_STATUS' });
            if (statusResp?.ready) {
                lines = await segmentWithTokenizer(parseResult);
            } else {
                lines = segmentJapaneseSubtitles(parseResult, null);
            }
        }
    } else {
        try {
            lines = segmentSubtitlesUnified(parseResult, lang, subtitleSegmenter);
        } catch (e) {
            console.warn('[LRC Toolkit] Unified segmentation failed, falling back:', e);
            lines = segmentEnglishSubtitles(parseResult);
        }
    }

    for (let i = 0; i < lines.length; i++) {
        if (!lines[i].durationMs) {
            if (i + 1 < lines.length) {
                lines[i].durationMs = lines[i + 1].tStartMs - lines[i].tStartMs;
            } else {
                lines[i].durationMs = 3000;
            }
        }
    }

    if (lang === 'ja') {
        await annotateVocab(lines, dictManager);
    }

    AppState.subtitlesData = convertLinesToSubtitlesData(lines);
    _renderSubtitleCards();
    _initAfterDataLoaded();
    showPlayer();

    // 本地字幕不自动翻译，需要用户在 popup 手动点击翻译

    if (mediaEngine._tabId && ccActive) {
        activateCC();
    }
}

export async function processBilibiliSubtitles(jsonData, lang = 'auto') {
    const body = Array.isArray(jsonData?.body) ? jsonData.body : [];

    // Keep original line structure for B站 subtitles (no sentence segmentation)
    // Each line will be word-segmented internally, but line count stays the same
    const lines = [];
    var detectedLang = 'en';
    var hasHiraganaKatakana = false;
    var hasCJK = false;

    // Detect language from all lines first
    for (const item of body) {
        const text = String(item.content || '').trim();
        if (!text) continue;
        if (/[\u3040-\u309F\u30A0-\u30FF]/.test(text)) hasHiraganaKatakana = true;
        if (/[\u4E00-\u9FFF]/.test(text)) hasCJK = true;
    }

    if (hasHiraganaKatakana) detectedLang = 'ja';
    else if (hasCJK) detectedLang = 'zh';

    // Map track languageCode to internal lang
    if (lang !== 'auto') {
        const lower = lang.toLowerCase();
        if (lower.startsWith('ja')) lang = 'ja';
        else if (lower.startsWith('zh') || lower.startsWith('yue')) lang = 'zh';
        else if (lower.startsWith('en')) lang = 'en';
        else if (lower.startsWith('ko')) lang = 'ko';
        else if (lower.startsWith('fr') || lower.startsWith('de') || lower.startsWith('es') || lower.startsWith('ru')) lang = 'en';
        else lang = detectedLang;
    } else {
        lang = detectedLang;
    }
    AppState.currentLanguage = lang;

    // Process each line: keep original structure, do word segmentation internally
    for (const item of body) {
        const startMs = Math.round(Number(item.from || 0) * 1000);
        const endMs = Math.round(Number(item.to || 0) * 1000);
        const durMs = Math.max(endMs - startMs, 500);
        const text = String(item.content || '').trim();
        if (!text) continue;

        // Word segmentation based on language
        let wordSegments = [];
        if (lang === 'ja') {
            // Japanese: use kuromoji if available, fallback to character split
            try {
                const kuromojiReady = await new Promise(resolve => {
                    chrome.runtime.sendMessage({ type: 'CHECK_STATUS' }, resp => {
                        resolve(resp?.ready);
                    });
                });
                if (kuromojiReady) {
                    const tokens = await new Promise((resolve, reject) => {
                        chrome.runtime.sendMessage({ type: 'TOKENIZE', text }, resp => {
                            if (resp?.error) reject(new Error(resp.error));
                            else resolve(resp?.tokens || []);
                        });
                    });
                    wordSegments = tokens.map(t => ({
                        surface: t.surface_form,
                        reading: t.reading || '',
                        pos: t.part_of_speech || 'その他',
                        is_vocab: false
                    }));
                } else {
                    // Fallback: character split
                    wordSegments = text.split('').filter(c => c !== ' ').map(c => ({
                        surface: c, reading: '', pos: 'その他', is_vocab: false
                    }));
                }
            } catch (e) {
                console.warn('[LRC Toolkit] Kuromoji failed, using char split:', e);
                wordSegments = text.split('').filter(c => c !== ' ').map(c => ({
                    surface: c, reading: '', pos: 'その他', is_vocab: false
                }));
            }
        } else if (lang === 'zh') {
            // Chinese: use Intl.Segmenter
            try {
                const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
                wordSegments = Array.from(segmenter.segment(text)).map(s => ({
                    surface: s.segment, reading: '', pos: 'その他', is_vocab: false
                }));
            } catch (e) {
                // Fallback: character split
                wordSegments = text.split('').filter(c => c !== ' ').map(c => ({
                    surface: c, reading: '', pos: 'その他', is_vocab: false
                }));
            }
        } else {
            // English/other: split by spaces
            wordSegments = text.split(/\s+/).filter(w => w).map(w => ({
                surface: w, reading: '', pos: 'EN', is_vocab: false
            }));
        }

        // Assign timestamps to words within this line
        const wordCount = wordSegments.length;
        const msPerWord = wordCount > 0 ? durMs / wordCount : durMs;
        for (let j = 0; j < wordSegments.length; j++) {
            wordSegments[j].timestamp = startMs + Math.round(j * msPerWord);
        }

        lines.push({
            text,
            tStartMs: startMs,
            durationMs: durMs,
            words: wordSegments,
            translation: '',
            notes: '',
            speaker: '-'
        });
    }

    if (lines.length === 0) {
        alert('未找到 B 站字幕内容');
        return;
    }

    // Annotate vocabulary for Japanese
    if (lang === 'ja') {
        await annotateVocab(lines, dictManager);
    }

    console.log('[LRC Toolkit] Bilibili subtitles processed:', lines.length, 'lines, lang:', lang);

    // Convert to AppState.subtitlesData format
    AppState.subtitlesData = convertLinesToSubtitlesData(lines);
    _renderSubtitleCards();
    _initAfterDataLoaded();
    showPlayer();

    if (mediaEngine._tabId && ccActive) {
        activateCC();
    }
}


export function parseSubtitleText(text, ext) {
    // 兼容带点号和不带点号的扩展名
    const e = ext.startsWith('.') ? ext : '.' + ext;
    try {
        if (e === '.json3' || e === '.json') {
            const jsonData = JSON.parse(text);
            return { _rawJson: jsonData, _type: 'json3' };
        } else if (e === '.srt' || e === '.vtt') {
            return parseSrtOrVtt(text, e);
        } else if (e === '.lrc') {
            return parseLrc(text);
        } else if (e === '.ass') {
            return parseAss(text);
        }
    } catch (err) {
        console.error('[LRC Toolkit] Subtitle parse error:', err);
    }
    return null;
}


export function parseSrtOrVtt(text, format) {
    const lines = [];
    let cleaned = text;
    if (format === 'vtt') {
        const headerEnd = cleaned.indexOf('\n\n');
        if (headerEnd !== -1) cleaned = cleaned.substring(headerEnd + 2);
    }

    const blocks = cleaned.split(/\n\s*\n/);
    for (const block of blocks) {
        const blockLines = block.trim().split('\n');
        let timeLineIdx = -1;
        for (let i = 0; i < blockLines.length; i++) {
            if (blockLines[i].includes('-->')) { timeLineIdx = i; break; }
        }
        if (timeLineIdx === -1) continue;

        const timeParts = blockLines[timeLineIdx].split('-->');
        if (timeParts.length < 2) continue;

        const startMs = parseTimeString(timeParts[0].trim());
        const endMs = parseTimeString(timeParts[1].trim());
        const content = blockLines.slice(timeLineIdx + 1).join('\n').replace(/<[^>]+>/g, '').trim();
        if (!content) continue;

        lines.push({
            timestamp: startMs,
            durationMs: endMs - startMs,
            text: content,
            translation: '',
            notes: '',
            speaker: '-',
            words: [],
        });
    }
    return lines;
}

export function parseLrc(text) {
    const lines = [];
    const timeTagRegex = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
    const lrcLines = text.split('\n');

    for (const line of lrcLines) {
        const timestamps = [];
        let match;
        timeTagRegex.lastIndex = 0;
        while ((match = timeTagRegex.exec(line)) !== null) {
            const min = parseInt(match[1]);
            const sec = parseInt(match[2]);
            const ms = match[3] ? parseInt(match[3].padEnd(3, '0')) : 0;
            timestamps.push((min * 60 + sec) * 1000 + ms);
        }
        const content = line.replace(/\[\d{1,3}:\d{2}(?:\.\d{1,3})?\]/g, '').trim();
        if (!content || content.startsWith('[')) continue;

        for (const ts of timestamps) {
            lines.push({
                timestamp: ts,
                durationMs: 3000,
                text: content,
                translation: '',
                notes: '',
                speaker: '-',
                words: [],
            });
        }
    }

    lines.sort((a, b) => a.timestamp - b.timestamp);
    for (let i = 0; i < lines.length; i++) {
        if (i + 1 < lines.length) {
            lines[i].durationMs = lines[i + 1].timestamp - lines[i].timestamp;
        }
    }
    return lines;
}

export function parseAss(text) {
    const lines = [];
    const dialogueRegex = /^Dialogue:\s*\d+,([^,]+),([^,]+),([^,]*),([^,]*),([^,]*),([^,]*),([^,]*),(.+)$/;

    for (const line of text.split('\n')) {
        const match = dialogueRegex.exec(line.trim());
        if (!match) continue;

        const startMs = parseAssTime(match[1].trim());
        const endMs = parseAssTime(match[2].trim());
        const content = match[8].replace(/\{[^}]*\}/g, '').replace(/\\N/g, '\n').replace(/\\n/g, '\n').trim();
        if (!content) continue;

        lines.push({
            timestamp: startMs,
            durationMs: endMs - startMs,
            text: content,
            translation: '',
            notes: '',
            speaker: '-',
            words: [],
        });
    }
    return lines;
}

export function parseTimeString(str) {
    const parts = str.split(':');
    let h = 0, m = 0, s = 0, ms = 0;
    if (parts.length === 3) {
        h = parseInt(parts[0]) || 0;
        m = parseInt(parts[1]) || 0;
        const secParts = parts[2].replace(',', '.').split('.');
        s = parseInt(secParts[0]) || 0;
        ms = secParts[1] ? parseInt(secParts[1].padEnd(3, '0').substring(0, 3)) : 0;
    } else if (parts.length === 2) {
        m = parseInt(parts[0]) || 0;
        const secParts = parts[1].replace(',', '.').split('.');
        s = parseInt(secParts[0]) || 0;
        ms = secParts[1] ? parseInt(secParts[1].padEnd(3, '0').substring(0, 3)) : 0;
    }
    return (h * 3600 + m * 60 + s) * 1000 + ms;
}

export function parseAssTime(str) {
    const parts = str.split(':');
    if (parts.length !== 3) return 0;
    const h = parseInt(parts[0]) || 0;
    const m = parseInt(parts[1]) || 0;
    const secParts = parts[2].split('.');
    const s = parseInt(secParts[0]) || 0;
    const cs = secParts[1] ? parseInt(secParts[1].padEnd(2, '0')) : 0;
    return (h * 3600 + m * 60 + s) * 1000 + cs * 10;
}
