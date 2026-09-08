// ============================================================
// search-panel.js — 搜索面板（overlay 专用）
// ============================================================
// design.md §2.2.2 I 节
// 职责：搜索框 UI、输入防抖 200ms、调 subtitle-filter 过滤、
//       高亮匹配片段、清除搜索恢复全部卡片。
// ============================================================

import { filterSubtitles, highlightMatches } from '../../modules/subtitle-filter.js';

const DEBOUNCE_MS = 200;

export class SearchPanel {
    constructor() {
        this._root = null;
        this._input = null;
        this._resultsEl = null;
        this._lines = [];
        this._searchCb = null;
        this._debounceTimer = null;
        this._cardPanel = null;
    }

    /**
     * 挂载搜索面板到 Shadow Root。
     * @param {ShadowRoot} root
     * @param {SubtitleCardPanel} [cardPanel] - 卡片面板联动
     */
    mount(root, cardPanel) {
        this._root = root;
        this._cardPanel = cardPanel || null;

        const container = document.createElement('div');
        container.className = 'overlay-search-panel';
        container.innerHTML = `
            <div class="search-input-wrapper">
                <input type="text" class="search-input" placeholder="搜索字幕..." />
                <button class="search-clear-btn" title="清除搜索">×</button>
            </div>
            <div class="search-results"></div>
        `;
        root.appendChild(container);

        this._input = container.querySelector('.search-input');
        this._resultsEl = container.querySelector('.search-results');
        const clearBtn = container.querySelector('.search-clear-btn');

        this._input.addEventListener('input', () => this._onInput());
        clearBtn.addEventListener('click', () => this.clear());
    }

    /**
     * 设置字幕数据。
     * @param {Array} lines
     */
    setLines(lines) {
        this._lines = lines || [];
    }

    /**
     * 输入事件处理（防抖）。
     */
    _onInput() {
        if (this._debounceTimer) clearTimeout(this._debounceTimer);
        this._debounceTimer = setTimeout(() => {
            const query = this._input.value.trim();
            if (query) {
                this._search(query);
                if (this._searchCb) this._searchCb(query);
            } else {
                this.clear();
            }
        }, DEBOUNCE_MS);
    }

    /**
     * 执行搜索。
     * @param {string} query
     */
    _search(query) {
        const matchedIndices = filterSubtitles(this._lines, query, { searchInTranslation: true });
        const matchedSet = new Set(matchedIndices);

        if (this._cardPanel) {
            this._cardPanel.filter((line, index) => matchedSet.has(index));
        }

        if (matchedIndices.length === 0) {
            this._resultsEl.innerHTML = `<div class="search-empty">未找到匹配"${query}"的字幕</div>`;
        } else {
            this._resultsEl.innerHTML = `<div class="search-count">${matchedIndices.length} 条匹配</div>`;
        }
    }

    /**
     * 渲染搜索结果。
     * @param {Array} lines
     * @param {string} query
     */
    renderResults(lines, query) {
        this._lines = lines || [];
        if (query) {
            this._input.value = query;
            this._search(query);
        }
    }

    /**
     * 设置搜索回调。
     * @param {(query: string) => void} cb
     */
    onSearch(cb) {
        this._searchCb = cb;
    }

    /**
     * 清除搜索。
     */
    clear() {
        this._input.value = '';
        this._resultsEl.innerHTML = '';
        if (this._cardPanel) {
            this._cardPanel.clearFilter();
        }
    }

    /**
     * 销毁。
     */
    destroy() {
        if (this._debounceTimer) clearTimeout(this._debounceTimer);
    }
}