/**
 * status-component.js — StatusComponent UI 组件
 *
 * 轻量状态呈现组件：承载 errorState / loadingState 状态提示。
 * 使用 textContent 赋值消息文本防 XSS（C4 决议）。
 * icon 经统一 SVG 图标库 <use> 引用（无 emoji）。
 *
 * 归层：shared/ui-components
 * 边界：不 import player/sidepanel、无 emoji、无消费方标识分支
 */

/**
 * 创建 StatusComponent 组件。
 * @returns {{ mount: Function, update: Function, destroy: Function, on: Function }}
 */
export function createStatusComponent() {
    let _root = null;
    let _container = null;
    let _iconSlot = null;
    let _textNode = null;
    const _handlers = new Map();

    function _emit(event, data) {
        const cbs = _handlers.get(event);
        if (cbs) cbs.forEach(cb => cb(data));
    }

    return {
        mount(container) {
            _root = container;
            _container = document.createElement('div');
            _container.className = 'status-component';
            _container.setAttribute('role', 'status');
            _container.dataset.state = 'idle';

            _iconSlot = document.createElement('span');
            _iconSlot.className = 'status-component__icon';
            _iconSlot.setAttribute('aria-hidden', 'true');

            _textNode = document.createElement('span');
            _textNode.className = 'status-component__text';

            _container.appendChild(_iconSlot);
            _container.appendChild(_textNode);
            _root.appendChild(_container);
        },

        update({ errorState, loadingState } = {}) {
            if (!_container) return;

            if (errorState) {
                _iconSlot.innerHTML = '<svg class="icon"><use href="#icon-error"/></svg>';
                _textNode.textContent = errorState.message || '';
                _container.dataset.state = 'error';
                return;
            }

            if (loadingState) {
                if (loadingState.active) {
                    _iconSlot.innerHTML = '<svg class="icon"><use href="#icon-loading"/></svg>';
                    _textNode.textContent = loadingState.message || '';
                    _container.dataset.state = 'loading';
                } else {
                    _iconSlot.innerHTML = '';
                    _textNode.textContent = '';
                    _container.dataset.state = 'idle';
                }
                return;
            }

            _iconSlot.innerHTML = '';
            _textNode.textContent = '';
            _container.dataset.state = 'idle';
        },

        destroy() {
            if (_container && _container.parentNode) {
                _container.parentNode.removeChild(_container);
            }
            _root = null;
            _container = null;
            _iconSlot = null;
            _textNode = null;
            _handlers.clear();
        },

        on(event, handler) {
            if (!_handlers.has(event)) _handlers.set(event, new Set());
            _handlers.get(event).add(handler);
            return () => _handlers.get(event)?.delete(handler);
        },
    };
}