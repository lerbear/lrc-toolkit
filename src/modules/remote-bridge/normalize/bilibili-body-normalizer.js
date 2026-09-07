/**
 * @fileoverview BilibiliBodyNormalizer - 哔哩哔哩 body[] 归一化器
 *
 * 按 design.md §2.3.2 映射规则转换：
 * - cue.start = from
 * - cue.end = to
 * - cue.text = content
 * - versionId = lan + (type?'-'+type:'')
 * - version.name = lan_doc
 * 文本剥离脚本/HTML。
 */

import { CONTRACT_VERSION } from '../contract/media-runtime-contract.js';

/**
 * @param {string} text
 * @returns {string}
 */
function stripHtml(text) {
  if (!text) return '';
  return text.replace(/<[^>]*>/g, '').trim();
}

/**
 * 哔哩哔哩 body[] 归一化。
 * @param {Object} rawJson - 字幕 JSON（含 body[]）
 * @param {Object} [track] - 字幕轨道元信息（含 lan/lan_doc/type）
 * @returns {import('../contract/contract-types.js').NormalizedTranscript}
 */
export function BilibiliBodyNormalizer(rawJson, track = {}) {
  const lan = track.lan || track.languageCode || 'und';
  const type = track.type ? String(track.type) : '';
  const versionId = `${lan}${type ? '-' + type : ''}`;
  const name = track.lan_doc || track.name || lan;

  const cues = [];
  for (const item of rawJson.body || []) {
    const text = stripHtml(item.content || '');
    if (!text) continue;
    cues.push({
      start: item.from,
      end: item.to,
      text,
      versionId,
    });
  }

  return {
    platform: 'bilibili',
    contractVersion: CONTRACT_VERSION,
    versions: [{
      versionId,
      language: lan,
      kind: type || 'manual',
      cues,
    }],
  };
}