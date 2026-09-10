// ============================================================
// subtitle-annotator.js — 日语分词注音
// ============================================================
// 源自: player.js C6 批2提取
// 函数: kataToHira/hasKanji/isKanaOrSymbol/getPosTag/getPosDetail/
//       mergePunctuationTokens/tokenizeLineWords/tokenizeLineWordsWithDetails/annotateVocab
// 依赖: segmenter (shared)
// ============================================================

// ============================================================
// 2c. Line-level Word Tokenization (for SRT/VTT/ASS/LRC)
//     Preserves original line breaks, only splits words within each line
//     Includes: katakana鈫抙iragana conversion, punctuation merging,
//     and reading filtering (only show for kanji words, skip particles/symbols)
// ============================================================

// Katakana 鈫?Hiragana conversion
export function kataToHira(str) {
    if (!str) return '';
    return str.replace(/[\u30A1-\u30F6]/g, ch => {
        const code = ch.charCodeAt(0) - 0x60;
        return String.fromCharCode(code);
    });
}

// Check if a string contains kanji
export function hasKanji(str) {
    return /[\u4E00-\u9FAF]/.test(str);
}

// Check if a string is only kana/symbols (no kanji)
export function isKanaOrSymbol(str) {
    if (!str) return true;
    for (const ch of str) {
        const code = ch.charCodeAt(0);
        if (0x4E00 <= code && code <= 0x9FAF) return false;
    }
    return true;
}

// Punctuation that should merge with previous word
const PUNCTUATION_MERGE = new Set([
    '銆?, '銆?, '锛?, '锛?, '锛?, '锛?, '鈥?, '鈰?, '锝?, '锛?, '銆?, '銆?, '銆?,
    '!', '?', ',', '.', ';', ':', ')', ']', '}', '\u3001', '\u3002',
]);

// Punctuation that should attach to next word as prefix
const PUNCTUATION_PREFIX = new Set([
    '锝?, '锛?, '銆?, '銆?, '銆?, '(', '[', '{',
]);

// Helper: get POS tag (first level) from token, compatible with array or string format
export function getPosTag(token) {
    const pos = token.partOfSpeech;
    if (Array.isArray(pos)) return pos[0] || '';
    if (typeof pos === 'string') return pos;
    return '';
}

// Helper: get POS detail (second level) from token, compatible with array or string format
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
        if (PUNCTUATION_MERGE.has(surface) || pos === '瑁滃姪瑷樺彿' || pos === '瑷樺彿') {
            if (result.length > 0) {
                const prev = result[result.length - 1];
                prev.surface += surface;
                // Don't propagate reading for punctuation
                prev.tStartMs = Math.min(prev.tStartMs, token.tStartMs);
                // Clean dictionaryForm: strip trailing punctuation
                if (prev.dictionaryForm) {
                    prev.dictionaryForm = prev.dictionaryForm.replace(/[銆傘€侊紝锛庯紒锛熲€︹嫰锝ｏ級銆戙€嶃€??,.;:)\]}\u3001\u3002]+$/, '');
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

            const prevIsKeiyoudoushiGokan = prevPos === '鍚嶈' && (prevDetail === '褰㈠鍕曡瑾炲构' || prevDetail === '銉娿偆褰㈠瑭炶獮骞?);

            // Rule 1: 鍔╁嫊瑭?after 鍕曡/褰㈠瑭?褰㈠鍕曡 (or 褰㈠鍕曡瑾炲构) 鈫?merge
            if (curPos === '鍔╁嫊瑭? && (['鍕曡', '褰㈠瑭?, '褰㈠鍕曡'].includes(prevPos) || prevIsKeiyoudoushiGokan)) {
                prevToken.surface += surface;
                prevToken.tStartMs = Math.min(prevToken.tStartMs, token.tStartMs);
                continue;
            }

            // Rule 3: 鍕曡 + 銇?銇?銇?(鎺ョ稓鍔╄) 鈫?merge
            const isTeParticle = curPos === '鍔╄' && curDetail === '鎺ョ稓鍔╄' && ['銇?, '銇?, '銇?].includes(surface);
            if (prevPos === '鍕曡' && isTeParticle) {
                prevToken.surface += surface;
                prevToken.tStartMs = Math.min(prevToken.tStartMs, token.tStartMs);
                continue;
            }

            // Rule 4: 鎺ュ熬杈?after 鍚嶈/鎺ラ牠杈?鈫?merge
            const isSuffix = curPos === '鎺ュ熬杈? || (curPos === '鍚嶈' && curDetail === '鎺ュ熬');
            if (isSuffix && ['鍚嶈', '鎺ラ牠杈?].includes(prevPos)) {
                prevToken.surface += surface;
                prevToken.tStartMs = Math.min(prevToken.tStartMs, token.tStartMs);
                continue;
            }

            // Rule 5: 鍔╁嫊瑭?after 鍔╁嫊瑭?鈫?merge
            if (curPos === '鍔╁嫊瑭? && prevPos === '鍔╁嫊瑭?) {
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

async export function tokenizeLineWordsWithDetails(text, lang, segmenter, tStartMs, durationMs) {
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
export const SKIP_POS_JA = new Set(['鍔╄', '瑁滃姪瑷樺彿', '瑷樺彿', '绌虹櫧', '鎺ュ熬杈?]);

const SKIP_WORDS_JA = new Set([
    '銇欍倠', '銇勩倠', '銇傘倠', '銇倠', '銇с亶銈?, '銇忋倠', '銇勩亸', '銇裤倠', '銇勩亞',
    '銇撱倢', '銇濄倢', '銇傘倢', '銇撱亾', '銇濄亾', '銇傘仢銇?, '銇撱仭銈?, '銇濄仭銈?, '銇傘仭銈?,
    '銇撱伄', '銇濄伄', '銇傘伄', '銇┿伄', '銇撱倱銇?, '銇濄倱銇?, '銇傘倱銇?,
    '銈忋仧銇?, '绉?, '銇傘仾銇?, '褰?, '褰煎コ',
    '銈傘伄', '銇撱仺', '銇ㄣ亾銈?, '銇ㄣ亶', '銇层仺', '銇俱亪', '銇亱', '銇嗐亪', '銇椼仧', '銇濄仺', '銈堛亾',
    '銇层仺銇?, '銇点仧銇?, '銇裤仯銇?, '銈堛仯銇?, '銇勩仱銇?, '銈€銇ｃ仱', '銇仾銇?, '銈勩仯銇?, '銇撱亾銇仱', '銇ㄣ亰',
    '涓€', '浜?, '涓?, '鍥?, '浜?, '鍏?, '涓?, '鍏?, '涔?, '鍗?,
    '鐧?, '鍗?, '涓?,
    '澶с亶銇?, '灏忋仌銇?, '闀枫亜', '鐭亜', '楂樸亜', '浣庛亜', '澶氥亜', '灏戙仾銇?, '鏂般仐銇?, '鍙ゃ亜',
    '鑹亜', '鎮亜', '鏃┿亜', '閬呫亜', '杩戙亜', '閬犮亜', '搴冦亜', '鐙亜', '鍘氥亜', '钖勩亜',
    '鏆戙亜', '瀵掋亜', '鏆栥亱銇?, '娑笺仐銇?, '鐢樸亜', '杈涖亜', '鑻︺亜', '閰搞仯銇便亜', '缇庡懗銇椼亜',
    '琛屻亸', '鏉ャ倠', '甯般倠', '瑕嬨倠', '鑱炪亸', '瑾個', '鏇搞亸', '瑭便仚', '椋熴伖銈?, '椋层個',
    '璨枫亞', '澹层倠', '浣溿倠', '浣裤亞', '鎸併仱', '寰呫仱', '绔嬨仱', '搴с倠', '姝┿亸', '璧般倠',
    '瀵濄倠', '璧枫亶銈?, '鍏ャ倠', '鍑恒倠', '闁嬨亼銈?, '闁夈倎銈?, '濮嬨伨銈?, '绲傘倧銈?,
    '鎬濄亞', '鐭ャ倠', '鏁欍亪銈?, '瀛︺伓', '缈掋亞', '鑰冦亪銈?, '鍒嗐亱銈?, '蹇樸倢銈?,
    '濂姐亶', '瀚屻亜', '涓婃墜', '涓嬫墜', '鍏冩皸', '澶т笀澶?, '缍洪簵',
    '浠婃棩', '鏄庢棩', '鏄ㄦ棩', '姣庢棩', '姣庨€?, '姣庢湀', '浠婂勾', '鍘诲勾', '鏉ュ勾',
    '鏈?, '鏄?, '澶?, '鍗堝墠', '鍗堝緦',
    '浜?, '鏃?, '鏈?, '骞?, '鏅?, '鍒?, '绉?,
    '澶?, '灏?, '涓?, '涓?, '涓?, '澶?, '鍓?, '寰?, '宸?, '鍙?,
    '浣?, '銇犮倢', '銇┿亾', '銇勩仱', '銇仠', '銇┿亞',
    '銇亜', '銇勩亜銇?, '銇濄亞銇с仚', '銇勩亜',
    '銇亜', '銇傘倠', '銇勩倠', '銇欍倠', '銇倠', '銇с亶銈?,
    '銇с仚', '銇俱仚', '銇с仐銇?, '銇俱仐銇?, '銇с伅銇亜', '銇俱仜銈?,
]);

async export function annotateVocab(lines) {
    const levelSettings = await new Promise((resolve) => {
        chrome.storage.local.get('lrc_toolkit_settings', (result) => {
            resolve(result['lrc_toolkit_settings'] || {});
        });
    });

    const PUNCT_RE = /[銆傘€侊紝锛庯紒锛熲€︹嫰锝ｏ級銆戙€嶃€??,.;:)\]}\u3001\u3002銆屻€庯舰锛堛€?\[{]+/g;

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

// ============================================================
// 3. Intercept fetch() to handle backend API calls locally
//    When app.js calls fetch('/api/subtitles/process', ...),
//    we intercept it and return pure frontend parsed data.
// ============================================================
const originalFetch = window.fetch;
window.fetch = async function(url, options = {}) {
    const urlStr = typeof url === 'string' ? url : url.url;

    console.log('[Player fetch intercept]', urlStr, options.method);

    // Intercept: POST /api/subtitles/process
    if (urlStr.includes('/api/subtitles/process') && options.method?.toUpperCase() === 'POST') {
        console.log('[Player] Intercepted /api/subtitles/process, format:', typeof options.body === 'string' ? JSON.parse(options.body).format : options.body?.format);
        try {
            const body = typeof options.body === 'string' ? JSON.parse(options.body) : options.body;
            const { content, format, language, ...extras } = body;

            // Parse subtitle content
            let lines; // Final output lines (in subtitlesData format)
            let detectedLang = language;

            if (format === 'json3') {
                // JSON3 (YouTube): needs re-segmentation from character-level timestamps
                const parsedData = parseJson3(JSON.parse(content));
                if (!detectedLang || detectedLang === 'auto') {
                    detectedLang = detectLanguage(parsedData);
                }

                let segmentedData;
                try {
                    if (detectedLang === 'ja') {
                        // 鏂规A: kuromoji浼樺厛锛堟彁渚涜瘝鎬?鍘熷舰/璇婚煶锛夛紝鏃爇uromoji鏃跺洖閫€BudouX
                        let kuromojiReady = false;
                        try {
                            const statusResp = await chrome.runtime.sendMessage({ type: 'CHECK_STATUS' });
                            kuromojiReady = statusResp?.ready;
                        } catch (e) {}

                        if (kuromojiReady) {
                            try {
                                segmentedData = await segmentJapaneseSubtitlesAsync(parsedData, async (text) => {
                                    const resp = await chrome.runtime.sendMessage({ type: 'TOKENIZE_HYBRID', text: text });
                                    return resp?.tokens || null;
                                });
                            } catch (e) {
                                console.warn('[Player] Kuromoji segmentation failed, falling back to BudouX:', e);
                                try {
                                    segmentedData = segmentSubtitlesUnified(parsedData, detectedLang, subtitleSegmenter);
                                } catch (e2) {
                                    segmentedData = segmentJapaneseSubtitles(parsedData, null);
                                }
                            }
                        } else {
                            try {
                                segmentedData = segmentSubtitlesUnified(parsedData, detectedLang, subtitleSegmenter);
                            } catch (e) {
                                console.warn('[Player] BudouX segmentation failed, falling back:', e);
                                segmentedData = segmentJapaneseSubtitles(parsedData, null);
                            }
                        }
                    } else if (detectedLang === 'en') {
                        try {
                            segmentedData = segmentSubtitlesUnified(parsedData, detectedLang, subtitleSegmenter);
                        } catch (e) {
                            console.warn('[Player] Unified segmentation failed, falling back:', e);
                            segmentedData = segmentEnglishSubtitles(parsedData);
                        }
                    } else {
                        segmentedData = segmentSubtitlesUnified(parsedData, detectedLang, subtitleSegmenter);
                    }
                } catch (e) {
                    console.warn('[Player] All segmentation failed, using raw data:', e);
                    segmentedData = [];
                }

                // Add durationMs
                for (let i = 0; i < segmentedData.length; i++) {
                    if (i + 1 < segmentedData.length) {
                        segmentedData[i].durationMs = segmentedData[i + 1].tStartMs - segmentedData[i].tStartMs;
                    } else {
                        segmentedData[i].durationMs = 3000;
                    }
                }

                // Annotate vocab for Japanese (dictionary lookup)
                if (detectedLang === 'ja') {
                    await annotateVocab(segmentedData);
                }

                lines = convertLinesToSubtitlesData(segmentedData);
            } else {
                // SRT/VTT/ASS/LRC: already has proper line breaks and timing
                // Do NOT re-segment into lines 鈥?only tokenize words within each line
                let simpleParsed;
                if (format === 'srt') simpleParsed = parseSrt(content);
                else if (format === 'vtt') simpleParsed = parseVtt(content);
                else if (format === 'ass') simpleParsed = parseAss(content);
                else if (format === 'lrc') simpleParsed = parseLrc(content);
                else simpleParsed = parseSrt(content);

                if (!simpleParsed || simpleParsed.length === 0) {
                    return new Response(JSON.stringify({ detail: 'No subtitle data parsed' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
                }

                // Detect language from text content
                const allText = simpleParsed.map(l => l.text).join(' ');
                if (!detectedLang || detectedLang === 'auto') {
                    detectedLang = detectLanguageFromText(allText);
                }

                // Tokenize words within each line (preserve original line breaks & timing)
                const segmentedLines = [];
                for (const parsed of simpleParsed) {
                    const tStartMs = Math.round((parsed.startTime || 0) * 1000);
                    const tEndMs = Math.round((parsed.endTime || 0) * 1000);
                    const durationMs = Math.max(tEndMs - tStartMs, 100);
                    const text = parsed.text || '';

                    let words;
                    if (detectedLang === 'ja') {
                        // Japanese: try kuromoji first (gives POS, dictionaryForm), then Intl.Segmenter
                        words = await tokenizeLineWordsWithDetails(text, detectedLang, subtitleSegmenter, tStartMs, durationMs);
                    } else if (detectedLang === 'en') {
                        // English: split by spaces
                        const surfaces = text.split(/\s+/).filter(w => w);
                        const totalChars = surfaces.reduce((sum, w) => sum + w.length, 0);
                        let currentMs = tStartMs;
                        words = surfaces.map(w => {
                            const charCount = w.length;
                            const wordDuration = totalChars > 0 ? (charCount / totalChars) * durationMs : durationMs / surfaces.length;
                            const wordStart = currentMs;
                            currentMs += Math.round(wordDuration);
                            return {
                                surface: w,
                                readingForm: '',
                                partOfSpeech: ['EN'],
                                tStartMs: wordStart,
                                dictionaryForm: w.toLowerCase().replace(/[.,!?;:'"()\[\]{}]+$/, ''),
                                isVocab: false,
                                vocabMeaning: '',
                                vocabLevel: '',
                                vocabReading: '',
                            };
                        });
                    } else {
                        // Other: use Intl.Segmenter
                        const surfaces = tokenizeLineWords(text, detectedLang, subtitleSegmenter);
                        const totalChars = surfaces.reduce((sum, w) => sum + [...w].length, 0);
                        let currentMs = tStartMs;
                        words = surfaces.map(w => {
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
                    }

                    segmentedLines.push({
                        tStartMs: tStartMs,
                        durationMs: durationMs,
                        text: text,
                        words: words,
                    });
                }

                // Annotate vocab for Japanese (dictionary lookup)
                if (detectedLang === 'ja') {
                    await annotateVocab(segmentedLines);
                }

                lines = convertLinesToSubtitlesData(segmentedLines);
            }

            // Apply extras (translation, ruby, speaker, etc.)
            if (extras.translation_content) applyTranslationContent(lines, extras.translation_content);
            if (extras.ruby_content) applyRubyContent(lines, extras.ruby_content);
            if (extras.speaker_content) applySpeakerContent(lines, extras.speaker_content);
            if (extras.vocab_content) applyVocabContent(lines, extras.vocab_content);

            // Parse chapters
            let chapters = [];
            if (extras.chapter_content) chapters = parseChapterContent(extras.chapter_content);

            // Return in the same format as the backend API
            const responseData = {
                lines: lines,
                chapters: chapters,
                detected_language: detectedLang,
            };

            console.log('[Player] Returning', lines.length, 'lines, lang:', detectedLang, 'format:', format);
            return new Response(JSON.stringify(responseData), {
                status: 200,
                headers: { 'Content-Type': 'application/json' }
            });
        } catch (e) {
            console.error('[Player] Frontend subtitle processing failed:', e);
            return new Response(JSON.stringify({ detail: e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
        }
    }

    // Intercept: GET /api/ping (for OpenList connection test)
    if (urlStr.includes('/api/ping')) {
        return new Response(JSON.stringify({ data: { message: 'ok' } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
        });
    }

    // All other requests: pass through to original fetch
    return originalFetch.call(this, url, options);
};

// ============================================================
// 4. Import shared modules from the non-extension version
//    These scripts set globals on window (state, functions, etc.)
//    IMPORTANT: Import AFTER fetch intercept is set up, so that
//    any fetch calls during initialization are intercepted.
// ============================================================
import '../modules/state.js';
import '../modules/wordbook.js';

import { escapeRegExp } from '../modules/utils.js';
import { mediaEngine, setMediaEngine, setPlaybackRate, updateUI, updateVolumeIcon, setupSidebarScrollListeners, initPiPSettings, volumeSlider, muteBtn } from './modules/media-engine.js';
import { createMediaEngineAdapter } from './adapters/media-engine-adapter.js';
import { RemoteBridgeCoordinator } from '../modules/remote-bridge/hosting/remote-bridge-coordinator.js';
import { adapt as adaptRemoteRuntime } from '../modules/remote-bridge/hosting/remote-media-engine-adapter.js';
import { showTooltip, hideTooltip, highlightSameWords, toggleTooltipBookmark } from './modules/tooltip-bookmark.js';
import { _renderSubtitleCards, _initAfterDataLoaded, _setSubtitlesData, loadSubtitlesFromAPI, toggleEditMode, mediaUrlInput, repeatBtn, initSubtitleRender } from './modules/subtitle-render.js';
import { initSpeakerFilter } from './modules/speaker-filter.js';
import { initApp, setLayout, updateResizeHandleVisibility, stageElement, subtitlesContainer } from './modules/app-state.js';
import { initCards, initSubtitles, updateCardDOM, initGlobalScrollListeners, toggleRepeatMode, setRepeatInterval, initCardManagement } from './modules/card-management.js';
import { toggleDrawer, switchTab, setRepeatFromToolbar, clearAllHighlights, updateMediaInfo, handleMediaEnded, updateSubtitleHighlight, scrollToCard, initSubtitleNavigate } from './modules/subtitle-navigate.js';
import { applySearchFilter, generateOutline, updateMediaUrlDisplay, syncPiPBodyClasses, toggleChapterFilterMode, toggleChapterFilter, initSearchOutline } from './modules/search-outline.js';
import { toggleDocumentPiP, renderCCOverlay, setCCOverlayPosition, updateCCPositionForControls, bindGlobalCCSettings, updateCCOverlayContent, initCCOverlay } from './modules/cc-overlay.js';
import { toggleTheme, initTheme, toggleFullscreen } from './modules/theme-fullscreen.js';
import { parseSrt, parseVtt, parseAss, parseAssTime, parseLrc, parseChapterContent, parseLrcStyleContent, applyTranslationContent, applyRubyContent, applySpeakerContent, applyVocabContent, detectLanguageFromText, convertLinesToSubtitlesData, escapeHtml, detectSubtitleFormat, getFormat } from './modules/subtitle-parser.js';

// shared/study-list.js 鍏煎鎸傝浇锛坰tudy-list.js 閫氳繃 window 璁块棶杩欎簺鎺ュ彛锛?window.escapeRegExp = escapeRegExp;
window.applySearchFilter = applySearchFilter;
window.scrollToCard = scrollToCard;
Object.defineProperty(window, 'mediaEngine', { get: () => mediaEngine, configurable: true });

// 搴旂敤鍒濆鍖栵紙鎵€鏈夋ā鍧楀凡姹傚€煎畬姣曪紝DOM 宸插氨缁級
const playbackPort = createMediaEngineAdapter(mediaEngine);
initSubtitleRender({ playbackPort, initPiPSettingsFn: initPiPSettings });
initApp({ playbackPort });
initSubtitleNavigate({ playbackPort, muteBtn, volumeSlider, updateVolumeIcon, setupSidebarScrollListeners });
initSearchOutline({ playbackPort, setPlaybackRate, updateUI });
initCardManagement({ playbackPort });
initCCOverlay({ playbackPort });

// ============================================================
// 5. Extension-specific: Settings, OpenList, File Import
