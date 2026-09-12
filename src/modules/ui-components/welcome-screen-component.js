/**
 * welcome-screen-component.js — WelcomeScreen UI 组件
 *
 * 欢迎屏幕：文件加载/拖放/URL导入/音乐搜索。
 *
 * 归层：shared/ui-components
 * 边界：不 import player/sidepanel
 */

/**
 * 创建 WelcomeScreen 组件。
 * @returns {{ mount: Function, update: Function, destroy: Function, on: Function }}
 */
export function createWelcomeScreenComponent() {
    let _root = null;
    let _dom = null;
    const _listeners = new Map();

    function _emit(event, data) {
        const cbs = _listeners.get(event);
        if (cbs) cbs.forEach(cb => cb(data));
    }

    function _buildTemplate() {
        return `
            <div class="welcome-screen" id="welcome-screen">
                <div class="welcome-inner">
                    <div class="welcome-hero">
                        <div class="welcome-logo">LRC</div>
                        <h1 class="welcome-title">LRC Player</h1>
                        <p class="welcome-subtitle">字幕学习播放器</p>
                    </div>
                    <div class="welcome-cards">
                        <div class="welcome-card" id="card-load-file">
                            <div class="welcome-card-icon"><svg class="icon" aria-hidden="true"><use href="#icon-folder"/></svg></div>
                            <div class="welcome-card-body">
                                <div class="welcome-card-title">加载文件</div>
                                <div class="welcome-card-desc">选择字幕和媒体文件</div>
                            </div>
                        </div>
                        <div class="welcome-card" id="card-load-url">
                            <div class="welcome-card-icon"><svg class="icon" aria-hidden="true"><use href="#icon-link"/></svg></div>
                            <div class="welcome-card-body">
                                <div class="welcome-card-title">URL 导入</div>
                                <div class="welcome-card-desc">从 URL 加载字幕或媒体</div>
                            </div>
                        </div>
                        <div class="welcome-card" id="card-music-search">
                            <div class="welcome-card-icon"><svg class="icon" aria-hidden="true"><use href="#icon-music"/></svg></div>
                            <div class="welcome-card-body">
                                <div class="welcome-card-title">音乐搜索</div>
                                <div class="welcome-card-desc">搜索并加载音乐</div>
                            </div>
                        </div>
                    </div>
                    <div class="welcome-hint">拖放文件到此处或点击上方选项</div>
                </div>
            </div>
        `;
    }

    function _bindEvents() {
        _root.addEventListener('click', (e) => {
            const card = e.target.closest('.welcome-card');
            if (!card) return;
            if (card.id === 'card-load-file') _emit('load-media');
            else if (card.id === 'card-load-url') _emit('load-subtitle');
            else if (card.id === 'card-music-search') _emit('music-search');
        });

        _root.addEventListener('dragover', (e) => {
            e.preventDefault();
            _root.classList.add('drag-active');
        });

        _root.addEventListener('dragleave', () => {
            _root.classList.remove('drag-active');
        });

        _root.addEventListener('drop', (e) => {
            e.preventDefault();
            _root.classList.remove('drag-active');
            const files = e.dataTransfer?.files;
            if (files && files.length > 0) {
                _emit('load-media', { files });
            }
        });
    }

    return {
        mount(container) {
            _root = container;
            _root.innerHTML = _buildTemplate();
            _dom = {
                screen: _root.querySelector('#welcome-screen'),
            };
            _bindEvents();
        },

        update(props = {}) {
            if (!_dom) return;
            if (props.visible !== undefined) {
                _dom.screen.style.display = props.visible ? 'flex' : 'none';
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