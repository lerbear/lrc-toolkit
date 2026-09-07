/**
 * @fileoverview BilibiliControlAdapter - 哔哩哔哩控制适配器
 *
 * Embed Player 无官方 postMessage 控制协议，经 chrome.scripting.executeScript
 * 注入脚本直接拿 <video> 元素实现控制。
 *
 * 对应 design.md §2.2.2 BilibiliControlAdapter。
 * 风险（design.md §2.5 回溯点 2）：若 Embed Player 注入控制无法覆盖全部动作，
 * 标记降级，在 TM-6 按降级模式交付。
 */

/**
 * @typedef {import('../../contract/contract-types.js').ActionResult} ActionResult
 */

const COMMAND_TIMEOUT = 300;

/**
 * 哔哩哔哩控制适配器。
 */
export class BilibiliControlAdapter {
  /**
   * @param {Object} options
   * @param {() => Promise<number|null>} options.targetResolver - 返回承载 iframe 的 Player.html tabId
   */
  constructor({ targetResolver }) {
    this.targetResolver = targetResolver;
    this._injected = false;
  }

  /**
   * 注入控制脚本到 iframe 内的 Embed Player 页。
   * 需要主动注入因 player.bilibili.com 不在 manifest content_scripts matches 内。
   */
  async _ensureInjected() {
    if (this._injected) return;
    const tabId = await this.targetResolver();
    if (tabId == null) return;

    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: 'MAIN',
      func: () => {
        if (window.__LRC_BILI_CTRL) return;
        window.__LRC_BILI_CTRL = true;
        window.addEventListener('__LRC_BILI_CMD', (e) => {
          const { action, params, id } = e.detail;
          const video = document.querySelector('video');
          if (!video) {
            window.dispatchEvent(new CustomEvent('__LRC_BILI_RESP', { detail: { id, error: 'noVideo' } }));
            return;
          }
          let result;
          switch (action) {
            case 'play': video.play(); break;
            case 'pause': video.pause(); break;
            case 'seekTo': video.currentTime = params.time; break;
            case 'getCurrentTime': result = video.currentTime; break;
            case 'getDuration': result = video.duration; break;
            case 'setPlaybackRate': video.playbackRate = params.rate; break;
            case 'getPlaybackRate': result = video.playbackRate; break;
            case 'setVolume': video.volume = params.volume / 100; break;
          }
          window.dispatchEvent(new CustomEvent('__LRC_BILI_RESP', { detail: { id, result } }));
        });
      },
    });
    this._injected = true;
  }

  /**
   * @param {string} action
   * @param {Object} [params]
   * @returns {Promise<unknown>}
   */
  async _sendCommand(action, params = {}) {
    const tabId = await this.targetResolver();
    if (tabId == null) return null;
    await this._ensureInjected();

    const id = `${action}:${Date.now()}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), COMMAND_TIMEOUT);

      chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        world: 'MAIN',
        func: (action, params, id) => {
          window.dispatchEvent(new CustomEvent('__LRC_BILI_CMD', { detail: { action, params, id } }));
        },
        args: [action, params, id],
      });

      const listener = (event) => {
        if (event.detail?.id === id) {
          clearTimeout(timer);
          window.removeEventListener('__LRC_BILI_RESP', listener);
          resolve(event.detail.result);
        }
      };
      window.addEventListener('__LRC_BILI_RESP', listener);
    });
  }

  async play() { await this._sendCommand('play'); return { status: 'ok' }; }
  async pause() { await this._sendCommand('pause'); return { status: 'ok' }; }
  async seekTo(time) { await this._sendCommand('seekTo', { time }); return { status: 'ok' }; }

  async getCurrentTime() {
    const t = await this._sendCommand('getCurrentTime');
    return t == null ? { status: 'timeout' } : { status: 'ok', result: t };
  }

  async getDuration() {
    const d = await this._sendCommand('getDuration');
    return d == null ? { status: 'timeout' } : { status: 'ok', result: d };
  }

  async setPlaybackRate(rate) { await this._sendCommand('setPlaybackRate', { rate }); return { status: 'ok' }; }

  async getPlaybackRate() {
    const r = await this._sendCommand('getPlaybackRate');
    return r == null ? { status: 'timeout' } : { status: 'ok', result: r };
  }

  async setVolume(volume) { await this._sendCommand('setVolume', { volume }); return { status: 'ok' }; }
}