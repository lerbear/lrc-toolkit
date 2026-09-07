/**
 * @fileoverview SubtitleNormalizer - 字幕归一化分派器
 *
 * 按平台分派到 YouTubeJson3Normalizer/BilibiliBodyNormalizer，
 * 经 SubtitleSchemaValidator 校验后转换。
 * 时间轴统一至秒（精度毫秒，与 getCurrentTime 同基准，spec §5.4.1 规则 3）。
 * 保留多版本+语言标记（spec §5.4.1 规则 4）。
 *
 * 对应 design.md §2.2.2 SubtitleNormalizer。
 */

import { SubtitleSchemaValidator } from './subtitle-schema-validator.js';
import { YouTubeJson3Normalizer } from './youtube-json3-normalizer.js';
import { BilibiliBodyNormalizer } from './bilibili-body-normalizer.js';

/**
 * @typedef {import('../contract/contract-types.js').NormalizedTranscript} NormalizedTranscript
 * @typedef {import('../contract/contract-types.js').PlatformId} PlatformId
 */

/**
 * 字幕归一化分派器。
 */
export class SubtitleNormalizer {
  constructor() {
    this._validator = new SubtitleSchemaValidator();
    /** @type {Map<string, (raw: unknown, track?: Object) => NormalizedTranscript>} */
    this._normalizers = new Map();
    this._normalizers.set('youtube', (raw, track) => YouTubeJson3Normalizer(raw, track));
    this._normalizers.set('bilibili', (raw, track) => BilibiliBodyNormalizer(raw, track));
  }

  /**
   * 注册平台归一化器。
   * @param {PlatformId} platform
   * @param {(raw: unknown, track?: Object) => NormalizedTranscript} normalizer
   */
  register(platform, normalizer) {
    this._normalizers.set(platform, normalizer);
  }

  /**
   * 归一化。
   * @param {unknown} rawJson
   * @param {PlatformId} platform
   * @param {Object} [track] - 字幕轨道元信息
   * @returns {NormalizedTranscript | { parseFailed: true; reason: string }}
   */
  normalize(rawJson, platform, track) {
    const validation = this._validator.validate(rawJson, platform);
    if (!validation.valid) {
      return { parseFailed: true, reason: validation.reason };
    }
    const normalizer = this._normalizers.get(platform);
    if (!normalizer) {
      return { parseFailed: true, reason: `noNormalizer:${platform}` };
    }
    return normalizer(rawJson, track);
  }
}