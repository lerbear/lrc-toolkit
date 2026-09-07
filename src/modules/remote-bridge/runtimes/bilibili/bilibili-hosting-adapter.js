/**
 * @fileoverview BilibiliHostingAdapter - 哔哩哔哩 Embed Player 承载适配器
 *
 * 使用 Embed Player 页（player.bilibili.com/player.html）规避视频页
 * X-Frame-Options 限制（spec §5.3.1 规则 1/8）。
 *
 * 对应 design.md §2.2.2 BilibiliHostingAdapter。
 */

const EMBED_URL = 'https://player.bilibili.com/player.html';

/**
 * 哔哩哔哩承载适配器。
 */
export class BilibiliHostingAdapter {
  constructor() {
    /** @type {HTMLIFrameElement | null} */
    this.iframe = null;
  }

  /**
   * 创建 Embed Player iframe。
   * @param {HTMLElement} parentEl
   * @param {number} aid
   * @param {string} bvid
   * @param {number} cid
   * @returns {HTMLIFrameElement}
   */
  create(parentEl, aid, bvid, cid) {
    if (this.iframe) this.destroy();

    const params = new URLSearchParams({
      aid: String(aid),
      bvid,
      cid: String(cid),
      high_quality: '1',
      autoplay: '0',
      as_wide: '1',
      page: '1',
      danmaku: '0',
    });

    const iframe = document.createElement('iframe');
    iframe.src = `${EMBED_URL}?${params.toString()}`;
    iframe.allow = 'autoplay; encrypted-media; fullscreen';
    iframe.style.border = '0';
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.setAttribute('allowfullscreen', '');
    parentEl.appendChild(iframe);
    this.iframe = iframe;
    return iframe;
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
  }
}