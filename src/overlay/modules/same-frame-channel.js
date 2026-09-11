// ============================================================
// same-frame-channel.js — 同 frame content script 间通信封装
// ============================================================
// design.md §2.5 同 frame 通信：overlay → content-bridge（同 frame）
// 用 window.postMessage（__OVERLAY_ 前缀），非 chrome.runtime.sendMessage
// （chrome.runtime.sendMessage 不送达同 frame content script）
// ============================================================

const OVERLAY_MESSAGE_PREFIX = '__OVERLAY_';
const REQUEST_PREFIX = OVERLAY_MESSAGE_PREFIX + 'REQUEST__';
const RESPONSE_PREFIX = OVERLAY_MESSAGE_PREFIX + 'RESPONSE__';
const COMMAND_TIMEOUT_MS = 5000;

/**
 * 创建同 frame 通信通道。
 * send 为 RPC 模式（发请求等响应，超时降级）；
 * on 为事件订阅模式（监听 RESPONSE 前缀的广播式推送）。
 * @returns {{ send: Function, on: Function }}
 */
export function createSameFrameChannel() {
    const responseHandlers = new Map();
    const listeners = new Map();

    window.addEventListener('message', (event) => {
        if (event.source !== window) return;
        const data = event.data;
        if (!data || typeof data.type !== 'string') return;

        if (!data.type.startsWith(RESPONSE_PREFIX)) return;

        const messageType = data.type.slice(RESPONSE_PREFIX.length);

        if (data.requestId && responseHandlers.has(data.requestId)) {
            const pending = responseHandlers.get(data.requestId);
            clearTimeout(pending.timer);
            responseHandlers.delete(data.requestId);
            pending.resolve({ ok: data.ok !== false, result: data.result, error: data.error });
            return;
        }

        const handlers = listeners.get(messageType);
        if (handlers) {
            for (const handler of handlers) {
                try { handler(data.result, data); } catch (_) { /* handler 异常不阻断其他 */ }
            }
        }
    });

    /**
     * 发送 RPC 请求并等待响应（超时降级）。
     * @param {string} messageType - 消息类型
     * @param {*} [payload] - 负载
     * @returns {Promise<{ ok: boolean, result?: *, error?: string }>}
     */
    function send(messageType, payload) {
        return new Promise((resolve) => {
            const requestId = (typeof crypto !== 'undefined' && crypto.randomUUID)
                ? crypto.randomUUID()
                : String(Math.random()).slice(2) + Date.now().toString(36);

            responseHandlers.set(requestId, { resolve, timer: null });

            const timer = setTimeout(() => {
                if (responseHandlers.has(requestId)) {
                    responseHandlers.delete(requestId);
                    resolve({ ok: false, error: 'timeout' });
                }
            }, COMMAND_TIMEOUT_MS);

            const pending = responseHandlers.get(requestId);
            if (pending) pending.timer = timer;

            window.postMessage({
                type: REQUEST_PREFIX + messageType,
                payload,
                source: 'overlay',
                requestId,
            }, '*');
        });
    }

    /**
     * 订阅 RESPONSE 前缀的广播式消息。
     * @param {string} messageType - 消息类型
     * @param {Function} handler - 处理函数 (result, raw) => void
     * @returns {Function} 取消订阅
     */
    function on(messageType, handler) {
        if (!listeners.has(messageType)) listeners.set(messageType, new Set());
        listeners.get(messageType).add(handler);
        return () => {
            const set = listeners.get(messageType);
            if (set) set.delete(handler);
        };
    }

    return { send, on };
}

export { OVERLAY_MESSAGE_PREFIX, COMMAND_TIMEOUT_MS };