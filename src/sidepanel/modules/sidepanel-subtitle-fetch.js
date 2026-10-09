// ============================================================
// sidepanel-subtitle-fetch.js - barrel re-export（原文件改造后）
// ============================================================

export {
  _detectLangSimple,
  _kataToHira
} from './subtitle-text-utils.js';

export {
  _initAfterDataLoaded
} from './subtitle-init.js';

export {
  segmentWithTokenizer,
  annotateVocab,
  convertLinesToSubtitlesData,
  tokenizeSubtitleLines as _tokenizeSubtitleLines
} from '../../modules/subtitle-annotate-core.js';

export {
  processSubtitles,
  processXmlSubtitles,
  processBilibiliSubtitles,
  parseSubtitleText,
  parseSrtOrVtt,
  parseLrc,
  parseAss,
  parseTimeString,
  parseAssTime
} from './subtitle-format-parser.js';

export {
  _applyVerbatimLinesInSidepanel,
  _buildCharToVerbatimMap,
  _applyTranslationContent,
  loadSubtitleFromLrcText
} from './translation-apply.js';

export {
  getCaptionTracks,
  fetchJson3,
  fetchBilibiliSubtitleTracksFromApi,
  _normalizeLang,
  _isChineseLang,
  _trackLabel,
  loadWebSubtitles,
  loadYouTubeSubtitles
} from './caption-track-fetch.js';

export {
  showTrackSelector
} from './track-selector-ui.js';

export {
  _sidepanelMusicSource,
  performSidepanelMusicSearch,
  escapeHtmlSidepanel,
  loadMusicLyricOnlyInSidepanel
} from './music-search.js';

export {
  handleFileUpload,
  getFileExt,
  isMediaFile,
  isSubtitleFile,
  isVideoFile,
  handleLocalFileImport,
  openFileStore
} from './file-handling.js';
