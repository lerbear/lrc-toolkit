// translate-abort-utils.js - Google batch 翻译 abort 原因判定与结构化日志工具
// 纯函数模块，无副作用，可独立单测

/**
 * 按 externalSignal.aborted 与 internalController.signal.aborted 布尔组合判定 abort 原因
 * 状态机：
 *   ff → null            （非 abort 异常）
 *   tf → 'external-abort' （外部 signal 主动 abort）
 *   ft → 'timeout'        （内部 timeout 触发）
 *   tt → 'concurrent'     （二者并发触发）
 *
 * @param {AbortSignal|undefined} externalSignal - 外部传入的 AbortSignal
 * @param {AbortController} internalController - 内部创建的 AbortController
 * @returns {'external-abort'|'timeout'|'concurrent'|null}
 */
export function classifyAbortReason(externalSignal, internalController) {
    const ext = externalSignal?.aborted === true;
    const int = internalController?.signal?.aborted === true;
    if (ext && int) return 'concurrent';
    if (ext) return 'external-abort';
    if (int) return 'timeout';
    return null;
}

/**
 * 输出结构化 warn 级别日志，替代 catch 块原 console.error 无上下文输出
 * 严禁输出 "signal is aborted without reason" 字样、严禁输出待翻译文本内容
 *
 * @param {'external-abort'|'timeout'|'concurrent'} reason - abort 原因
 * @param {number} textCount - 待翻译文本条数
 * @param {number} [timeoutMs] - 超时阈值，仅 reason !== 'external-abort' 时附字段
 */
export function logTranslateAbort(reason, textCount, timeoutMs) {
    const payload = { reason, textCount, timestamp: new Date().toISOString() };
    if (reason !== 'external-abort' && timeoutMs !== undefined) {
        payload.timeoutMs = timeoutMs;
    }
    console.warn('[LRC Toolkit] Google batch abort', payload);
}