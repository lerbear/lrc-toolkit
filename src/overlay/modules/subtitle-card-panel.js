// ============================================================
// subtitle-card-panel.js — 卡片面板 + rAF 时间同步（overlay 专用）
// ============================================================
// design.md §2.2.2 F 节 + §2.1.3 B 节 rAF 同步
// 职责：卡片列表渲染（复用 card-render-core）、rAF 高亮同步、
//       点击跳转、自动滚动。
// ============================================================

import { buildAllCardsHTML } from '../../modules/card-render-core.js';

const MAX_LINE_LENGTH = 200;

export class SubtitleCardPanel {
    constructor() {
        this._root = null;
        this._container = null;
        this._lines = [];
        this._rafHandle = null;
        this._getTime = null;
        this._lastHighlightIndex = -1;
        this._cardClickCb = null;
        this._filterPredicate = null;
        this._allCards = [];
    }

    /**
     * 渲染字幕卡片列表。
     * @param {Array} lines - 字幕行数组
     */
    render(lines) {
        this._lines = lines || [];
        if (!this._container) return;

        if (this._lines.length === 0) {
            this._container.innerHTML = '<div class="overlay-empty-state">无可用字幕</div>';
            return;
        }

        this._container.innerHTML = buildAllCardsHTML(this._lines, 'ja');
        this._allCards = Array.from(this._container.querySelectorAll('.subtitle-card'));
        this._bindCardEvents();
    }

    /**
     * 绑定卡片点击事件。
     */
    _bindCardEvents() {
        this._allCards.forEach((card, index) => {
            card.addEventListener('click', (e) => {
                if (e.target.closest('.word')) return;
                if (this._cardClickCb) {
                    const line = this._lines[index];
                    if (line) {
                        this._cardClickCb(line.timestamp / 1000);
                    }
                }
            });
        });
    }

    /**
     * 启动 rAF 时间同步循环。
     * @param {() => number} getTime - 获取当前播放时间的函数
     */
    startRAF(getTime) {
        this._getTime = getTime;
        this._lastHighlightIndex = -1;
        this._rafLoop();
    }

    /**
     * rAF 循环。
     */
    _rafLoop() {
        if (!this._getTime || !this._lines.length) return;

        const currentTimeMs = this._getTime() * 1000;
        const index = this._findActiveIndex(currentTimeMs);

        if (index !== this._lastHighlightIndex) {
            this.highlight(index);
            this._lastHighlightIndex = index;
        }

        this._rafHandle = requestAnimationFrame(() => this._rafLoop());
    }

    /**
     * 二分查找当前活跃行索引。
     * @param {number} timeMs - 当前时间（ms）
     * @returns {number} 活跃行索引，-1 表示未找到
     */
    _findActiveIndex(timeMs) {
        const lines = this._lines;
        let lo = 0, hi = lines.length - 1, result = -1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if ((lines[mid].timestamp || 0) <= timeMs) {
                result = mid;
                lo = mid + 1;
            } else {
                hi = mid - 1;
            }
        }
        return result;
    }

    /**
     * 高亮指定行。
     * @param {number} index - 行索引
     */
    highlight(index) {
        this._allCards.forEach(card => card.classList.remove('active'));
        if (index >= 0 && index < this._allCards.length) {
            this._allCards[index].classList.add('active');
            this._scrollToCard(index);
        }
    }

    /**
     * 滚动至卡片可视区。
     * @param {number} index
     */
    _scrollToCard(index) {
        const card = this._allCards[index];
        if (!card || !this._container) return;
        const containerRect = this._container.getBoundingClientRect();
        const cardRect = card.getBoundingClientRect();
        if (cardRect.top < containerRect.top || cardRect.bottom > containerRect.bottom) {
            card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }

    /**
     * 停止 rAF 循环。
     */
    stopRAF() {
        if (this._rafHandle !== null) {
            cancelAnimationFrame(this._rafHandle);
            this._rafHandle = null;
        }
        this._getTime = null;
    }

    /**
     * 设置卡片点击回调。
     * @param {(time: number) => void} cb
     */
    onCardClick(cb) {
        this._cardClickCb = cb;
    }

    /**
     * 过滤卡片。
     * @param {(line: Object) => boolean} predicate
     */
    filter(predicate) {
        this._filterPredicate = predicate;
        this._allCards.forEach((card, index) => {
            const line = this._lines[index];
            if (line && predicate(line)) {
                card.style.display = '';
            } else {
                card.style.display = 'none';
            }
        });
    }

    /**
     * 清除过滤。
     */
    clearFilter() {
        this._filterPredicate = null;
        this._allCards.forEach(card => {
            card.style.display = '';
        });
    }

    /**
     * 挂载到 Shadow Root。
     * @param {ShadowRoot} root
     */
    mount(root) {
        this._root = root;
        this._container = document.createElement('div');
        this._container.className = 'overlay-subtitle-container';
        root.appendChild(this._container);
    }

    /**
     * 销毁。
     */
    destroy() {
        this.stopRAF();
        if (this._container) {
            this._container.innerHTML = '';
        }
        this._allCards = [];
        this._lines = [];
    }
}