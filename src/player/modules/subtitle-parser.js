// ============================================================
// subtitle-parser.js — 字幕文件解析（纯数据变换）
// ============================================================
// 源自: player.js 批1提取
// 函数: parseSrt/parseVtt/parseAss/parseAssTime/parseLrc/parseChapterContent/
//       parseLrcStyleContent/applyTranslationContent/applyRubyContent/
//       applySpeakerContent/applyVocabContent/detectLanguageFromText/
//       convertLinesToSubtitlesData/escapeHtml/detectSubtitleFormat/getFormat
// 依赖: 无（纯函数）
// ============================================================

export function parseSrt(text) {
    const blocks = text.trim().split(/\n\s*\n/);
    const result = [];
    for (const block of blocks) {
        const lines = block.trim().split('\n');
        if (lines.length < 2) continue;
        const timeMatch = lines[1]?.match(/(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/);
        if (!timeMatch) continue;
        const startTime = parseInt(timeMatch[1]) * 3600 + parseInt(timeMatch[2]) * 60 + parseInt(timeMatch[3]) + parseInt(timeMatch[4]) / 1000;
        const endTime = parseInt(timeMatch[5]) * 3600 + parseInt(timeMatch[6]) * 60 + parseInt(timeMatch[7]) + parseInt(timeMatch[8]) / 1000;
        const textContent = lines.slice(2).join('\n').replace(/<[^>]+>/g, '').trim();
        if (textContent) result.push({ startTime, endTime, text: textContent });
    }
    return result;
}

export function parseVtt(text) {
    const cleaned = text.replace(/^WEBVTT.*\n/i, '');
    return parseSrt(cleaned);
}

export function parseAss(text) {
    const result = [];
    const lines = text.split('\n');
    for (const line of lines) {
        if (!line.startsWith('Dialogue:')) continue;
        const parts = line.substring(9).split(',');
        if (parts.length < 10) continue;
        const startTime = parseAssTime(parts[1].trim());
        const endTime = parseAssTime(parts[2].trim());
        const textContent = parts.slice(9).join(',').replace(/\{[^}]*\}/g, '').replace(/\\N/g, '\n').trim();
        if (textContent) result.push({ startTime, endTime, text: textContent });
    }
    return result;
}

export function parseAssTime(timeStr) {
    const match = timeStr.match(/(\d+):(\d{2}):(\d{2})\.(\d{2})/);
    if (!match) return 0;
    return parseInt(match[1]) * 3600 + parseInt(match[2]) * 60 + parseInt(match[3]) + parseInt(match[4]) / 100;
}

export function parseLrc(text) {
    const result = [];
    const lines = text.split('\n');
    for (const line of lines) {
        const match = line.match(/\[(\d{2}):(\d{2})[.:](\d{2,3})\](.*)/);
        if (!match) continue;
        const startTime = parseInt(match[1]) * 60 + parseInt(match[2]) + parseInt(match[3].padEnd(3, '0')) / 1000;
        const textContent = match[4].trim();
        if (textContent) result.push({ startTime, endTime: startTime + 5, text: textContent });
    }
    for (let i = 0; i < result.length - 1; i++) {
        result[i].endTime = result[i + 1].startTime;
    }
    return result;
}

export function parseChapterContent(content) {
    if (!content) return [];
    const result = [];
    const lines = content.trim().split('\n');
    for (const line of lines) {
        const match = line.match(/\[(\d{2}):(\d{2})[.:](\d{2,3})\](.*)/);
        if (!match) continue;
        const time = parseInt(match[1]) * 60 + parseInt(match[2]) + parseInt(match[3].padEnd(3, '0')) / 1000;
        const title = match[4].trim();
        if (title) result.push({ title, time });
    }
    for (let i = 0; i < result.length - 1; i++) {
        result[i].endTime = result[i + 1].time;
    }
    return result;
}

export function parseLrcStyleContent(content) {
    if (!content) return [];
    const result = [];
    const lines = content.trim().split('\n');
    const metaPattern = /^\[(ti|ar|al|by|offset|kana|language|encoding):/i;
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (metaPattern.test(trimmed)) continue;
        const match = trimmed.match(/\[(\d{2}):(\d{2})[.:](\d{2,3})\](.*)/);
        if (match) {
            const startTime = parseInt(match[1]) * 60 + parseInt(match[2]) + parseInt(match[3].padEnd(3, '0')) / 1000;
            result.push({ startTime, text: match[4].trim() });
        }
    }
    return result;
}

export function applyTranslationContent(lines, content) {
    if (!content || !lines.length) return;
    const translations = parseLrcStyleContent(content);
    console.log(`[Player] applyTranslationContent: ${lines.length} lines, ${translations.length} translations`);
    if (translations.length === lines.length) {
        for (let i = 0; i < lines.length; i++) lines[i].translation = translations[i].text;
    } else {
        const TOLERANCE_MS = 500;
        let matched = 0;
        for (const line of lines) {
            const ts = line.timestamp != null ? line.timestamp : Math.round((line.startTime || 0) * 1000);
            let bestDist = Infinity;
            let bestTrans = null;
            for (const t of translations) {
                const tMs = Math.round(t.startTime * 1000);
                const dist = Math.abs(ts - tMs);
                if (dist < bestDist && dist <= TOLERANCE_MS) {
                    bestDist = dist;
                    bestTrans = t.text;
                }
            }
            if (bestTrans) {
                line.translation = bestTrans;
                matched++;
            }
        }
        console.log(`[Player] applyTranslationContent: fuzzy matched ${matched}/${lines.length} (tolerance=${TOLERANCE_MS}ms)`);
    }
}

export function applyRubyContent(lines, content) {
    if (!content || !lines.length) return;
    const rubyLines = content.trim().split('\n');
    for (let i = 0; i < Math.min(lines.length, rubyLines.length); i++) {
        if (!lines[i].words) continue;
        const rubyText = rubyLines[i];
        const pairs = [];
        const regex = /([^\[]+)\[([^\]]+)\]/g;
        let m;
        while ((m = regex.exec(rubyText)) !== null) pairs.push({ surface: m[1], reading: m[2] });
        if (pairs.length > 0) {
            let pairIdx = 0;
            for (const word of lines[i].words) {
                if (pairIdx < pairs.length && word.surface === pairs[pairIdx].surface) {
                    word.reading = pairs[pairIdx].reading;
                    pairIdx++;
                }
            }
        }
    }
}

export function applySpeakerContent(lines, content) {
    if (!content || !lines.length) return;
    const speakers = parseLrcStyleContent(content);
    if (speakers.length === lines.length) {
        for (let i = 0; i < lines.length; i++) lines[i].speaker = speakers[i].text;
    }
}

export function applyVocabContent(lines, content) {
}

export function detectLanguageFromText(text) {
    if (!text) return 'en';
    const sample = text.substring(0, 5000);
    let hasKana = false, hasCJK = false, hasLatin = false;
    for (let i = 0; i < sample.length; i++) {
        const code = sample.charCodeAt(i);
        if ((0x3040 <= code && code <= 0x309F) || (0x30A0 <= code && code <= 0x30FF)) hasKana = true;
        else if (0x4E00 <= code && code <= 0x9FFF) hasCJK = true;
        else if ((0x0041 <= code && code <= 0x005A) || (0x0061 <= code && code <= 0x007A)) hasLatin = true;
    }
    if (hasKana) return 'ja';
    if (hasCJK) return 'zh-hans';
    if (hasLatin) return 'en';
    return 'en';
}

export function convertLinesToSubtitlesData(lines) {
    return lines.map(line => ({
        timestamp: line.tStartMs,
        text: line.text,
        translation: line.translation || '',
        notes: line.notes || '',
        speaker: line.speaker || '-',
        words: (line.words || []).map(w => ({
            surface: w.surface,
            reading: w.readingForm || '',
            pos: Array.isArray(w.partOfSpeech) ? w.partOfSpeech[0] : (w.partOfSpeech || 'その他'),
            timestamp: w.tStartMs,
            is_vocab: w.isVocab || false,
            vocab_meaning: w.vocabMeaning || '',
            vocab_level: w.vocabLevel || '',
            vocab_prototype: w.dictionaryForm || '',
            vocab_reading: w.vocabReading || '',
            vocab_orig_text: w.surface,
            is_grammar: w.isGrammar || false,
            jlpt: w.vocabLevel || '',
            need_annotation: !!(w.readingForm),
        })),
    }));
}

export function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

export function detectSubtitleFormat(text) {
    if (!text || !text.trim()) return null;
    const t = text.trim();

    if (t.startsWith('{') && (t.includes('"events"') || t.includes('"segs"'))) return 'json3';
    if (t.startsWith('[Script Info]') || t.startsWith('Title:')) return 'ass';
    if (t.startsWith('WEBVTT')) return 'vtt';
    if (/^\d+\s*\n\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->/.test(t)) return 'srt';
    if (/^\[.{1,10}\]/.test(t) && /\[\d{1,2}:\d{2}/.test(t)) return 'lrc';

    if (t.includes('-->')) return 'srt';
    if (/\[\d{1,2}:\d{2}/.test(t)) return 'lrc';
    if (t.includes('Dialogue:')) return 'ass';

    return 'lrc';
}

export function getFormat(filename) {
    const ext = filename.split('.').pop().toLowerCase();
    return { srt: 'srt', vtt: 'vtt', ass: 'ass', lrc: 'lrc', json3: 'json3', json: 'json3' }[ext] || 'srt';
}