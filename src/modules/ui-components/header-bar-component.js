/**
 * header-bar-component.js — HeaderBar UI 组件
 *
 * 顶部功能栏：媒体标题 + 布局/主题/PiP/全屏/抽屉切换按钮。
 * 轻量函数式组件，遵循局部更新策略四条约束。
 *
 * 归层：shared/ui-components
 * 边界：不 import player/sidepanel
 */

/**
 * 创建 HeaderBar 组件。
 * @param {Object} opts
 * @param {PlaybackControlPort} [opts.playbackPort] - 播放控制端口
 * @returns {{ mount: Function, update: Function, destroy: Function, on: Function }}
 */
export function createHeaderBarComponent({ playbackPort } = {}) {
    let _root = null;
    let _dom = null;
    const _listeners = new Map();

    function _emit(event, data) {
        const cbs = _listeners.get(event);
        if (cbs) cbs.forEach(cb => cb(data));
    }

    function _buildTemplate() {
        return `
            <header class="header" id="header">
                <div class="header-left">
                    <span class="media-title" id="media-title">LRC Player</span>
                </div>
                <div class="header-right">
                    <button class="header-icon-btn" id="theme-btn" title="切换主题"><svg class="icon" aria-hidden="true"><use href="#icon-theme-dark"/></svg></button>
                    <button class="header-icon-btn" id="layout-btn" title="切换布局"><svg class="icon" aria-hidden="true"><use href="#icon-layout"/></svg></button>
                    <button class="header-icon-btn" id="pip-btn" title="画中画"><svg class="icon" aria-hidden="true"><use href="#icon-pip"/></svg></button>
                    <button class="header-icon-btn" id="fullscreen-btn" title="全屏"><svg class="icon" aria-hidden="true"><use href="#icon-fullscreen"/></svg></button>
                    <button class="header-icon-btn" id="drawer-btn" title="抽屉"><svg class="icon" aria-hidden="true"><use href="#icon-drawer"/></svg></button>
                </div>
            </header>
        `;
    }

    function _bindEvents() {
        _root.addEventListener('click', (e) => {
            const btn = e.target.closest('.header-icon-btn');
            if (!btn) return;
            if (btn.id === 'theme-btn') _emit('toggle-theme');
            else if (btn.id === 'layout-btn') _emit('toggle-layout');
            else if (btn.id === 'pip-btn') _emit('toggle-pip');
            else if (btn.id === 'fullscreen-btn') _emit('toggle-fullscreen');
            else if (btn.id === 'drawer-btn') _emit('toggle-drawer');
        });
    }

    return {
        mount(container) {
            _root = container;
            _root.innerHTML = _buildTemplate();
            _dom = {
                title: _root.querySelector('#media-title'),
                themeBtn: _root.querySelector('#theme-btn'),
                layoutBtn: _root.querySelector('#layout-btn'),
                pipBtn: _root.querySelector('#pip-btn'),
                fullscreenBtn: _root.querySelector('#fullscreen-btn'),
                drawerBtn: _root.querySelector('#drawer-btn'),
            };
            _bindEvents();
        },

        update(props = {}) {
            if (!_dom) return;
            if (props.mediaTitle !== undefined) {
                _dom.title.textContent = props.mediaTitle;
            }
            if (props.theme === 'dark') {
                _dom.themeBtn.querySelector('use').setAttribute('href', '#icon-theme-light');
            } else if (props.theme === 'light') {
                _dom.themeBtn.querySelector('use').setAttribute('href', '#icon-theme-dark');
            }
            if (props.layoutMode !== undefined) {
                _dom.layoutBtn.classList.toggle('active', props.layoutMode === 'left-right');
            }
            if (props.isPiPActive !== undefined) {
                _dom.pipBtn.classList.toggle('active', props.isPiPActive);
            }
            if (props.isFullscreen !== undefined) {
                _dom.fullscreenBtn.classList.toggle('active', props.isFullscreen);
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