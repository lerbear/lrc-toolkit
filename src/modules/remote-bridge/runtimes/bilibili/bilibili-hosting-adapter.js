/**
 * @fileoverview BilibiliHostingAdapter - 哔哩哔哩本地 <video> 承载适配器
 *
 * 从 embed player iframe 承载改为本地 <video> + MSE 喂入，获得完全播放控制权。
 * DASH 失败自动降级 MP4 直连。
 *
 * 对应 design_batch2.md §2.2.2.4 + §2.1.3.4。
 * 防盗链经 DNR 规则 9402 改写（批次 1 已交付）。
 */

/**
 * 哔哩哔哩承载适配器。
 */
export class BilibiliHostingAdapter {
  /**
   * @param {Object} options
   * @param {import('./bilibili-playurl-fetcher.js').BilibiliPlayurlFetcher} options.playurlFetcher
   * @param {import('./bilibili-stream-loader.js').BilibiliStreamLoader} options.streamLoader
   */
  constructor({ playurlFetcher, streamLoader }) {
    this._playurlFetcher = playurlFetcher;
    this._streamLoader = streamLoader;
    /** @type {HTMLVideoElement | null} */
    this._videoEl = null;
  }

  /**
   * 创建本地 <video> 并加载流（替代旧 iframe 承载，异步）。
   * @param {HTMLElement} parentEl
   * @param {number} aid
   * @param {string} bvid
   * @param {number} cid
   * @returns {Promise<{ status: 'ok' | 'error' | 'degraded', reason?: string, code?: number | string }>}
   */
  async create(parentEl, aid, bvid, cid) {
    if (this._videoEl) this.destroy();

    const videoEl = document.createElement('video');
    videoEl.style.width = '100%';
    videoEl.style.height = '100%';
    videoEl.style.objectFit = 'contain';
    videoEl.setAttribute('playsinline', '');
    videoEl.setAttribute('autoplay', '');
    parentEl.appendChild(videoEl);
    parentEl.classList.add('has-video');
    this._videoEl = videoEl;

    const dashRes = await this._playurlFetcher.fetch(bvid, cid, 16);
    if (dashRes.status !== 'ok') {
      if (dashRes.code === -403 || dashRes.code === -404 || dashRes.code === -509) {
        return { status: 'error', code: dashRes.code, reason: dashRes.reason };
      }
      return this._fallbackToMp4(bvid, cid, dashRes.reason);
    }

    const loadRes = await this._streamLoader.load(videoEl, dashRes.result);
    if (loadRes.status === 'ok') return { status: 'ok' };

    return this._fallbackToMp4(bvid, cid, loadRes.reason);
  }

  /**
   * @param {string} bvid
   * @param {number} cid
   * @param {string} [dashFailReason]
   * @returns {Promise<{ status: 'ok' | 'error', reason?: string, code?: number | string }>}
   */
  async _fallbackToMp4(bvid, cid, dashFailReason) {
    const mp4Res = await this._playurlFetcher.fetch(bvid, cid, 1);
    if (mp4Res.status !== 'ok') {
      return { status: 'error', code: 'dashAndMp4Failed', reason: mp4Res.reason || dashFailReason };
    }

    const videoEl = this._videoEl;
    if (!videoEl) return { status: 'error', reason: 'destroyed' };

    const loadRes = await this._streamLoader.load(videoEl, mp4Res.result);
    if (loadRes.status === 'ok') return { status: 'ok' };
    return { status: 'error', code: 'dashAndMp4Failed', reason: loadRes.reason };
  }

  /**
   * 取得 <video> 元素（供 ControlAdapter 操作，替代旧 getIframe）。
   * @returns {HTMLVideoElement | null}
   */
  getVideoEl() {
    return this._videoEl;
  }

  /**
   * 销毁（调用 streamLoader.destroy 并移除 <video>）。
   */
  destroy() {
    this._streamLoader?.destroy();
    if (this._videoEl) {
      this._videoEl.remove();
      this._videoEl = null;
    }
  }
}
