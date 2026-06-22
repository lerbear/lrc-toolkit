/**
 * 断句参数配置
 * 所有断句相关的可配置常量集中管理
 */

export const SEGMENT_CONFIG = {
  // 通用参数
  maxChars: 35,        // 单行最大字符数
  minChars: 20,        // 单行最小字符数（分割点搜索下限）
  shortLineThreshold: 8, // 短行阈值（字符数低于此值视为短行）
  shortLineTimeGap: 2000, // 短行合并的最大时间间隔（ms）

  // 日语参数
  ja: {
    maxChars: 35,
    minChars: 20,
    chunkSize: 2000,   // 大文本分块大小
  },

  // 英语参数
  en: {
    maxChars: 50,       // 单行最大字符数（适度放宽，避免过度拆分）
    minChars: 20,       // 单行最小字符数（分割点搜索下限）
    maxWords: 10,       // 单行最大单词数（备用路径使用）
    maxCurrentWords: 7, // 当前行超过此单词数时考虑换行（备用路径使用）
    shortThresholdWords: 4, // 短句阈值（单词数）
    singleSentenceLimitWords: 10, // 单句超过此单词数时强制拆分（备用路径使用）
    timeGapMs: 2500,    // 两句间时间间隔超过此值时强制拆分（对齐非插件版 Python）
  },

  // 方差平衡算法参数
  variance: {
    wGrammar: 1.0,     // 语法得分权重
    wVisual: 2.0,      // 视觉方差惩罚权重
    scoreSentenceEnd: 100,  // 句号/感叹号得分
    scoreComma: 80,     // 逗号得分
    scoreSemicolon: 50,  // 分号/冒号得分
    scoreInRange: 30,   // 在 min~max 范围内的加分
  },

  // 英语启发式断句
  enHeuristic: {
    breakBefore: new Set([
      'and', 'but', 'or', 'so', 'because', 'however', 'although', 'while',
      'which', 'that', 'who', 'whom', 'whose', 'where', 'when', 'if',
      'than', 'with', 'from', 'into', 'after', 'before', 'during', 'without'
    ]),
    phrasalVerbs: new Set([
      'give up', 'look for', 'run out', 'go on', 'carry out', 'find out',
      'turn on', 'turn off', 'put on', 'take off', 'work out', 'set up'
    ]),
  },
};
