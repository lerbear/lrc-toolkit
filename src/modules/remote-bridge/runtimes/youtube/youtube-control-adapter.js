/**
 * @fileoverview YouTubeControlAdapter - YouTube 控制适配器
 *
 * 采用 YouTube IFrame Player API 的 postMessage 协议直接与 iframe 通信，
 * 不需注入脚本到 iframe 内，规避 MV3 iframe content_scripts 注入不确定性
 * （design.md §2.5 风险与回溯点 3）。
 *
 * 现有 YouTubeController（youtube-controller.js）保留给 sidepanel 原生标签页
 * 控制场景，其 targetResolver 改造（2.1）不浪费——让 sidepanel 控制也更灵活。
 *
 * 对应 design.md §2.2.2 YouTubeControlAdapter。
 */

/**
 * @typedef {import('../../contract/contract-types.js').ActionResult} ActionResult
 */

const YT_ORIGIN = 'https://www.youtube.com';
const COMMAND_TIMEOUT = 2000;

/**
 * YouTube 控制适配器（iframe 承载场景，postMessage 协议 + 注入轮询）。
 */
export class YouTubeControlAdapter {
  /**
   * @param {Object} options
   * @param {HTMLIFrameElement} options.iframe - 承载 YouTube embed 页的 iframe
   */
  constructor({ iframe }) {
    this.iframe = iframe;
    /** @type {Map<string, (info: unknown) => void>} */
    this._listeners = new Map();
    this._ready = false;
    this._iframeLoaded = false;
    /** @type {Array<() => void>} */
    this._pendingReady = [];
    this._cachedTime = 0;
    this._cachedDuration = 0;
    this._cachedPaused = true;
    this._onMessage = this._onMessage.bind(this);
    window.addEventListener('message', this._onMessage);
    this._onIframeLoad = () => {
      this._iframeLoaded = true;
    };
    iframe.addEventListener('load', this._onIframeLoad);
    this._startListening();
  }

  /**
   * YouTube IFrame Player API 的 postMessage 协议要求父页面周期性发送
   * {"event":"listening"} 命令，iframe 才会开始推送 onReady/onStateChange 等事件。
   * @type {number | null}
   */
  _startListening() {
    const send = () => {
      try {
        this.iframe?.contentWindow?.postMessage(
          JSON.stringify({ event: 'listening' }), YT_ORIGIN
        );
      } catch {}
    };
    if (this._iframeLoaded) {
      send();
    }
    this._listeningInterval = setInterval(() => {
      if (this._iframeLoaded) send();
    }, 250);
  }

  /**
   * 处理来自 iframe 的 postMessage。
   * @param {MessageEvent} event
   */
  _onMessage(event) {
    const data = event.data;

    if (typeof data === 'object' && data !== null) {
      if (data.type === 'YT_TIME_UPDATE') {
        this._cachedTime = data.currentTime || 0;
        this._cachedDuration = data.duration || 0;
        this._cachedPaused = !!data.paused;

        return;
      }
    }

    if (event.source !== this.iframe?.contentWindow) return;

    if (typeof data !== 'string') return;
    let parsed;
    try { parsed = JSON.parse(data); } catch { return; }
    if (!parsed.event) return;

    if (parsed.event === 'onReady' || parsed.event === 'alreadyInitialized') {
      this._ready = true;
      this._pendingReady.forEach((resolve) => resolve());
      this._pendingReady = [];
      return;
    }

    if (parsed.event === 'onStateChange' || parsed.event === 'onTimeUpdate') {
      const cbs = this._listeners.get(parsed.event);
      if (cbs) cbs.forEach((cb) => cb(parsed.info));
      return;
    }

    if (parsed.event === 'onError') {
      const errorCode = typeof parsed.data === 'number' ? parsed.data : parsed.info;
      const cbs = this._listeners.get('onError');
      if (cbs) cbs.forEach((cb) => cb(errorCode));
      return;
    }

    if (parsed.event === 'response' && parsed.id) {
      const cb = this._listeners.get(`response:${parsed.id}`);
      if (cb) cb(parsed.value);
    }
  }

  /**
   * 等待 IFrame Player API 就绪。
   * @returns {Promise<void>}
   */
  waitForReady() {
    if (this._ready) return Promise.resolve();
    return new Promise((resolve) => this._pendingReady.push(resolve));
  }

  /**
   * 发送命令到 iframe。
   * @param {string} func - 如 'playVideo'/'pauseVideo'/'seekTo'/'getCurrentTime'
   * @param {unknown[]} args
   * @returns {Promise<unknown>} - info 值（查询命令）或 undefined（动作命令）
   */
  _sendCommand(func, args = []) {
    return new Promise((resolve) => {
      const id = `${func}:${Date.now()}:${Math.random()}`;
      const timer = setTimeout(() => {
        this._listeners.delete(`response:${id}`);
        resolve(null);
      }, COMMAND_TIMEOUT);

      this._listeners.set(`response:${id}`, (info) => {
        clearTimeout(timer);
        this._listeners.delete(`response:${id}`);
        resolve(info);
      });

      this.iframe.contentWindow.postMessage(JSON.stringify({
        event: 'command',
        func,
        args,
        id,
      }), YT_ORIGIN);
    });
  }

  /**
   * @returns {Promise<ActionResult>}
   */
  async play() {
    this.iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), YT_ORIGIN);
    return { status: 'ok' };
  }

  /**
   * @returns {Promise<ActionResult>}
   */
  async pause() {
    this.iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), YT_ORIGIN);
    return { status: 'ok' };
  }

  /**
   * @param {number} time
   * @returns {Promise<ActionResult>}
   */
  async seekTo(time) {
    this.iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [time, true] }), YT_ORIGIN);
    return { status: 'ok' };
  }

  /**
   * @returns {Promise<ActionResult<number>>}
   */
  async getCurrentTime() {
    return { status: 'ok', result: this._cachedTime };
  }

  /**
   * @returns {Promise<ActionResult<number>>}
   */
  async getDuration() {
    return { status: 'ok', result: this._cachedDuration };
  }

  /**
   * @param {number} rate
   * @returns {Promise<ActionResult>}
   */
  async setPlaybackRate(rate) {
    this.iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setPlaybackRate', args: [rate] }), YT_ORIGIN);
    return { status: 'ok' };
  }

  /**
   * @returns {Promise<ActionResult<number>>}
   */
  async getPlaybackRate() {
    const rate = await this._sendCommand('getPlaybackRate');
    if (rate == null) return { status: 'timeout' };
    return { status: 'ok', result: rate };
  }

  /**
   * @param {number} volume - 0-100
   * @returns {Promise<ActionResult>}
   */
  async setVolume(volume) {
    this.iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [volume] }), YT_ORIGIN);
    return { status: 'ok' };
  }

  /**
   * 订阅 onError 事件。
   * @param {(errorCode: number) => void} callback
   * @returns {() => void}
   */
  onError(callback) {
    if (!this._listeners.has('onError')) {
      this._listeners.set('onError', new Set());
    }
    this._listeners.get('onError').add(callback);
    return () => this._listeners.get('onError')?.delete(callback);
  }

  /**
   * 销毁适配器，移除事件监听。
   */
  destroy() {
    window.removeEventListener('message', this._onMessage);
    if (this._listeningInterval) {
      clearInterval(this._listeningInterval);
      this._listeningInterval = null;
    }
    if (this._onIframeLoad) {
      this.iframe?.removeEventListener('load', this._onIframeLoad);
    }
    this._listeners.clear();
    this._pendingReady = [];
  }
}
