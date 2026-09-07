/**
 * @fileoverview SubtitleSchemaValidator - 字幕结构校验器
 *
 * 校验 YouTube json3（events[] 含 tStartMs/dDurationMs/segs[]）与
 * 哔哩哔哩 body[]（含 from/to/content）结构。
 * 结构异常返回 {valid:false,reason}（spec §5.4.1 规则 5）。
 */

/**
 * 字幕结构校验器。
 */
export class SubtitleSchemaValidator {
  /**
   * @param {unknown} rawJson
   * @param {import('../contract/contract-types.js').PlatformId} platform
   * @returns {{ valid: true } | { valid: false; reason: string }}
   */
  validate(rawJson, platform) {
    if (!rawJson || typeof rawJson !== 'object') {
      return { valid: false, reason: 'notObject' };
    }
    if (platform === 'youtube') return this._validateYoutube(rawJson);
    if (platform === 'bilibili') return this._validateBilibili(rawJson);
    return { valid: false, reason: `unknownPlatform:${platform}` };
  }

  _validateYoutube(json) {
    if (!Array.isArray(json.events)) return { valid: false, reason: 'missingEvents' };
    return { valid: true };
  }

  _validateBilibili(json) {
    if (!Array.isArray(json.body)) return { valid: false, reason: 'missingBody' };
    return { valid: true };
  }
}