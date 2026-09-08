// ============================================================
// cc-render-core.js — CC 文本合成 + 注音渲染 + 样式合成（shared 层）
// ============================================================
// 从 player/modules/cc-overlay.js 提取。
// 纯逻辑：无 DOM 挂载点硬编码、无 player/sidepanel/overlay import。
// 依赖：无（纯数据变换）。
// ============================================================

/**
 * 根据当前播放时间查找活跃字幕行索引。
 * @param {Array} subtitlesData - 字幕行数组（timestamp 为 ms）
 * @param {number} timeSeconds - 当前播放时间（秒）
 * @returns {number} 活跃行索引，未找到返回 -1
 */
export function findActiveLineIndex(subtitlesData, timeSeconds) {
    if (!subtitlesData || subtitlesData.length === 0) return -1;
    const timeMs = timeSeconds * 1000;
    return subtitlesData.findIndex((line, i) => {
        const nextLine = subtitlesData[i + 1];
        const start = line.timestamp || 0;
        const end = nextLine ? nextLine.timestamp : (start + 5000);
        return timeMs >= start && timeMs < end;
    });
}

/**
 * 判断 word 在给定时间是否活跃。
 * @param {number} wStart - word 起始时间（ms）
 * @param {number|null} nextStart - 下一个 word 起始时间（ms），null 表示无后续
 * @param {number} timeMs - 当前时间（ms）
 * @returns {boolean}
 */
export function isWordActive(wStart, nextStart, timeMs) {
    const wEnd = nextStart !== null && nextStart !== undefined ? nextStart : (wStart + 1000);
    return timeMs >= wStart && timeMs < wEnd;
}

/**
 * 查找当前活跃 word 索引。
 * @param {Array} words - word 数组（timestamp 为 ms）
 * @param {number} timeMs - 当前时间（ms）
 * @returns {number} 活跃 word 索引，未找到返回 -1
 */
export function findActiveWordIndex(words, timeMs) {
    if (!words || words.length === 0) return -1;
    for (let i = 0; i < words.length; i++) {
        const wStart = words[i].timestamp || 0;
        const nextStart = i < words.length - 1 ? (words[i + 1].timestamp || 0) : null;
        if (isWordActive(wStart, nextStart, timeMs)) return i;
    }
    return -1;
}

/**
 * 合成 CC 覆盖内容 HTML。
 * @param {Object} line - 字幕行数据
 * @param {{ showRuby: boolean, showTranslation: boolean }} config - 显示配置
 * @returns {string} HTML string
 */
export function composeCCContent(line, config) {
    const { showRuby, showTranslation } = config;
    let html = '';

    html += '<div class="cc-jp-line">';
    if (line.words && Array.isArray(line.words)) {
        line.words.forEach(word => {
            const wStart = word.timestamp || 0;
            const isKP = (word.is_vocab || word.knowledgeId) ? 'knowledge-point' : '';
            const meaning = word.vocab_meaning || word.meaning || word.gloss || '';
            const level = word.vocab_level || word.level || word.jlpt || '';
            const dataAttr = `data-kid="${word.knowledgeId || ''}" data-meaning="${meaning}" data-level="${level}" data-prototype="${word.prototype || word.surface}"`;
            const wTimeAttr = `data-start="${wStart}"`;

            html += `<span class="cc-word ${isKP}" ${dataAttr} ${wTimeAttr}>`;

            const rubyContent = (showRuby && word.reading) ? word.reading : '';
            html += `<span class="cc-ruby">${rubyContent}</span>`;
            html += `<span class="cc-surface">${word.surface}</span>`;

            html += '</span>';
        });
    } else {
        html += `<span class="cc-word"><span class="cc-surface">${line.text || ''}</span></span>`;
    }

    html += '</div>';

    if (showTranslation && line.translation) {
        const firstLine = line.translation.split('\n')[0];
        html += `<div class="cc-translation-line">${firstLine}</div>`;
    }

    return html;
}