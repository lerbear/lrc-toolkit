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
   * 向后兼容包装器：listTracks → 自动选第一个非中文 → fetchTrack
   * @returns {Promise<ActionResult<NormalizedTranscript | { noSubtitle: true }>>}
   */
  async getTranscript() {
    const tracksRes = await this.listTracks();
    if (tracksRes.status !== 'ok' || tracksRes.result?.noSubtitle) return tracksRes;
    const tracks = tracksRes.result.tracks;
    if (!tracks || tracks.length === 0) return { status: 'ok', result: { noSubtitle: true } };
    const _isChineseLang = (code, name) => {
      const lower = (code || '').toLowerCase();
      if (lower.startsWith('zh') || lower.startsWith('yue') || lower.startsWith('ai-zh')) return true;
      if (name && /中文|簡體|繁體|简体|繁体/.test(name)) return true;
      return false;
    };
    let trackIndex = 0;
    for (let i = 0; i < tracks.length; i++) {
      if (!_isChineseLang(tracks[i].languageCode, tracks[i].name)) { trackIndex = i; break; }
    }
    return this.fetchTrack({ trackIndex });
  }

  /**
   * 取得字幕。TM-4 归一化前返回原始 json3 包装为 NormalizedTranscript 骨架。
   * @returns {Promise<ActionResult<{ tracks: TrackMeta[] } | { noSubtitle: true }>>}
   */
  async listTracks() {
    if (!this._attached) return { status: 'notReady' };
    try {
      const bgResult = await this._listTracksViaBackground(this._videoId);
      if (!bgResult || bgResult.error) {
        return { status: 'ok', result: { noSubtitle: true } };
      }
      if (!bgResult.tracks || bgResult.tracks.length === 0) {
        return { status: 'ok', result: { noSubtitle: true } };
      }
      console.log('[YouTubeRuntime] listTracks OK, tracks:', bgResult.tracks.length);
      return { status: 'ok', result: { tracks: bgResult.tracks } };
    } catch (err) {
      return { status: 'error', reason: `listTracks failed: ${err.message}` };
    }
  }

  /**
   * @param {Object} selection - { trackIndex, useMachineTranslation?, translationTrackIndex? }
   * @returns {Promise<ActionResult<NormalizedTranscript | { noSubtitle: true }>>}
   */
  async fetchTrack(selection) {
    if (!this._attached) return { status: 'notReady' };
    try {
      const bgResult = await this._fetchTrackViaBackground(this._videoId, selection);
      if (!bgResult) {
        return { status: 'ok', result: { noSubtitle: true } };
      }
      const normalized = this._normalizer.normalize(bgResult.data, 'youtube', bgResult.track);
      if ('parseFailed' in normalized) {
        console.warn('[YouTubeRuntime] normalize failed:', normalized.reason);
        return { status: 'ok', result: { noSubtitle: true } };
      }

      if (bgResult.translationData) {
        const transNormalized = this._normalizer.normalize(bgResult.translationData, 'youtube', bgResult.translationTrack || {});
        if (!('parseFailed' in transNormalized)) {
          const mainCues = normalized.versions?.[0]?.cues;
          const transCues = transNormalized.versions?.[0]?.cues;
          if (mainCues && transCues) {
            for (let i = 0; i < mainCues.length; i++) {
              if (transCues[i]) mainCues[i].translation = transCues[i].text;
            }
          }
        }
      }

      console.log('[YouTubeRuntime] fetchTrack OK, cues:', normalized.versions?.[0]?.cues?.length || 0);
      normalized.rawJson3 = bgResult.data;
      const result = { status: 'ok', result: normalized };
      if (bgResult.useMachineTranslation) result.useMachineTranslation = true;
      return result;
    } catch (err) {
      return { status: 'error', reason: `fetchTrack failed: ${err.message}` };
    }
  }

  async _listTracksViaBackground(videoId) {
    console.log('[YouTubeRuntime] listTracks via background');
    try {
      const tab = await chrome.tabs.getCurrent();
      if (!tab) { console.warn('[YouTubeRuntime] No current tab'); return null; }
      const result = await new Promise((resolve) => {
        const port = chrome.runtime.connect({ name: 'fetch-via-iframe' });
        let settled = false;
        const timeout = setTimeout(() => {
          if (settled) return; settled = true;
          console.warn('[YouTubeRuntime] listTracks port timeout');
          port.disconnect(); resolve(null);
        }, 45000);
        port.onMessage.addListener((msg) => {
          if (settled) return; settled = true;
          clearTimeout(timeout); port.disconnect(); resolve(msg);
        });
        port.onDisconnect.addListener(() => {
          if (settled) return; settled = true;
          clearTimeout(timeout); resolve(null);
        });
        port.postMessage({ phase: 'listTracks', tabId: tab.id, videoId });
      });
      console.log('[YouTubeRuntime] listTracks result:', result ? `ok=${result.ok} err=${result.error || 'none'} tracks=${result.tracks?.length || 0}` : 'null');
      return result;
    } catch (e) {
      console.warn('[YouTubeRuntime] listTracks error:', e.message);
      return null;
    }
  }

  async _fetchTrackViaBackground(videoId, selection) {
    console.log('[YouTubeRuntime] fetchTrack via background, selection:', JSON.stringify(selection));
    try {
      const tab = await chrome.tabs.getCurrent();
      if (!tab) { console.warn('[YouTubeRuntime] No current tab'); return null; }
      const result = await new Promise((resolve) => {
        const port = chrome.runtime.connect({ name: 'fetch-via-iframe' });
        let settled = false;
        const timeout = setTimeout(() => {
          if (settled) return; settled = true;
          console.warn('[YouTubeRuntime] fetchTrack port timeout');
          port.disconnect(); resolve(null);
        }, 60000);
        port.onMessage.addListener((msg) => {
          if (settled) return; settled = true;
          clearTimeout(timeout); port.disconnect(); resolve(msg);
        });
        port.onDisconnect.addListener(() => {
          if (settled) return; settled = true;
          clearTimeout(timeout); resolve(null);
        });
        port.postMessage({ phase: 'fetchTrack', tabId: tab.id, videoId, ...selection });
      });
      console.log('[YouTubeRuntime] fetchTrack result:', result ? `ok=${result.ok} err=${result.error || 'none'} textLen=${result.text?.length || 0}` : 'null');
      if (!result || result.error || !result.ok || !result.text) return null;

      let data;
      try { data = JSON.parse(result.text); } catch (e) {
        console.warn('[YouTubeRuntime] JSON parse failed:', e.message);
        return null;
      }
      console.log('[YouTubeRuntime] json3 OK, events:', data?.events?.length || 0);

      let translationData = null;
      if (result.translationText) {
        try { translationData = JSON.parse(result.translationText); } catch (e) {
          console.warn('[YouTubeRuntime] translation JSON parse failed:', e.message);
        }
      }

      return {
        data,
        track: result.track || { languageCode: 'en', kind: '', name: '' },
        translationData,
        translationTrack: result.translationTrack || null,
        useMachineTranslation: !!result.useMachineTranslation
      };
    } catch (e) {
      console.warn('[YouTubeRuntime] fetchTrack error:', e.message);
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