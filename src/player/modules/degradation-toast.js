// ============================================================
// degradation-toast.js — 降级提示 toast（5 秒自动消失）
// 工厂函数模式，返回 { show, hide } 声明式接口
// CSS 自包含注入，引用 player-tokens 变量
// ============================================================

const TOAST_CLASS = 'lrc-degradation-toast';
const TOAST_VISIBLE_CLASS = 'lrc-degradation-toast--visible';
const DEFAULT_DURATION = 5000;

let _styleInjected = false;

function _injectStyle() {
    if (_styleInjected) return;
    _styleInjected = true;
    const style = document.createElement('style');
    style.textContent = `
        .${TOAST_CLASS} {
            position: absolute;
            top: 60px;
            left: 50%;
            transform: translateX(-50%) translateY(-8px);
            z-index: var(--z-index-popup, 1000);
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 10px 18px;
            border-radius: var(--radius-md, 14px);
            background: var(--bg-card, #FFFFFF);
            color: var(--text-primary, #2D2926);
            box-shadow: var(--shadow-md, 0 4px 12px rgba(45,41,38,0.08));
            border: 1px solid var(--warning, #E6A335);
            font-size: 14px;
            opacity: 0;
            pointer-events: none;
            transition: opacity 0.25s ease, transform 0.25s ease;
            max-width: 80%;
        }
        .${TOAST_VISIBLE_CLASS} {
            opacity: 1;
            transform: translateX(-50%) translateY(0);
        }
        .${TOAST_CLASS}__icon {
            color: var(--warning, #E6A335);
            font-size: 16px;
            line-height: 1;
        }
        .${TOAST_CLASS}__text {
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
    `;
    document.head.appendChild(style);
}

export function createDegradationToast(container) {
    _injectStyle();

    let toastEl = null;
    let hideTimer = null;

    function _ensureEl() {
        if (toastEl) return toastEl;
        toastEl = document.createElement('div');
        toastEl.className = TOAST_CLASS;
        toastEl.innerHTML = `
            <span class="${TOAST_CLASS}__icon">⚠</span>
            <span class="${TOAST_CLASS}__text"></span>
        `;
        container.appendChild(toastEl);
        return toastEl;
    }

    function show(reason, duration = DEFAULT_DURATION) {
        const el = _ensureEl();
        const textEl = el.querySelector(`.${TOAST_CLASS}__text`);
        if (textEl) textEl.textContent = `降级模式: ${reason}`;

        if (hideTimer) {
            clearTimeout(hideTimer);
            hideTimer = null;
        }

        requestAnimationFrame(() => {
            el.classList.add(TOAST_VISIBLE_CLASS);
        });

        if (duration > 0) {
            hideTimer = setTimeout(() => {
                hide();
            }, duration);
        }
    }

    function hide() {
        if (!toastEl) return;
        if (hideTimer) {
            clearTimeout(hideTimer);
            hideTimer = null;
        }
        toastEl.classList.remove(TOAST_VISIBLE_CLASS);
    }

    function destroy() {
        if (hideTimer) {
            clearTimeout(hideTimer);
            hideTimer = null;
        }
        if (toastEl?.parentNode) {
            toastEl.parentNode.removeChild(toastEl);
        }
        toastEl = null;
    }

    return { show, hide, destroy };
}