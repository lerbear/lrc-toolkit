/**
 * @fileoverview YouTubeRuntime - MediaRuntimeContract 的 YouTube 实现
 *
 * 组合 YouTubeHostingAdapter / YouTubeControlAdapter / YouTubeSubtitleFetcher 三子组件。
 * iframe 承载 YouTube embed 页，IFrame Player API postMessage 控制播放，
 * content-bridge 桥接取字幕。
 *
 * 对应 design.md §2.2.2 YouTubeRuntime。
 */

import { CONTRACT_VERSION } from '../contract/media-runtime-contract.js';
import { SubtitleNormalizer } from '../normalize/subtitle-normalizer.js';
import { YouTubeHostingAdapter } from './youtube/youtube-hosting-adapter.js';
import { YouTubeControlAdapter } from './youtube/youtube-control-adapter.js';
import { YouTubeSubtitleFetcher } from './youtube/youtube-subtitle-fetcher.js';

/**
 * @typedef {import('../contract/contract-types.js').ActionResult} ActionResult
 * @typedef {import('../contract/contract-types.js').HostingDescriptor} HostingDescriptor
 * @typedef {import('../contract/contract-types.js').RuntimeEvent} RuntimeEvent
 * @typedef {import('../contract/contract-types.js').NormalizedTranscript} NormalizedTranscript
 * @typedef {import('../contract/contract-types.js').MediaMetadata} MediaMetadata
 * @typedef {import('../contract/contract-types.js').TranscriptCue} TranscriptCue
 */

const READY_TIMEOUT = 15000;

/**
 * YouTube Runtime。
 *
 * attach 流程：创建 iframe → 等 IFrame Player API onReady → 标记就绪 → 输出 ready 事件。
 * 未就绪时控制动作返回 {status:'notReady'}。
 */
export class YouTubeRuntime {
  constructor() {
    this.contractVersion = CONTRACT_VERSION;
    this.platform = 'youtube';
    this._hosting = null;
    this._control = null;
    this._fetcher = null;
    this._videoId = null;
    this._normalizer = new SubtitleNormalizer();
    this._ready = false;
    this._attached = false;
    /** @type {Set<(event: RuntimeEvent) => void>} */
    this._eventListeners = new Set();
    /** @type {TranscriptCue[] | null} */
    this._cachedCues = null;
    /** @type {number | null} */
    this._pollTimer = null;
  }

  /**
   * @param {RuntimeEvent} event
   */
  _emit(event) {
    this._eventListeners.forEach((cb) => cb(event));
  }

  /**
   * 启动时间轮询，输出 timeupdate 事件。
   */
  _startPolling() {
    if (this._pollTimer) return;
    this._pollTimer = setInterval(async () => {
      if (!this._ready) return;
      const res = await this._control.getCurrentTime();
      if (res.status === 'ok') {
        this._emit({ type: 'timeupdate', currentTime: res.result, paused: this._control._cachedPaused });
      }
    }, 200);
  }

  _stopPolling() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  }

  /**
   * @param {HostingDescriptor} descriptor
   * @returns {Promise<ActionResult>}
   */
  async attach(descriptor) {
    if (this._attached) return { status: 'error', reason: 'alreadyAttached' };
    const { videoRef, options } = descriptor;
    if (!videoRef?.videoId) return { status: 'error', reason: 'missingVideoId' };

    const parentEl = options?.parentEl || document.getElementById('remote-host-mount');
    if (!parentEl) return { status: 'error', reason: 'noMountPoint' };

    this._hosting = new YouTubeHostingAdapter();
    this._videoId = videoRef.videoId;
    const iframe = this._hosting.create(parentEl, videoRef.videoId);

    this._control = new YouTubeControlAdapter({ iframe });

    this._control.onError((errorCode) => {
      if (errorCode === 100 || errorCode === 101) {
        this._emit({ type: 'degrade', mode: 'iframeFallback', reason: `onError${errorCode}`, videoId: this._videoId });
      } else if (errorCode === 150) {
        this._emit({ type: 'error', reason: 'regionRestricted', code: 150 });
      } else {
        this._emit({ type: 'error', reason: 'playbackError', code: errorCode });
      }
    });

    this._fetcher = new YouTubeSubtitleFetcher({
      targetResolver: async () => {
        const tab = await chrome.tabs.getCurrent();
        return tab?.id ?? null;
      },
    });

    try {
      await Promise.race([
        this._control.waitForReady(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('readyTimeout')), READY_TIMEOUT)),
      ]);
    } catch {
      this._attached = true;
      this._emit({ type: 'degrade', mode: 'iframeFallback', reason: 'iframeReadyTimeout', videoId: this._videoId });
      return { status: 'degraded', reason: 'iframeReadyTimeout' };
    }

    this._attached = true;
    this._ready = true;
    this._startPolling();
    this._emit({ type: 'ready' });
    return { status: 'ok' };
  }

  /**
   * @returns {Promise<void>}
   */
  async detach() {
    this._stopPolling();
    this._ready = false;
    this._attached = false;
    this._control?.destroy();
    this._hosting?.destroy();
    this._control = null;
    this._hosting = null;
    this._fetcher = null;
    this._cachedCues = null;
    this._emit({ type: 'disconnect', reason: 'detached' });
  }

  /**
   * @returns {Promise<ActionResult<MediaMetadata>>}
   */
  async getMetadata() {
    if (!this._ready) return { status: 'notReady' };
    const durRes = await this._control.getDuration();
    const duration = durRes.status === 'ok' ? durRes.result : 0;
    return {
      status: 'ok',
      result: {
        title: '',
        duration,
        chapters: [],
        subtitleVersions: [],
      },
    };
  }

  /**
   * 取得字幕。TM-4 归一化前返回原始 json3 包装为 NormalizedTranscript 骨架。
   * @param {string} [versionId]
   * @returns {Promise<ActionResult<NormalizedTranscript | { noSubtitle: true }>>}
   */
  async getTranscript(versionId) {
    if (!this._attached) return { status: 'notReady' };

    try {
      const bgResult = await this._fetchTranscriptViaBackground(this._videoId, versionId);
      if (bgResult) {
        const normalized = this._normalizer.normalize(bgResult.data, 'youtube', bgResult.track);
        if (!('parseFailed' in normalized)) {
          console.log('[YouTubeRuntime] Subtitle fetched via background hidden tab');
          return { status: 'ok', result: normalized };
        }
        console.warn('[YouTubeRuntime] normalize failed:', normalized.reason);
      }
      return { status: 'ok', result: { noSubtitle: true } };
    } catch (err) {
      return { status: 'error', reason: `getTranscript failed: ${err.message}` };
    }
  }

  async _fetchTranscriptViaBackground(videoId, versionId) {
    console.log('[YouTubeRuntime] Fetching subtitle via background hidden tab');
    try {
      const tab = await chrome.tabs.getCurrent();
      if (!tab) {
        console.warn('[YouTubeRuntime] No current tab');
        return null;
      }
      const result = await new Promise((resolve) => {
        const port = chrome.runtime.connect({ name: 'fetch-via-iframe' });
        const timeout = setTimeout(() => {
          console.warn('[YouTubeRuntime] Port fetch timeout');
          port.disconnect();
          resolve(null);
        }, 45000);
        port.onMessage.addListener((msg) => {
          clearTimeout(timeout);
          port.disconnect();
          resolve(msg);
        });
        port.onDisconnect.addListener(() => {
          clearTimeout(timeout);
          resolve(null);
        });
        port.postMessage({ tabId: tab.id, videoId });
      });
      console.log('[YouTubeRuntime] Background result:', result ? `ok=${result.ok} err=${result.error || 'none'} textLen=${result.text?.length || 0}` : 'null');
      if (!result || result.error || !result.ok || !result.text) {
        return null;
      }
      let data;
      try {
        data = JSON.parse(result.text);
      } catch (e) {
        console.warn('[YouTubeRuntime] JSON parse failed:', e.message);
        return null;
      }
      console.log('[YouTubeRuntime] json3 OK, events:', data?.events?.length || 0);
      return {
        data,
        track: result.track || { languageCode: 'en', kind: '', name: '' }
      };
    } catch (e) {
      console.warn('[YouTubeRuntime] Background fetch error:', e.message);
      return null;
    }
  }


  /**
   * @returns {Promise<ActionResult<TranscriptCue | null>>}
   */
  async getCurrentSubtitle() {
    if (!this._ready) return { status: 'notReady' };
    if (!this._cachedCues) return { status: 'ok', result: null };
    const timeRes = await this._control.getCurrentTime();
    if (timeRes.status !== 'ok') return timeRes;
    const t = timeRes.result;
    const cue = this._cachedCues.find((c) => t >= c.start && t < c.end) || null;
    return { status: 'ok', result: cue };
  }

  /**
   * @returns {Promise<ActionResult<number>>}
   */
  async getCurrentTime() {
    if (!this._ready) return { status: 'notReady' };
    return this._control.getCurrentTime();
  }

  /**
   * @returns {Promise<ActionResult<number>>}
   */
  async getDuration() {
    if (!this._ready) return { status: 'notReady' };
    return this._control.getDuration();
  }

  /**
   * @returns {Promise<ActionResult>}
   */
  async play() {
    if (!this._ready) return { status: 'notReady' };
    return this._control.play();
  }

  /**
   * @returns {Promise<ActionResult>}
   */
  async pause() {
    if (!this._ready) return { status: 'notReady' };
    return this._control.pause();
  }

  /**
   * @param {number} timeSeconds
   * @returns {Promise<ActionResult>}
   */
  async seek(timeSeconds) {
    if (!this._ready) return { status: 'notReady' };
    const durRes = await this._control.getDuration();
    const dur = durRes.status === 'ok' && durRes.result > 0 ? durRes.result : Infinity;
    const clamped = Math.max(0, Math.min(timeSeconds, dur));
    return this._control.seekTo(clamped);
  }

  /**
   * @param {number} rate
   * @returns {Promise<ActionResult>}
   */
  async setPlaybackRate(rate) {
    if (!this._ready) return { status: 'notReady' };
    return this._control.setPlaybackRate(rate);
  }

  /**
   * @returns {Promise<ActionResult<{ unsupported: true }>>}
   */
  async captureFrame() {
    return { status: 'unsupported', reason: 'crossOriginIframe' };
  }

  /**
   * @param {(event: RuntimeEvent) => void} listener
   * @returns {() => void}
   */
  onEvent(listener) {
    this._eventListeners.add(listener);
    return () => this._eventListeners.delete(listener);
  }
}