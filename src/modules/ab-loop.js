// ============================================================
// ab-loop.js — AB 复读状态机纯逻辑（shared 层）
// ============================================================
// 从 player/modules/subtitle-navigate.js + card-management.js 提取。
// 纯逻辑：无 DOM 操作、无 player/sidepanel/overlay import。
// 区间校验：A < B 钳制（自动交换）、[0, duration] 钳制。
// ============================================================

/**
 * 创建 AB 复读状态机实例。
 * @param {{ duration?: number }} [options] - 可选初始配置
 * @returns {{ setA, setB, enable, disable, checkAndLoop, reset, getState, setDuration }}
 */
export function createABLoopState(options = {}) {
    let enabled = false;
    let a = 0;
    let b = 0;
    let duration = options.duration || 0;

    function clampToDuration(value) {
        if (duration > 0) {
            return Math.max(0, Math.min(value, duration));
        }
        return Math.max(0, value);
    }

    function ensureOrder() {
        if (b > 0 && a > b) {
            const tmp = a;
            a = b;
            b = tmp;
        }
    }

    return {
        setA(value) {
            a = clampToDuration(value);
            ensureOrder();
        },

        setB(value) {
            b = clampToDuration(value);
            ensureOrder();
        },

        setDuration(d) {
            duration = Math.max(0, d);
            a = clampToDuration(a);
            b = clampToDuration(b);
        },

        enable(aValue, bValue) {
            enabled = true;
            if (aValue !== undefined) a = clampToDuration(aValue);
            if (bValue !== undefined) b = clampToDuration(bValue);
            ensureOrder();
        },

        disable() {
            enabled = false;
        },

        /**
         * 检查是否需要回跳，返回 true 表示应跳回 A 点。
         * @param {number} currentTimeMs - 当前播放时间（ms）
         * @returns {boolean}
         */
        checkAndLoop(currentTimeMs) {
            if (!enabled) return false;
            if (b > 0 && currentTimeMs >= b) return true;
            return false;
        },

        reset() {
            enabled = false;
            a = 0;
            b = 0;
        },

        getState() {
            return { enabled, a, b, duration };
        },
    };
}