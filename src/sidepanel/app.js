import { parseJson3, detectLanguage, segmentJapaneseSubtitles, segmentJapaneseSubtitlesAsync, segmentEnglishSubtitles, segmentSubtitlesUnified } from '../modules/subtitle-processor.js';
import { createSubtitleCard, formatTime, downloadFile, POS_COLORS, JLPT_COLORS } from '../modules/ui-utils.js';
import { DictManager } from '../modules/dict-manager.js';
import { subtitleSegmenter } from '../modules/subtitle-segmenter.js';
import { OpenListClient } from '../modules/openlist-client.js';
import * as LearningDB from '../modules/learning-db.js';
import * as NetEaseAPI from '../modules/netease-api.js';
import * as QQMusicAPI from '../modules/qqmusic-api.js';
import * as KugouAPI from '../modules/kugou-api.js';
import { Wordbook } from '../modules/wordbook.js';
import { initSelectionToolbar } from '../modules/selection-toolbar.js';
import { BATCH_SIZE, MAX_CARDS, COLOR_PALETTE, SCROLL_LOCK_TIME, SCROLL_THROTTLE, TIMING, RERENDER_COOLDOWN, filterState, posColors } from '../modules/constants.js';
import { renderMarkdown, insertMarkdownSyntax, simpleMarkdown, escapeRegExp, debounce } from '../modules/utils.js';
import { initTheme, toggleFullscreen, toggleTheme } from '../player/modules/theme-fullscreen.js';
import { _renderSubtitleCards, toggleEditMode } from '../player/modules/subtitle-render.js';
import { initCards, initGlobalScrollListeners, initSubtitles, setRepeatInterval, toggleRepeatMode, updateCardDOM } from '../player/modules/card-management.js';
import { clearAllHighlights, scrollToCard, setRepeatFromToolbar, switchTab, toggleDrawer, updateSubtitleHighlight, initSubtitleNavigate } from '../player/modules/subtitle-navigate.js';
import { generateOutline, isInFilteredChapter, mapFilteredToGlobalTime, mapGlobalToFilteredProgress, toggleChapterFilter, toggleChapterFilterMode, updateChapterStatus, initSearchOutline } from '../player/modules/search-outline.js';
import { hideTooltip, highlightSameWords, showTooltip, toggleTooltipBookmark } from '../player/modules/tooltip-bookmark.js';
import { initSpeakerFilter } from '../player/modules/speaker-filter.js';
import { millisecondsToSRT } from '../modules/subtitle-export.js';
import { renderStudyListBatch } from '../modules/study-list.js';
import { AppState, AppConstants, _log, _warn } from '../modules/state.js';
import { mediaEngine, localMediaEngine, switchToLocalEngine, switchToYouTubeEngine, executeInMainWorld, sendToTab, updateUI, updatePlayState, updateSliderBackground, updateMediaInfo, handleMediaEnded, updateVolumeIcon, setPlaybackRate, setupTimePolling as initMediaEngine, _currentEngineType, playBtn, seekBar, currentTimeEl, volumeIcon } from './modules/sidepanel-media-engine.js';
import { getCaptionTracks, fetchJson3, processSubtitles, processXmlSubtitles, processBilibiliSubtitles, segmentWithTokenizer, annotateVocab, convertLinesToSubtitlesData, _initAfterDataLoaded, fetchBilibiliSubtitleTracksFromApi, performSidepanelMusicSearch, escapeHtmlSidepanel, loadMusicLyricOnlyInSidepanel, _applyVerbatimLinesInSidepanel, _buildCharToVerbatimMap, _kataToHira, _applyTranslationContent, loadSubtitleFromLrcText, _normalizeLang, _isChineseLang, _trackLabel, showTrackSelector, loadWebSubtitles, loadYouTubeSubtitles, handleFileUpload, getFileExt, isMediaFile, isSubtitleFile, isVideoFile, openFileStore, parseSubtitleText, _tokenizeSubtitleLines, _detectLangSimple, parseSrtOrVtt, parseLrc, parseAss, parseTimeString, parseAssTime, _sidepanelMusicSource } from './modules/sidepanel-subtitle-fetch.js';
import { toggleCC } from './modules/sidepanel-cc-inject.js';
import { setMediaEngine } from '../player/modules/media-engine.js';
import { detectCompanionPlatform, isVideoUrlForPlatform, findCompanionVideoTab, findYouTubeVideoTab, serializeCurrentState, deserializeAndApplyState, migrateToTab, restoreOpenlistPairing } from './modules/sidepanel-tab-migration.js';
import { _showTranslationStatus, translateAllSubtitles, handleTranslateButtonClick, _initTranslation as initTranslate } from './modules/sidepanel-translate.js';
import { getCurrentSourceId, toggleStudyBookmark, initWordbookUI, _syncStudylistBookmarkState, lookupWord, setupPopupManagement, _escapeHtml, renderRecentWatchList, openRecentItem, syncToggleToStorage, loadAndApplyOptionsSettings, getSidepanelOpenListSettings, isOpenListSubtitleFile, openSidepanelOpenListBrowser, navigateSidepanelOpenList, formatFileSizeSidepanel, loadSidepanelOpenListFile, getOpenListSettings, saveOpenListSettings, initOpenListClient, createOpenListBrowserModal, openListNavigate, updateOpenListSelectionInfo, loadOpenListSelectedFiles, openOpenListBrowser, initLocalViewUI, setStatus, downloadDict, clearDictCache, updateDictUI, dictManager, initChromeMessageListener, _sidepanelOpenListClient, _sidepanelOpenListPath, _sidepanelOpenListSelectedFile, _openListCurrentPath, _openListSelectedFiles } from './modules/sidepanel-chrome-bridge.js';
import { OPTIONS_STORAGE_KEY, state, LANG_FLAGS, MEDIA_EXTENSIONS, SUBTITLE_EXTENSIONS, FILE_STORE_DB, FILE_STORE_OBJ, SKIP_POS_JA, SKIP_WORDS_JA, subtitlesContainer, setSubtitlesContainer } from './modules/sidepanel-shared.js';

// ============================================================
// Constants (inlined from state.js)
// State (inlined from state.js, converted to module-level vars)
// ============================================================

let activeCardEl = null;


// ============================================================
// mediaEngine - YouTube Player API Adapter
// localMediaEngine - HTML5 Audio/Video Player Adapter
// ============================================================

window.addEventListener('pagehide', () => {
    if (localMediaEngine._currentSourceId && localMediaEngine._currentTime > 0) {
        LearningDB.putRecord({
            source_id: localMediaEngine._currentSourceId,
            position: localMediaEngine._currentTime,
            duration: localMediaEngine._duration,
        }).catch(() => {});
    }
});

// ============================================================
// Active Engine Switching
// ============================================================


// ============================================================
// Helper: executeInMainWorld (standalone, for non-mediaEngine use)
// DOMAIN: Theme / Fullscreen
// ============================================================
document.addEventListener('fullscreenchange', () => {
    const body = document.body;
    if (document.fullscreenElement) {
        body.classList.add('fullscreen-mode');
        body.classList.add('show-controls');
        startControlsTimer();
    } else {
        body.classList.remove('fullscreen-mode');
        body.classList.remove('show-controls');
        clearControlsTimer();
    }
});

function startControlsTimer() {
    clearTimeout(AppState.controlsTimer);
    document.body.classList.add('show-controls');
    AppState.controlsTimer = setTimeout(() => {
        if (document.fullscreenElement) {
            document.body.classList.remove('show-controls');
        }
    }, 3000);
}

function clearControlsTimer() {
    clearTimeout(AppState.controlsTimer);
}

// ============================================================

// DOMAIN: YouTube Interaction (Extension-specific)
// DOMAIN: Subtitle Processing (Extension-specific)
// ============================================================

// ============================================================
// DOMAIN: Subtitle Rendering
// DOMAIN: Translation
// DOMAIN: Container Migration (Sidebar ↔ Tab)
// DOMAIN: App Init / After Data Loaded
// ============================================================

export function showPlayer() {
    const welcomeScreen = document.getElementById('welcome-screen');
    const subtitlesContainerEl = document.getElementById('subtitles-container');
    const playerFooter = document.getElementById('player-footer');
    if (welcomeScreen) welcomeScreen.style.display = 'none';
    if (subtitlesContainerEl) subtitlesContainerEl.style.display = 'block';
    if (playerFooter) playerFooter.style.display = 'block';

    // 根据当前语言动态设置 html lang，让 CSS 语言选择器生效
    if (AppState.currentLanguage) {
        document.documentElement.lang = AppState.currentLanguage === 'ja' ? 'ja' : 'en';
    }
}

// ============================================================
// DOMAIN: Dynamic Tags / Filters
// ============================================================
export function initDynamicTags() {
    if (!AppState.subtitlesData) return;

    const typeSet = new Set();
    const levelSet = new Set();
    AppState.subtitlesData.forEach(line => {
        if (line.words) {
            line.words.forEach(w => {
                if (w.is_vocab) {
                    if (w.vocab_type) typeSet.add(w.vocab_type);
                    if (w.vocab_level) levelSet.add(w.vocab_level);
                }
            });
        }
    });
    AppState.allTypes = Array.from(typeSet).sort();
    AppState.allLevels = Array.from(levelSet).sort();

    filterState.type = new Set(AppState.allTypes);
    filterState.level = new Set(AppState.allLevels);

    const styleId = 'dynamic-tag-styles';
    let styleEl = document.getElementById(styleId);
    if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = styleId;
        document.head.appendChild(styleEl);
    }

    let cssRules = '';
    AppState.allLevels.forEach((tag, index) => {
        const color = COLOR_PALETTE[index % COLOR_PALETTE.length];
        const safeTag = tag.replace(/"/g, '\\"');
        cssRules += `.word[data-level="${safeTag}"] { --marker-color: ${color}; }`;
        cssRules += `body.mask-mode.unmask-tag-${index} .word.ai-vocab[data-level="${safeTag}"] .surface, body.mask-mode.unmask-tag-${index} .word.ai-vocab[data-level="${safeTag}"] .reading { color: inherit !important; }`;
    });
    styleEl.textContent = cssRules;

    renderFiltersSidepanel();
}

export function renderFiltersSidepanel() {
    const typeContainer = document.getElementById('filter-type-container');
    const levelContainer = document.getElementById('filter-level-container');

    if (typeContainer && AppState.allTypes.length > 0) {
        let html = '<span class="filter-label">类型</span>';
        AppState.allTypes.forEach(type => {
            const checked = filterState.type.has(type) ? 'checked' : '';
            html += `<label class="filter-chip"><input type="checkbox" ${checked} data-filter-type="${type}"><span>${type}</span></label>`;
        });
        typeContainer.innerHTML = html;

        typeContainer.querySelectorAll('input[data-filter-type]').forEach(input => {
            input.addEventListener('change', (e) => {
                if (e.target.checked) filterState.type.add(e.target.dataset.filterType);
                else filterState.type.delete(e.target.dataset.filterType);
                renderStudyList();
            });
        });
    }

    if (levelContainer && AppState.allLevels.length > 0) {
        let html = '<span class="filter-label">等级</span>';
        AppState.allLevels.forEach(level => {
            const checked = filterState.level.has(level) ? 'checked' : '';
            html += `<label class="filter-chip"><input type="checkbox" ${checked} data-filter-level="${level}"><span>${level}</span></label>`;
        });
        levelContainer.innerHTML = html;

        levelContainer.querySelectorAll('input[data-filter-level]').forEach(input => {
            input.addEventListener('change', (e) => {
                if (e.target.checked) filterState.level.add(e.target.dataset.filterLevel);
                else filterState.level.delete(e.target.dataset.filterLevel);
                renderStudyList();
            });
        });
    }

    // 收藏筛选
    const bookmarkContainer = document.getElementById('filter-bookmark-container');
    if (bookmarkContainer) {
        const checked = filterState.bookmarked ? 'checked' : '';
        bookmarkContainer.innerHTML = `<span class="filter-label">收藏</span><label class="filter-chip ${filterState.bookmarked ? 'active bookmark-active' : ''}"><input type="checkbox" ${checked} id="filter-bookmark-checkbox"><span>☆ 已收藏</span></label>`;

        const checkbox = bookmarkContainer.querySelector('#filter-bookmark-checkbox');
        if (checkbox) {
            checkbox.addEventListener('change', (e) => {
                filterState.bookmarked = e.target.checked;
                renderFiltersSidepanel();
            });
        }
    }
}

// ============================================================
// DOMAIN: Bookmark / Wordbook Integration
// ============================================================

;

// 监听单词本变更事件
document.addEventListener('wordbook:changed', () => {
    const studyItems = document.querySelectorAll('.study-item .study-bookmark-btn');
    studyItems.forEach(btn => {
        const word = btn.getAttribute('data-word');
        if (!word) return;
        const isNowBookmarked = Wordbook?.isBookmarked(word);
        const svg = btn.querySelector('svg');
        if (isNowBookmarked) {
            btn.classList.add('bookmarked');
            btn.title = '取消收藏';
            if (svg) svg.setAttribute('fill', 'currentColor');
        } else {
            btn.classList.remove('bookmarked');
            btn.title = '收藏';
            if (svg) svg.setAttribute('fill', 'none');
        }
    });
});

// 单词本 UI 事件绑定（兼容 ES module，不使用 onclick）

// 在 DOM 就绪后绑定
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initWordbookUI);
} else {
    initWordbookUI();
}

// ============================================================
// DOMAIN: Lazy Loading / Card Management
// ============================================================
function renderNextBatch() {
    if (AppState.renderedEndIndex >= AppState.allCardElements.length) return;

    const fragment = document.createDocumentFragment();
    const endIndex = Math.min(AppState.renderedEndIndex + BATCH_SIZE, AppState.allCardElements.length);

    for (let i = AppState.renderedEndIndex; i < endIndex; i++) {
        fragment.appendChild(AppState.allCardElements[i]);
    }
    AppState.renderedEndIndex = endIndex;

    if (AppState.scrollSentinel) AppState.scrollSentinel.remove();
    subtitlesContainer.appendChild(fragment);

    const currentCards = subtitlesContainer.querySelectorAll('.subtitle-card');
    if (currentCards.length > MAX_CARDS + 50) {
        const toRemove = currentCards.length - MAX_CARDS;
        let removedCount = 0;
        for (let i = 0; i < currentCards.length && removedCount < toRemove; i++) {
            const card = currentCards[i];
            if (card && !card.classList.contains('scroll-sentinel') && !card.classList.contains('active')) {
                card.remove();
                removedCount++;
            }
        }
    }

    if (AppState.renderedEndIndex < AppState.allCardElements.length) {
        AppState.scrollSentinel = document.createElement('div');
        AppState.scrollSentinel.className = 'scroll-sentinel';
        AppState.scrollSentinel.style.height = '20px';
        AppState.scrollSentinel.style.width = '100%';
        subtitlesContainer.appendChild(AppState.scrollSentinel);
        if (AppState.observer) AppState.observer.observe(AppState.scrollSentinel);
    }
}

function setupIntersectionObserver() {
    if (AppState.observer) AppState.observer.disconnect();
    AppState.observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) renderNextBatch();
        });
    }, { root: subtitlesContainer, rootMargin: '400px' });
    if (AppState.scrollSentinel) AppState.observer.observe(AppState.scrollSentinel);
}

function renderUntilIndex(index) {
    while (AppState.renderedEndIndex <= index && AppState.renderedEndIndex < AppState.allCardElements.length) {
        renderNextBatch();
    }
}

// ============================================================
// DOMAIN: Init Subtitles (Event Delegation)
// DOMAIN: Edit Mode
// ============================================================
function saveEdit(lineIndex, rubyText, noteText) {
    const lineData = AppState.subtitlesData[lineIndex];
    parseAndSaveRubyText(lineIndex, rubyText);

    const lines = noteText.split('\n').filter(line => line.trim() !== '');
    if (lines.length > 0) {
        lineData.translation = lines[0];
        if (lines.length > 1) lineData.notes = lines.slice(1).join('\n');
        else lineData.notes = '';
    } else {
        lineData.translation = '';
        lineData.notes = '';
    }

    updateCardDOM(lineIndex);
}

function parseAndSaveRubyText(lineIndex, rubyText) {
    const lineData = AppState.subtitlesData[lineIndex];
    lineData.words.forEach(word => { word.reading = ""; });

    let remainingText = rubyText.trim();
    for (let i = 0; i < lineData.words.length; i++) {
        const word = lineData.words[i];
        const surface = word.surface;
        remainingText = remainingText.trim();

        if (remainingText.startsWith(surface)) {
            remainingText = remainingText.substring(surface.length);
            const nextOpenBracket = remainingText.trim().indexOf('[');

            if (nextOpenBracket === 0) {
                remainingText = remainingText.trim();
                const closeBracket = remainingText.indexOf(']');
                if (closeBracket !== -1) {
                    const newReading = remainingText.substring(1, closeBracket);
                    word.reading = newReading;
                    word.need_annotation = true;
                    remainingText = remainingText.substring(closeBracket + 1);
                }
            } else {
                word.need_annotation = false;
            }
        }
    }
}

// ============================================================
// DOMAIN: Player Controls
// ============================================================


if (playBtn) {
    playBtn.addEventListener('click', function () {
        mediaEngine.togglePlay();
    });
}

initSubtitleNavigate({ playbackPort: mediaEngine });
initSearchOutline({ playbackPort: mediaEngine });

if (seekBar) {
    seekBar.addEventListener('input', function () {
        console.log('[SeekDiagnose] seekBar input', { value: this.value, hasMedia: mediaEngine.hasMedia(), duration: mediaEngine.getDuration() });
        if (mediaEngine.hasMedia()) {
            const duration = mediaEngine.getDuration();
            if (duration > 0) {
                const time = mapFilteredToGlobalTime(this.value);
                console.log('[SeekDiagnose] seeking to', { time, barValue: this.value, duration });
                mediaEngine.setCurrentTime(time);
                if (currentTimeEl) currentTimeEl.textContent = formatTime(time);
                updateSliderBackground(this.value);
                AppState.autoScrollEnabled = true;
                AppState.userScrolling = false;
                if (AppState.scrollTimeout) clearTimeout(AppState.scrollTimeout);
                updateSubtitleHighlight();
            }
        }
    });
}

// ============================================================
// DOMAIN: Volume Control
// ============================================================
const volumeSlider = document.getElementById('volume-slider');
const muteBtn = document.getElementById('mute-btn');


if (volumeSlider) {
    volumeSlider.addEventListener('input', function () {
        AppState.isMutedByMask = false;
        const val = parseFloat(this.value);
        mediaEngine.setVolume(val);
        const isZero = (val === 0);
        mediaEngine.setMuted(isZero);
        if (val > 0) AppState.lastVolume = val;
        updateVolumeIcon(val, isZero);
    });
}

if (muteBtn) {
    muteBtn.addEventListener('click', function () {
        AppState.isMutedByMask = false;
        const isMuted = mediaEngine.getMuted();
        if (isMuted) {
            mediaEngine.setMuted(false);
            let currentVol = mediaEngine.getVolume();
            if (currentVol === 0) {
                currentVol = (AppState.lastVolume > 0) ? AppState.lastVolume : 0.5;
                mediaEngine.setVolume(currentVol);
            }
            if (volumeSlider) volumeSlider.value = currentVol;
            updateVolumeIcon(currentVol, false);
        } else {
            mediaEngine.setMuted(true);
            if (volumeSlider) volumeSlider.value = 0;
            updateVolumeIcon(0, true);
        }
    });
}

// ============================================================
// DOMAIN: Playback Rate
// ============================================================

const speedSlider = document.getElementById('speed-slider');
const speedVal = document.getElementById('speed-val');

if (speedSlider) {
    speedSlider.addEventListener('input', function () {
        const val = parseFloat(this.value);
        setPlaybackRate(val);
        if (speedVal) speedVal.textContent = val.toFixed(1) + 'x';
    });
}

const resetSpeedBtn = document.getElementById('reset-speed-btn');
if (resetSpeedBtn) {
    resetSpeedBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (speedSlider) {
            speedSlider.value = 1.0;
            setPlaybackRate(1.0);
            if (speedVal) speedVal.textContent = '1.0x';
        }
    });
}

// ============================================================
// DOMAIN: Font Size / Width Controls
// ============================================================
const fontSizeSlider = document.getElementById('font-size-slider-display');
document.documentElement.style.setProperty('--card-scale', fontSizeSlider ? fontSizeSlider.value : 1.0);

if (fontSizeSlider) {
    const fontSizeValue = document.getElementById('font-size-value-display');
    fontSizeSlider.addEventListener('input', function () {
        document.documentElement.style.setProperty('--card-scale', this.value);
        if (fontSizeValue) fontSizeValue.textContent = parseFloat(this.value).toFixed(1);
    });
    if (fontSizeValue) fontSizeValue.textContent = parseFloat(fontSizeSlider.value).toFixed(1);
}

const resetFontSizeBtn = document.getElementById('reset-font-size-btn-display');
if (resetFontSizeBtn) {
    resetFontSizeBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (fontSizeSlider) {
            fontSizeSlider.value = 1.0;
            document.documentElement.style.setProperty('--card-scale', '1.0');
            const fontSizeValue = document.getElementById('font-size-value-display');
            if (fontSizeValue) fontSizeValue.textContent = '1.0';
        }
    });
}

const widthSlider = document.getElementById('width-slider-display');
const widthValue = document.getElementById('width-value-display');

if (widthSlider) {
    function updateWidth(val) {
        document.documentElement.style.setProperty('--card-max-width', val + 'px');
        if (widthValue) widthValue.textContent = val + 'px';
    }
    widthSlider.addEventListener('input', function () { updateWidth(this.value); });
    updateWidth(widthSlider.value);
}

const resetWidthBtn = document.getElementById('reset-width-btn-display');
if (resetWidthBtn) {
    resetWidthBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (widthSlider) {
            widthSlider.value = 800;
            document.documentElement.style.setProperty('--card-max-width', '800px');
            if (widthValue) widthValue.textContent = '800px';
        }
    });
}

// ============================================================
// DOMAIN: Display Settings (Checkboxes)
// ============================================================
const syncPiPBodyClasses = () => {};

const showRubyCheckbox = document.getElementById('show-ruby-checkbox');
const showTranslationCheckbox = document.getElementById('show-translation-checkbox');
const showNotesCheckbox = document.getElementById('show-notes-checkbox');
const showPosColorCheckbox = document.getElementById('show-pos-color-checkbox');
const showUnderlineCheckbox = document.getElementById('show-underline-checkbox');
const showHighlightCheckbox = document.getElementById('show-highlight-checkbox');
const recitationMaskCheckbox = document.getElementById('recitation-mask-checkbox');
const maskShowReadingCheckbox = document.getElementById('mask-show-reading-checkbox');

if (showRubyCheckbox) showRubyCheckbox.addEventListener('change', function () { document.body.classList.toggle('hide-ruby', !this.checked); syncToggleToStorage('showRuby', this.checked); });
if (showTranslationCheckbox) showTranslationCheckbox.addEventListener('change', function () { document.body.classList.toggle('hide-translation', !this.checked); syncToggleToStorage('showTranslation', this.checked); });
if (showNotesCheckbox) showNotesCheckbox.addEventListener('change', function () { document.body.classList.toggle('hide-notes', !this.checked); syncToggleToStorage('showNotes', this.checked); });
if (showPosColorCheckbox) showPosColorCheckbox.addEventListener('change', function () { document.body.classList.toggle('hide-pos-color', !this.checked); syncToggleToStorage('showPosColor', this.checked); });
if (showUnderlineCheckbox) showUnderlineCheckbox.addEventListener('change', function () { document.body.classList.toggle('hide-underline', !this.checked); syncToggleToStorage('showUnderline', this.checked); });
if (showHighlightCheckbox) showHighlightCheckbox.addEventListener('change', function () { document.body.classList.toggle('hide-highlight', !this.checked); syncToggleToStorage('showHighlight', this.checked); });
if (recitationMaskCheckbox) recitationMaskCheckbox.addEventListener('change', function () { document.body.classList.toggle('recitation-mode', this.checked); });
if (maskShowReadingCheckbox) maskShowReadingCheckbox.addEventListener('change', function () { document.body.classList.toggle('mask-show-reading', this.checked); syncToggleToStorage('maskShowReading', this.checked); });

// ============================================================
// DOMAIN: Scroll / Highlight
// ============================================================
const handleUserScroll = () => {
    if (AppState.ignoreNextScroll) return;
    if (AppState.autoScrollEnabled) {
        AppState.autoScrollEnabled = false;
        AppState.userScrolling = true;
        clearTimeout(AppState.scrollTimeout);
        AppState.scrollTimeout = setTimeout(() => {
            AppState.autoScrollEnabled = true;
            AppState.userScrolling = false;
        }, SCROLL_LOCK_TIME);
    }
};

function findActiveLineIndex(currentTimeMs) {
    if (!Number.isFinite(currentTimeMs) || currentTimeMs < 0 || AppState.subtitlesData.length === 0) return -1;
    let lo = 0, hi = AppState.subtitlesData.length - 1, res = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (AppState.subtitlesData[mid].timestamp <= currentTimeMs) { res = mid; lo = mid + 1; }
        else hi = mid - 1;
    }
    return res;
}

function updateCachedCards() {
    AppState.cachedCards = Array.from(document.querySelectorAll(".subtitle-card"));
}

function _scrollToCardElement(cardEl) {
    if (!cardEl || !subtitlesContainer) return;
    if (!AppState.autoScrollEnabled || AppState.userScrolling) return;
    const now = Date.now();
    if (now - AppState.lastScrollTime < SCROLL_THROTTLE) return;
    AppState.lastScrollTime = now;

    const containerRect = subtitlesContainer.getBoundingClientRect();
    const visibleHeight = containerRect.height;
    const targetScrollTop = cardEl.offsetTop - (visibleHeight / 3);
    subtitlesContainer.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
}

// ============================================================
// DOMAIN: Repeat Mode
// ============================================================
const repeatBtn = document.getElementById('repeat-btn');

function updateRepeatInfo() {
    const repeatBadge = document.getElementById('repeat-timer-badge');
    const repeatStartEl = repeatBadge ? repeatBadge.querySelector('#repeat-start') : null;
    const repeatEndEl = repeatBadge ? repeatBadge.querySelector('#repeat-end') : null;

    if (repeatBadge && repeatStartEl && repeatEndEl) {
        repeatStartEl.textContent = formatTime(AppState.repeatStart / 1000);
        repeatEndEl.textContent = formatTime(AppState.repeatEnd / 1000);
    }
}

if (repeatBtn) repeatBtn.addEventListener("click", toggleRepeatMode);

// ============================================================
// DOMAIN: Sentence Navigation
// ============================================================
function jumpToSentence(direction) {
    if (!mediaEngine.hasMedia()) return;
    const duration = mediaEngine.getDuration();
    if (!duration || !AppState.subtitlesData) return;

    const currentTime = mediaEngine.getCurrentTime() * 1000;
    let currentIndex = -1;

    for (let i = 0; i < AppState.subtitlesData.length; i++) {
        if (currentTime >= AppState.subtitlesData[i].timestamp) {
            if (i === AppState.subtitlesData.length - 1 || currentTime < AppState.subtitlesData[i + 1].timestamp) {
                currentIndex = i;
                break;
            }
        }
    }

    if (AppState.filteredChapterIndex >= 0 || (filterState.selectedSpeakers && !AppState.isSpeakerMaskMode)) {
        const visibleIndices = [];
        for (let i = 0; i < AppState.subtitlesData.length; i++) {
            const line = AppState.subtitlesData[i];
            if (AppState.filteredChapterIndex >= 0) {
                const lineTime = line.timestamp / 1000;
                const lineEndTime = i < AppState.subtitlesData.length - 1 ? AppState.subtitlesData[i + 1].timestamp / 1000 : AppState.chapterEndTime;
                if (!isInFilteredChapter(lineTime, lineEndTime)) continue;
            }
            if (filterState.selectedSpeakers) {
                const spk = line.speaker || '-';
                if (!filterState.selectedSpeakers.has(spk) && !AppState.isSpeakerMaskMode) continue;
            }
            visibleIndices.push(i);
        }

        let visiblePosition = -1;
        for (let i = 0; i < visibleIndices.length; i++) {
            if (visibleIndices[i] === currentIndex) { visiblePosition = i; break; }
        }

        if (visiblePosition === -1) {
            if (direction === -1) {
                for (let i = currentIndex - 1; i >= 0; i--) {
                    if (visibleIndices.includes(i)) { visiblePosition = visibleIndices.indexOf(i); break; }
                }
            } else {
                for (let i = currentIndex + 1; i < AppState.subtitlesData.length; i++) {
                    if (visibleIndices.includes(i)) { visiblePosition = visibleIndices.indexOf(i); break; }
                }
            }
        }

        let targetPosition = visiblePosition + direction;
        if (targetPosition < 0) targetPosition = 0;
        if (targetPosition >= visibleIndices.length) targetPosition = visibleIndices.length - 1;

        const targetIndex = visibleIndices[targetPosition];
        const targetTime = AppState.subtitlesData[targetIndex].timestamp / 1000;
        mediaEngine.setCurrentTime(targetTime);
        updateSelectedCard(AppState.filteredChapterIndex >= 0 ? targetPosition : targetIndex);
    } else {
        let targetIndex = currentIndex + direction;
        if (targetIndex < 0) targetIndex = 0;
        if (targetIndex >= AppState.subtitlesData.length) targetIndex = AppState.subtitlesData.length - 1;
        const targetTime = AppState.subtitlesData[targetIndex].timestamp / 1000;
        mediaEngine.setCurrentTime(targetTime);
        updateSelectedCard(targetIndex);
    }
}

function updateSelectedCard(index) {
    if (index < 0) index = 0;
    const targetCards = AppState.cachedCards && AppState.cachedCards.length > 0 ? AppState.cachedCards : AppState.cards;
    if (index >= targetCards.length) index = targetCards.length - 1;
    AppState.currentCardIndex = index;
    const currentCard = targetCards[AppState.currentCardIndex];
    if (currentCard && subtitlesContainer) {
        const containerRect = subtitlesContainer.getBoundingClientRect();
        const targetScrollTop = currentCard.offsetTop - (containerRect.height / 2) + (currentCard.offsetHeight / 2);
        subtitlesContainer.scrollTo({ top: Math.max(0, targetScrollTop), behavior: "smooth" });
    }
}

const prevSentenceBtn = document.getElementById('prev-sentence-btn');
if (prevSentenceBtn) prevSentenceBtn.addEventListener('click', () => jumpToSentence(-1));

const nextSentenceBtn = document.getElementById('next-sentence-btn');
if (nextSentenceBtn) nextSentenceBtn.addEventListener('click', () => jumpToSentence(1));

// ============================================================
// DOMAIN: Keyboard Shortcuts
// ============================================================
const keyboardIndicator = document.getElementById("keyboard-indicator");

function showKeyboardIndicator() {
    AppState.keyboardControlActive = true;
    if (keyboardIndicator) {
        keyboardIndicator.classList.remove("hidden");
        if (AppState.keyboardIndicatorTimeout) clearTimeout(AppState.keyboardIndicatorTimeout);
        AppState.keyboardIndicatorTimeout = setTimeout(() => { keyboardIndicator.classList.add("hidden"); }, 3000);
    }
}

document.addEventListener("keydown", function (e) {
    const isInputFocused = e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA';

    if (e.ctrlKey && e.key === 'e') {
        e.preventDefault();
        toggleEditMode();
        return;
    }

    if (e.key === ' ') {
        if (isInputFocused) return;
        e.preventDefault();
        mediaEngine.togglePlay();
        return;
    }

    if (AppState.cards.length === 0) { initCards(); if (AppState.cards.length === 0) return; }
    if (!isInputFocused) showKeyboardIndicator();
    if (isInputFocused) return;

    switch (e.key) {
        case "ArrowUp":
            if (e.ctrlKey) {
                e.preventDefault();
                AppState.autoScrollEnabled = true; AppState.userScrolling = false;
                if (mediaEngine.hasMedia()) {
                    const currentTime = mediaEngine.getCurrentTime() * 1000;
                    for (let i = AppState.subtitlesData.length - 1; i >= 0; i--) {
                        if (AppState.subtitlesData[i].timestamp < currentTime - 1000) { mediaEngine.setCurrentTime(AppState.subtitlesData[i].timestamp / 1000); break; }
                    }
                }
            } else { e.preventDefault(); updateSelectedCard(AppState.currentCardIndex - 1); }
            break;
        case "ArrowDown":
            if (e.ctrlKey) {
                e.preventDefault();
                AppState.autoScrollEnabled = true; AppState.userScrolling = false;
                if (mediaEngine.hasMedia()) {
                    const currentTime = mediaEngine.getCurrentTime() * 1000;
                    for (let i = 0; i < AppState.subtitlesData.length; i++) {
                        if (AppState.subtitlesData[i].timestamp > currentTime + 1000) { mediaEngine.setCurrentTime(AppState.subtitlesData[i].timestamp / 1000); break; }
                    }
                }
            } else { e.preventDefault(); updateSelectedCard(AppState.currentCardIndex + 1); }
            break;
        case "ArrowLeft":
            e.preventDefault();
            AppState.autoScrollEnabled = true; AppState.userScrolling = false;
            if (mediaEngine.hasMedia()) {
                const currentTime = mediaEngine.getCurrentTime();
                mediaEngine.setCurrentTime(Math.max(0, currentTime - 5));
            }
            break;
        case "ArrowRight":
            e.preventDefault();
            AppState.autoScrollEnabled = true; AppState.userScrolling = false;
            if (mediaEngine.hasMedia()) {
                const currentTime = mediaEngine.getCurrentTime();
                const duration = mediaEngine.getDuration();
                mediaEngine.setCurrentTime(Math.min(duration, currentTime + 5));
            }
            break;
    }
});

// ============================================================
// DOMAIN: Drawer / Tabs
// ============================================================
function setupSidebarScrollListeners() {
    const dp = document.getElementById('drawer-panel');
    if (dp) {
        dp.addEventListener('scroll', () => {
            if (AppState.ignoreSidebarScroll) return;
            AppState.userScrollingSidebar = true;
        }, { passive: true });
    }
    ['tab-outline', 'tab-study'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('scroll', () => { if (AppState.ignoreSidebarScroll) return; AppState.userScrollingSidebar = true; }, { passive: true });
    });
}

setupSidebarScrollListeners();

const moreBtn = document.getElementById("more-btn");
if (moreBtn) moreBtn.addEventListener("click", () => toggleDrawer(true));

// ============================================================
// DOMAIN: Outline
// DOMAIN: Search
// ============================================================
const searchToggleBtn = document.getElementById('outline-search-toggle');
const outlineSearchInput = document.getElementById('outline-search-input');
const studySearchInput = document.getElementById('study-search-input');

if (searchToggleBtn) searchToggleBtn.addEventListener('click', () => toggleSearchBoxSidepanel('outline'));

if (outlineSearchInput) {
    outlineSearchInput.addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        const container = document.getElementById('outline-container');
        if (!container) return;
        container.querySelectorAll('.outline-item').forEach(item => {
            const text = item.textContent.toLowerCase();
            if (text.includes(query)) { item.style.display = ''; item.classList.remove('hidden'); }
            else { item.style.display = 'none'; item.classList.add('hidden'); }
        });
    });
}

if (studySearchInput) {
    studySearchInput.addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        AppState.currentSearchQuery = query;
        const container = document.getElementById('study-list');
        if (!container) return;

        const items = container.querySelectorAll('.outline-item');
        if (!query) {
            AppState.isSearching = false;
            items.forEach(item => { item.style.display = ''; item.classList.remove('hidden'); });
            return;
        }
        AppState.isSearching = true;

        const exactMatches = [];
        const partialMatches = [];
        for (let i = 0; i < AppState.studylistFilteredItems.length; i++) {
            const item = AppState.studylistFilteredItems[i];
            const vocabText = (item.vocab_prototype || item.surface || '').toLowerCase();
            if (vocabText === query) exactMatches.push(i);
            else if (vocabText.includes(query)) partialMatches.push(i);
        }
        const matchIndices = [...exactMatches, ...partialMatches];

        if (matchIndices.length === 0) {
            AppState.isSearching = false;
            items.forEach(item => { item.style.display = 'none'; item.classList.add('hidden'); });
            return;
        }

        const matchedLineIndices = new Set();
        matchIndices.forEach(idx => {
            const item = AppState.studylistFilteredItems[idx];
            if (item && item.lineIdx !== undefined) matchedLineIndices.add(item.lineIdx);
        });

        let visibleCount = 0;
        const shownLines = new Set();
        items.forEach(item => {
            const lineIdx = parseInt(item.getAttribute('data-line-idx'));
            let isMatch = matchedLineIndices.has(lineIdx);
            const vocabText = (item.textContent.split('\n')[0] || '').toLowerCase().trim();
            const isPartialMatch = isMatch && vocabText !== query;

            if (isMatch && isPartialMatch && shownLines.has(lineIdx)) {
                item.style.display = 'none'; item.classList.add('hidden');
            } else if (isMatch) {
                item.style.display = ''; item.classList.remove('hidden');
                if (isPartialMatch) shownLines.add(lineIdx);
                visibleCount++;
            } else {
                item.style.display = 'none'; item.classList.add('hidden');
            }
        });
        AppState.isSearching = false;
    });
}

document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();
        toggleDrawer(true);
        const outlineTabBtn = document.querySelector('.tab-btn[onclick*="outline"]');
        if (outlineTabBtn && !outlineTabBtn.classList.contains('active')) switchTab('outline', outlineTabBtn);
        toggleSearchBoxSidepanel('outline');
    }
});

export function toggleSearchBoxSidepanel(type) {
    const box = document.getElementById(type + '-search-box');
    if (box) {
        const isHidden = box.style.display === 'none' || getComputedStyle(box).display === 'none';
        box.style.display = isHidden ? 'flex' : 'none';
        if (isHidden) {
            const input = box.querySelector('input');
            if (input) input.focus();
        }
    }
}

export function toggleFocusModeSidepanel(btn, type) {
    if (btn) btn.classList.toggle('active');
}

export function toggleFilterSectionSidepanel() {
    const section = document.querySelector('.filter-section');
    if (section) section.style.display = section.style.display === 'none' ? 'block' : 'none';
}

// ============================================================
// DOMAIN: Tooltip / Vocab Highlight
// ============================================================
const tooltip = document.createElement('div');
tooltip.className = 'vocab-tooltip';
document.body.appendChild(tooltip);

// Tooltip 交互状态
let _tooltipVocabData = null;
let _tooltipHideTimer = null;

// 鼠标进入 tooltip 时取消隐藏
tooltip.addEventListener('mouseenter', () => {
    if (_tooltipHideTimer) {
        clearTimeout(_tooltipHideTimer);
        _tooltipHideTimer = null;
    }
});
tooltip.addEventListener('mouseleave', () => {
    hideTooltip();
});

/**
 * 切换 tooltip 中的收藏状态
 */
export function _detectMediaTypeForTooltip() {
    const stage = document.getElementById('stage');
    if (!stage) return 'text';
    if (stage.querySelector('video')) return 'video';
    if (stage.querySelector('audio')) return 'audio';
    return 'text';
}


// ============================================================
// DOMAIN: Study List
// ============================================================
export function renderStudyList() {
    const container = document.getElementById('study-list');
    if (!container) return;
    container.innerHTML = '';
    AppState.studylistRenderedCount = 0;
    AppState.studylistFilteredItems = [];

    if (!AppState.subtitlesData || AppState.subtitlesData.length === 0) return;

    const seen = new Map();
    for (let i = 0; i < AppState.subtitlesData.length; i++) {
        const line = AppState.subtitlesData[i];
        if (!line.words) continue;
        for (const word of line.words) {
            if (!word.isVocab && !word.is_vocab) continue;
            if (filterState.type.size > 0 && word.vocab_type && !filterState.type.has(word.vocab_type)) continue;
            if (filterState.level.size > 0 && word.vocab_level && !filterState.level.has(word.vocab_level)) continue;

            const key = word.vocab_prototype || word.dictionaryForm || word.surface;
            if (!seen.has(key)) {
                // 收藏筛选
                const bookmarkMatch = !filterState.bookmarked || (Wordbook?.isBookmarked(key));
                if (!bookmarkMatch) continue;

                seen.set(key, {
                    surface: word.surface,
                    vocab_prototype: word.dictionaryForm || word.vocab_prototype,
                    vocab_reading: word.vocabReading || word.vocab_reading || '',
                    vocab_meaning: word.vocabMeaning || word.vocab_meaning,
                    vocab_level: word.vocabLevel || word.vocab_level,
                    vocab_type: word.vocabType || word.vocab_type || 'word',
                    lineIdx: i,
                    timestamp: line.timestamp,
                    lineText: line.text,
                    pos: word.partOfSpeech || word.pos
                });
            }
        }
    }

    AppState.studylistFilteredItems = Array.from(seen.values());
    renderStudyListBatch(container);
    setupStudyListObserver(container);
}

function setupStudyListObserver(container) {
    if (AppState.studylistObserver) AppState.studylistObserver.disconnect();
    AppState.studylistObserver = new IntersectionObserver((entries) => {
        entries.forEach(entry => { if (entry.isIntersecting) renderStudyListBatch(container); });
    }, { root: container, rootMargin: '200px' });

    if (AppState.studylistSentinel) AppState.studylistSentinel.remove();
    AppState.studylistSentinel = document.createElement('div');
    AppState.studylistSentinel.className = 'study-sentinel';
    AppState.studylistSentinel.style.height = '10px';
    container.appendChild(AppState.studylistSentinel);
    AppState.studylistObserver.observe(AppState.studylistSentinel);
}

// ============================================================
// DOMAIN: Speaker Filter
// ============================================================
function toggleSpeakerFilter(speaker) {
    const container = document.getElementById('speaker-filter-dropdown');
    if (!container) return;

    if (speaker === '__ALL__') {
        const allSpeakers = new Set();
        AppState.subtitlesData.forEach(line => { if (line.speaker && line.speaker !== '-') allSpeakers.add(line.speaker); });
        allSpeakers.add('-');

        let isFull = true;
        allSpeakers.forEach(s => { if (!filterState.selectedSpeakers.has(s)) isFull = false; });
        if (isFull) filterState.selectedSpeakers.clear();
        else allSpeakers.forEach(s => filterState.selectedSpeakers.add(s));
    } else {
        if (filterState.selectedSpeakers.has(speaker)) filterState.selectedSpeakers.delete(speaker);
        else filterState.selectedSpeakers.add(speaker);
    }

    const items = container.querySelectorAll('.speaker-filter-item');
    const allSpeakersCheck = new Set();
    AppState.subtitlesData.forEach(line => { if (line.speaker && line.speaker !== '-') allSpeakersCheck.add(line.speaker); });
    allSpeakersCheck.add('-');

    let countSelected = 0;
    items.forEach(item => {
        const spk = item.dataset.speaker;
        const cb = item.querySelector('input');
        if (spk === '__ALL__') return;
        if (filterState.selectedSpeakers.has(spk)) { item.classList.add('active'); cb.checked = true; countSelected++; }
        else { item.classList.remove('active'); cb.checked = false; }
    });

    const allItem = container.querySelector('.speaker-filter-item[data-speaker="__ALL__"]');
    if (allItem) {
        const allCb = allItem.querySelector('input');
        if (countSelected === allSpeakersCheck.size) { allItem.classList.add('active'); allCb.checked = true; allCb.indeterminate = false; }
        else if (countSelected === 0) { allItem.classList.remove('active'); allCb.checked = false; allCb.indeterminate = false; }
        else { allItem.classList.remove('active'); allCb.checked = false; allCb.indeterminate = true; }
    }

    updateSpeakerVisibility();
}

function updateSpeakerVisibility() {
    if (!AppState.subtitlesData || !AppState.cachedCards.length) return;
    let lastSpeaker = null;

    AppState.cachedCards.forEach((card) => {
        const cardTimestamp = parseInt(card.getAttribute('data-timestamp'));
        const line = AppState.subtitlesData.find(line => line.timestamp === cardTimestamp);
        if (!line) return;
        const spk = line.speaker || '-';
        const isSelected = filterState.selectedSpeakers.has(spk);

        if (isSelected) {
            card.classList.remove('hidden-by-filter', 'speaker-masked');
            card.style.display = '';
            const existingTag = card.querySelector('.speaker-tag');
            if (existingTag) existingTag.remove();
            card.classList.remove('has-tag');

            if (AppState.showSpeakerTags && spk !== '-' && spk !== lastSpeaker) {
                const tag = document.createElement('div');
                tag.className = 'speaker-tag';
                tag.textContent = spk;
                card.appendChild(tag);
                card.classList.add('has-tag');
                lastSpeaker = spk;
            } else if (spk === '-') { lastSpeaker = '-'; } else { lastSpeaker = spk; }
        } else {
            if (AppState.isSpeakerMaskMode) {
                card.classList.remove('hidden-by-filter');
                card.style.display = '';
                card.classList.add('speaker-masked');
                const existingTag = card.querySelector('.speaker-tag');
                if (existingTag) existingTag.remove();
                card.classList.remove('has-tag');
                if (AppState.showSpeakerTags && spk !== '-' && spk !== lastSpeaker) {
                    const tag = document.createElement('div');
                    tag.className = 'speaker-tag';
                    tag.textContent = spk;
                    card.appendChild(tag);
                    card.classList.add('has-tag');
                    lastSpeaker = spk;
                } else if (spk === '-') { lastSpeaker = '-'; } else { lastSpeaker = spk; }
            } else {
                card.classList.add('hidden-by-filter');
                card.style.display = 'none';
                card.classList.remove('speaker-masked', 'has-tag');
            }
        }
    });
}

// ============================================================
// DOMAIN: Chapter
// ============================================================
export function initChapters() {
    const chapterBtn = document.getElementById('chapter-btn');
    const chapterPopup = document.getElementById('chapter-popup');
    const chapterList = document.getElementById('chapter-list-container');

    if (AppState.chaptersData && AppState.chaptersData.length > 0 && chapterList) {
        chapterList.innerHTML = '';
        AppState.chaptersData.forEach((chapter, index) => {
            const title = chapter.title || "Chapter";
            let timeSec = 0;
            if (typeof chapter.time === 'number') timeSec = chapter.time;
            else if (typeof chapter.time === 'string') {
                const parts = chapter.time.split(':');
                if (parts.length === 2) timeSec = parseInt(parts[0]) * 60 + parseFloat(parts[1]);
                else if (parts.length === 3) timeSec = parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseFloat(parts[2]);
                else timeSec = parseFloat(chapter.time);
            }
            chapter._parsedTime = timeSec;

            const item = document.createElement('div');
            item.className = 'popup-item chapter-item';
            item.setAttribute('data-index', index);
            item.style.cursor = 'pointer';
            item.style.justifyContent = 'flex-start';
            item.style.padding = '8px 10px';
            item.innerHTML = `<span class="chapter-title" style="font-size: 13px; color: #333; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${title}</span>`;

            item.addEventListener('click', (e) => {
                e.stopPropagation();
                if (AppState.isChapterFilterMode) toggleChapterFilter(index);
                else { mediaEngine.seekTo(timeSec); mediaEngine.play(); }
                if (chapterPopup) chapterPopup.classList.remove('show');
            });

            chapterList.appendChild(item);
        });

        const chapterStatusText = document.getElementById('chapter-status-text');
        if (chapterStatusText) chapterStatusText.textContent = `1/${AppState.chaptersData.length}`;
    }

    if (chapterBtn && chapterPopup) {
        chapterBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const wasVisible = chapterPopup.classList.contains('show');
            document.querySelectorAll('.popup-menu').forEach(p => { p.classList.remove('show'); });
            if (!wasVisible) {
                chapterPopup.classList.add('show');
                const activeItem = chapterList?.querySelector('.active-chapter');
                if (activeItem) setTimeout(() => activeItem.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
            }
        });

        document.addEventListener('click', (e) => {
            if (chapterPopup.classList.contains('show') && !chapterPopup.contains(e.target) && !chapterBtn.contains(e.target))
                chapterPopup.classList.remove('show');
        });

        chapterPopup.addEventListener('click', (e) => e.stopPropagation());
    }
}

// ============================================================

// DOMAIN: Export
// ============================================================
function exportStudylist() {
    if (!AppState.subtitlesData || AppState.subtitlesData.length === 0) return;
    const vocabMap = new Map();

    AppState.subtitlesData.forEach(line => {
        if (line.words) {
            line.words.forEach(word => {
                if (word.is_vocab) {
                    const vocabKey = word.vocab_orig_text || word.surface;

                    if (!vocabMap.has(vocabKey)) {
                        vocabMap.set(vocabKey, {
                            surface: vocabKey,
                            prototype: word.vocab_prototype || '',
                            reading: word.vocab_reading || word.reading || '',
                            level: word.vocab_level || '',
                            type: word.vocab_type || 'word',
                            meaning: word.vocab_meaning || ''
                        });
                    }
                }
            });
        }
    });

    let text = '';
    vocabMap.forEach(vocab => {
        text += `${vocab.surface}|${vocab.prototype}|${vocab.reading}|${vocab.level}|${vocab.type}|${vocab.meaning}\n`;
    });

    downloadFile(text, 'studylist.txt', 'text/plain;charset=utf-8');
}

function exportAsMarkdownNotes() {
    if (!AppState.subtitlesData || AppState.subtitlesData.length === 0) return;
    let md = '# 学习笔记\n\n';
    AppState.subtitlesData.forEach(line => {
        if (!line.translation) return;
        const time = millisecondsToSRT(line.timestamp).split(',')[0];
        md += `## [${time}] ${line.text}\n`;
        md += `> ${line.translation}\n\n`;
    });
    downloadFile(md, 'notes.md', 'text/markdown;charset=utf-8');
}

// ============================================================
// DOMAIN: Dict Lookup
// DOMAIN: Time Polling
// DOMAIN: Popup Management
// DOMAIN: Extension State
// ============================================================
// ============================================================
// 最近观看 UI
// DOMContentLoaded - Main Initialization
// ============================================================

// Expose functions to window for inline onclick handlers in sidepanel.html
window.toggleFullscreen = toggleFullscreen;
window.toggleDrawer = toggleDrawer;
window.switchTab = switchTab;
window.toggleSearchBox = toggleSearchBoxSidepanel;
window.toggleFocusMode = toggleFocusModeSidepanel;
window.toggleFilterSection = toggleFilterSectionSidepanel;
window.toggleChapterFilterMode = toggleChapterFilterMode;

// ============================================================
// Phase 3: 配对恢复（OpenList / URL 类型）
// 暴露到 window 供 player.js 的 LOAD_RESTORE 调用
// ============================================================

document.addEventListener('DOMContentLoaded', () => {
    console.log('[LRC Toolkit] Side Panel DOMContentLoaded');

    setSubtitlesContainer(document.getElementById('subtitles-container'));
    setMediaEngine(mediaEngine);

    // 暴露给 selection-toolbar.js 读取（弹窗需要判断语言以选 TTS voice / 字典 lang）
    Object.defineProperty(window, 'AppState.currentLanguage', {
        get: () => AppState.currentLanguage,
        configurable: true,
    });

    initTheme();
    initMediaEngine();
    setupPopupManagement();
    initTranslate();

    // 字幕选词弹窗（仅在 .subtitle-card 内触发）
    initSelectionToolbar();

    // 侧边栏翻译按钮（双态：翻译/取消）
    const translateBtn = document.getElementById('translate-btn');
    if (translateBtn) {
        translateBtn.addEventListener('click', () => {
            console.log('[LRC Toolkit] Translate button clicked in sidepanel, AppState.subtitlesData length:', AppState.subtitlesData?.length);
            handleTranslateButtonClick();
        });
    }

    // Drawer: 迁移到新标签页按钮
    const openInTabDrawerBtn = document.getElementById('open-in-tab-drawer-btn');
    if (openInTabDrawerBtn) {
        openInTabDrawerBtn.addEventListener('click', () => {
            migrateToTab();
        });
    }

    initChromeMessageListener();

    const btnLoadSubtitles = document.getElementById('btn-load-subtitles');
    const btnUploadFile = document.getElementById('btn-upload-file');
    const fileInput = document.getElementById('file-input');

    if (btnLoadSubtitles) {
        const title = btnLoadSubtitles.querySelector('.welcome-card-title');
        const desc = btnLoadSubtitles.querySelector('.welcome-card-desc');
        const icon = btnLoadSubtitles.querySelector('.welcome-card-icon');
        if (title) title.textContent = '加载网页字幕';
        if (desc) desc.textContent = '读取当前 YouTube / Bilibili 页面自带字幕';
        if (icon) icon.textContent = 'CC';
    }
    if (btnUploadFile) {
        const title = btnUploadFile.querySelector('.welcome-card-title');
        const desc = btnUploadFile.querySelector('.welcome-card-desc');
        const icon = btnUploadFile.querySelector('.welcome-card-icon');
        if (title) title.textContent = '使用其他字幕';
        if (desc) desc.textContent = '导入 SRT / VTT / ASS / LRC / JSON';
        if (icon) icon.textContent = 'TXT';
    }

    if (btnLoadSubtitles) btnLoadSubtitles.addEventListener('click', loadYouTubeSubtitles);
    if (btnUploadFile) btnUploadFile.addEventListener('click', () => fileInput?.click());
    if (fileInput) fileInput.addEventListener('change', handleFileUpload);

    // 侧边栏：OpenList字幕按钮
    const btnOpenlistSubtitle = document.getElementById('btn-openlist-subtitle');
    if (btnOpenlistSubtitle) {
        btnOpenlistSubtitle.addEventListener('click', () => openSidepanelOpenListBrowser());
    }

    // 侧边栏：音乐平台歌词按钮
    const btnMusicLyric = document.getElementById('btn-music-lyric');
    if (btnMusicLyric) {
        btnMusicLyric.addEventListener('click', () => {
            const overlay = document.getElementById('overlay-music-search-sidepanel');
            if (overlay) overlay.style.display = '';
        });
    }

    // 音乐搜索弹窗（侧边栏）
    const musicCloseBtn = document.getElementById('music-search-sidepanel-close');
    if (musicCloseBtn) {
        musicCloseBtn.addEventListener('click', () => {
            const overlay = document.getElementById('overlay-music-search-sidepanel');
            if (overlay) overlay.style.display = 'none';
        });
    }

    const musicSearchBtn = document.getElementById('music-search-btn-sidepanel');
    const musicSearchInput = document.getElementById('music-search-input-sidepanel');
    if (musicSearchBtn && musicSearchInput) {
        musicSearchBtn.addEventListener('click', () => {
            const keyword = musicSearchInput.value.trim();
            if (!keyword) return;
            performSidepanelMusicSearch(keyword);
        });
        musicSearchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                const keyword = musicSearchInput.value.trim();
                if (!keyword) return;
                performSidepanelMusicSearch(keyword);
            }
        });
    }

    // 音乐平台tab切换
    document.querySelectorAll('#overlay-music-search-sidepanel .music-source-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('#overlay-music-search-sidepanel .music-source-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
        });
    });

    initLocalViewUI();

    // Drawer: 主题切换按钮
    const themeToggleDrawerBtn = document.getElementById('theme-toggle-drawer-btn');
    if (themeToggleDrawerBtn) themeToggleDrawerBtn.addEventListener('click', toggleTheme);

    const btnDrawer = document.getElementById('more-btn');
    if (btnDrawer) btnDrawer.addEventListener('click', () => toggleDrawer(true));

    const btnDrawerClose = document.querySelector('.drawer-close-btn');
    if (btnDrawerClose) btnDrawerClose.addEventListener('click', () => toggleDrawer(false));

    const drawerOverlay = document.getElementById('drawer-overlay');
    if (drawerOverlay) drawerOverlay.addEventListener('click', () => toggleDrawer(false));

    document.querySelectorAll('.tab-btn[data-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
            btn.classList.add('active');
            document.getElementById(`tab-${btn.dataset.tab}`)?.classList.add('active');
        });
    });

    document.querySelectorAll('.tab-btn[onclick*="outline"]').forEach(btn => {
        btn.addEventListener('click', (e) => { e.preventDefault(); switchTab('outline', btn); });
    });
    document.querySelectorAll('.tab-btn[onclick*="study"]').forEach(btn => {
        btn.addEventListener('click', (e) => { e.preventDefault(); switchTab('study', btn); });
    });
    document.querySelectorAll('.tab-btn[onclick*="settings"]').forEach(btn => {
        btn.addEventListener('click', (e) => { e.preventDefault(); switchTab('settings', btn); });
    });

    const dictInput = document.getElementById('dict-input');
    if (dictInput) dictInput.addEventListener('input', debounce(lookupWord, 300));

    const btnDownloadDict = document.getElementById('btn-download-dict');
    const btnClearDict = document.getElementById('btn-clear-dict');
    if (btnDownloadDict) btnDownloadDict.addEventListener('click', downloadDict);
    if (btnClearDict) btnClearDict.addEventListener('click', clearDictCache);

    const ccBtn = document.getElementById('cc-btn');
    if (ccBtn) ccBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleCC();
    });

    const quickExportBtn = document.getElementById('quick-export-btn');
    if (quickExportBtn) quickExportBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (AppState.subtitlesData.length === 0) return;
        window.showQuickExportMenu();
    });

    const exportCsvBtn = document.getElementById('export-csv-btn');
    if (exportCsvBtn) exportCsvBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (AppState.subtitlesData.length === 0) return;
        window.showCSVExportMenu();
    });

    const exportSubsGroupBtn = document.getElementById('export-subs-group-btn');
    if (exportSubsGroupBtn) exportSubsGroupBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (AppState.subtitlesData.length === 0) return;
        window.showSubtitleExportMenu();
    });

    const openOptionsBtn = document.getElementById('open-options-btn');
    if (openOptionsBtn) openOptionsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        chrome.runtime.openOptionsPage();
    });

    const openOptionsHeaderBtn = document.getElementById('open-options-header-btn');
    if (openOptionsHeaderBtn) openOptionsHeaderBtn.addEventListener('click', () => {
        chrome.runtime.openOptionsPage();
    });

    const refreshBtn = document.getElementById('refresh-btn');
    if (refreshBtn) refreshBtn.addEventListener('click', async () => {
        // Clear current subtitle content and reset tab binding
        AppState.subtitlesData = [];
        AppState.chaptersData = [];
        state.ytTabId = null;
        mediaEngine.setTabId(null);
        const subtitlesContainerEl = document.getElementById('subtitles-container');
        if (subtitlesContainerEl) {
            subtitlesContainerEl.innerHTML = '<div class="keyboard-indicator" id="keyboard-indicator">键盘控制模式</div>';
            subtitlesContainerEl.style.display = 'none';
        }
        const playerFooter = document.getElementById('player-footer');
        if (playerFooter) playerFooter.style.display = 'none';
        const welcomeScreen = document.getElementById('welcome-screen');
        if (welcomeScreen) welcomeScreen.style.display = '';
        const mediaTitle = document.getElementById('media-title');
        if (mediaTitle) mediaTitle.textContent = 'LRC Toolkit';

        // Re-fetch subtitles from YouTube
        await loadYouTubeSubtitles();
    });

    loadAndApplyOptionsSettings();

    renderRecentWatchList();

    const fullscreenBtn = document.getElementById('fullscreen-btn');
    if (fullscreenBtn) fullscreenBtn.addEventListener('click', toggleFullscreen);

    updateDictUI();
});

// ============================================================
// Options Settings Sync
// ============================================================
// ============================================================
// Web Companion Subtitle Loading (YouTube / Bilibili)
// Sidepanel: OpenList Subtitle Browser
// ============================================================




// ============================================================
// Sidepanel: Music Platform Search (Lyric-Only)
// ============================================================


// ============================================================
// Subtitle Track Selector
// ============================================================
// ============================================================
// Local File Import Handler
// ============================================================
/**
 * 简易 IndexedDB 文件暂存（用于跨标签页传递本地文件）
 */
// ============================================================
// OpenList File Browser
// ============================================================




/**
 * 解析字幕文本（统一入口）
 */

// ============================================================
// Local View UI Initialization
// ============================================================

/**
 * 对 SRT/VTT/LRC/ASS 解析后的字幕行进行分词
 * 修复 words:[] 导致整行文本被当成一个词的问题
 * 英文按空格分词，日文用 Intl.Segmenter，其他语言用 Intl.Segmenter
 */

/**
 * 简单语言检测（用于 SRT/VTT/LRC/ASS 分词）
 */

// ============================================================
// DOMAIN: Utility Functions
// ============================================================

