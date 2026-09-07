/**
 * @fileoverview BilibiliSubtitleFetcher - 哔哩哔哩字幕获取器
 *
 * 委托 SubtitleAcquisitionStrategy 编排获取字幕 JSON。
 *
 * 对应 design.md §2.2.2 BilibiliSubtitleFetcher。
 */

import { SubtitleAcquisitionStrategy } from '../../permission/subtitle-acquisition-strategy.js';

/**
 * @typedef {import('../../contract/contract-types.js').ActionResult} ActionResult
 */

/**
 * 哔哩哔哩字幕获取器。
 */
export class BilibiliSubtitleFetcher {
  /**
   * @param {Object} [options]
   * @param {SubtitleAcquisitionStrategy} [options.strategy]
   */
  constructor(options = {}) {
    this.strategy = options.strategy || new SubtitleAcquisitionStrategy();
  }

  /**
   * 获取字幕。
   * @param {Object} videoRef - 含 aid/bvid/cid
   * @param {number} tabId - 承载 iframe 的 Player.html tabId
   * @returns {Promise<ActionResult<{ tracks: Object[]; subtitleJson: Object }>>}
   */
  async fetchSubtitle(videoRef, tabId) {
    return this.strategy.acquire(videoRef, tabId);
  }
}