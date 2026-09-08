// ============================================================
// card-render-core.js — 字幕卡片纯 DOM 构造 + Patch 合并（shared 层）
// ============================================================
// 从 player/modules/subtitle-render.js + card-management.js 提取。
// 纯逻辑：无 DOM 挂载点硬编码、无 player/sidepanel/overlay import。
// 依赖：constants.js (posColors), utils.js (renderMarkdown) — 均为 shared 层。
// ============================================================

import { posColors } from './constants.js';
import { renderMarkdown } from './utils.js';

/**
 * 简单 Markdown 解析（客户端侧，匹配 Python 端逻辑）。
 * @param {string} text
 * @returns {string} HTML string
 */
export function simpleMarkdown(text) {
    if (!text) return '';
    let html = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    html = html.replace(/`(.*?)`/g, '<span class="md-code">$1</span>');
    html = html.replace(/==(.*?)==/g, '<span class="md-highlight">$1</span>');
    html = html.replace(/\*\*(.*?)\*\*/g, '<span class="md-bold">$1</span>');
    html = html.replace(/\*(.*?)\*/g, '<span class="md-italic">$1</span>');
    html = html.replace(/__(.*?)__/g, '<u>$1</u>');
    return html;
}

/**
 * 构建单张字幕卡片的 HTML 字符串。
 * @param {Object} line - 字幕行数据
 * @param {number} lineIdx - 行索引
 * @param {string} language - 当前语言代码
 * @param {{ lastSpeaker: string|null }} state - 跨行状态（speaker 标签去重）
 * @returns {string} HTML string
 */
export function buildCardHTML(line, lineIdx, language, state) {
    const lineTimestamp = line.timestamp || 0;
    const speaker = line.speaker;

    let hasTag = false;
    let displaySpeaker = null;
    const effectiveSpeaker = speaker || '-';

    if (effectiveSpeaker !== '-' && effectiveSpeaker !== state.lastSpeaker) {
        hasTag = true;
        displaySpeaker = effectiveSpeaker;
        state.lastSpeaker = effectiveSpeaker;
    } else if (effectiveSpeaker === '-') {
        state.lastSpeaker = '-';
    } else {
        state.lastSpeaker = effectiveSpeaker;
    }

    let cardClass = 'subtitle-card';
    if (hasTag) cardClass += ' has-tag';
    if (displaySpeaker === '-') cardClass += ' narrator-card';

    const parts = [];
    parts.push(`<div class="${cardClass}" data-timestamp="${lineTimestamp}" data-line-index="${lineIdx}" data-lang="${language || 'ja'}">`);

    if (hasTag && displaySpeaker) {
        parts.push(`<div class="speaker-tag">${displaySpeaker}</div>`);
    }

    parts.push('<div class="subtitle-words">');

    const words = line.words || [];
    if (!words.length) {
        parts.push(`<span class="word" style="padding: 2px 4px;">${line.text || ''}</span>`);
    } else {
        for (let wordIdx = 0; wordIdx < words.length; wordIdx++) {
            const word = words[wordIdx];
            if (typeof word !== 'object') continue;

            const surface = word.surface || '';
            const reading = word.reading || '';
            const pos = word.pos || 'その他';
            const timestamp = word.timestamp !== undefined ? word.timestamp : lineTimestamp;

            const classes = ['word'];
            if (surface.length === 1) classes.push('single-char');

            const isVocab = word.is_vocab || false;
            if (isVocab) classes.push('ai-vocab');
            if (word.is_grammar) classes.push('grammar-tag');

            const jlpt = word.jlpt || word.vocab_level;
            if (jlpt && jlpt !== '0' && jlpt !== 'Unknown') {
                classes.push(`jlpt-${jlpt.toLowerCase()}`);
            }

            let attrs = `class="${classes.join(' ')}" data-timestamp="${timestamp}" data-line-index="${lineIdx}" data-word-index="${wordIdx}" data-pos="${pos}"`;

            if (isVocab) {
                if (word.vocab_meaning) attrs += ` data-meaning="${word.vocab_meaning}"`;
                if (word.vocab_prototype) attrs += ` data-prototype="${word.vocab_prototype}"`;
                if (word.vocab_orig_text) attrs += ` data-orig-text="${word.vocab_orig_text}"`;
                if (word.vocab_level) attrs += ` data-level="${word.vocab_level}"`;
                if (word.vocab_reading) attrs += ` data-reading="${word.vocab_reading}"`;
            }

            parts.push(`<span ${attrs}>`);

            if (reading) {
                parts.push(`<span class="reading">${reading}</span>`);
            }

            let bgStyle = '';
            if (pos !== 'EN' && pos !== 'Punctuation') {
                const bgColor = posColors[pos] || posColors['その他'];
                bgStyle = ` style="background-color: ${bgColor};"`;
            }
            parts.push(`<span class="pos-bg"${bgStyle}>`);
            parts.push(`<span class="surface">${surface}</span>`);
            parts.push('</span>');
            parts.push('</span>');

            if (wordIdx < words.length - 1) {
                parts.push('<span class="word-space"> </span>');
            }
        }
    }

    parts.push('</div>');

    const translation = line.translation || '';
    const notes = line.notes || '';
    const contentParts = [];

    if (translation) {
        contentParts.push(`<div class="subtitle-translation">${renderMarkdown(translation)}</div>`);
    }
    if (notes) {
        contentParts.push(`<div class="subtitle-notes">${renderMarkdown(notes)}</div>`);
    }

    if (contentParts.length > 0) {
        parts.push('<div class="subtitle-translation-box">');
        parts.push(...contentParts);
        parts.push('</div>');
    }

    parts.push('</div>');
    return parts.join('');
}

/**
 * 构建全部字幕卡片的 HTML 字符串。
 * @param {Array} subtitlesData - 字幕行数组
 * @param {string} language - 当前语言代码
 * @returns {string} HTML string
 */
export function buildAllCardsHTML(subtitlesData, language) {
    if (!subtitlesData || subtitlesData.length === 0) return '';
    const state = { lastSpeaker: null };
    const parts = [];
    for (let i = 0; i < subtitlesData.length; i++) {
        parts.push(buildCardHTML(subtitlesData[i], i, language, state));
    }
    return parts.join('');
}

/**
 * 创建单个 word 的 DOM 元素（用于卡片局部更新）。
 * @param {Object} word - word 数据
 * @param {number} lineIdx - 行索引
 * @param {number} wordIdx - word 索引
 * @param {number} lineTimestamp - 行时间戳（word 无 timestamp 时回退）
 * @param {string} language - 当前语言代码
 * @returns {HTMLElement} word span 元素
 */
export function createWordElement(word, lineIdx, wordIdx, lineTimestamp, language) {
    const wordEl = document.createElement('span');
    wordEl.className = 'word';
    if (word.surface && word.surface.length === 1) wordEl.classList.add('single-char');

    const timestamp = word.timestamp || lineTimestamp;
    wordEl.dataset.timestamp = timestamp;
    wordEl.dataset.lineIndex = lineIdx;
    wordEl.dataset.wordIndex = wordIdx;

    if (word.is_vocab) {
        wordEl.classList.add('ai-vocab');
        if (word.vocab_meaning) wordEl.setAttribute('data-meaning', word.vocab_meaning);
        if (word.vocab_prototype) wordEl.setAttribute('data-prototype', word.vocab_prototype);
        if (word.vocab_level) wordEl.setAttribute('data-level', word.vocab_level);
    }
    if (word.jlpt && word.jlpt !== '0' && word.jlpt !== 'Unknown') wordEl.classList.add('jlpt-' + word.jlpt.toLowerCase());
    if (word.is_grammar) wordEl.classList.add('grammar-tag');

    if (word.reading && (language === 'ja' || language === undefined)) {
        const readingEl = document.createElement('span');
        readingEl.className = 'reading';
        readingEl.textContent = word.reading;
        wordEl.appendChild(readingEl);
    }

    const posBgEl = document.createElement('span');
    posBgEl.className = 'pos-bg';
    if (language === 'en' || word.pos === 'EN' || word.pos === 'Punctuation') {
        posBgEl.style.backgroundColor = 'transparent';
    } else {
        posBgEl.style.backgroundColor = posColors[word.pos] || posColors['その他'];
    }

    const surfaceEl = document.createElement('span');
    surfaceEl.className = 'surface';
    surfaceEl.textContent = word.surface;
    posBgEl.appendChild(surfaceEl);

    wordEl.appendChild(posBgEl);
    return wordEl;
}

/**
 * 更新卡片的翻译和笔记 DOM。
 * @param {HTMLElement} card - 卡片 DOM 元素
 * @param {Object} line - 字幕行数据
 */
export function updateCardTranslationNotes(card, line) {
    let translationBox = card.querySelector('.subtitle-translation-box');
    const oldTranslationEl = card.querySelector('.subtitle-translation:not(.subtitle-translation-box .subtitle-translation)');
    if (oldTranslationEl && !translationBox) {
        oldTranslationEl.remove();
    }
    if (!translationBox) {
        translationBox = document.createElement('div');
        translationBox.className = 'subtitle-translation-box';
        card.appendChild(translationBox);
    }

    let translationEl = translationBox.querySelector('.subtitle-translation');
    if (!translationEl) {
        translationEl = document.createElement('div');
        translationEl.className = 'subtitle-translation';
        translationBox.appendChild(translationEl);
    }
    translationEl.innerHTML = line.translation ? simpleMarkdown(line.translation) : '';

    let notesEl = translationBox.querySelector('.subtitle-notes');
    if (line.notes) {
        if (!notesEl) {
            notesEl = document.createElement('div');
            notesEl.className = 'subtitle-notes';
            translationBox.appendChild(notesEl);
        }
        notesEl.innerHTML = '';
        const noteLines = line.notes.split('\n');
        noteLines.forEach(noteLine => {
            if (noteLine.trim()) {
                const noteLineEl = document.createElement('div');
                noteLineEl.className = 'note-line';
                noteLineEl.innerHTML = simpleMarkdown(noteLine);
                notesEl.appendChild(noteLineEl);
            }
        });
    } else {
        if (notesEl) notesEl.remove();
    }

    if (!line.translation && !line.notes) {
        if (translationBox) translationBox.remove();
    }
}