/**
 * cc-overlay-component.js — CCOverlay UI 组件
 *
 * CC 字幕覆盖层：包装 cc-render-core.findActiveLineIndex/findActiveWordIndex/composeCCContent。
 * 每帧 textContent 局部更新（持 DOM 引用，非全量重渲染）。
 *
 * 归层：shared/ui-components
 * 边界：不 import player/sidepanel
 */

import { findActiveLineIndex, findActiveWordIndex, composeCCContent } from '../cc-render-core.js';

/**
 * 创建 CCOverlay 组件。
 * @param {Object} opts
 * @param {PlaybackControlPort} [opts.playbackPort] - 播放控制端口
 * @returns {{ mount: Function, update: Function, destroy: Function, on: Function }}
 */
export function createCCOverlayComponent({ playbackPort } = {}) {
    let _root = null;
    let _dom = null;
    let _subtitlesData = [];
    let _ccSettings = { showTranslation: true, showRuby: true, showHighlight: true, showMarker: true };
    const _listeners = new Map();

    function _emit(event, data) {
        const cbs = _listeners.get(event);
        if (cbs) cbs.forEach(cb => cb(data));
    }

    function _buildTemplate() {
        return `
            <div class="cc-overlay" id="cc-overlay">
                <div class="cc-container">
                    <div class="cc-toolbar" id="cc-toolbar">
                        <button class="cc-icon-btn active" id="btn-toggle-trans" title="Translation">文</button>
                        <button class="cc-icon-btn active" id="btn-toggle-ruby" title="Furigana">注</button>
                        <button class="cc-icon-btn active" id="btn-toggle-marker" title="Underline">_</button>
                        <button class="cc-icon-btn active" id="btn-toggle-high" title="Highlight">[ ]</button>
                    </div>
                    <div class="cc-content" id="cc-text-area">Waiting for text...</div>
                </div>
            </div>
        `;
    }

    function _bindEvents() {
        const container = _dom.overlay.querySelector('.cc-container');
        _dom.overlay.addEventListener('click', (e) => {
            const btn = e.target.closest('.cc-icon-btn');
            if (!btn) return;
            if (btn.id === 'btn-toggle-trans') {
                _ccSettings.showTranslation = !_ccSettings.showTranslation;
                btn.classList.toggle('active', _ccSettings.showTranslation);
                container.classList.toggle('hide-translation', !_ccSettings.showTranslation);
            } else if (btn.id === 'btn-toggle-ruby') {
                _ccSettings.showRuby = !_ccSettings.showRuby;
                btn.classList.toggle('active', _ccSettings.showRuby);
                container.classList.toggle('hide-ruby', !_ccSettings.showRuby);
            } else if (btn.id === 'btn-toggle-marker') {
                _ccSettings.showMarker = !_ccSettings.showMarker;
                btn.classList.toggle('active', _ccSettings.showMarker);
                container.classList.toggle('hide-marker', !_ccSettings.showMarker);
            } else if (btn.id === 'btn-toggle-high') {
                _ccSettings.showHighlight = !_ccSettings.showHighlight;
                btn.classList.toggle('active', _ccSettings.showHighlight);
                container.classList.toggle('hide-highlight', !_ccSettings.showHighlight);
            }
        });
    }

    return {
        mount(container) {
            _root = container;
            _root.innerHTML = _buildTemplate();
            _dom = {
                overlay: _root.querySelector('#cc-overlay'),
                textArea: _root.querySelector('#cc-text-area'),
            };
            _bindEvents();
        },

        update(props = {}) {
            if (!_dom) return;
            if (props.subtitles !== undefined) {
                _subtitlesData = props.subtitles;
            }
            if (props.ccSettings !== undefined) {
                _ccSettings = { ..._ccSettings, ...props.ccSettings };
            }
            if (props.currentTime !== undefined && _subtitlesData.length > 0) {
                const activeIdx = findActiveLineIndex(_subtitlesData, props.currentTime);
                if (activeIdx >= 0) {
                    const content = composeCCContent(_subtitlesData[activeIdx], _ccSettings);
                    _dom.textArea.textContent = content;
                }
            }
            if (props.visible !== undefined) {
                _dom.overlay.style.display = props.visible ? 'block' : 'none';
            }
        },

        destroy() {
            _listeners.clear();
            if (_root) _root.innerHTML = '';
            _dom = null;
            _root = null;
            _subtitlesData = [];
        },

        on(event, callback) {
            if (!_listeners.has(event)) _listeners.set(event, new Set());
            _listeners.get(event).add(callback);
            return () => _listeners.get(event)?.delete(callback);
        },
    };
}