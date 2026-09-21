/**
 * @fileoverview BilibiliControlAdapter - 哔哩哔哩控制适配器
 *
 * 从 chrome.scripting.executeScript 注入 + CustomEvent 通信改为直接操作本地 <video> 原生 API。
 * 控制延迟从 ~50ms 降为 ~10ms。captureFrame 经 canvas drawImage 可用（本地 <video> 不受跨域限制）。
 *
 * 对应 design_batch2.md §2.2.2.5 + §2.1.3.5。
 * spec §5.5.1 规则 9：videoElResolver 返回 null 时返回错误状态而非崩溃。
 */

/**
 * @typedef {import('../../contract/contract-types.js').ActionResult} ActionResult
 */

/**
 * 哔哩哔哩控制适配器。
 */
export class BilibiliControlAdapter {
  /**
   * @param {Object} options
   * @param {() => HTMLVideoElement | null} options.videoElResolver - 返回本地 <video> 元素或 null
   */
  constructor({ videoElResolver }) {
    this._videoElResolver = videoElResolver;
  }

  /**
   * 内部：video not ready 错误状态（spec §5.5.1 规则 9）。
   * @returns {{ status: 'error', reason: 'video not ready' }}
   */
  _notReady() {
    return { status: 'error', reason: 'video not ready' };
  }

  async play() {
    const videoEl = this._videoElResolver();
    if (!videoEl) return this._notReady();
    await videoEl.play();
    return { status: 'ok' };
  }

  async pause() {
    const videoEl = this._videoElResolver();
    if (!videoEl) return this._notReady();
    videoEl.pause();
    return { status: 'ok' };
  }

  async seekTo(time) {
    const videoEl = this._videoElResolver();
    if (!videoEl) return this._notReady();
    videoEl.currentTime = time;
    return { status: 'ok' };
  }

  async getCurrentTime() {
    const videoEl = this._videoElResolver();
    if (!videoEl) return this._notReady();
    return { status: 'ok', result: videoEl.currentTime };
  }

  async getDuration() {
    const videoEl = this._videoElResolver();
    if (!videoEl) return this._notReady();
    return { status: 'ok', result: videoEl.duration };
  }

  async setPlaybackRate(rate) {
    const videoEl = this._videoElResolver();
    if (!videoEl) return this._notReady();
    videoEl.playbackRate = rate;
    return { status: 'ok' };
  }

  /**
   * 截取当前帧（替代旧 unsupported，canvas drawImage）。
   * @returns {Promise<ActionResult<string>>} dataURL
   */
  async captureFrame() {
    const videoEl = this._videoElResolver();
    if (!videoEl) return this._notReady();
    if (videoEl.videoWidth === 0) return this._notReady();

    const canvas = document.createElement('canvas');
    canvas.width = videoEl.videoWidth;
    canvas.height = videoEl.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(videoEl, 0, 0);
    const dataUrl = canvas.toDataURL('image/png');
    return { status: 'ok', result: dataUrl };
  }
}
