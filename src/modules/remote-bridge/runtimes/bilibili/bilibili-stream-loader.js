/**
 * @fileoverview BilibiliStreamLoader - 哔哩哔哩流加载器
 *
 * 将 playurl 返回的流加载到本地 <video> 元素。支持 DASH+MSE 喂入与 MP4 直连。
 * destroy 资源释放满足 spec §5.1.1 规则 10 四项要求。
 *
 * 对应 design_batch2.md §2.2.2.3 + §2.1.3.2/§2.1.3.3。
 * 防盗链经 DNR 规则 9402 改写（批次 1 已交付）。
 */

const FIRST_FRAME_TIMEOUT = 15000;
const MSE_VIDEO_CODEC = 'video/mp4; codecs="avc1.64000A"';
const MSE_AUDIO_CODEC = 'audio/mp4; codecs="mp4a.40.2"';

/**
 * 哔哩哔哩流加载器。
 */
export class BilibiliStreamLoader {
  constructor() {
    this._resetState();
  }

  /**
   * 加载流到 <video>（自动选择 DASH+MSE 或 MP4 直连）。
   * @param {HTMLVideoElement} videoEl
   * @param {Object} playurlResult - PlayurlData
   * @returns {Promise<{ status: 'ok' | 'error', reason?: string, code?: number | string }>}
   */
  async load(videoEl, playurlResult) {
    if (this._destroyed) this._resetState();

    this._videoEl = videoEl;

    if (this._isMseSupported() && playurlResult.dash) {
      return this._loadDash(videoEl, playurlResult.dash);
    }
    if (playurlResult.mp4) {
      return this._loadMp4(videoEl, playurlResult.mp4);
    }
    return { status: 'error', reason: 'noStreamAvailable' };
  }

  /**
   * MSE 喂入 DASH 分片（视频+音频同步）。
   * @param {HTMLVideoElement} videoEl
   * @param {Object} dash - DashData
   * @returns {Promise<{ status: 'ok' | 'error', reason?: string, code?: number | string }>}
   */
  async _loadDash(videoEl, dash) {
    if (!dash.video?.length || !dash.audio?.length) {
      return { status: 'error', reason: 'noStreamAvailable' };
    }

    const mediaSource = new MediaSource();
    this._mediaSource = mediaSource;
    const objectUrl = URL.createObjectURL(mediaSource);
    this._objectUrl = objectUrl;
    videoEl.src = objectUrl;

    const loadedDataPromise = this._waitForEvent(videoEl, 'loadeddata', FIRST_FRAME_TIMEOUT);
    videoEl.addEventListener('loadeddata', () => console.log('[BiliStream] loadeddata fired'), { once: true });

    try {
      await this._waitForEvent(mediaSource, 'sourceopen', FIRST_FRAME_TIMEOUT);
      console.log('[BiliStream] sourceopen fired');

      if (dash.duration && Number.isFinite(dash.duration) && dash.duration > 0) {
        try { mediaSource.duration = dash.duration; } catch (e) {}
        console.log(`[BiliStream] mediaSource.duration set to ${dash.duration}`);
      }

      const videoCodec = dash.video[0].codecs ? `video/mp4; codecs="${dash.video[0].codecs}"` : MSE_VIDEO_CODEC;
      const audioCodec = dash.audio[0].codecs ? `audio/mp4; codecs="${dash.audio[0].codecs}"` : MSE_AUDIO_CODEC;

      console.log(`[BiliStream] codecs: video=${dash.video[0].codecs}, audio=${dash.audio[0].codecs}`);

      const videoBuffer = mediaSource.addSourceBuffer(videoCodec);
      const audioBuffer = mediaSource.addSourceBuffer(audioCodec);
      this._sourceBuffers.set('video', videoBuffer);
      this._sourceBuffers.set('audio', audioBuffer);

      const abortSignal = this._abortController.signal;

      const feedPromise = Promise.allSettled([
        this._feedBuffer(videoBuffer, dash.video[0], abortSignal, 'video'),
        this._feedBuffer(audioBuffer, dash.audio[0], abortSignal, 'audio'),
      ]);

      await loadedDataPromise;

      feedPromise.then((results) => {
        for (const r of results) {
          if (r.status === 'rejected') console.error(`[BiliStream] background feed error:`, r.reason);
        }
        if (!this._destroyed && this._mediaSource?.readyState === 'open') {
          try { this._mediaSource.endOfStream(); } catch (e) {}
          console.log('[BiliStream] endOfStream called (background feed complete)');
        }
      });

      return { status: 'ok' };
    } catch (err) {
      if (this._destroyed) return { status: 'error', reason: 'destroyed' };
      if (err?.code === 403) return { status: 'error', code: 403, reason: '防盗链拒绝' };
      if (err?.signal === 'mseDecodeError') return { status: 'error', code: 'mseDecodeError', reason: 'MSE解码失败' };
      if (err?.reason === 'timeout') return { status: 'error', reason: 'firstFrameTimeout' };
      return { status: 'error', reason: err?.message || 'loadFailed' };
    }
  }

  /**
   * 喂入单个 SourceBuffer 的分片序列（Range 分片加载）。
   * 1. fetch init segment（~1KB）→ appendBuffer → loadeddata 触发
   * 2. 流式 fetch media segments（从 indexRange 末尾+1 开始）→ 渐进式 appendBuffer
   * @param {SourceBuffer} sourceBuffer
   * @param {Object} streamInfo - StreamInfo
   * @param {AbortSignal} abortSignal
   * @param {string} track - 'video' | 'audio'
   */
  async _feedBuffer(sourceBuffer, streamInfo, abortSignal, track) {
    const url = streamInfo.baseUrl;
    if (!url) return;

    const segBase = streamInfo.segmentBase;
    if (segBase?.initialization && segBase?.indexRange) {
      await this._feedBufferRange(sourceBuffer, url, segBase, abortSignal, track);
    } else {
      await this._feedBufferStream(sourceBuffer, url, abortSignal, track);
    }
  }

  async _feedBufferRange(sourceBuffer, url, segBase, abortSignal, track) {
    console.log(`[BiliStream] ${track} Range mode: init=${segBase.initialization}, index=${segBase.indexRange}`);

    // 1. fetch init segment
    let initResp;
    try {
      initResp = await fetch(url, {
        headers: { 'Range': `bytes=${segBase.initialization}` },
        signal: abortSignal,
      });
    } catch (err) {
      if (this._destroyed) return;
      throw { code: 'network', reason: 'fetchFailed' };
    }
    if (initResp.status === 403) throw { code: 403, reason: '防盗链拒绝' };
    if (!initResp.ok && initResp.status !== 206) throw { code: 'network', reason: `http${initResp.status}` };

    const initData = await initResp.arrayBuffer();
    console.log(`[BiliStream] ${track} init segment: ${initData.byteLength} bytes`);
    if (this._destroyed) return;
    if (!this._sourceBuffers.has(track)) return;
    await this._appendBuffer(sourceBuffer, initData);

    // 2. 流式 fetch media segments (from indexRange end + 1)
    const [, idxEnd] = segBase.indexRange.split('-').map(Number);
    const mediaStart = idxEnd + 1;

    let mediaResp;
    try {
      mediaResp = await fetch(url, {
        headers: { 'Range': `bytes=${mediaStart}-` },
        signal: abortSignal,
      });
    } catch (err) {
      if (this._destroyed) return;
      throw { code: 'network', reason: 'fetchFailed' };
    }
    if (mediaResp.status === 403) throw { code: 403, reason: '防盗链拒绝' };
    if (!mediaResp.ok && mediaResp.status !== 206) throw { code: 'network', reason: `http${mediaResp.status}` };

    console.log(`[BiliStream] ${track} media stream from byte ${mediaStart}, status=${mediaResp.status}`);

    const reader = mediaResp.body.getReader();
    let totalBytes = initData.byteLength;
    let chunkCount = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (this._destroyed) return;
      if (!this._sourceBuffers.has(track)) return;

      const chunk = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
      await this._appendBuffer(sourceBuffer, chunk);
      totalBytes += value.byteLength;
      chunkCount++;
      if (chunkCount <= 3) console.log(`[BiliStream] ${track} media chunk#${chunkCount} ${value.byteLength} bytes (total ${totalBytes})`);
    }
    console.log(`[BiliStream] ${track} total ${totalBytes} bytes (${chunkCount} media chunks)`);
  }

  async _feedBufferStream(sourceBuffer, url, abortSignal, track) {
    console.log(`[BiliStream] ${track} fallback stream mode (no segmentBase)`);

    let resp;
    try {
      resp = await fetch(url, { signal: abortSignal });
    } catch (err) {
      if (this._destroyed) return;
      throw { code: 'network', reason: 'fetchFailed' };
    }
    if (resp.status === 403) throw { code: 403, reason: '防盗链拒绝' };
    if (!resp.ok) throw { code: 'network', reason: `http${resp.status}` };

    const reader = resp.body.getReader();
    let totalBytes = 0;
    let chunkCount = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (this._destroyed) return;
      if (!this._sourceBuffers.has(track)) return;

      const chunk = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
      await this._appendBuffer(sourceBuffer, chunk);
      totalBytes += value.byteLength;
      chunkCount++;
      if (chunkCount <= 3) console.log(`[BiliStream] ${track} chunk#${chunkCount} ${value.byteLength} bytes (total ${totalBytes})`);
    }
    console.log(`[BiliStream] ${track} total ${totalBytes} bytes (${chunkCount} chunks)`);
  }

  /**
   * @param {SourceBuffer} sourceBuffer
   * @param {ArrayBuffer} data
   */
  _appendBuffer(sourceBuffer, data) {
    return new Promise((resolve, reject) => {
      const onUpdateEnd = () => {
        sourceBuffer.removeEventListener('updateend', onUpdateEnd);
        sourceBuffer.removeEventListener('error', onError);
        resolve();
      };
      const onError = (e) => {
        sourceBuffer.removeEventListener('updateend', onUpdateEnd);
        sourceBuffer.removeEventListener('error', onError);
        reject({ signal: 'mseDecodeError', reason: 'MSE解码失败' });
      };
      sourceBuffer.addEventListener('updateend', onUpdateEnd);
      sourceBuffer.addEventListener('error', onError);
      try {
        sourceBuffer.appendBuffer(data);
      } catch (err) {
        sourceBuffer.removeEventListener('updateend', onUpdateEnd);
        sourceBuffer.removeEventListener('error', onError);
        reject({ signal: 'mseDecodeError', reason: 'MSE解码失败' });
      }
    });
  }

  /**
   * MP4 直连。
   * @param {HTMLVideoElement} videoEl
   * @param {Object} mp4 - Mp4Data
   * @returns {Promise<{ status: 'ok' | 'error', reason?: string }>}
   */
  async _loadMp4(videoEl, mp4) {
    videoEl.src = mp4.url;
    try {
      await this._waitForEvent(videoEl, 'loadeddata', FIRST_FRAME_TIMEOUT);
      return { status: 'ok' };
    } catch (err) {
      if (this._destroyed) return { status: 'error', reason: 'destroyed' };
      if (err?.reason === 'timeout') return { status: 'error', reason: 'firstFrameTimeout' };
      return { status: 'error', reason: 'loadFailed' };
    }
  }

  /**
   * 检测浏览器 MSE 支持。
   * @returns {boolean}
   */
  _isMseSupported() {
    return typeof window !== 'undefined'
      && typeof window.MediaSource !== 'undefined'
      && typeof window.SourceBuffer !== 'undefined';
  }

  /**
   * @param {EventTarget} target
   * @param {string} eventName
   * @param {number} timeoutMs
   */
  _waitForEvent(target, eventName, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        target.removeEventListener(eventName, handler);
        reject({ reason: 'timeout' });
      }, timeoutMs);
      const handler = () => {
        clearTimeout(timer);
        resolve();
      };
      target.addEventListener(eventName, handler, { once: true });
    });
  }

  /**
   * 销毁（清理 MediaSource、abort fetch，幂等，spec §5.1.1 规则 10）。
   */
  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;

    this._abortController?.abort();

    if (this._mediaSource && this._mediaSource.readyState === 'open') {
      try {
        this._mediaSource.endOfStream();
      } catch (err) {
        // ignore
      }
    }

    if (this._objectUrl) {
      URL.revokeObjectURL(this._objectUrl);
      this._objectUrl = null;
    }

    this._sourceBuffers.clear();
    this._mediaSource = null;
    this._videoEl = null;
  }

  /**
   * 重置内部状态（destroy 后再次 load 时调用）。
   */
  _resetState() {
    this._destroyed = false;
    this._abortController = new AbortController();
    /** @type {Map<string, SourceBuffer>} */
    this._sourceBuffers = new Map();
    this._mediaSource = null;
    this._objectUrl = null;
    this._videoEl = null;
  }
}