/**
 * @fileoverview BilibiliRuntime - MediaRuntimeContract 的哔哩哔哩实现
 *
 * 组合 BilibiliVideoRefResolver / BilibiliHostingAdapter /
 * BilibiliControlAdapter / BilibiliSubtitleFetcher 四子组件。
 * Embed Player 承载规避 X-Frame-Options。
 *
 * 对应 design.md §2.2.2 BilibiliRuntime。
 */

import { CONTRACT_VERSION } from '../contract/media-runtime-contract.js';
import { SubtitleNormalizer } from '../normalize/subtitle-normalizer.js';
import { BilibiliVideoRefResolver } from './bilibili/bilibili-video-ref-resolver.js';
import { BilibiliHostingAdapter } from './bilibili/bilibili-hosting-adapter.js';
import { BilibiliControlAdapter } from './bilibili/bilibili-control-adapter.js';
import { BilibiliSubtitleFetcher } from './bilibili/bilibili-subtitle-fetcher.js';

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
 * 哔哩哔哩 Runtime。
 *
 * attach 流程：解析 BV→aid/cid → 创建 Embed Player iframe → 等就绪 → 输出 ready 事件。
 */
export class BilibiliRuntime {
  constructor() {
    this.contractVersion = CONTRACT_VERSION;
    this.platform = 'bilibili';
    this._resolver = new BilibiliVideoRefResolver();
    this._hosting = null;
    this._control = null;
    this._fetcher = new BilibiliSubtitleFetcher();
    this._normalizer = new SubtitleNormalizer();
    this._ready = false;
    this._attached = false;
    /** @type {Set<(event: RuntimeEvent) => void>} */
    this._eventListeners = new Set();
    this._pollTimer = null;
    /** @type {{ aid: number; bvid: string; cid: number; title: string } | null} */
    this._resolved = null;
  }

  _emit(event) {
    this._eventListeners.forEach((cb) => cb(event));
  }

  _startPolling() {
    if (this._pollTimer) return;
    this._pollTimer = setInterval(async () => {
      if (!this._ready) return;
      const res = await this._control.getCurrentTime();
      if (res.status === 'ok') this._emit({ type: 'timeupdate', currentTime: res.result });
    }, 200);
  }

  _stopPolling() {
    if (this._pollTimer) { clearInterval(this._pollTimer); this._pollTimer = null; }
  }

  /**
   * @param {HostingDescriptor} descriptor
   * @returns {Promise<ActionResult>}
   */
  async attach(descriptor) {
    if (this._attached) return { status: 'error', reason: 'alreadyAttached' };
    const { videoRef, options } = descriptor;

    const resolveRes = await this._resolver.resolve(videoRef);
    if (resolveRes.status !== 'ok') return resolveRes;
    this._resolved = resolveRes.result;

    const parentEl = options?.parentEl || document.getElementById('remote-host-mount');
    if (!parentEl) return { status: 'error', reason: 'noMountPoint' };

    this._hosting = new BilibiliHostingAdapter();
    const { aid, bvid, cid } = this._resolved;
    this._hosting.create(parentEl, aid, bvid, cid);

    this._control = new BilibiliControlAdapter({
      targetResolver: async () => {
        const tab = await chrome.tabs.getCurrent();
        return tab?.id ?? null;
      },
    });

    try {
      await Promise.race([
        this._waitForIframeLoad(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('readyTimeout')), READY_TIMEOUT)),
      ]);
    } catch {
      this._attached = true;
      this._emit({ type: 'degrade', mode: 'hostFailed', reason: 'iframeLoadTimeout' });
      return { status: 'degraded', reason: 'iframeLoadTimeout' };
    }

    this._attached = true;
    this._ready = true;
    this._startPolling();
    this._emit({ type: 'ready' });
    return { status: 'ok' };
  }

  _waitForIframeLoad() {
    return new Promise((resolve) => {
      const iframe = this._hosting.getIframe();
      if (!iframe) return resolve();
      if (iframe.contentWindow?.location?.href) return resolve();
      iframe.addEventListener('load', () => resolve(), { once: true });
    });
  }

  async detach() {
    this._stopPolling();
    this._ready = false;
    this._attached = false;
    this._hosting?.destroy();
    this._hosting = null;
    this._control = null;
    this._resolved = null;
    this._emit({ type: 'disconnect', reason: 'detached' });
  }

  async getMetadata() {
    if (!this._ready) return { status: 'notReady' };
    const durRes = await this._control.getDuration();
    return {
      status: 'ok',
      result: {
        title: this._resolved?.title || '',
        duration: durRes.status === 'ok' ? durRes.result : 0,
        chapters: [],
        subtitleVersions: [],
      },
    };
  }

  async getTranscript(versionId) {
    if (!this._ready) return { status: 'notReady' };
    const tab = await chrome.tabs.getCurrent();
    const tabId = tab?.id ?? null;
    const fetchRes = await this._fetcher.fetchSubtitle(this._resolved, tabId);
    if (fetchRes.status !== 'ok') return fetchRes;

    const track = fetchRes.result.tracks?.[0] || {};
    const normalized = this._normalizer.normalize(fetchRes.result.subtitleJson, 'bilibili', track);
    if ('parseFailed' in normalized) {
      return { status: 'error', reason: normalized.reason };
    }
    return { status: 'ok', result: normalized };
  }

  async getCurrentSubtitle() {
    if (!this._ready) return { status: 'notReady' };
    return { status: 'ok', result: null };
  }

  async getCurrentTime() {
    if (!this._ready) return { status: 'notReady' };
    return this._control.getCurrentTime();
  }

  async getDuration() {
    if (!this._ready) return { status: 'notReady' };
    return this._control.getDuration();
  }

  async play() {
    if (!this._ready) return { status: 'notReady' };
    return this._control.play();
  }

  async pause() {
    if (!this._ready) return { status: 'notReady' };
    return this._control.pause();
  }

  async seek(timeSeconds) {
    if (!this._ready) return { status: 'notReady' };
    const durRes = await this._control.getDuration();
    const dur = durRes.status === 'ok' ? durRes.result : Infinity;
    const clamped = Math.max(0, Math.min(timeSeconds, dur));
    return this._control.seekTo(clamped);
  }

  async setPlaybackRate(rate) {
    if (!this._ready) return { status: 'notReady' };
    return this._control.setPlaybackRate(rate);
  }

  async captureFrame() {
    return { status: 'unsupported', reason: 'crossOriginIframe' };
  }

  onEvent(listener) {
    this._eventListeners.add(listener);
    return () => this._eventListeners.delete(listener);
  }
}