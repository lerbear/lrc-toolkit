/**
 * @fileoverview YouTubeHostingAdapter - YouTube iframe 承载适配器
 *
 * 在 Player.html 内创建 iframe 加载 YouTube embed 页：
 *   https://www.youtube.com/embed/{videoId}?enablejsapi=1&playsinline=1
 * enablejsapi 启用 IFrame Player API，playsinline 防止 iOS 全屏。
 *
 * 对应 design.md §2.2.2 YouTubeRuntime 承载部分。
 */

/**
 * YouTube 承载适配器。负责 iframe 的创建与销毁。
 */
export class YouTubeHostingAdapter {
  /**
   * @param {Object} [options]
   * @param {string} [options.origin] - iframe origin 限制，默认 'https://www.youtube.com'
   */
  constructor(options = {}) {
    this.origin = options.origin || 'https://www.youtube.com';
    /** @type {HTMLIFrameElement | null} */
    this.iframe = null;
  }

  /**
   * 创建 YouTube embed iframe。
   * @param {HTMLElement} parentEl - 承载容器挂载点
   * @param {string} videoId - YouTube 视频 ID
   * @returns {HTMLIFrameElement}
   */
  create(parentEl, videoId) {
    if (this.iframe) this.destroy();

    const iframe = document.createElement('iframe');
    iframe.src = `${this.origin}/embed/${videoId}?enablejsapi=1&playsinline=1&rel=0&__ytpp=1`;
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen';
    iframe.style.border = '0';
    iframe.style.width = '100%';
    iframe.style.height = '100%';

    parentEl.appendChild(iframe);
    parentEl.classList.add('active');
    this.iframe = iframe;
    return iframe;
  }

  /**
   * 取得当前 iframe。
   * @returns {HTMLIFrameElement | null}
   */
  getIframe() {
    return this.iframe;
  }

  /**
   * 销毁 iframe。
   */
  destroy() {
    if (this.iframe) {
      this.iframe.remove();
      this.iframe = null;
    }
  }
}