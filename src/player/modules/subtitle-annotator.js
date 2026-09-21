// subtitle-annotator.js — 日语分词注音函数
// 从 player.js 提取（C6 batch 2）

export function kataToHira(str) {
    if (!str) return '';
    return str.replace(/[\u30A1-\u30F6]/g, ch => {
        const code = ch.charCodeAt(0) - 0x60;
        return String.fromCharCode(code);
    });
}

export function hasKanji(str) {
    return /[\u4E00-\u9FAF]/.test(str);
}

export function isKanaOrSymbol(str) {
    if (!str) return true;
    for (const ch of str) {
        const code = ch.charCodeAt(0);
        if (0x4E00 <= code && code <= 0x9FAF) return false;
    }
    return true;
}

export const PUNCTUATION_MERGE = new Set([
    '、', '。', '，', '．', '！', '？', '…', '⋯', '｣', '）', '】', '」', '』',
    '!', '?', ',', '.', ';', ':', ')', ']', '}', '\u3001', '\u3002',
]);

export const PUNCTUATION_PREFIX = new Set([
    '｢', '（', '【', '「', '『', '(', '[', '{',
]);

export function getPosTag(token) {
    const pos = token.partOfSpeech;
    if (Array.isArray(pos)) return pos[0] || '';
    if (typeof pos === 'string') return pos;
    return '';
}

export function getPosDetail(token) {
    const pos = token.partOfSpeech;
    if (Array.isArray(pos)) return pos[1] || '';
    return '';
}

export function mergePunctuationTokens(tokens) {
    if (tokens.length <= 1) return tokens;
    const result = [];
    let pendingPrefix = null;

    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        const surface = token.surface || '';
        const pos = getPosTag(token);

        // Skip pure whitespace tokens
        if (/^\s+$/.test(surface)) continue;

        // If this is a closing punctuation, merge with previous word
        if (PUNCTUATION_MERGE.has(surface) || pos === '補助記号' || pos === '記号') {
            if (result.length > 0) {
                const prev = result[result.length - 1];
                prev.surface += surface;
                // Don't propagate reading for punctuation
                prev.tStartMs = Math.min(prev.tStartMs, token.tStartMs);
                // Clean dictionaryForm: strip trailing punctuation
                if (prev.dictionaryForm) {
                    prev.dictionaryForm = prev.dictionaryForm.replace(/[。、，．！？…⋯｣）】」』!?,.;:)\]}\u3001\u3002]+$/, '');
                }
            } else {
                result.push(token);
            }
            continue;
        }

        // If this is an opening bracket, save as prefix for next word
        if (PUNCTUATION_PREFIX.has(surface)) {
            pendingPrefix = token;
            continue;
        }

        // Normal word: attach pending prefix if any
        if (pendingPrefix) {
            token.surface = pendingPrefix.surface + token.surface;
            token.tStartMs = Math.min(pendingPrefix.tStartMs, token.tStartMs);
            pendingPrefix = null;
        }

        // POS-based merge rules (reference: subtitle-processor.js lines 797-816)
        if (result.length > 0) {
            const prevToken = result[result.length - 1];
            const prevPos = getPosTag(prevToken);
            const prevDetail = getPosDetail(prevToken);
            const curPos = getPosTag(token);
            const curDetail = getPosDetail(token);

            const prevIsKeiyoudoushiGokan = prevPos === '名詞' && (prevDetail === '形容動詞語幹' || prevDetail === 'ナイ形容詞語幹');

            // Rule 1: 助動詞 after 動詞/形容詞/形容動詞 (or 形容動詞語幹) → merge
            if (curPos === '助動詞' && (['動詞', '形容詞', '形容動詞'].includes(prevPos) || prevIsKeiyoudoushiGokan)) {
                prevToken.surface += surface;
                prevToken.tStartMs = Math.min(prevToken.tStartMs, token.tStartMs);
                continue;
            }

            // Rule 3: 動詞 + て/で/ば (接続助詞) → merge
            const isTeParticle = curPos === '助詞' && curDetail === '接続助詞' && ['て', 'で', 'ば'].includes(surface);
            if (prevPos === '動詞' && isTeParticle) {
                prevToken.surface += surface;
                prevToken.tStartMs = Math.min(prevToken.tStartMs, token.tStartMs);
                continue;
            }

            // Rule 4: 接尾辞 after 名詞/接頭辞 → merge
            const isSuffix = curPos === '接尾辞' || (curPos === '名詞' && curDetail === '接尾');
            if (isSuffix && ['名詞', '接頭辞'].includes(prevPos)) {
                prevToken.surface += surface;
                prevToken.tStartMs = Math.min(prevToken.tStartMs, token.tStartMs);
                continue;
            }

            // Rule 5: 助動詞 after 助動詞 → merge
            if (curPos === '助動詞' && prevPos === '助動詞') {
                prevToken.surface += surface;
                prevToken.tStartMs = Math.min(prevToken.tStartMs, token.tStartMs);
                continue;
            }
        }

        result.push(token);
    }

    // If there's a leftover prefix, attach to last word
    if (pendingPrefix && result.length > 0) {
        result[result.length - 1].surface += pendingPrefix.surface;
    }

    return result;
}

export function tokenizeLineWords(text, lang, segmenter) {
    if (!text || !text.trim()) return [];

    const segments = segmenter.getWords(text, lang);
    const words = segments
        .filter(s => s.isWordLike || /[\u4E00-\u9FAF\u3040-\u309F\u30A0-\u30FF]/.test(s.segment))
        .map(s => s.segment);

    if (words.length > 0) return words;

    // Fallback: split by character for CJK, by space for others
    if (lang === 'ja' || lang === 'zh' || lang === 'zh-hans' || lang === 'yue') {
        return [...text].filter(c => c.trim());
    }
    return text.split(/\s+/).filter(w => w);
}

export async function tokenizeLineWordsWithDetails(text, lang, segmenter, tStartMs, durationMs) {
    if (!text || !text.trim()) return [];

    // Priority 1: kuromoji tokenizer (gives POS, dictionaryForm, readingForm)
    try {
        const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE_HYBRID', text: text });
        if (resp?.tokens && resp.tokens.length > 0) {
            const rawTokens = resp.tokens;
            const totalChars = rawTokens.reduce((sum, t) => sum + [...(t.surface || t)].length, 0);
            let currentMs = tStartMs;

            let tokens = rawTokens.map(t => {
                const surface = t.surface || t;
                const charCount = [...surface].length;
                const wordDuration = totalChars > 0 ? (charCount / totalChars) * durationMs : durationMs / rawTokens.length;
                const wordStart = currentMs;
                currentMs += Math.round(wordDuration);
                const pos = t.pos || (t.partOfSpeech && t.partOfSpeech[0]) || '';
                const reading = t.reading || '';

                // Only set readingForm for kanji words that are not particles/symbols
                // Convert katakana reading to hiragana
                let readingForm = '';
                if (reading && hasKanji(surface) && !SKIP_POS_JA.has(pos)) {
                    readingForm = kataToHira(reading);
                    // Don't show reading if it's the same as surface (already hiragana)
                    if (readingForm === surface) readingForm = '';
                }

                return {
                    surface: surface,
                    readingForm: readingForm,
                    partOfSpeech: t.pos ? [t.pos] : (t.partOfSpeech || []),
                    tStartMs: wordStart,
                    dictionaryForm: t.dictionaryForm || t.basicForm || t.basic_form || t.base_form || surface,
                    isVocab: false,
                    vocabMeaning: '',
                    vocabLevel: '',
                    vocabReading: '',
                };
            });

            // Merge punctuation with adjacent words
            tokens = mergePunctuationTokens(tokens);

            return tokens;
        }
    } catch (e) {
        console.warn('[Player] Kuromoji tokenization failed, using Intl.Segmenter:', e);
    }

    // Priority 2: Intl.Segmenter (gives word boundaries, no POS/dictionaryForm)
    const surfaces = tokenizeLineWords(text, lang, segmenter);
    const totalChars = surfaces.reduce((sum, w) => sum + [...w].length, 0);
    let currentMs = tStartMs;
    let tokens = surfaces.map(w => {
        const charCount = [...w].length;
        const wordDuration = totalChars > 0 ? (charCount / totalChars) * durationMs : durationMs / surfaces.length;
        const wordStart = currentMs;
        currentMs += Math.round(wordDuration);
        return {
            surface: w,
            readingForm: '',
            partOfSpeech: [],
            tStartMs: wordStart,
            dictionaryForm: w,
            isVocab: false,
            vocabMeaning: '',
            vocabLevel: '',
            vocabReading: '',
        };
    });

    // Merge punctuation with adjacent words
    tokens = mergePunctuationTokens(tokens);

    return tokens;
}

export const SKIP_POS_JA = new Set(['助詞', '補助記号', '記号', '空白', '接尾辞']);

export const SKIP_WORDS_JA = new Set([
    'する', 'いる', 'ある', 'なる', 'できる', 'くる', 'いく', 'みる', 'いう',
    'これ', 'それ', 'あれ', 'ここ', 'そこ', 'あそこ', 'こちら', 'そちら', 'あちら',
    'この', 'その', 'あの', 'どの', 'こんな', 'そんな', 'あんな',
    'わたし', '私', 'あなた', '彼', '彼女',
    'もの', 'こと', 'ところ', 'とき', 'ひと', 'まえ', 'なか', 'うえ', 'した', 'そと', 'よこ',
    'ひとつ', 'ふたつ', 'みっつ', 'よっつ', 'いつつ', 'むっつ', 'ななつ', 'やっつ', 'ここのつ', 'とお',
    '一', '二', '三', '四', '五', '六', '七', '八', '九', '十',
    '百', '千', '万',
    '大きい', '小さい', '長い', '短い', '高い', '低い', '多い', '少ない', '新しい', '古い',
    '良い', '悪い', '早い', '遅い', '近い', '遠い', '広い', '狭い', '厚い', '薄い',
    '暑い', '寒い', '暖かい', '涼しい', '甘い', '辛い', '苦い', '酸っぱい', '美味しい',
    '行く', '来る', '帰る', '見る', '聞く', '読む', '書く', '話す', '食べる', '飲む',
    '買う', '売る', '作る', '使う', '持つ', '待つ', '立つ', '座る', '歩く', '走る',
    '寝る', '起きる', '入る', '出る', '開ける', '閉める', '始まる', '終わる',
    '思う', '知る', '教える', '学ぶ', '習う', '考える', '分かる', '忘れる',
    '好き', '嫌い', '上手', '下手', '元気', '大丈夫', '綺麗',
    '今日', '明日', '昨日', '毎日', '毎週', '毎月', '今年', '去年', '来年',
    '朝', '昼', '夜', '午前', '午後',
    '人', '日', '月', '年', '時', '分', '秒',
    '大', '小', '上', '下', '中', '外', '前', '後', '左', '右',
    '何', 'だれ', 'どこ', 'いつ', 'なぜ', 'どう',
    'はい', 'いいえ', 'そうです', 'いい',
    'ない', 'ある', 'いる', 'する', 'なる', 'できる',
    'です', 'ます', 'でした', 'ました', 'ではない', 'ません',
]);

export async function annotateVocab(lines, dictManager) {
    if (!dictManager) {
        console.warn('[annotateVocab] dictManager not provided, skipping vocab annotation');
        return;
    }
    const levelSettings = await new Promise((resolve) => {
        chrome.storage.local.get('lrc_toolkit_settings', (result) => {
            resolve(result['lrc_toolkit_settings'] || {});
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
            let result = await dictManager.lookup(lookupKey, 'ja', dictForm);
            if (!result && cleanSurface !== dictForm) {
                result = await dictManager.lookup(cleanSurface, 'ja', dictForm);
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
    console.log(`[Player] annotateVocab: totalWords=${totalWords}, lookups=${lookupCount}, vocabFound=${vocabCount}`);
}
