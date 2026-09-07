/**
 * @fileoverview HostingContainer - 承载容器管理器
 *
 * 在 Player.html 内创建隐藏 iframe 承载来源页面。
 * applyMask 注入 CSS 屏蔽来源页面原生 UI。
 * setVisible(false) 在屏蔽完成前保持不可见避免闪现（spec §5.5.3 异常 2）。
 *
 * 对应 design.md §2.2.2 HostingContainer。
 */

/**
 * @typedef {import('../contract/contract-types.js').HostingOptions} HostingOptions
 */

const DEFAULT_SANDBOX = 'allow-scripts allow-same-origin allow-presentation';

/**
 * 承载容器管理器。
 */
export class HostingContainer {
  constructor() {
    /** @type {HTMLIFrameElement | null} */
    this.iframe = null;
    /** @type {HTMLElement | null} */
    this.parentEl = null;
  }

  /**
   * 创建隐藏 iframe。
   * @param {HTMLElement} parentEl
   * @param {string} src
   * @param {HostingOptions} [options]
   * @returns {HTMLIFrameElement}
   */
  create(parentEl, src, options = {}) {
    if (this.iframe) this.destroy();

    this.parentEl = parentEl;
    const iframe = document.createElement('iframe');
    iframe.src = src;
    iframe.sandbox = options.sandbox || DEFAULT_SANDBOX;
    iframe.style.border = '0';
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.position = 'absolute';
    iframe.style.top = '0';
    iframe.style.left = '0';
    iframe.style.opacity = options.hidden === false ? '1' : '0';
    iframe.style.pointerEvents = options.hidden === false ? 'auto' : 'none';
    iframe.style.zIndex = '-1';
    parentEl.appendChild(iframe);
    this.iframe = iframe;

    if (options.maskCss) this.applyMask(options.maskCss);
    return iframe;
  }

  /**
   * 注入 CSS 屏蔽来源页面原生 UI。
   * @param {string} css
   */
  applyMask(css) {
    if (!this.iframe) return;
    try {
      const doc = this.iframe.contentDocument;
      if (doc) {
        const style = doc.createElement('style');
        style.textContent = css;
        doc.head?.appendChild(style);
      }
    } catch {
      // 跨域 iframe 无法直接访问 contentDocument，需经 content script 注入
    }
  }

  /**
   * 设置 iframe 可见性。
   * @param {boolean} visible
   */
  setVisible(visible) {
    if (!this.iframe) return;
    this.iframe.style.opacity = visible ? '1' : '0';
    this.iframe.style.pointerEvents = visible ? 'auto' : 'none';
  }

  /**
   * @returns {HTMLIFrameElement | null}
   */
  getIframe() {
    return this.iframe;
  }

  destroy() {
    if (this.iframe) {
      this.iframe.remove();
      this.iframe = null;
    }
    this.parentEl = null;
  }
}