// ============================================================
// lookup-unifier.js - 查词结果统一转换层
// ============================================================

/**
 * @typedef {Object} UnifiedLookupResult
 * @property {string} term
 * @property {string} surface
 * @property {string} phonetic
 * @property {string} partOfSpeech
 * @property {string} definition
 * @property {string} difficulty
 * @property {string} example
 * @property {string} paragraphs - 上下文段落（含注音，用于展示）
 * @property {string} paragraphsPlain - 上下文段落纯文本（剥离注音，用于TTS朗读）
 * @property {string} paragraphsTranslation
 * @property {string} source
 */

function stripReadings(text) {
    if (!text) return '';
    return text
        .replace(/《[^》]*》/g, '')
        .replace(/〈[^〉]*〉/g, '')
        .replace(/【[^】]*】/g, '')
        .replace(/\([^)]*reading[^)]*\)/gi, '')
        .replace(/［[^］]*］/g, '')
        .replace(/\[[^\]]*reading[^\]]*\]/gi, '')
        .replace(/[\u3040-\u309F]{1,6}(?=[\u4E00-\u9FFF])/g, '')
        .replace(/\s+/g, ' ')
        .replace(/([\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF])\s+([\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF])/g, '$1$2')
        .trim();
}

export function unifyDictResult(dictResult, selectedText, lookupWord) {
    return {
        term: lookupWord || selectedText,
        surface: selectedText,
        phonetic: dictResult.reading || '',
        partOfSpeech: dictResult.pos || '',
        definition: dictResult.meaning || '',
        difficulty: dictResult.level || '',
        example: '',
        paragraphs: '',
        paragraphsPlain: '',
        paragraphsTranslation: '',
        source: dictResult.source || 'dict',
    };
}

export function unifyAIResult(aiResult, selectedText) {
    const paragraphs = stripReadings(aiResult.paragraphs || '');
    return {
        term: aiResult.term || '',
        surface: selectedText,
        phonetic: aiResult.phonetic || '',
        partOfSpeech: aiResult.partOfSpeech || '',
        definition: aiResult.definition || '',
        difficulty: aiResult.difficulty || '',
        example: '',
        paragraphs,
        paragraphsPlain: paragraphs,
        paragraphsTranslation: aiResult.paragraphsTranslation || '',
        source: aiResult.source || 'ai',
    };
}

export function unifyGLMResult(glmResult, selectedText, lookupWord) {
    return {
        term: lookupWord || selectedText,
        surface: selectedText,
        phonetic: glmResult.reading || '',
        partOfSpeech: glmResult.pos || '',
        definition: glmResult.meaning || '',
        difficulty: '',
        example: glmResult.example || '',
        paragraphs: '',
        paragraphsPlain: '',
        paragraphsTranslation: '',
        source: 'GLMC',
    };
}

export function buildWordDataFromUnified(unifiedResult, selectedText) {
    return {
        word: unifiedResult.term || selectedText,
        surface: unifiedResult.surface || selectedText,
        reading: unifiedResult.phonetic || '',
        meaning: unifiedResult.definition || '',
        level: unifiedResult.difficulty || '',
        type: 'word',
    };
}
