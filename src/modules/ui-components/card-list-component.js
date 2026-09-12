/**
 * card-list-component.js — CardList UI 组件
 *
 * 字幕卡片列表：包装 card-render-core.buildAllCardsHTML + subtitle-filter.highlightMatches。
 * 高频更新（rAF 高亮当前行）持有 DOM 引用改 className+scroll，禁止全量 innerHTML。
 * 声明式过滤接口 filter(predicate)/clearFilter()，外部不持有底层 DOM 引用。
 *
 * 归层：shared/ui-components
 * 边界：不 import player/sidepanel
 */

import { buildAllCardsHTML } from '../card-render-core.js';

/**
 * 创建 CardList 组件。
 * @param {Object} opts
 * @param {PlaybackControlPort} [opts.playbackPort] - 播放控制端口
 * @param {string} [opts.language] - 语言代码
 * @returns {{ mount: Function, update: Function, destroy: Function, on: Function, filter: Function, clearFilter: Function }}
 */
export function createCardListComponent({ playbackPort, language = 'ja' } = {}) {
    let _root = null;
    let _dom = null;
    let _subtitlesData = [];
    let _items = [];
    let _cardElements = [];
    let _activeLineIndex = -1;
    const _listeners = new Map();

    function _emit(event, data) {
        const cbs = _listeners.get(event);
        if (cbs) cbs.forEach(cb => cb(data));
    }

    function _bindEvents() {
        _root.addEventListener('click', (e) => {
            const card = e.target.closest('.subtitle-card');
            if (!card) return;
            const lineIndex = parseInt(card.dataset.lineIndex, 10);
            const timestamp = parseInt(card.dataset.timestamp, 10);
            if (!isNaN(lineIndex)) {
                _emit('card-click', { lineIndex, timestamp, card });
            }
        });

        _root.addEventListener('scroll', () => {
            _emit('scroll', { scrollTop: _root.scrollTop });
        }, { passive: true });
    }

    function _updateActiveHighlight(newIndex) {
        if (newIndex === _activeLineIndex) return;
        if (_activeLineIndex >= 0) {
            const oldCard = _root.querySelector(`.subtitle-card[data-line-index="${_activeLineIndex}"]`);
            if (oldCard) oldCard.classList.remove('active');
        }
        if (newIndex >= 0) {
            const newCard = _root.querySelector(`.subtitle-card[data-line-index="${newIndex}"]`);
            if (newCard) {
                newCard.classList.add('active');
                if (newCard.scrollIntoView) {
                    newCard.scrollIntoView({ block: 'center', behavior: 'smooth' });
                }
            }
        }
        _activeLineIndex = newIndex;
    }

    function _rebuildCards(subtitles, lang) {
        _subtitlesData = subtitles;
        _items = subtitles;
        _root.innerHTML = buildAllCardsHTML(_subtitlesData, lang || language);
        _cardElements = Array.from(_root.querySelectorAll('.subtitle-card'));
        _activeLineIndex = -1;
    }

    return {
        mount(container) {
            _root = container;
            _root.classList.add('subtitles-container');
            _bindEvents();
        },

        update(props = {}) {
            if (!_root) return;
            if (props.subtitles !== undefined) {
                _rebuildCards(props.subtitles, props.language);
            }
            if (props.activeLineIndex !== undefined) {
                _updateActiveHighlight(props.activeLineIndex);
            }
            if (props.language !== undefined) {
                language = props.language;
            }
        },

        filter(predicate) {
            if (!_root || typeof predicate !== 'function') return;
            for (let i = 0; i < _items.length; i++) {
                const el = _cardElements[i];
                if (!el) continue;
                let isVisible = false;
                try {
                    isVisible = Boolean(predicate(_items[i], i));
                } catch (err) {
                    console.warn(`[CardListComponent] filter predicate threw on index ${i}:`, err);
                    isVisible = false;
                }
                el.style.display = isVisible ? '' : 'none';
            }
        },

        clearFilter() {
            for (const el of _cardElements) {
                if (el) el.style.display = '';
            }
        },

        destroy() {
            _listeners.clear();
            if (_root) {
                _root.innerHTML = '';
                _root.classList.remove('subtitles-container');
            }
            _dom = null;
            _root = null;
            _subtitlesData = [];
            _items = [];
            _cardElements = [];
            _activeLineIndex = -1;
        },

        on(event, callback) {
            if (!_listeners.has(event)) _listeners.set(event, new Set());
            _listeners.get(event).add(callback);
            return () => _listeners.get(event)?.delete(callback);
        },
    };
}
