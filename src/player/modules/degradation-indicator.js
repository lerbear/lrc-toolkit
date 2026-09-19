// ============================================================
// degradation-indicator.js — 降级常驻小色点（8px 橙色圆点）
// 工厂函数模式，返回 { show, hide } 声明式接口
// hover 显示原因 tooltip，点击触发 onRetry（10 秒冷却防风暴）
// ============================================================

const INDICATOR_CLASS = 'lrc-degradation-indicator';
const INDICATOR_VISIBLE_CLASS = 'lrc-degradation-indicator--visible';
const RETRY_COOLDOWN_MS = 10000;

let _styleInjected = false;

function _injectStyle() {
    if (_styleInjected) return;
    _styleInjected = true;
    const style = document.createElement('style');
    style.textContent = `
        .${INDICATOR_CLASS} {
            position: absolute;
            bottom: 16px;
            left: 16px;
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: var(--warning, #E6A335);
            cursor: pointer;
            z-index: var(--z-index-tooltip, 999);
            opacity: 0;
            transition: opacity 0.25s ease;
            box-shadow: 0 0 4px rgba(230, 163, 53, 0.5);
        }
        .${INDICATOR_VISIBLE_CLASS} {
            opacity: 1;
        }
        .${INDICATOR_CLASS}::after {
            content: attr(data-reason);
            position: absolute;
            bottom: calc(100% + 6px);
            left: 50%;
            transform: translateX(-50%);
            padding: 6px 10px;
            border-radius: var(--radius-xs, 6px);
            background: var(--bg-card, #FFFFFF);
            color: var(--text-primary, #2D2926);
            box-shadow: var(--shadow-sm, 0 2px 6px rgba(45,41,38,0.06));
            font-size: 12px;
            white-space: nowrap;
            opacity: 0;
            pointer-events: none;
            transition: opacity 0.15s ease;
        }
        .${INDICATOR_CLASS}:hover::after {
            opacity: 1;
        }
    `;
    document.head.appendChild(style);
}

export function createDegradationIndicator(container, onRetry) {
    _injectStyle();

    let dotEl = null;
    let lastRetryTime = 0;

    function _ensureEl() {
        if (dotEl) return dotEl;
        dotEl = document.createElement('div');
        dotEl.className = INDICATOR_CLASS;
        dotEl.addEventListener('click', () => {
            const now = Date.now();
            if (now - lastRetryTime < RETRY_COOLDOWN_MS) return;
            lastRetryTime = now;
            if (typeof onRetry === 'function') onRetry();
        });
        container.appendChild(dotEl);
        return dotEl;
    }

    function show(reason) {
        const el = _ensureEl();
        el.setAttribute('data-reason', `降级: ${reason}`);
        el.classList.add(INDICATOR_VISIBLE_CLASS);
    }

    function hide() {
        if (!dotEl) return;
        dotEl.classList.remove(INDICATOR_VISIBLE_CLASS);
    }

    function destroy() {
        if (dotEl?.parentNode) {
            dotEl.parentNode.removeChild(dotEl);
        }
        dotEl = null;
    }

    return { show, hide, destroy };
}