/**
 * card-list-component.js — CardList UI 组件
 *
 * 字幕卡片列表：包装 card-render-core.buildAllCardsHTML + subtitle-filter.highlightMatches。
 * 高频更新（rAF 高亮当前行）持有 DOM 引用改 className+scroll，禁止全量 innerHTML。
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
 * @returns {{ mount: Function, update: Function, destroy: Function, on: Function }}
 */
export function createCardListComponent({ playbackPort, language = 'ja' } = {}) {
    let _root = null;
    let _dom = null;
    let _subtitlesData = [];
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

    return {
        mount(container) {
            _root = container;
            _root.classList.add('subtitles-container');
            _bindEvents();
        },

        update(props = {}) {
            if (!_root) return;
            if (props.subtitles !== undefined) {
                _subtitlesData = props.subtitles;
                _root.innerHTML = buildAllCardsHTML(_subtitlesData, props.language || language);
                _activeLineIndex = -1;
            }
            if (props.activeLineIndex !== undefined) {
                _updateActiveHighlight(props.activeLineIndex);
            }
            if (props.language !== undefined) {
                language = props.language;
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
            _activeLineIndex = -1;
        },

        on(event, callback) {
            if (!_listeners.has(event)) _listeners.set(event, new Set());
            _listeners.get(event).add(callback);
            return () => _listeners.get(event)?.delete(callback);
        },
    };
}