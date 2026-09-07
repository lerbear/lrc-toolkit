/**
 * @fileoverview YouTubeSubtitleFetcher - YouTube 字幕获取器
 *
 * 经 content-bridge 桥接调用 iframe 内 content.js 的 extractCaptionTracks
 * （发送 GET_CAPTION_TRACKS 消息），取得 captionTracks 后经 FETCH_JSON3 fetch json3。
 *
 * 对应 design.md §2.4.2 集成点 5。
 * 不直接 import content.js，经 chrome.tabs.sendMessage 桥接（边界不违反）。
 */

/**
 * @typedef {import('../../contract/contract-types.js').ActionResult} ActionResult
 */

/**
 * YouTube 字幕获取器。
 *
 * 消息经 chrome.tabs.sendMessage 发送到承载 iframe 的 Player.html tabId，
 * content-bridge.js 在该 tab 内接收并转发到 MAIN world 的 content.js。
 */
export class YouTubeSubtitleFetcher {
  /**
   * @param {Object} options
   * @param {() => Promise<number|null>} options.targetResolver - 返回承载 iframe 的 Player.html tabId
   */
  constructor({ targetResolver }) {
    this.targetResolver = targetResolver;
  }

  /**
   * 取得字幕轨道列表（captionTracks）。
   * @returns {Promise<ActionResult<Object[]>>}
   *   result 为 captionTracks 数组，每项含 baseUrl/languageCode/kind/name 等
   */
  async fetchCaptionTracks() {
    const tabId = await this.targetResolver();
    if (tabId == null) return { status: 'error', reason: 'targetTabNotFound' };

    try {
      const result = await chrome.tabs.sendMessage(tabId, { type: 'GET_CAPTION_TRACKS' });
      if (!result) return { status: 'error', reason: 'noCaptionTracks' };
      return { status: 'ok', result };
    } catch (err) {
      return { status: 'error', reason: `fetchCaptionTracks failed: ${err.message}` };
    }
  }

  /**
   * 取得指定字幕轨道的 json3 内容。
   * @param {string} baseUrl - captionTrack.baseUrl
   * @returns {Promise<ActionResult<Object>>}
   *   result 为 json3 对象（含 events[]）
   */
  async fetchSubtitleJson(baseUrl) {
    const tabId = await this.targetResolver();
    if (tabId == null) return { status: 'error', reason: 'targetTabNotFound' };

    try {
      const result = await chrome.tabs.sendMessage(tabId, {
        type: 'FETCH_JSON3',
        baseUrl,
      });
      if (!result || !result.data) {
        return { status: 'error', reason: result?.error || 'noJson3Data' };
      }
      return { status: 'ok', result: result.data };
    } catch (err) {
      return { status: 'error', reason: `fetchSubtitleJson failed: ${err.message}` };
    }
  }

  /**
   * 取得章节信息。
   * @returns {Promise<ActionResult<Object[]>>}
   */
  async fetchChapters() {
    const tabId = await this.targetResolver();
    if (tabId == null) return { status: 'error', reason: 'targetTabNotFound' };

    try {
      const result = await chrome.tabs.sendMessage(tabId, { type: 'GET_CHAPTERS' });
      return { status: 'ok', result: result || [] };
    } catch (err) {
      return { status: 'error', reason: `fetchChapters failed: ${err.message}` };
    }
  }
}