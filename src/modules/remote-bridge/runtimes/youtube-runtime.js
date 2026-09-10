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

const READY_TIMEOUT = 5000;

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
        this._emit({ type: 'timeupdate', currentTime: res.result });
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
      this._emit({ type: 'degrade', mode: 'controlOnly', reason: 'iframeReadyTimeout' });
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

    let tabId = null;
    try {
      const tab = await chrome.tabs.create({
        url: `https://www.youtube.com/watch?v=${this._videoId}`,
        active: false,
      });
      tabId = tab.id;

      await this._waitForTabComplete(tabId, 15000);

      const results = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: () => {
          let tracks = [];
          if (typeof ytInitialPlayerResponse !== 'undefined') {
            tracks = ytInitialPlayerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
          }
          if (tracks.length === 0) {
            for (const script of document.querySelectorAll('script')) {
              const text = script.textContent;
              if (!text || !text.includes('captionTracks')) continue;
              const match = text.match(/"captionTracks"\s*:\s*(\[[\s\S]*?\])/);
              if (match) {
                try { tracks = JSON.parse(match[1]); break; } catch {}
              }
            }
          }
          return tracks.map(t => ({
            languageCode: t.languageCode,
            kind: t.kind || '',
            name: t.name?.simpleText || '',
            baseUrl: t.baseUrl && !t.baseUrl.includes('://')
              ? `${location.origin}${t.baseUrl}`
              : t.baseUrl,
          }));
        },
      });

      const tracks = results?.[0]?.result || [];
      console.log('[YouTubeRuntime] Caption tracks found:', tracks.length);
      if (tracks.length === 0) return { status: 'ok', result: { noSubtitle: true } };

      const targetTrack = versionId
        ? tracks.find((t) => `${t.languageCode}-${t.kind || 'manual'}` === versionId) || tracks[0]
        : tracks[0];

      const json3Url = targetTrack.baseUrl.includes('fmt=') ? targetTrack.baseUrl : targetTrack.baseUrl + '&fmt=json3';
      console.log('[YouTubeRuntime] Fetching json3 from:', json3Url.substring(0, 100));

      const resp = await fetch(json3Url, { credentials: 'include' });
      if (!resp.ok) {
        return { status: 'error', reason: `fetch json3 failed: ${resp.status}` };
      }
      const data = await resp.json();

      const normalized = this._normalizer.normalize(data, 'youtube', targetTrack);
      if ('parseFailed' in normalized) {
        return { status: 'error', reason: normalized.reason };
      }
      return { status: 'ok', result: normalized };
    } catch (err) {
      return { status: 'error', reason: `getTranscript failed: ${err.message}` };
    } finally {
      if (tabId != null) {
        try { await chrome.tabs.remove(tabId); } catch {}
      }
    }
  }

  _waitForTabComplete(tabId, timeout) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => { cleanup(); resolve(); }, timeout);
      const listener = (id, info) => {
        if (id === tabId && info.status === 'complete') {
          cleanup();
          setTimeout(resolve, 2000);
        }
      };
      const cleanup = () => {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
      };
      chrome.tabs.onUpdated.addListener(listener);
    });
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
    const dur = durRes.status === 'ok' ? durRes.result : Infinity;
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