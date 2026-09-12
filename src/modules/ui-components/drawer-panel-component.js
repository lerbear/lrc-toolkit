/**
 * drawer-panel-component.js — DrawerPanel UI 组件
 *
 * 侧边抽屉：大纲/学习/设置三 tab + 搜索 + 说话人筛选 + 章节跳转。
 * 包装 ab-loop.js 的 createABLoopState（AB 复读区间校验）。
 * tab 切换持 DOM 引用改 className。
 *
 * 归层：shared/ui-components
 * 边界：不 import player/sidepanel
 */

import { createABLoopState } from '../ab-loop.js';

/**
 * 创建 DrawerPanel 组件。
 * @param {Object} opts
 * @param {PlaybackControlPort} [opts.playbackPort] - 播放控制端口
 * @returns {{ mount: Function, update: Function, destroy: Function, on: Function }}
 */
export function createDrawerPanelComponent({ playbackPort } = {}) {
    let _root = null;
    let _dom = null;
    let _activeTab = 'outline';
    const _abLoopState = createABLoopState();
    const _listeners = new Map();

    function _emit(event, data) {
        const cbs = _listeners.get(event);
        if (cbs) cbs.forEach(cb => cb(data));
    }

    function _buildTemplate() {
        return `
            <div class="drawer-overlay" id="drawer-overlay"></div>
            <div class="drawer-panel" id="drawer-panel">
                <div class="drawer-tabs">
                    <button class="tab-btn active" data-tab="outline">大纲</button>
                    <button class="tab-btn" data-tab="study">学习</button>
                    <button class="tab-btn" data-tab="settings">设置</button>
                </div>
                <div class="drawer-sticky-header">
                    <input type="text" class="outline-search-input" id="outline-search" placeholder="搜索字幕...">
                </div>
                <div class="tab-content active" id="tab-outline">
                    <div class="outline-list" id="outline-container"></div>
                </div>
                <div class="tab-content" id="tab-study">
                    <div class="study-list" id="study-container"></div>
                </div>
                <div class="tab-content" id="tab-settings">
                    <div class="settings-container" id="settings-container"></div>
                </div>
                <button class="drawer-close-btn" id="drawer-close-btn"><svg class="icon" aria-hidden="true"><use href="#icon-close"/></svg></button>
            </div>
        `;
    }

    function _switchTab(tabName) {
        if (tabName === _activeTab) return;
        _dom.panel.querySelectorAll('.tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.tab === tabName);
        });
        _dom.panel.querySelectorAll('.tab-content').forEach(content => {
            content.classList.toggle('active', content.id === `tab-${tabName}`);
        });
        _activeTab = tabName;
        _emit('tab-switch', { tab: tabName });
    }

    function _bindEvents() {
        _dom.panel.addEventListener('click', (e) => {
            const tabBtn = e.target.closest('.tab-btn');
            if (tabBtn) {
                _switchTab(tabBtn.dataset.tab);
                return;
            }
            const closeBtn = e.target.closest('.drawer-close-btn');
            if (closeBtn) {
                _emit('tab-switch', { tab: null });
                return;
            }
            const outlineItem = e.target.closest('.outline-item');
            if (outlineItem) {
                const lineIndex = parseInt(outlineItem.dataset.lineIndex, 10);
                const timestamp = parseInt(outlineItem.dataset.timestamp, 10);
                _emit('chapter-jump', { lineIndex, timestamp });
                return;
            }
        });

        _dom.overlay.addEventListener('click', () => {
            _emit('tab-switch', { tab: null });
        });

        const searchInput = _dom.panel.querySelector('#outline-search');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                _emit('search', { query: e.target.value });
            });
        }
    }

    return {
        mount(container) {
            _root = container;
            _root.innerHTML = _buildTemplate();
            _dom = {
                panel: _root.querySelector('#drawer-panel'),
                overlay: _root.querySelector('#drawer-overlay'),
                outlineContainer: _root.querySelector('#outline-container'),
                studyContainer: _root.querySelector('#study-container'),
                settingsContainer: _root.querySelector('#settings-container'),
            };
            _bindEvents();
        },

        update(props = {}) {
            if (!_dom) return;
            if (props.activeTab !== undefined) {
                _switchTab(props.activeTab);
            }
            if (props.outline !== undefined) {
                const html = props.outline.map((line, i) => `
                    <div class="outline-item" data-line-index="${i}" data-timestamp="${line.timestamp}">
                        <span class="outline-time">${Math.floor(line.timestamp / 60000)}:${Math.floor((line.timestamp % 60000) / 1000).toString().padStart(2, '0')}</span>
                        <span class="outline-text">${(line.text || '').substring(0, 40)}</span>
                    </div>
                `).join('');
                _dom.outlineContainer.innerHTML = html;
            }
            if (props.isOpen !== undefined) {
                _dom.panel.classList.toggle('open', props.isOpen);
                _dom.overlay.classList.toggle('open', props.isOpen);
            }
            if (props.abLoop !== undefined) {
                if (props.abLoop.enabled) {
                    _abLoopState.enable(props.abLoop.start, props.abLoop.end);
                } else {
                    _abLoopState.disable();
                }
            }
        },

        destroy() {
            _listeners.clear();
            if (_root) _root.innerHTML = '';
            _dom = null;
            _root = null;
        },

        on(event, callback) {
            if (!_listeners.has(event)) _listeners.set(event, new Set());
            _listeners.get(event).add(callback);
            return () => _listeners.get(event)?.delete(callback);
        },
    };
}