// ============================================================
// subtitle-segment-annotate.js - re-export 共享层解析适配链（过渡期兼容）
// 消费方已全迁 src/modules/subtitle-annotate-core.js，本文件最终态可删除
// ============================================================

export {
    segmentWithTokenizer,
    annotateVocab,
    convertLinesToSubtitlesData,
    tokenizeSubtitleLines as _tokenizeSubtitleLines,
} from '../../modules/subtitle-annotate-core.js';
