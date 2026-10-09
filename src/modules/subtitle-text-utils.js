// ============================================================
// subtitle-text-utils.js - 纯文本工具（共享层叶子节点，零 import）
// ============================================================

export function kataToHira(str) {
    return str.replace(/[\u30A1-\u30F6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

export function detectLangSimple(text) {
    const sample = text.substring(0, 500);
    const hiragana = (sample.match(/[\u3040-\u309F]/g) || []).length;
    const katakana = (sample.match(/[\u30A0-\u30FF]/g) || []).length;
    const kanji = (sample.match(/[\u4E00-\u9FFF]/g) || []).length;
    const latinCount = (sample.match(/[a-zA-Z]/g) || []).length;
    // 日文，有平假名或片假名（假名是日文独有标志）
    if (hiragana + katakana > 0) return 'ja';
    // 纯汉字（无假名）：中文
    if (kanji > latinCount * 0.5) return 'zh';
    return 'en';
}