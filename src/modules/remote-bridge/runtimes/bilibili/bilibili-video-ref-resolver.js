/**
 * @fileoverview BilibiliVideoRefResolver - 哔哩哔哩视频引用解析器
 *
 * 经 /x/web-interface/view 接口解析 BV/AV 号得 aid/bvid/cid 三元组。
 * 该接口为公开接口，不需登录态。
 *
 * 对应 design.md §2.2.2 BilibiliRuntime 解析部分。
 */

/**
 * @typedef {import('../../contract/contract-types.js').ActionResult} ActionResult
 * @typedef {import('../../contract/contract-types.js').VideoRef} VideoRef
 */

const VIEW_API = 'https://api.bilibili.com/x/web-interface/view';

/**
 * 哔哩哔哩视频引用解析器。
 */
export class BilibiliVideoRefResolver {
  /**
   * 解析 BV/AV 号得 aid/bvid/cid。
   * @param {VideoRef} videoRef - 含 bvid 或 avid
   * @returns {Promise<ActionResult<{ aid: number; bvid: string; cid: number; title: string }>>}
   */
  async resolve(videoRef) {
    const params = new URLSearchParams();
    if (videoRef.bvid) params.set('bvid', videoRef.bvid);
    else if (videoRef.avid) params.set('aid', String(videoRef.avid));
    else return { status: 'error', reason: 'missingBvidOrAvid' };

    try {
      const resp = await fetch(`${VIEW_API}?${params.toString()}`);
      const json = await resp.json();
      if (json.code !== 0 || !json.data) {
        return { status: 'error', reason: `viewApiError: ${json.message || json.code}` };
      }
      const { aid, bvid, cid, title } = json.data;
      if (!cid) return { status: 'error', reason: 'cidResolveFailed' };
      return { status: 'ok', result: { aid, bvid, cid, title: title || '' } };
    } catch (err) {
      return { status: 'error', reason: `resolve failed: ${err.message}` };
    }
  }
}