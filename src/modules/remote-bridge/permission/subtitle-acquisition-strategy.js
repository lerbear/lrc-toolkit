/**
 * @fileoverview SubtitleAcquisitionStrategy - 字幕获取策略编排器
 *
 * 按优先级 ['webRequest','apiChain','debugger'] 编排三途径：
 * - webRequest：background 监听 aisubtitle.hdslb.com 捕获 subtitle_url 后 fetch
 * - apiChain：接口链兜底（/x/player/wbi/v2 拿 subtitle list → fetch）
 * - debugger：attach 监听 Network.responseReceived 拿响应体
 *
 * 权限不足途径自动跳过降级（spec §5.3.1 规则 7）。
 * 对应 design.md §2.1.3 流程图与 §2.2.2 SubtitleAcquisitionStrategy。
 */

import { PermissionGateway } from './permission-gateway.js';

/**
 * @typedef {import('../contract/contract-types.js').ActionResult} ActionResult
 */

const PLAYER_API = 'https://api.bilibili.com/x/player/wbi/v2';
const DEFAULT_PRIORITY = ['webRequest', 'apiChain', 'debugger'];

/**
 * 字幕获取策略编排器。
 */
export class SubtitleAcquisitionStrategy {
  /**
   * @param {Object} [options]
   * @param {string[]} [options.priority] - 途径优先级
   */
  constructor(options = {}) {
    this.priority = options.priority || DEFAULT_PRIORITY;
    this.permissionGateway = new PermissionGateway();
  }

  /**
   * 设置途径优先级。
   * @param {string[]} order
   */
  setPriority(order) {
    this.priority = order;
  }

  /**
   * 按优先级尝试获取字幕。
   * @param {Object} videoRef - 含 aid/bvid/cid
   * @param {number} tabId - 承载 iframe 的 Player.html tabId（webRequest 途径用）
   * @returns {Promise<ActionResult<{ tracks: Object[]; subtitleJson: Object }>>}
   */
  async acquire(videoRef, tabId) {
    for (const method of this.priority) {
      const result = await this._tryMethod(method, videoRef, tabId);
      if (result.status === 'ok') return result;
    }
    return { status: 'error', reason: 'allStrategiesFailed' };
  }

  /**
   * @param {string} method
   * @param {Object} videoRef
   * @param {number} tabId
   * @returns {Promise<ActionResult>}
   */
  async _tryMethod(method, videoRef, tabId) {
    switch (method) {
      case 'webRequest':
        return this._viaWebRequest(videoRef, tabId);
      case 'apiChain':
        return this._viaApiChain(videoRef, tabId);
      case 'debugger':
        return this._viaDebugger(videoRef, tabId);
      default:
        return { status: 'error', reason: `unknownMethod:${method}` };
    }
  }

  /**
   * 途径一：webRequest。向 background 查询捕获的 subtitle_url。
   */
  async _viaWebRequest(videoRef, tabId) {
    if (!this.permissionGateway.hasWebRequest()) {
      return { status: 'error', reason: 'noWebRequestPermission' };
    }
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'GET_BILI_SUBTITLE_URL', tabId });
      if (!resp?.subtitleUrl) return { status: 'error', reason: 'noCapturedUrl' };
      const subtitleJson = await this._fetchSubtitleJson(resp.subtitleUrl);
      return { status: 'ok', result: { tracks: resp.tracks || [], subtitleJson } };
    } catch (err) {
      return { status: 'error', reason: `webRequest failed: ${err.message}` };
    }
  }

  /**
   * 途径二：apiChain。经 /x/player/wbi/v2 拿 subtitle list。
   * 在 bilibili iframe 上下文中执行 fetch，确保 SameSite cookies 被发送。
   */
  async _viaApiChain(videoRef, tabId) {
    try {
      const params = new URLSearchParams();
      if (videoRef.aid) params.set('aid', String(videoRef.aid));
      if (videoRef.bvid) params.set('bvid', videoRef.bvid);
      params.set('cid', String(videoRef.cid));
      const apiUrl = `${PLAYER_API}?${params.toString()}`;

      let json;

      if (tabId != null) {
        const results = await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          world: 'MAIN',
          func: async (url) => {
            if (!location.hostname.includes('bilibili.com')) return null;
            try {
              const resp = await fetch(url, { credentials: 'include' });
              return await resp.json();
            } catch {
              return null;
            }
          },
          args: [apiUrl],
        });
        json = results?.find((r) => r.result != null)?.result;
      }

      if (!json) {
        const resp = await fetch(apiUrl, { credentials: 'include' });
        json = await resp.json();
      }

      const subtitles = json?.data?.subtitle?.subtitles || json?.data?.subtitle?.list || [];
      if (subtitles.length === 0) return { status: 'error', reason: 'noSubtitleInApiChain' };

      const tracks = subtitles.map((s) => ({
        baseUrl: s.subtitle_url,
        languageCode: s.lan,
        name: s.lan_doc || s.lan,
        kind: s.type ? String(s.type) : 'manual',
      }));

      const firstUrl = this._normalizeUrl(tracks[0].baseUrl);
      const subtitleJson = await this._fetchSubtitleJson(firstUrl, tabId);
      return { status: 'ok', result: { tracks, subtitleJson } };
    } catch (err) {
      return { status: 'error', reason: `apiChain failed: ${err.message}` };
    }
  }

  /**
   * 途径三：debugger。需用户授权，attach 监听 Network。
   */
  async _viaDebugger(videoRef, tabId) {
    const hasPerm = await this.permissionGateway.hasDebugger();
    if (!hasPerm) {
      const granted = await this.permissionGateway.requestDebugger();
      if (!granted) return { status: 'error', reason: 'debuggerDenied' };
    }
    return { status: 'unsupported', reason: 'debuggerNotImplemented' };
  }

  /**
   * @param {string} url
   * @returns {string}
   */
  _normalizeUrl(url) {
    if (!url) return url;
    if (url.startsWith('//')) return 'https:' + url;
    if (url.startsWith('/')) return 'https://api.bilibili.com' + url;
    return url;
  }

  /**
   * @param {string} url
   * @param {number} [tabId]
   * @returns {Promise<Object>}
   */
  async _fetchSubtitleJson(url, tabId) {
    const normalized = this._normalizeUrl(url);

    if (tabId != null) {
      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          world: 'MAIN',
          func: async (u) => {
            if (!location.hostname.includes('bilibili.com') && !location.hostname.includes('hdslb.com')) return null;
            try {
              const resp = await fetch(u);
              return await resp.json();
            } catch {
              return null;
            }
          },
          args: [normalized],
        });
        const json = results?.find((r) => r.result != null)?.result;
        if (json) return json;
      } catch {}
    }

    const resp = await fetch(normalized);
    return await resp.json();
  }
}