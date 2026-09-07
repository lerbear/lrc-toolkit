export class YouTubeController {
  /**
   * @param {Object} [options]
   * @param {() => Promise<number|null>} [options.targetResolver] - 自定义目标 tabId 解析器。
   *   缺省时 fallback 到 chrome.tabs.query({active:true,currentWindow:true})，兼容现有 sidepanel 用法。
   *   remote-bridge 承载场景下由 YouTubeControlAdapter 注入，返回 Player.html 标签页内 iframe 所在 tab。
   */
  constructor(options = {}) {
    this.player = null;
    this.pollingInterval = null;
    this.onTimeUpdate = null;
    this.onStateChange = null;
    this.abRepeat = { start: null, end: null, enabled: false };
    this.targetResolver = options.targetResolver || null;
  }

  async init(tabId) {
    this.tabId = tabId;
    await this._injectController();
  }

  async _injectController() {
    await chrome.scripting.executeScript({
      target: { tabId: this.tabId },
      world: 'MAIN',
      func: () => {
        if (window.__LRC_YT_CONTROLLER) return;

        window.__LRC_YT_CONTROLLER = true;
        window.addEventListener('__LRC_YT_COMMAND', (e) => {
          const { action, params } = e.detail;
          const player = document.querySelector('#movie_player') ||
            document.querySelector('ytd-player video');

          if (!player) {
            window.dispatchEvent(new CustomEvent('__LRC_YT_RESPONSE', {
              detail: { error: 'Player not found' }
            }));
            return;
          }

          switch (action) {
            case 'play':
              player.playVideo ? player.playVideo() : player.play();
              break;
            case 'pause':
              player.pauseVideo ? player.pauseVideo() : player.pause();
              break;
            case 'seekTo':
              player.seekTo ? player.seekTo(params.time, true) : (player.currentTime = params.time);
              break;
            case 'getCurrentTime':
              const time = player.getCurrentTime ? player.getCurrentTime() : player.currentTime;
              window.dispatchEvent(new CustomEvent('__LRC_YT_RESPONSE', {
                detail: { action, result: time }
              }));
              break;
            case 'getDuration':
              const dur = player.getDuration ? player.getDuration() : player.duration;
              window.dispatchEvent(new CustomEvent('__LRC_YT_RESPONSE', {
                detail: { action, result: dur }
              }));
              break;
            case 'setPlaybackRate':
              player.setPlaybackRate ? player.setPlaybackRate(params.rate) : (player.playbackRate = params.rate);
              break;
            case 'getPlaybackRate':
              const rate = player.getPlaybackRate ? player.getPlaybackRate() : player.playbackRate;
              window.dispatchEvent(new CustomEvent('__LRC_YT_RESPONSE', {
                detail: { action, result: rate }
              }));
              break;
            case 'setVolume':
              player.setVolume ? player.setVolume(params.volume) : (player.volume = params.volume / 100);
              break;
          }
        });

        let lastTime = 0;
        setInterval(() => {
          const player = document.querySelector('#movie_player') ||
            document.querySelector('ytd-player video');
          if (!player) return;
          const t = player.getCurrentTime ? player.getCurrentTime() : player.currentTime;
          if (Math.abs(t - lastTime) > 0.05) {
            lastTime = t;
            window.dispatchEvent(new CustomEvent('__LRC_YT_TIME_UPDATE', {
              detail: { currentTime: t }
            }));
          }
        }, 50);
      }
    });
  }

  async _sendCommand(action, params = {}) {
    const tabId = await this._resolveTargetTabId();
    if (tabId == null) return null;

    return new Promise((resolve) => {
      const handler = (event) => {
        if (event.detail?.action === action) {
          window.removeEventListener('__LRC_YT_RESPONSE', handler);
          resolve(event.detail.result);
        }
      };
      window.addEventListener('__LRC_YT_RESPONSE', handler);

      chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: (action, params) => {
          window.dispatchEvent(new CustomEvent('__LRC_YT_COMMAND', {
            detail: { action, params }
          }));
        },
        args: [action, params]
      });

      setTimeout(() => {
        window.removeEventListener('__LRC_YT_RESPONSE', handler);
        resolve(null);
      }, 2000);
    });
  }

  /**
   * 解析目标 tabId。优先用 targetResolver（remote-bridge 承载场景），
   * 否则 fallback 到 active tab（兼容现有 sidepanel 用法）。
   * @returns {Promise<number|null>}
   */
  async _resolveTargetTabId() {
    if (this.targetResolver) {
      return await this.targetResolver();
    }
    const tab = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab[0]?.id ?? null;
  }

  async play() { await this._sendCommand('play'); }
  async pause() { await this._sendCommand('pause'); }
  async seekTo(time) { await this._sendCommand('seekTo', { time }); }
  async getCurrentTime() { return await this._sendCommand('getCurrentTime'); }
  async getDuration() { return await this._sendCommand('getDuration'); }
  async setPlaybackRate(rate) { await this._sendCommand('setPlaybackRate', { rate }); }
  async getPlaybackRate() { return await this._sendCommand('getPlaybackRate'); }
  async setVolume(volume) { await this._sendCommand('setVolume', { volume }); }

  setABRepeat(start, end) {
    this.abRepeat = { start, end, enabled: true };
  }

  clearABRepeat() {
    this.abRepeat = { start: null, end: null, enabled: false };
  }

  checkABRepeat(currentTime) {
    if (!this.abRepeat.enabled) return;
    if (this.abRepeat.end && currentTime >= this.abRepeat.end) {
      this.seekTo(this.abRepeat.start);
    }
  }
}
