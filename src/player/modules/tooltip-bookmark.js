import { AppState } from '../../shared/state.js';

let _tooltipVocabData = null;
let _tooltipHideTimer = null;
// ============================================================
// tooltip-bookmark.js — tooltip / 词汇高亮 / 生词标注
// ============================================================
// 源自: src/shared/player-app.js
// DOMAIN: Tooltip/Vocab Highlight(4443-4678)
// 拆分策略: var + window 挂载过渡（Phase 5 保留，Phase 7 删除 shared/ 后改为 ES module export）
// 依赖: wordbook.js (window.Wordbook), state.js (AppConstants 裸变量)
// ============================================================

// DOMAIN: Tooltip / Vocab Highlight (提示框 / 词汇高亮)
// ============================================================
function showTooltip(el) {
    const meaning = el.getAttribute('data-meaning');
    const level = el.getAttribute('data-level');
    const reading = el.getAttribute('data-reading');
    const prototype = el.getAttribute('data-prototype');
    const origText = el.getAttribute('data-orig-text');
    const pos = el.getAttribute('data-pos');

    if (!meaning) return;

    // 保存当前词汇数据，供收藏按钮使用
    _tooltipVocabData = { meaning, level, reading, prototype, origText, pos, el };

    // 清除延迟隐藏
    if (_tooltipHideTimer) {
        clearTimeout(_tooltipHideTimer);
        _tooltipHideTimer = null;
    }

    const displayWord = prototype || origText || '';
    const isBookmarked = window.Wordbook && displayWord && Wordbook.isBookmarked(displayWord);
    const bookmarkFill = isBookmarked ? 'currentColor' : 'none';
    const bookmarkTitle = isBookmarked ? '取消收藏' : '收藏到单词本';

    // 两行显示 + 收藏按钮
    let content = `<div style="display: flex; align-items: flex-start; gap: 8px;">`;
    content += `<div style="flex: 1; line-height: 1.4;">`;

    // 第一行：原型/音标
    let showReading = false;
    if (reading) {
        // 英文：始终显示音标
        if (pos === 'EN') {
            showReading = true;
        } else {
            // 日文：只在原型和原文不一样时显示原型
            if (prototype && origText) {
                // 去掉原型和原文中的标点符号后比较
                const cleanPrototype = prototype.replace(/[。.、，,？！?!]/g, '');
                const cleanOrigText = origText.replace(/[。.、，,？！?!]/g, '');
                if (cleanPrototype !== cleanOrigText) {
                    showReading = true;
                }
            }
        }
    }

    if (showReading) {
        if (pos === 'EN') {
            // 英文：显示音标
            content += `<div style="font-size: 1.1em; color: #FFD700;">${reading}</div>`;
        } else {
            // 日文：显示原型
            content += `<div style="font-size: 1.1em; color: #FFD700;">${prototype}</div>`;
        }
    }

    // 第二行：等级・含义
    // 将换行符转换为<br>标签（同时处理 \n 和 \r\n）
    const formattedMeaning = (meaning || '').replace(/\r?\n/g, '<br>');
    content += `<div style="font-size: 1em; color: white;">${level ? `【${level}・${formattedMeaning}】` : `【${formattedMeaning}】`}</div>`;

    content += `</div>`;

    // 收藏按钮（仅当有原型词时显示）
    if (displayWord) {
        content += `<button class="tooltip-bookmark-btn ${isBookmarked ? 'bookmarked' : ''}" data-tooltip-bookmark title="${bookmarkTitle}" style="background: none; border: none; cursor: pointer; padding: 2px; flex-shrink: 0; pointer-events: auto;">
            <svg viewBox="0 0 24 24" width="16" height="16" stroke="#f59e0b" stroke-width="2" fill="${bookmarkFill}" stroke-linecap="round" stroke-linejoin="round">
                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
            </svg>
        </button>`;
    }

    content += `</div>`;
    window.tooltip.innerHTML = content;
    window.tooltip.classList.add('visible');

    // CSP 兼容：addEventListener 替代 onclick
    const tooltipBookmarkBtn = window.tooltip.querySelector('[data-tooltip-bookmark]');
    if (tooltipBookmarkBtn) {
        tooltipBookmarkBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            window.toggleTooltipBookmark();
        });
    }

    // Position
    const rect = el.getBoundingClientRect();
    window.tooltip.style.left = (rect.left + rect.width / 2) + 'px';
    window.tooltip.style.top = rect.top + 'px';
}

function hideTooltip() {
    // 延迟隐藏，给用户时间点击收藏按钮
    _tooltipHideTimer = setTimeout(() => {
        window.tooltip.classList.remove('visible');
        _tooltipVocabData = null;
    }, 200);
}

// 鼠标进入 tooltip 时取消隐藏
window.tooltip.addEventListener('mouseenter', () => {
    if (_tooltipHideTimer) {
        clearTimeout(_tooltipHideTimer);
        _tooltipHideTimer = null;
    }
});

window.tooltip.addEventListener('mouseleave', () => {
    hideTooltip();
});

/**
 * 切换 tooltip 中的收藏状态
 */
window.toggleTooltipBookmark = async function() {
    if (!window.Wordbook || !_tooltipVocabData) return;

    const { prototype, origText, reading, meaning, level, pos, el } = _tooltipVocabData;
    const displayWord = prototype || origText || '';
    if (!displayWord) return;

    const isBookmarked = Wordbook.isBookmarked(displayWord);
    const btn = window.tooltip.querySelector('.tooltip-bookmark-btn');
    const svg = btn?.querySelector('svg');

    if (isBookmarked) {
        await Wordbook.removeBookmark(displayWord);
        if (btn) {
            btn.classList.remove('bookmarked');
            btn.title = '收藏到单词本';
        }
        if (svg) svg.setAttribute('fill', 'none');
    } else {
        // 获取来源信息
        const mediaTitle = document.getElementById('media-title')?.textContent || '';
        const mediaType = _detectMediaTypeForTooltip();

        // 从 vocab 元素获取上下文
        const card = el.closest('.subtitle-card');
        let contextSentence = '';
        let timestamp = null;
        let subtitleIndex = null;
        if (card) {
            timestamp = parseInt(card.getAttribute('data-timestamp')) || null;
            subtitleIndex = parseInt(card.getAttribute('data-line-index')) ?? null;
            // 从 subtitlesData 取真实字幕文本（card 内没有 .text 元素）
            if (subtitleIndex != null && window.subtitlesData && AppState.subtitlesData[subtitleIndex]) {
                contextSentence = AppState.subtitlesData[subtitleIndex].text || '';
            }
        }

        await Wordbook.addBookmark(
            {
                word: displayWord,
                surface: origText || displayWord,
                reading: reading || '',
                meaning: meaning || '',
                level: level || '',
                type: pos === 'EN' ? 'word' : 'word',
            },
            {
                mediaTitle,
                mediaType,
                timestamp,
                contextSentence,
                subtitleIndex,
                screenshot: null,
            }
        );
        if (btn) {
            btn.classList.add('bookmarked');
            btn.title = '取消收藏';
        }
        if (svg) svg.setAttribute('fill', 'currentColor');
    }

    // 同步更新知识点列表中的书签状态
    _syncStudylistBookmarkState(displayWord);
};

/**
 * 检测当前媒体类型（tooltip 用）
 */
function _detectMediaTypeForTooltip() {
    // YouTube 模式（iframe 嵌入，#stage 内没有 video/audio 元素）
    if (document.body.classList.contains('youtube-mode')) return 'video';
    const stage = document.getElementById('stage');
    if (!stage) return 'text';
    const video = stage.querySelector('video');
    if (video) return 'video';
    const audio = stage.querySelector('audio');
    if (audio) return 'audio';
    return 'text';
}

/**
 * 同步知识点列表中某个词的书签状态
 */
function _syncStudylistBookmarkState(word) {
    const btns = document.querySelectorAll(`.study-bookmark-btn[data-word="${word}"]`);
    const isNowBookmarked = window.Wordbook && Wordbook.isBookmarked(word);
    btns.forEach(btn => {
        const svg = btn.querySelector('svg');
        if (isNowBookmarked) {
            btn.classList.add('bookmarked');
            btn.title = '取消收藏';
            if (svg) svg.setAttribute('fill', 'currentColor');
        } else {
            btn.classList.remove('bookmarked');
            btn.title = '收藏';
            if (svg) svg.setAttribute('fill', 'none');
        }
    });
}
window._syncStudylistBookmarkState = _syncStudylistBookmarkState;

// Shared Hover Logic (Optimized O(1))
function highlightSameWords(sourceEl, isActive) {
    const prototype = sourceEl.getAttribute('data-prototype');
    if (!prototype) return;

    // Optimization: Use cached map instead of querySelectorAll
    const elements = AppState.vocabPrototypeMap.get(prototype);
    if (elements) {
        if (isActive) {
            elements.forEach(el => el.classList.add('active-hover'));
        } else {
            elements.forEach(el => el.classList.remove('active-hover'));
        }
    }
}

// ============================================================

// === 过渡期 window 挂载（Phase 5 保留，Phase 7 删除 shared/ 后移除）===
// window.toggleTooltipBookmark / window._syncStudylistBookmarkState 已在上方声明处挂载
window.showTooltip = showTooltip;
window.hideTooltip = hideTooltip;
window.highlightSameWords = highlightSameWords;
