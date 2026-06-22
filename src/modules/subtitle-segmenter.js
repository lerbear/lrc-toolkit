/**
 * SubtitleSegmenter — 统一断句策略类
 *
 * 架构:
 *   SubtitleSegmenter (统一入口)
 *     ├── getVisualChunks(text, lang)   → 语义断句（视觉换行用）
 *     │     ├── ja → BudouX + 方差平衡
 *     │     ├── en → 语法关节启发式 + 方差平衡
 *     │     └── zh-hans → BudouX zh-hans + 方差平衡
 *     │
 *     └── getWordAtPosition(text, lang, position) → 划词查词（交互用）
 *           └── 全语种 → Intl.Segmenter
 */

import { loadDefaultJapaneseParser, loadDefaultSimplifiedChineseParser } from 'budoux';
import { varianceBalancedBreak } from './variance-balancer.js';
import { SEGMENT_CONFIG } from './config.js';

var jaParser = null;
var zhHansParser = null;

/**
 * 获取日语 BudouX 解析器（懒加载）
 */
function getJaParser() {
  if (!jaParser) {
    jaParser = loadDefaultJapaneseParser();
  }
  return jaParser;
}

/**
 * 获取简体中文 BudouX 解析器（懒加载）
 */
function getZhHansParser() {
  if (!zhHansParser) {
    zhHansParser = loadDefaultSimplifiedChineseParser();
  }
  return zhHansParser;
}

/**
 * 英语启发式断句（语法关节 + 超长块拆分）
 * 产出语义块供 varianceBalancedBreak 进一步优化
 */
function englishHeuristicChunk(text, maxC, minC) {
  maxC = maxC || SEGMENT_CONFIG.maxChars;
  minC = minC || SEGMENT_CONFIG.minChars;
  var cfg = SEGMENT_CONFIG.enHeuristic;

  var words = text.split(' ');
  var chunks = [];
  var current = [];

  for (var i = 0; i < words.length; i++) {
    var w = words[i];
    var lower = w.toLowerCase().replace(/[.,!?;:]/g, '');
    var currentText = current.join(' ');
    var currentLen = currentText.length;

    // 检查是否在动词短语中间
    var inPhrasalVerb = false;
    if (current.length >= 1) {
      var prevLower = current[current.length - 1].toLowerCase().replace(/[.,!?;:]/g, '');
      var bigram = prevLower + ' ' + lower;
      if (cfg.phrasalVerbs.has(bigram)) inPhrasalVerb = true;
    }

    // 加入当前词后是否会超长
    var newLen = currentLen > 0 ? currentLen + 1 + w.length : w.length;

    if (current.length > 0 && cfg.breakBefore.has(lower) && currentLen > minC && !inPhrasalVerb) {
      // 语法关节断句（在连词/介词前断开）
      chunks.push(currentText);
      current = [w];
    } else if (newLen > maxC && current.length > 0) {
      // 超长保护：当前块已超过 maxC，在标点处优先断开
      var splitAtPunct = _findPunctSplit(current, maxC);
      if (splitAtPunct > 0) {
        chunks.push(current.slice(0, splitAtPunct).join(' '));
        current = current.slice(splitAtPunct);
        current.push(w);
      } else {
        // 无标点，强制在 maxC 附近断开
        chunks.push(currentText);
        current = [w];
      }
    } else {
      current.push(w);
    }
  }
  if (current.length > 0) chunks.push(current.join(' '));
  return chunks;
}

/**
 * 在词数组中找到最接近 maxC 的标点分割位置
 * 优先级：句号 > 逗号 > 分号
 */
function _findPunctSplit(wordArr, maxC) {
  var bestIdx = -1;
  var bestWeight = -1;
  var len = 0;

  for (var i = 0; i < wordArr.length; i++) {
    len += (i > 0 ? 1 : 0) + wordArr[i].length;
    if (len > maxC) break; // 超过 maxC 就不再搜索
    var w = wordArr[i].trim();
    var weight = 0;
    if (w && '.!?'.indexOf(w[w.length - 1]) !== -1) weight = 3;
    else if (w && w[w.length - 1] === ',') weight = 2;
    else if (w && ';:'.indexOf(w[w.length - 1]) !== -1) weight = 1;
    if (weight > bestWeight && i < wordArr.length - 1) {
      bestWeight = weight;
      bestIdx = i + 1; // 在标点词之后断开
    }
  }
  return bestIdx;
}

export class SubtitleSegmenter {
  constructor() {
    this._segmenterCache = {};
  }

  /**
   * 获取 Intl.Segmenter 实例（带缓存）
   */
  _getSegmenter(lang) {
    if (!this._segmenterCache[lang]) {
      this._segmenterCache[lang] = new Intl.Segmenter(lang, { granularity: 'word' });
    }
    return this._segmenterCache[lang];
  }

  /**
   * 语义断句 — 视觉换行用
   * @param {string} text - 输入文本
   * @param {string} lang - 语言代码 ('ja', 'en', 'zh-hans')
   * @param {number} maxChars - 单行最大字符数
   * @param {number} minChars - 单行最小字符数
   * @returns {string[]} 断句后的文本行数组
   */
  getVisualChunks(text, lang, maxChars, minChars) {
    if (!text || text.trim().length === 0) return [];

    maxChars = maxChars || SEGMENT_CONFIG.maxChars;
    minChars = minChars || SEGMENT_CONFIG.minChars;

    // 空格分隔语言使用空格作为拼接符
    var separator = (lang === 'en' || lang === 'yue') ? ' ' : '';
    var rawChunks;

    if (lang === 'ja') {
      // 日语: BudouX 语义断句
      rawChunks = getJaParser().parse(text);
    } else if (lang === 'zh-hans' || lang === 'zh') {
      // 简体中文: BudouX 中文模型
      rawChunks = getZhHansParser().parse(text);
    } else if (lang === 'en') {
      // 英语: 启发式断句（语法关节 + 方差平衡）
      rawChunks = englishHeuristicChunk(text, maxChars, minChars);
    } else {
      // 其他语言: 简单按句号分割
      rawChunks = this._simpleSentenceSplit(text);
    }

    // 对语义断句输出应用方差平衡换行（英语也走此路径）
    return varianceBalancedBreak(rawChunks, maxChars, minChars, separator);
  }

  /**
   * 划词查词 — 交互用
   * 使用 Intl.Segmenter 获取词边界
   * @param {string} text - 输入文本
   * @param {string} lang - 语言代码
   * @param {number} position - 点击位置（字符偏移量）
   * @returns {{ word: string, start: number, end: number, isWordLike: boolean } | null}
   */
  getWordAtPosition(text, lang, position) {
    if (!text || position < 0 || position >= text.length) return null;

    var segmenter = this._getSegmenter(lang);
    var segments = segmenter.segment(text);

    for (var seg of segments) {
      if (position >= seg.index && position < seg.index + seg.segment.length) {
        return {
          word: seg.segment,
          start: seg.index,
          end: seg.index + seg.segment.length,
          isWordLike: seg.isWordLike || false
        };
      }
    }
    return null;
  }

  /**
   * 获取所有词段 — 用于词性标注等
   * @param {string} text - 输入文本
   * @param {string} lang - 语言代码
   * @returns {Array<{ segment: string, index: number, isWordLike: boolean }>}
   */
  getWords(text, lang) {
    if (!text) return [];
    var segmenter = this._getSegmenter(lang);
    var result = [];
    var segments = segmenter.segment(text);
    for (var seg of segments) {
      result.push({
        segment: seg.segment,
        index: seg.index,
        isWordLike: seg.isWordLike || false
      });
    }
    return result;
  }

  /**
   * 简单的句号分割（fallback）
   */
  _simpleSentenceSplit(text) {
    var chunks = [];
    var current = '';
    for (var i = 0; i < text.length; i++) {
      current += text[i];
      if ('。！？!?.'.indexOf(text[i]) !== -1) {
        chunks.push(current);
        current = '';
      }
    }
    if (current) chunks.push(current);
    return chunks.length > 0 ? chunks : [text];
  }
}

// 导出单例
export const subtitleSegmenter = new SubtitleSegmenter();
