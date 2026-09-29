/**
 * @fileoverview DegradationHandler - 降级处理器
 *
 * 根据错误类型判定降级模式：
 * - X-Frame-Options/CSP 拒绝嵌入 → {mode:'hostFailed'}
 * - Embed Player 可嵌入但控制协议不足 → {mode:'controlOnly'}
 * - 正常 → {mode:'none'}
 *
 * 降级不阻塞本地/OpenList 来源（spec §5.6.1 规则 2）。
 * 控制降级时已获取字幕仍可显示（spec §5.6.1 规则 3）。
 *
 * 对应 design.md §2.2.2 DegradationHandler。
 */

/**
 * 降级处理器。
 */
export class DegradationHandler {
  /**
   * 判定降级模式。
   * @param {Object} error - 错误对象或原因
   * @param {string} [error.reason]
   * @param {string} [error.message]
   * @returns {{ mode: 'none' } | { mode: 'controlOnly'; reason: string } | { mode: 'hostFailed'; reason: string }}
   */
  evaluate(error) {
    const reason = error?.reason || error?.message || String(error || '');

    if (/X-Frame-Options|CSP|frame-ancestors|refused to frame/i.test(reason)) {
      return { mode: 'hostFailed', reason };
    }

    if (/iframeReadyTimeout|iframeLoadTimeout|controlOnly|postMessage.*not.*available/i.test(reason)) {
      return { mode: 'iframeFallback', reason };
    }

    if (/hostFailed|embed.*reject/i.test(reason)) {
      return { mode: 'hostFailed', reason };
    }

    return { mode: 'none' };
  }
}