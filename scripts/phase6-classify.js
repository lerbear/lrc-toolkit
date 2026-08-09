import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const MAP_PATH = join(__dirname, 'phase6-function-map.json');

const FORMERLY_MISSED = new Set([
  'performSidepanelMusicSearch',
  'renderStudyListBatch',
  'restoreOpenlistPairing',
  'getCurrentSourceId',
]);

const A_CLASS = {
  'sidepanel-chrome-bridge.js': [
    'downloadDict','clearDictCache','updateDictUI','lookupWord','setStatus',
    'syncToggleToStorage','loadAndApplyOptionsSettings','setupPopupManagement',
    '_escapeHtml','renderRecentWatchList','openRecentItem','initWordbookUI',
    'toggleStudyBookmark','_syncStudylistBookmarkState','getCurrentSourceId',
    'getSidepanelOpenListSettings','isOpenListSubtitleFile','openSidepanelOpenListBrowser',
    'navigateSidepanelOpenList','formatFileSizeSidepanel','loadSidepanelOpenListFile',
    'getOpenListSettings','saveOpenListSettings','initOpenListClient',
    'createOpenListBrowserModal','openListNavigate','updateOpenListSelectionInfo',
    'loadOpenListSelectedFiles','openOpenListBrowser','initLocalViewUI',
  ],
  'sidepanel-media-engine.js': [
    'mediaEngine','localMediaEngine','switchToLocalEngine','switchToYouTubeEngine',
    'executeInMainWorld','sendToTab','setupTimePolling','updatePlayState',
    'updateMediaInfo','handleMediaEnded','updateVolumeIcon','setPlaybackRate',
    'updateSliderBackground','updateUI',
  ],
  'sidepanel-subtitle-fetch.js': [
    'getCaptionTracks','fetchJson3','processSubtitles','processXmlSubtitles',
    'processBilibiliSubtitles','segmentWithTokenizer','annotateVocab',
    'convertLinesToSubtitlesData','_initAfterDataLoaded','showTrackSelector',
    '_trackLabel','_normalizeLang','_isChineseLang','loadWebSubtitles',
    'loadYouTubeSubtitles','handleFileUpload','handleLocalFileImport','openFileStore',
    'parseSubtitleText','parseSrtOrVtt','parseLrc','parseAss','parseTimeString',
    'parseAssTime','_detectLangSimple','_tokenizeSubtitleLines','_kataToHira',
    '_applyVerbatimLinesInSidepanel','_buildCharToVerbatimMap','_applyTranslationContent',
    'loadSubtitleFromLrcText','fetchBilibiliSubtitleTracksFromApi',
    'performSidepanelMusicSearch','escapeHtmlSidepanel','loadMusicLyricOnlyInSidepanel',
    'getFileExt','isMediaFile','isSubtitleFile','isVideoFile',
  ],
  'sidepanel-tab-migration.js': [
    'detectCompanionPlatform','isVideoUrlForPlatform','findCompanionVideoTab',
    'findYouTubeVideoTab','serializeCurrentState','deserializeAndApplyState',
    'migrateToTab','restoreOpenlistPairing',
  ],
  'sidepanel-cc-inject.js': [
    'activateCC','deactivateCC','toggleCC','updateCCSettings',
    'updateCCOverlayContent','bindGlobalCCSettings',
  ],
  'sidepanel-translate.js': [
    '_showTranslationStatus','translateAllSubtitles','_initTranslation',
  ],
};

const B_CLASS = [
  'toggleTheme','initTheme','toggleFullscreen','startControlsTimer','clearControlsTimer',
  'toggleSpeakerFilter','initSpeakerFilter','updateSpeakerVisibility','showTooltip',
  'hideTooltip','toggleTooltipBookmark','highlightSameWords','_detectMediaTypeForTooltip',
  'millisecondsToASS','millisecondsToSRT','millisecondsToLRC','showSubtitleExportMenu',
  'closeSubtitleMenu','showQuickExportMenu','closeQuickExportMenu','showCSVExportMenu',
  'closeCSVExportMenu','exportGenericSubtitles','exportCSV','exportRubyTxt',
  'exportStudylist','exportAsMarkdownNotes',
];

const C_CLASS = [
  '_renderSubtitleCards','initCards','renderNextBatch','setupIntersectionObserver',
  'renderUntilIndex','initSubtitles','toggleEditMode','saveEdit','parseAndSaveRubyText',
  'updateCardDOM','showPlayer','initDynamicTags','renderFilters','handleUserScroll','initGlobalScrollListeners',
  'findActiveLineIndex','updateCachedCards','_scrollToCardElement','scrollToCard',
  'clearAllHighlights','updateSubtitleHighlight','toggleRepeatMode','updateRepeatInfo',
  'setRepeatInterval','jumpToSentence','updateSelectedCard','showKeyboardIndicator',
  'toggleDrawer','switchTab','setupSidebarScrollListeners','generateOutline',
  'toggleSearchBox','toggleFocusMode','toggleFilterSection','renderStudyList',
  'renderStudyListBatch','setupStudyListObserver','initChapters','updateChapterStatus',
  'toggleChapterFilterMode','toggleChapterFilter','mapGlobalToFilteredProgress',
  'mapFilteredToGlobalTime','isInFilteredChapter',
];

const UTIL_KEEP = [
  'renderMarkdown','insertMarkdownSyntax','simpleMarkdown','escapeRegExp','debounce',
  'syncPiPBodyClasses',
];

const DELETE_CLASS = ['_log'];

const EXTRA_B = {
  'setRepeatFromToolbar': 'subtitle-navigate.js',
};

const EXTRA_C = {};

const C_MISSING_FROM_PHASE5 = new Set([
  'showPlayer','initDynamicTags','renderFilters','saveEdit',
  'parseAndSaveRubyText','handleUserScroll',
  'findActiveLineIndex','updateCachedCards','updateRepeatInfo',
  'setupSidebarScrollListeners',
  'toggleSearchBox','toggleFocusMode','toggleFilterSection','renderStudyList',
  'setupStudyListObserver','initChapters',
  'renderNextBatch','renderUntilIndex','setupIntersectionObserver',
  '_scrollToCardElement','jumpToSentence','showKeyboardIndicator','updateSelectedCard',
]);

const B_MISSING_FROM_PHASE5 = new Set([
  'exportStudylist','exportAsMarkdownNotes',
  'startControlsTimer','clearControlsTimer',
  'toggleSpeakerFilter','updateSpeakerVisibility','_detectMediaTypeForTooltip',
]);

const B_TARGET = {
  'toggleTheme':'theme-fullscreen.js','initTheme':'theme-fullscreen.js',
  'toggleFullscreen':'theme-fullscreen.js','startControlsTimer':'theme-fullscreen.js',
  'clearControlsTimer':'theme-fullscreen.js',
  'toggleSpeakerFilter':'speaker-filter.js','initSpeakerFilter':'speaker-filter.js',
  'updateSpeakerVisibility':'speaker-filter.js',
  'showTooltip':'tooltip-bookmark.js','hideTooltip':'tooltip-bookmark.js',
  'toggleTooltipBookmark':'tooltip-bookmark.js','highlightSameWords':'tooltip-bookmark.js',
  '_detectMediaTypeForTooltip':'tooltip-bookmark.js',
  'millisecondsToASS':'subtitle-export.js','millisecondsToSRT':'subtitle-export.js',
  'millisecondsToLRC':'subtitle-export.js','showSubtitleExportMenu':'subtitle-export.js',
  'closeSubtitleMenu':'subtitle-export.js','showQuickExportMenu':'subtitle-export.js',
  'closeQuickExportMenu':'subtitle-export.js','showCSVExportMenu':'subtitle-export.js',
  'closeCSVExportMenu':'subtitle-export.js','exportGenericSubtitles':'subtitle-export.js',
  'exportCSV':'subtitle-export.js','exportRubyTxt':'subtitle-export.js',
  'exportStudylist':'study-list.js','exportAsMarkdownNotes':'study-list.js',
};

const C_TARGET = {
  '_renderSubtitleCards':'subtitle-render.js','initCards':'card-management.js',
  'renderNextBatch':'card-management.js','setupIntersectionObserver':'card-management.js',
  'renderUntilIndex':'card-management.js','initSubtitles':'card-management.js',
  'toggleEditMode':'subtitle-render.js','saveEdit':'card-management.js',
  'parseAndSaveRubyText':'card-management.js','updateCardDOM':'card-management.js',
  'showPlayer':'card-management.js','initDynamicTags':'card-management.js',
  'renderFilters':'card-management.js',
  'initGlobalScrollListeners':'card-management.js','findActiveLineIndex':'subtitle-navigate.js',
  'updateCachedCards':'subtitle-navigate.js','_scrollToCardElement':'subtitle-navigate.js',
  'scrollToCard':'subtitle-navigate.js','clearAllHighlights':'subtitle-navigate.js',
  'updateSubtitleHighlight':'subtitle-navigate.js','toggleRepeatMode':'card-management.js',
  'updateRepeatInfo':'subtitle-navigate.js','setRepeatInterval':'card-management.js',
  'jumpToSentence':'subtitle-navigate.js','updateSelectedCard':'subtitle-navigate.js',
  'showKeyboardIndicator':'subtitle-navigate.js',
  'toggleDrawer':'subtitle-navigate.js','switchTab':'subtitle-navigate.js',
  'setupSidebarScrollListeners':'subtitle-navigate.js','generateOutline':'search-outline.js',
  'toggleSearchBox':'search-outline.js','toggleFocusMode':'search-outline.js',
  'toggleFilterSection':'search-outline.js',
  'renderStudyList':'study-list.js','renderStudyListBatch':'study-list.js',
  'setupStudyListObserver':'study-list.js',
  'initChapters':'search-outline.js','updateChapterStatus':'search-outline.js',
  'toggleChapterFilterMode':'search-outline.js','toggleChapterFilter':'search-outline.js',
  'mapGlobalToFilteredProgress':'search-outline.js','mapFilteredToGlobalTime':'search-outline.js',
  'isInFilteredChapter':'search-outline.js',
};

function main() {
  const data = JSON.parse(readFileSync(MAP_PATH, 'utf8'));
  const funcs = data.functions;
  const byName = new Map();
  for (const f of funcs) {
    if (!byName.has(f.name)) byName.set(f.name, []);
    byName.get(f.name).push(f);
  }
  for (const f of funcs) {
    f.isFormerlyMissed = FORMERLY_MISSED.has(f.name);
    f.category = null;
    f.targetModule = null;
  }
  for (const f of funcs) {
    if (f.windowMountKind === 'windowRef') {
      f.category = 'windowRef';
      f.targetModule = null;
    }
  }

  const classify = (name, category, targetModule) => {
    const entries = byName.get(name);
    if (!entries) {
      console.warn(`WARN: function "${name}" not found in AST map`);
      return false;
    }
    for (const f of entries) {
      f.category = category;
      f.targetModule = targetModule;
    }
    return true;
  };

  let aCount = 0, bCount = 0, cCount = 0, uCount = 0, dCount = 0;
  for (const [mod, names] of Object.entries(A_CLASS)) {
    for (const n of names) {
      if (classify(n, 'A', mod)) aCount++;
    }
  }
  for (const n of B_CLASS) {
    if (B_MISSING_FROM_PHASE5.has(n)) {
      if (classify(n, 'util', 'app.js')) uCount++;
    } else if (classify(n, 'B', B_TARGET[n] || 'unknown')) bCount++;
  }
  for (const [n, mod] of Object.entries(EXTRA_B)) {
    if (classify(n, 'B', mod)) bCount++;
  }
  for (const n of C_CLASS) {

    if (C_MISSING_FROM_PHASE5.has(n)) {
      if (classify(n, 'util', 'app.js')) uCount++;
    } else if (classify(n, 'C', C_TARGET[n] || 'unknown')) cCount++;
  }
  for (const [n, mod] of Object.entries(EXTRA_C)) {
    if (classify(n, 'C', mod)) cCount++;
  }
  for (const n of UTIL_KEEP) {
    if (classify(n, 'util', 'app.js')) uCount++;
  }
  for (const n of DELETE_CLASS) {
    if (classify(n, 'delete', 'state.js')) dCount++;
  }

  const unclassified = funcs.filter((f) => !f.category);
  console.log(`Classified: A=${aCount}, B=${bCount}, C=${cCount}, util=${uCount}, delete=${dCount}, total=${aCount+bCount+cCount+uCount+dCount}`);
  console.log(`Unclassified: ${unclassified.length}`);
  if (unclassified.length > 0) {
    console.log('Unclassified functions:');
    for (const f of unclassified) {
      console.log(`  ${f.name} (line ${f.startLine}, kind ${f.kind}, windowMounted=${f.isWindowMounted})`);
    }
  }

  data.classificationSummary = {
    aClass: aCount, bClass: bCount, cClass: cCount, util: uCount,
    unclassified: unclassified.length,
    aByModule: Object.fromEntries(
      Object.entries(A_CLASS).map(([k, v]) => [k, v.length])
    ),
  };

  writeFileSync(MAP_PATH, JSON.stringify(data, null, 2), 'utf8');
  console.log(`Updated: ${MAP_PATH}`);

  if (unclassified.length > 0) {
    console.error(`ERROR: ${unclassified.length} functions unclassified`);
    process.exit(1);
  }
  console.log('All functions classified successfully.');
}

main();