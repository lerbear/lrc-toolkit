// ============================================================
// subtitle-filter.js — 字幕搜索过滤纯逻辑（shared 层）
// ============================================================
// 从 player/modules/search-outline.js 提取纯数据过滤逻辑。
// 纯逻辑：无 DOM 操作、无 player/sidepanel/overlay import。
// 功能：原文+翻译文本匹配、匹配片段高亮标记、有无翻译/生词筛选。
// ============================================================

/**
 * 转义正则表达式特殊字符。
 * @param {string} str
 * @returns {string}
 */
function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 在文本中查找匹配片段，返回带标记的文本片段数组。
 * @param {string} text - 原始文本
 * @param {string} query - 搜索查询
 * @param {{ caseSensitive?: boolean }} [options]
 * @returns {Array<{ text: string, isMatch: boolean }>} 文本片段数组
 */
export function highlightMatches(text, query, options = {}) {
    if (!query || !text) return [{ text: text || '', isMatch: false }];
    const flags = options.caseSensitive ? 'g' : 'gi';
    const regex = new RegExp(escapeRegExp(query), flags);
    const fragments = [];
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(text)) !== null) {
        if (match.index > lastIndex) {
            fragments.push({ text: text.slice(lastIndex, match.index), isMatch: false });
        }
        fragments.push({ text: match[0], isMatch: true });
        lastIndex = match.index + match[0].length;
        if (match.index === regex.lastIndex) regex.lastIndex++;
    }

    if (lastIndex < text.length) {
        fragments.push({ text: text.slice(lastIndex), isMatch: false });
    }

    return fragments.length > 0 ? fragments : [{ text, isMatch: false }];
}

/**
 * 过滤字幕行，返回匹配的行索引数组。
 * @param {Array} lines - 字幕行数组
 * @param {string} query - 搜索查询（空字符串表示无文本搜索）
 * @param {{ caseSensitive?: boolean, searchInTranslation?: boolean, hasTranslationOnly?: boolean, hasVocabOnly?: boolean, hasNotesOnly?: boolean }} [options]
 * @returns {number[]} 匹配行索引数组
 */
export function filterSubtitles(lines, query, options = {}) {
    if (!lines || lines.length === 0) return [];

    const {
        caseSensitive = false,
        searchInTranslation = true,
        hasTranslationOnly = false,
        hasVocabOnly = false,
        hasNotesOnly = false,
    } = options;

    const hasQuery = query && query.trim().length > 0;
    const flags = caseSensitive ? 'g' : 'gi';
    const regex = hasQuery ? new RegExp(escapeRegExp(query.trim()), flags) : null;

    const result = [];

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (hasTranslationOnly && !line.translation) continue;
        if (hasNotesOnly && !line.notes) continue;
        if (hasVocabOnly) {
            const hasVocab = line.words && line.words.some(w => w.is_vocab);
            if (!hasVocab) continue;
        }

        if (regex) {
            let matched = false;
            const text = line.text || '';
            if (regex.test(text)) matched = true;

            if (!matched && searchInTranslation) {
                const translation = line.translation || '';
                regex.lastIndex = 0;
                if (regex.test(translation)) matched = true;
            }

            if (!matched) {
                regex.lastIndex = 0;
                continue;
            }
            regex.lastIndex = 0;
        }

        result.push(i);
    }

    return result;
}