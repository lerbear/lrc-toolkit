/**
 * @fileoverview BilibiliPlayurlFetcher - 哔哩哔哩 PlayURL 请求器
 *
 * 经 Wbi 签名请求 /x/player/wbi/playurl 接口取视频流 URL。
 * fnval=16 请求 DASH（m4s 分离），fnval=1 请求 MP4 直连。
 *
 * 对应 design_batch2.md §2.2.2.2。
 * 错误码透传：-403 签名失效 / -509 限流 / -404 不存在 / network / wbi key fetch failed。
 */

const PLAYURL_API_URL = 'https://api.bilibili.com/x/player/wbi/playurl';

/**
 * @typedef {Object} PlayurlResult
 * @property {'ok' | 'error'} status
 * @property {PlayurlData} [result] - status='ok' 时存在
 * @property {string} [reason] - status='error' 时存在
 * @property {number} [code] - status='error' 时存在，平台错误码
 *
 * @typedef {Object} PlayurlData
 * @property {DashData} [dash] - fnval=16 时存在
 * @property {Mp4Data} [mp4] - fnval=1 时存在
 * @property {number} quality - 实际清晰度
 * @property {number[]} acceptQuality - 可选清晰度列表
 *
 * @typedef {Object} DashData
 * @property {StreamInfo[]} video - 视频流列表
 * @property {StreamInfo[]} audio - 音频流列表
 *
 * @typedef {Object} Mp4Data
 * @property {string} url - MP4 直连 URL
 *
 * @typedef {Object} StreamInfo
 * @property {number} id - 流 ID（清晰度/音质）
 * @property {string} baseUrl - 分片基础 URL
 * @property {string[]} backupUrl - 备用 URL
 * @property {string} codecs - 编解码器字符串
 */

/**
 * 哔哩哔哩 PlayURL 请求器。
 */
export class BilibiliPlayurlFetcher {
  /**
   * @param {Object} options
   * @param {import('./bilibili-wbi-signer.js').BilibiliWbiSigner} options.signer
   */
  constructor({ signer }) {
    this._signer = signer;
  }

  /**
   * 请求 playurl（Wbi 签名，fnval=16 DASH / fnval=1 MP4）。
   * @param {string} bvid
   * @param {number} cid
   * @param {number} fnval
   * @returns {Promise<PlayurlResult>}
   */
  async fetch(bvid, cid, fnval) {
    let signedUrl;
    try {
      signedUrl = await this._signer.signUrl(PLAYURL_API_URL, {
        bvid,
        cid: String(cid),
        fnval: String(fnval),
        fourk: '1',
        fnver: '0',
        qn: '80',
      });
    } catch (err) {
      return { status: 'error', reason: 'wbi key fetch failed' };
    }

    let resp;
    try {
      resp = await fetch(signedUrl, { credentials: 'include' });
    } catch (err) {
      return { status: 'error', reason: 'network' };
    }
    if (!resp.ok) return { status: 'error', reason: 'network' };

    let json;
    try {
      json = await resp.json();
    } catch (err) {
      return { status: 'error', reason: 'network' };
    }

    const code = json?.code;
    if (code !== 0) {
      if (code === -403) return { status: 'error', code: -403, reason: 'wbi签名失效' };
      if (code === -509) return { status: 'error', code: -509, reason: 'API限流' };
      if (code === -404) return { status: 'error', code: -404, reason: '视频不存在' };
      return { status: 'error', code, reason: json?.message || 'unknown' };
    }

    const data = json.data;
    const acceptQuality = data?.accept_quality ?? [];
    const quality = data?.quality ?? 0;

    if (fnval === 16 && data?.dash) {
      return {
        status: 'ok',
        result: {
          dash: {
            duration: data.dash.duration ?? (data.timelength ? data.timelength / 1000 : undefined),
            video: (data.dash.video ?? []).map(this._mapStreamInfo),
            audio: (data.dash.audio ?? []).map(this._mapStreamInfo),
          },
          quality,
          acceptQuality,
        },
      };
    }

    if (data?.durl && data.durl.length > 0) {
      return {
        status: 'ok',
        result: {
          mp4: { url: data.durl[0].url },
          quality,
          acceptQuality,
        },
      };
    }

    return { status: 'error', reason: 'noStreamAvailable' };
  }

  /**
   * @param {Object} raw
   * @returns {StreamInfo}
   */
  _mapStreamInfo(raw) {
    const segBase = raw.segment_base || raw.SegmentBase;
    return {
      id: raw.id ?? 0,
      baseUrl: raw.baseUrl ?? '',
      backupUrl: raw.backupUrl ?? raw.backup ?? [],
      codecs: raw.codecs ?? '',
      segmentBase: segBase ? {
        initialization: segBase.Initialization || segBase.initialization || '',
        indexRange: segBase.IndexRange || segBase.index_range || segBase.indexRange || '',
      } : null,
    };
  }
}