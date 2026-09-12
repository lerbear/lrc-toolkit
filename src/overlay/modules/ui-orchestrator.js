// ============================================================
// ui-orchestrator.js — UI 编排器（Adapter/Mediator 角色）
// ============================================================
// design.md §2.10 职责边界：仅挂载节点 / 绑定生命周期 / 跨模块事件分发
// 禁止：视图渲染兼容补丁、临时垃圾桶、修改 shared 组件内部实现
// deps 须为纯数据 + 端口实例，不含渲染补丁函数
// ============================================================

import { createHeaderBarComponent } from '../../modules/ui-components/header-bar-component.js';
import { createCardListComponent } from '../../modules/ui-components/card-list-component.js';
import { createCCOverlayComponent } from '../../modules/ui-components/cc-overlay-component.js';
import { createWelcomeScreenComponent } from '../../modules/ui-components/welcome-screen-component.js';
import { createPlayerFooterComponent } from '../../modules/ui-components/player-footer-component.js';
import { createDrawerPanelComponent } from '../../modules/ui-components/drawer-panel-component.js';
import { createStatusComponent } from '../../modules/ui-components/status-component.js';
import { injectIconSprite } from '../../modules/ui-components/icon-sprite.js';

const PANEL_REGIONS = ['header', 'subtitles', 'cc', 'footer', 'drawer', 'welcome', 'status'];

/**
 * 创建 UI 编排器。
 * @returns {{ mountUI: Function, updateUI: Function, on: Function, destroyUI: Function }}
 */
export function createUIOrchestrator() {
    const _components = new Map();
    const _regions = new Map();
    const _listeners = new Map();
    let _root = null;

    function _emit(event, data) {
        const cbs = _listeners.get(event);
        if (cbs) cbs.forEach(cb => cb(data));
    }

    function _createLayoutShell(root) {
        const shell = document.createElement('div');
        shell.className = 'overlay-panel-shell';
        for (const region of PANEL_REGIONS) {
            const el = document.createElement('div');
            el.className = `overlay-region overlay-region-${region}`;
            shell.appendChild(el);
            _regions.set(region, el);
        }
        root.appendChild(shell);
        return shell;
    }

    function _mountComponent(name, factory, mountEl, eventBindings) {
        try {
            const component = factory();
            component.mount(mountEl);
            _components.set(name, component);
            if (eventBindings) {
                for (const [event, aggregateEvent] of eventBindings) {
                    component.on(event, (data) => _emit(aggregateEvent, { source: name, event, data }));
                }
            }
        } catch (e) {
            console.error(`[UIOrchestrator] 组件 ${name} mount 失败:`, e);
            mountEl.innerHTML = '<div class="overlay-region-error">暂不可用</div>';
        }
    }

    return {
        /**
         * mount UI 到 Shadow Root，创建 7 组件并 mount 到分区容器。
         * @param {ShadowRoot} root
         * @param {{ playbackPort: object, learningPort?: object }} deps - 纯数据 + 端口实例
         */
        mountUI(root, deps = {}) {
            if (_root) return;
            _root = root;
            const { playbackPort } = deps;

            injectIconSprite(root);
            _createLayoutShell(root);

            _mountComponent('header', () => createHeaderBarComponent({ playbackPort }), _regions.get('header'),
                [['toggle-theme', 'toggle-theme'], ['toggle-layout', 'toggle-layout'], ['toggle-pip', 'toggle-pip'], ['toggle-fullscreen', 'toggle-fullscreen'], ['toggle-drawer', 'toggle-drawer']]);
            _mountComponent('cardList', () => createCardListComponent({ playbackPort, language: 'ja' }), _regions.get('subtitles'),
                [['card-click', 'card-click'], ['scroll', 'card-scroll']]);
            _mountComponent('ccOverlay', () => createCCOverlayComponent({ playbackPort }), _regions.get('cc'),
                [['toggle-cc', 'toggle-cc']]);
            _mountComponent('welcome', () => createWelcomeScreenComponent(), _regions.get('welcome'),
                [['load-request', 'load-request']]);
            _mountComponent('footer', () => createPlayerFooterComponent({ playbackPort }), _regions.get('footer'),
                [['seek', 'seek'], ['play-pause', 'play-pause'], ['rate-change', 'rate-change'], ['volume-change', 'volume-change']]);
            _mountComponent('drawer', () => createDrawerPanelComponent({ playbackPort }), _regions.get('drawer'),
                [['ab-set', 'ab-set'], ['tab-switch', 'tab-switch']]);
            _mountComponent('status', () => createStatusComponent(), _regions.get('status'),
                [['retry', 'refresh']]);
        },

        /**
         * 分发 update 到各组件（props 须为纯数据）。
         * @param {Object} props - { subtitles?, activeLineIndex?, playbackState?, mediaTitle?, errorState?, loadingState?, ... }
         */
        updateUI(props = {}) {
            if (!_root) return;
            const { subtitles, activeLineIndex, playbackState, mediaTitle, language, ccSettings, drawerState, errorState, loadingState } = props;

            const _safeUpdate = (name, updateProps) => {
                const comp = _components.get(name);
                if (comp) { try { comp.update(updateProps); } catch (e) { console.error(`[UIOrchestrator] 组件 ${name} update 失败:`, e); } }
            };

            if (subtitles !== undefined) _safeUpdate('cardList', { subtitles, language });
            if (activeLineIndex !== undefined) _safeUpdate('cardList', { activeLineIndex });
            if (playbackState !== undefined) _safeUpdate('footer', { playbackState });
            if (mediaTitle !== undefined) _safeUpdate('header', { mediaTitle });
            if (ccSettings !== undefined) _safeUpdate('ccOverlay', { ccSettings });
            if (drawerState !== undefined) _safeUpdate('drawer', { drawerState });
            if (errorState !== undefined || loadingState !== undefined) {
                _safeUpdate('status', { errorState, loadingState });
            }
        },

        /**
         * 订阅组件聚合事件（业务语义事件）。
         * @param {string} event
         * @param {Function} handler
         * @returns {Function} 取消订阅
         */
        on(event, handler) {
            if (!_listeners.has(event)) _listeners.set(event, new Set());
            _listeners.get(event).add(handler);
            return () => _listeners.get(event)?.delete(handler);
        },

        /**
         * 销毁所有组件并清引用。
         */
        destroyUI() {
            for (const [name, component] of _components) {
                try { component.destroy(); } catch (e) { console.error(`[UIOrchestrator] 组件 ${name} destroy 失败:`, e); }
            }
            _components.clear();
            _regions.clear();
            _listeners.clear();
            if (_root) {
                const shell = _root.querySelector('.overlay-panel-shell');
                if (shell) shell.remove();
            }
            _root = null;
        },
    };
}