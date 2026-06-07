/**
 * 方差平衡换行算法
 *
 * 核心公式: Score = w_grammar × S_grammar - w_visual × Var(L)
 *
 * - S_grammar: 分割点的语法得分（句号 +100、逗号 +80、分号 +50）
 * - Var(L): 切开后各行字符长度的方差（越长短越悬殊扣分越多）
 * - w_grammar、w_visual: 可调权重参数
 */

import { SEGMENT_CONFIG } from './config.js';

/**
 * 对一组"积木块"（语义断句单元）进行方差平衡换行
 * @param {string[]} tokens - 语义断句单元数组（BudouX 输出或英语启发式输出）
 * @param {number} maxC - 单行最大字符数
 * @param {number} minC - 单行最小字符数
 * @param {string} separator - 拼接分隔符（英语为空格，日语为空字符串）
 * @returns {string[]} 换行后的文本行数组
 */
export function varianceBalancedBreak(tokens, maxC, minC, separator) {
  if (!tokens || tokens.length === 0) return [];
  maxC = maxC || SEGMENT_CONFIG.maxChars;
  minC = minC || SEGMENT_CONFIG.minChars;
  separator = separator || '';

  var lens = tokens.map(function(t) { return t.replace(/\s/g, '').length; });
  var totalLen = lens.reduce(function(a, b) { return a + b; }, 0);

  if (totalLen <= maxC) return [tokens.join(separator)];

  // 寻找最佳分割点
  var bestScore = -Infinity;
  var bestIdx = -1;
  var cfg = SEGMENT_CONFIG.variance;

  for (var i = 1; i < tokens.length; i++) {
    var leftLen = 0;
    for (var j = 0; j < i; j++) leftLen += lens[j];
    var rightLen = totalLen - leftLen;

    // 视觉分：方差惩罚（左右长度差越小越好）
    var balance = Math.abs(leftLen - rightLen);
    var visualPenalty = balance * cfg.wVisual;

    // 语法分：逗号/句号后加分
    var grammarScore = 0;
    var lastChar = tokens[i - 1].replace(/\s/g, '').slice(-1);
    if ('。！？!?'.indexOf(lastChar) !== -1) grammarScore += cfg.scoreSentenceEnd;
    else if ('、,'.indexOf(lastChar) !== -1) grammarScore += cfg.scoreComma;
    else if (';:'.indexOf(lastChar) !== -1) grammarScore += cfg.scoreSemicolon;

    // 范围分：在 minC~maxC 范围内加分
    var rangeScore = 0;
    if (leftLen >= minC && leftLen <= maxC) rangeScore += cfg.scoreInRange;
    if (rightLen >= minC && rightLen <= maxC) rangeScore += cfg.scoreInRange;

    var total = cfg.wGrammar * grammarScore + rangeScore - visualPenalty;
    if (total > bestScore) {
      bestScore = total;
      bestIdx = i;
    }
  }

  if (bestIdx > 0) {
    var left = tokens.slice(0, bestIdx);
    var right = tokens.slice(bestIdx);
    return varianceBalancedBreak(left, maxC, minC, separator).concat(
      varianceBalancedBreak(right, maxC, minC, separator)
    );
  }

  // 无法再分割，返回整行
  return [tokens.join(separator)];
}

/**
 * 计算一组行的长度方差
 * @param {string[]} lines
 * @returns {number} 方差值
 */
export function computeVariance(lines) {
  if (!lines || lines.length <= 1) return 0;
  var lens = lines.map(function(l) { return l.replace(/\s/g, '').length; });
  var mean = lens.reduce(function(a, b) { return a + b; }, 0) / lens.length;
  var variance = lens.reduce(function(sum, l) { return sum + (l - mean) * (l - mean); }, 0) / lens.length;
  return variance;
}
