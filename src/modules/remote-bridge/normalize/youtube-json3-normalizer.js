/**
 * @fileoverview YouTubeJson3Normalizer - YouTube json3 归一化器
 *
 * 按 design.md §2.3.2 映射规则转换：
 * - cue.start = tStartMs/1000
 * - cue.end = (tStartMs+dDurationMs)/1000
 * - cue.text = segs.map(s=>s.utf8).join('')
 * - versionId = languageCode + (kind==='asr'?'-asr':'-manual')
 * 文本剥离脚本/HTML 保留纯文本（spec §5.4.1 规则 6）。
 */

import { CONTRACT_VERSION } from '../contract/media-runtime-contract.js';

/**
 * 剥离 HTML/脚本标签，保留纯文本。
 * @param {string} text
 * @returns {string}
 */
function stripHtml(text) {
  if (!text) return '';
  return text.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();
}

/**
 * YouTube json3 归一化。
 * @param {Object} rawJson - json3 对象（含 events[]）
 * @param {Object} [track] - captionTrack 元信息（含 languageCode/kind/name）
 * @returns {import('../contract/contract-types.js').NormalizedTranscript}
 */
export function YouTubeJson3Normalizer(rawJson, track = {}) {
  const languageCode = track.languageCode || 'und';
  const kind = track.kind || '';
  const versionId = `${languageCode}-${kind === 'asr' ? 'asr' : 'manual'}`;

  const cues = [];
  for (const event of rawJson.events || []) {
    if (!event.segs) continue;
    const text = stripHtml(event.segs.map((s) => s.utf8 || '').join(''));
    if (!text) continue;
    const start = (event.tStartMs || 0) / 1000;
    const end = ((event.tStartMs || 0) + (event.dDurationMs || 0)) / 1000;
    cues.push({ start, end, text, versionId });
  }

  return {
    platform: 'youtube',
    contractVersion: CONTRACT_VERSION,
    versions: [{
      versionId,
      language: languageCode,
      kind: kind || 'manual',
      cues,
    }],
  };
}