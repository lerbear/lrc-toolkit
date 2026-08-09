// ============================================================
// sidepanel-chrome-bridge.js - Phase 6 extracted module
// ============================================================

import { AppState, AppConstants, _log, _warn } from '../../modules/state.js';

import { Wordbook } from '../../modules/wordbook.js';
import { DictManager } from '../../modules/dict-manager.js';
import { OpenListClient } from '../../modules/openlist-client.js';
import * as LearningDB from '../../modules/learning-db.js';
import { renderMarkdown, escapeRegExp, debounce } from '../../modules/utils.js';
import { showTooltip, hideTooltip, toggleTooltipBookmark } from '../../player/modules/tooltip-bookmark.js';
import { formatTime } from '../../modules/ui-utils.js';
import { filterState } from '../../modules/constants.js';

import { getFileExt, isMediaFile, isSubtitleFile, isVideoFile, loadSubtitleFromLrcText, parseSubtitleText, loadYouTubeSubtitles, handleLocalFileImport } from './sidepanel-subtitle-fetch.js';
import { updateCCSettings, setCcActive, activateCC, deactivateCC, ccFontSize, setCcFontSize } from './sidepanel-cc-inject.js';
import { mediaEngine } from './sidepanel-media-engine.js';
import { deserializeAndApplyState } from './sidepanel-tab-migration.js';
import { _detectMediaTypeForTooltip, renderStudyList } from '../app.js';
import { state, OPTIONS_STORAGE_KEY } from './sidepanel-shared.js';;

export let _openListSelectedFiles = [];

export let _openListCurrentPath = '/';

export let _sidepanelOpenListSelectedFile = null;

export let _sidepanelOpenListPath = '/';

export let _sidepanelOpenListClient = null;

export const dictManager = new DictManager();
export let _openListClient = null;

export function getCurrentSourceId() {
    if (typeof localMediaEngine !== 'undefined' && localMediaEngine && localMediaEngine._currentSourceId) {
        return localMediaEngine._currentSourceId;
    }
    if (typeof youtubeController !== 'undefined' && youtubeController && youtubeController.videoId) {
        return 'yt:' + youtubeController.videoId;
    }
    return null;
}

export async function toggleStudyBookmark(btn, word) {
    if (!window.Wordbook) return;

    const isBookmarked = Wordbook.isBookmarked(word);
    const svg = btn.querySelector('svg');

    if (isBookmarked) {
        await Wordbook.removeBookmark(word);
        btn.classList.remove('bookmarked');
        svg.setAttribute('fill', 'none');
        btn.title = '收藏';
    } else {
        const item = AppState.studylistFilteredItems.find(i => (i.vocab_prototype || i.surface) === word);
        if (!item) return;

        const mediaTitle = document.getElementById('media-title')?.textContent || '';
        const mediaType = _detectMediaTypeForTooltip();

        await Wordbook.addBookmark(
            {
                word: item.vocab_prototype || item.surface,
                surface: item.surface || '',
                reading: item.vocab_reading || '',
                meaning: item.vocab_meaning || '',
                level: item.vocab_level || '',
                type: item.vocab_type || 'word',
            },
            {
                mediaTitle,
                mediaType,
                timestamp: item.timestamp ?? null,
                contextSentence: item.lineText || '',
                subtitleIndex: item.lineIdx ?? null,
                screenshot: null,
            }
        );
        btn.classList.add('bookmarked');
        svg.setAttribute('fill', 'currentColor');
        btn.title = '取消收藏';
    }

    if (filterState.bookmarked) {
        renderStudyList();
    }
}

export function initWordbookUI() {
    // 打开 options 页面的单词本
    const openOptionsBtn = document.getElementById('wordbook-open-options-btn');
    if (openOptionsBtn) openOptionsBtn.addEventListener('click', () => {
        chrome.runtime.openOptionsPage();
    });

    // 模态框（如果存在）
    const overlay = document.getElementById('wordbook-modal-overlay');
    if (overlay) overlay.addEventListener('click', (e) => { if (e.target === overlay) window.closeWordbookModal?.(); });

    const closeBtn = document.getElementById('wordbook-modal-close-btn');
    if (closeBtn) closeBtn.addEventListener('click', () => window.closeWordbookModal?.());

    const searchInput = document.getElementById('wordbook-search-input');
    if (searchInput) searchInput.addEventListener('input', () => window.filterWordbookList?.());

    const filterType = document.getElementById('wordbook-filter-type');
    if (filterType) filterType.addEventListener('change', () => window.filterWordbookList?.());

    const filterLevel = document.getElementById('wordbook-filter-level');
    if (filterLevel) filterLevel.addEventListener('change', () => window.filterWordbookList?.());
}

export function _syncStudylistBookmarkState(word) {
    const btns = document.querySelectorAll(`.study-bookmark-btn[data-word="${word}"]`);
    const isNowBookmarked = window.Wordbook && Wordbook.isBookmarked(word);
    btns.forEach(btn => {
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
}

export function lookupWord() {
    const dictInput = document.getElementById('dict-input');
    const dictResult = document.getElementById('dict-result');
    if (!dictInput || !dictResult) return;
    const word = dictInput.value.trim();
    if (!word) { dictResult.innerHTML = ''; return; }

    dictManager.lookup(word, AppState.currentLanguage).then(result => {
        if (result) {
            dictResult.innerHTML = `
                <div class="dict-entry">
                    <div class="word-header">
                        <span class="word-surface">${word}</span>
                        ${result.reading ? `<span class="word-reading">${result.reading}</span>` : ''}
                    </div>
                    <div class="word-meaning">${result.meaning || '无释义'}</div>
                    <div class="word-meta">
                        ${result.level ? `<span class="meta-tag">${result.level}</span>` : ''}
                        ${result.pos ? `<span class="meta-tag">${result.pos}</span>` : ''}
                        <span class="meta-tag">${result.source}</span>
                    </div>
                </div>`;
        } else {
            dictResult.innerHTML = `<div style="color:var(--text-muted);padding:8px;">未找到「${word}」</div>`;
        }
    });
}

export function setupPopupManagement() {
    document.addEventListener('click', (e) => {
        document.querySelectorAll('.popup-menu').forEach(popup => {
            if (popup.classList.contains('show') && !popup.contains(e.target)) {
                const wrapper = popup.closest('.footer-btn-wrapper');
                const triggerBtn = wrapper ? wrapper.querySelector('.footer-icon-btn') : null;
                if (!triggerBtn || !triggerBtn.contains(e.target)) {
                    popup.classList.remove('show');
                }
            }
        });
    });

    const displaySettingsBtn = document.getElementById('display-settings-btn');
    const displaySettingsPopup = document.getElementById('display-settings-popup');
    if (displaySettingsBtn && displaySettingsPopup) {
        displaySettingsBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const wasVisible = displaySettingsPopup.classList.contains('show');
            document.querySelectorAll('.popup-menu').forEach(p => p.classList.remove('show'));
            if (!wasVisible) displaySettingsPopup.classList.add('show');
        });
    }

    const speedBtn = document.getElementById('speed-btn');
    const speedPopup = document.getElementById('speed-popup');
    if (speedBtn && speedPopup) {
        speedBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const wasVisible = speedPopup.classList.contains('show');
            document.querySelectorAll('.popup-menu').forEach(p => p.classList.remove('show'));
            if (!wasVisible) speedPopup.classList.add('show');
        });
    }

    const ccBtn = document.getElementById('cc-btn');
    const ccPopup = document.getElementById('cc-popup');
    if (ccBtn && ccPopup) {
        const ccFontSizeSlider = document.getElementById('cc-font-size-slider');
        const ccFontSizeVal = document.getElementById('cc-font-size-val');
        if (ccFontSizeSlider) {
            ccFontSizeSlider.addEventListener('input', () => {
                setCcFontSize(parseInt(ccFontSizeSlider.value));
                if (ccFontSizeVal) ccFontSizeVal.textContent = ccFontSize + 'px';
                updateCCSettings();
            });
        }
    }

    // Chapter popup
    const chapterBtn = document.getElementById('chapter-btn');
    const chapterPopup = document.getElementById('chapter-popup');
    if (chapterBtn && chapterPopup) {
        chapterBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const wasVisible = chapterPopup.classList.contains('show');
            document.querySelectorAll('.popup-menu').forEach(p => p.classList.remove('show'));
            if (!wasVisible) chapterPopup.classList.add('show');
        });
    }
}

export function _escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export async function renderRecentWatchList() {
    const container = document.getElementById('recent-watch-list');
    if (!container) return;
    try {
        await LearningDB.init();
        const records = await LearningDB.listRecords({ limit: 10 });
        if (records.length === 0) {
            container.innerHTML = '<div style="font-size:13px;color:var(--text-secondary);padding:10px 0;">暂无学习记录</div>';
            return;
        }
        const html = await Promise.all(records.map(async (rec) => {
            const pairing = await LearningDB.getPairing(rec.source_id);
            const title = pairing?.source_meta?.title || rec.source_id;
            const position = rec.position || 0;
            const updated = new Date((pairing?.updated_at || rec.last_played_at) * 1000);
            const updatedStr = updated.toLocaleString();
            return `
                <div class="recent-watch-item" data-source-id="${_escapeHtml(rec.source_id)}"
                     style="padding:8px 0;border-bottom:1px solid var(--border-subtle);cursor:pointer;">
                    <div style="font-size:14px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${_escapeHtml(title)}</div>
                    <div style="font-size:12px;color:var(--text-secondary);display:flex;justify-content:space-between;margin-top:4px;">
                        <span>上次看到 ${formatTime(position)}</span>
                        <span>${updatedStr}</span>
                    </div>
                </div>
            `;
        }));
        container.innerHTML = html.join('');
        container.querySelectorAll('.recent-watch-item').forEach(el => {
            el.addEventListener('click', () => openRecentItem(el.dataset.sourceId));
        });
    } catch (e) {
        console.warn('[LearningDB] renderRecentWatchList failed:', e);
    }
}

export async function openRecentItem(source_id) {
    try {
        const rec = await LearningDB.getRecord(source_id);
        const pairing = await LearningDB.getPairing(source_id);
        if (!pairing || !pairing.video_ref) {
            console.warn('[LearningDB] No pairing/video_ref for', source_id);
            return;
        }
        const seekTo = rec?.position || 0;
        const videoRef = pairing.video_ref;

        if (pairing.source_type === LearningDB.SOURCE_TYPES.YOUTUBE) {
            const videoId = pairing.source_id.replace(/^yt:/, '');
            chrome.tabs.create({ url: `https://youtu.be/${videoId}` });
            return;
        }

        let mediaUrl = null;
        const fileName = pairing.source_meta?.title || 'Media';

        if (videoRef.type === 'object_url') {
            alert('请重新导入本地文件以恢复配对（句柄自动恢复功能将在 Phase 3 实现）');
            return;
        } else if (videoRef.type === 'url') {
            mediaUrl = videoRef.url;
        } else if (videoRef.type === 'openlist_path') {
            alert('请通过"加载"按钮重新打开 OpenList 文件');
            return;
        }

        if (mediaUrl) {
            chrome.runtime.sendMessage({
                action: 'LOAD_MEDIA',
                data: {
                    mediaUrl,
                    mediaType: 'auto',
                    fileName,
                    sourceInfo: {
                        source_type: pairing.source_type,
                        source_id: pairing.source_id,
                        source_meta: pairing.source_meta,
                        video_ref: pairing.video_ref,
                    },
                    seekTo,
                }
            });
        }
    } catch (e) {
        console.error('[LearningDB] openRecentItem failed:', e);
    }
}

export function syncToggleToStorage(key, value) {
    chrome.storage.local.get(OPTIONS_STORAGE_KEY, (result) => {
        const settings = result[OPTIONS_STORAGE_KEY] || {};
        settings[key] = value;
        chrome.storage.local.set({ [OPTIONS_STORAGE_KEY]: settings });
    });
}

export function loadAndApplyOptionsSettings() {
    chrome.storage.local.get(OPTIONS_STORAGE_KEY, (result) => {
        const settings = result[OPTIONS_STORAGE_KEY];
        if (!settings) return;

        if (settings.darkMode !== undefined) {
            document.body.classList.toggle('dark-mode', settings.darkMode);
            const sunIcon = document.getElementById('theme-icon-sun');
            const moonIcon = document.getElementById('theme-icon-moon');
            if (sunIcon) sunIcon.style.display = settings.darkMode ? 'block' : 'none';
            if (moonIcon) moonIcon.style.display = settings.darkMode ? 'none' : 'block';
        }

        if (settings.fontScale !== undefined) {
            document.documentElement.style.setProperty('--card-scale', settings.fontScale);
            const slider = document.getElementById('font-size-slider-display');
            const val = document.getElementById('font-size-value-display');
            if (slider) slider.value = settings.fontScale;
            if (val) val.textContent = settings.fontScale.toFixed(2);
        }

        if (settings.cardWidth !== undefined) {
            document.documentElement.style.setProperty('--card-max-width', settings.cardWidth + 'px');
            const slider = document.getElementById('width-slider-display');
            const val = document.getElementById('width-value-display');
            if (slider) slider.value = settings.cardWidth;
            if (val) val.textContent = settings.cardWidth + 'px';
        }

        if (settings.showRuby !== undefined) {
            document.body.classList.toggle('hide-ruby', !settings.showRuby);
            const cb = document.getElementById('show-ruby-checkbox');
            if (cb) cb.checked = settings.showRuby;
        }
        if (settings.showSpeaker !== undefined) {
            document.body.classList.toggle('hide-speaker', !settings.showSpeaker);
            const cb = document.getElementById('show-speaker-checkbox');
            if (cb) cb.checked = settings.showSpeaker;
        }
        if (settings.showTranslation !== undefined) {
            document.body.classList.toggle('hide-translation', !settings.showTranslation);
            const cb = document.getElementById('show-translation-checkbox');
            if (cb) cb.checked = settings.showTranslation;
        }
        if (settings.showNotes !== undefined) {
            document.body.classList.toggle('hide-notes', !settings.showNotes);
            const cb = document.getElementById('show-notes-checkbox');
            if (cb) cb.checked = settings.showNotes;
        }
        if (settings.showPosColor !== undefined) {
            document.body.classList.toggle('hide-pos-color', !settings.showPosColor);
            const cb = document.getElementById('show-pos-color-checkbox');
            if (cb) cb.checked = settings.showPosColor;
        }
        if (settings.showUnderline !== undefined) {
            document.body.classList.toggle('hide-underline', !settings.showUnderline);
            const cb = document.getElementById('show-underline-checkbox');
            if (cb) cb.checked = settings.showUnderline;
        }
        if (settings.showHighlight !== undefined) {
            document.body.classList.toggle('hide-highlight', !settings.showHighlight);
            const cb = document.getElementById('show-highlight-checkbox');
            if (cb) cb.checked = settings.showHighlight;
        }

        if (settings.maskShowReading !== undefined) {
            document.body.classList.toggle('mask-show-reading', settings.maskShowReading);
        }
        if (settings.speakerMaskMute !== undefined) {
            const cb = document.getElementById('speaker-mask-mute-checkbox');
            if (cb) cb.checked = settings.speakerMaskMute;
            AppState.isMuteOnSpeakerMask = settings.speakerMaskMute;
        }
        if (settings.speakerMaskMode !== undefined) {
            const cb = document.getElementById('speaker-mask-mode-checkbox');
            if (cb) cb.checked = settings.speakerMaskMode;
            AppState.isSpeakerMaskMode = settings.speakerMaskMode;
        }
    });

    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes[OPTIONS_STORAGE_KEY]) return;
        const newSettings = changes[OPTIONS_STORAGE_KEY].newValue;
        if (!newSettings) return;

        if (newSettings.darkMode !== undefined) {
            document.body.classList.toggle('dark-mode', newSettings.darkMode);
            const sunIcon = document.getElementById('theme-icon-sun');
            const moonIcon = document.getElementById('theme-icon-moon');
            if (sunIcon) sunIcon.style.display = newSettings.darkMode ? 'block' : 'none';
            if (moonIcon) moonIcon.style.display = newSettings.darkMode ? 'none' : 'block';
        }
        if (newSettings.maskShowReading !== undefined) {
            document.body.classList.toggle('mask-show-reading', newSettings.maskShowReading);
        }
        if (newSettings.speakerMaskMute !== undefined) {
            AppState.isMuteOnSpeakerMask = newSettings.speakerMaskMute;
        }
        if (newSettings.speakerMaskMode !== undefined) {
            AppState.isSpeakerMaskMode = newSettings.speakerMaskMode;
        }
    });
}

export async function getSidepanelOpenListSettings() {
    return new Promise(resolve => {
        chrome.storage.local.get('lrc_toolkit_settings', res => {
            const s = res.lrc_toolkit_settings || {};
            const lv = s.localView || {};
            resolve({
                baseUrl: lv.openlistUrl || 'http://127.0.0.1:5244',
                username: lv.openlistUsername || '',
                password: lv.openlistPassword || '',
                token: lv.openlistToken || '',
            });
        });
    });
}

export function isOpenListSubtitleFile(name) {
    const ext = name.split('.').pop().toLowerCase();
    return ['srt', 'vtt', 'ass', 'lrc', 'json3', 'json'].includes(ext);
}

export async function openSidepanelOpenListBrowser() {
    const existing = document.getElementById('sidepanel-openlist-modal');
    if (existing) existing.remove();

    _sidepanelOpenListSelectedFile = null;
    _sidepanelOpenListPath = '/';

    const overlay = document.createElement('div');
    overlay.id = 'sidepanel-openlist-modal';
    overlay.className = 'openlist-modal-overlay';
    overlay.innerHTML = `
        <div class="openlist-modal">
            <div class="openlist-modal-header">
                <span class="openlist-modal-title">选择字幕文件</span>
                <button class="openlist-modal-close" id="sidepanel-openlist-close-btn">&times;</button>
            </div>
            <div class="openlist-nav" id="sidepanel-openlist-nav"></div>
            <div class="openlist-file-list" id="sidepanel-openlist-file-list">
                <div class="openlist-loading">加载中...</div>
            </div>
            <div class="openlist-modal-footer">
                <div class="openlist-selection-info" id="sidepanel-openlist-selection-info">点击选择字幕文件</div>
                <button class="openlist-load-btn" id="sidepanel-openlist-load-btn" disabled>选择</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    document.getElementById('sidepanel-openlist-close-btn').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    document.getElementById('sidepanel-openlist-load-btn').addEventListener('click', () => loadSidepanelOpenListFile());

    // 初始化OpenList客户端
    const settings = await getSidepanelOpenListSettings();
    _sidepanelOpenListClient = new OpenListClient(settings.baseUrl, settings.token);
    if (!settings.token && settings.username) {
        try {
            const result = await _sidepanelOpenListClient.login(settings.username, settings.password);
            const token = result?.data?.token || result?.token || '';
            if (token) {
                _sidepanelOpenListClient = new OpenListClient(settings.baseUrl, token);
            }
        } catch (e) {
            console.warn('[LRC Toolkit] OpenList login failed:', e);
        }
    }

    navigateSidepanelOpenList('/');
}

export async function navigateSidepanelOpenList(path) {
    _sidepanelOpenListPath = path;
    const listEl = document.getElementById('sidepanel-openlist-file-list');
    const navEl = document.getElementById('sidepanel-openlist-nav');
    if (!listEl) return;

    listEl.innerHTML = '<div class="openlist-loading">加载中...</div>';

    const parts = path.split('/').filter(Boolean);
    let navHtml = `<span class="openlist-nav-path" data-path="/">/</span>`;
    let accumulated = '';
    for (const part of parts) {
        accumulated += '/' + part;
        navHtml += `<span class="openlist-nav-separator">/</span><span class="openlist-nav-path" data-path="${accumulated}">${part}</span>`;
    }
    navEl.innerHTML = navHtml;
    navEl.querySelectorAll('.openlist-nav-path').forEach(el => {
        el.addEventListener('click', () => navigateSidepanelOpenList(el.dataset.path));
    });

    try {
        if (!_sidepanelOpenListClient) return;
        const result = await _sidepanelOpenListClient.listFiles(path);

        let items = [];
        if (result?.data?.content && Array.isArray(result.data.content)) items = result.data.content;
        else if (result?.content && Array.isArray(result.content)) items = result.content;
        else if (Array.isArray(result?.data)) items = result.data;

        if (items.length === 0) {
            listEl.innerHTML = '<div style="text-align:center;color:#6b7280;padding:40px 0;">此目录为空</div>';
            return;
        }

        items.sort((a, b) => {
            if (a.is_dir && !b.is_dir) return -1;
            if (!a.is_dir && b.is_dir) return 1;
            return (a.name || '').localeCompare(b.name || '');
        });

        listEl.innerHTML = '';
        for (const item of items) {
            if (!item.path) item.path = _sidepanelOpenListPath.replace(/\/$/, '') + '/' + item.name;

            const el = document.createElement('div');
            el.className = 'openlist-file-item';
            const icon = item.is_dir ? '\u{1F4C1}' : (isOpenListSubtitleFile(item.name) ? '\u{1F4C4}' : '\u{1F4CE}');
            const sizeStr = item.size ? formatFileSizeSidepanel(item.size) : '';
            el.innerHTML = `<span class="openlist-file-icon">${icon}</span><span class="openlist-file-name">${item.name}</span>${sizeStr ? `<span class="openlist-file-size">${sizeStr}</span>` : ''}`;

            if (item.is_dir) {
                el.addEventListener('click', () => navigateSidepanelOpenList(item.path));
            } else {
                el.addEventListener('click', () => {
                    listEl.querySelectorAll('.openlist-file-item').forEach(e => e.classList.remove('selected'));
                    el.classList.add('selected');
                    _sidepanelOpenListSelectedFile = item;
                    const info = document.getElementById('sidepanel-openlist-selection-info');
                    const loadBtn = document.getElementById('sidepanel-openlist-load-btn');
                    if (info) info.textContent = '已选择: ' + item.name;
                    if (loadBtn) loadBtn.disabled = false;
                });
            }
            listEl.appendChild(el);
        }
    } catch (e) {
        listEl.innerHTML = `<div class="openlist-error">加载失败: ${e.message}<br><small>请确认 OpenList 正在运行且设置中已连接</small></div>`;
    }
}

export function formatFileSizeSidepanel(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
}

export async function loadSidepanelOpenListFile() {
    if (!_sidepanelOpenListSelectedFile || !_sidepanelOpenListClient) return;

    const loadBtn = document.getElementById('sidepanel-openlist-load-btn');
    if (loadBtn) { loadBtn.disabled = true; loadBtn.textContent = '加载中...'; }

    try {
        const file = _sidepanelOpenListSelectedFile;
        const detail = await _sidepanelOpenListClient.getFileDetail(file.path || (_sidepanelOpenListPath + '/' + file.name));
        const rawUrl = detail?.data?.raw_url || detail?.raw_url || '';
        if (!rawUrl) throw new Error('无法获取文件URL');

        const fetchUrl = rawUrl.startsWith('//') ? 'https:' + rawUrl : rawUrl;
        const resp = await fetch(fetchUrl);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const text = await resp.text();

        // 关闭弹窗
        const modal = document.getElementById('sidepanel-openlist-modal');
        if (modal) modal.remove();

        // 尝试解析为LRC格式
        await loadSubtitleFromLrcText(text, file.name);

    } catch (e) {
        console.error('[LRC Toolkit] OpenList subtitle load error:', e);
        alert('加载失败: ' + e.message);
        if (loadBtn) { loadBtn.disabled = false; loadBtn.textContent = '选择'; }
    }
}

export async function getOpenListSettings() {
    return new Promise((resolve) => {
        chrome.storage.local.get('lrc_toolkit_settings', (result) => {
            const settings = result.lrc_toolkit_settings || {};
            const lv = settings.localView || {};
            resolve({
                baseUrl: lv.openlistUrl || 'http://127.0.0.1:5244',
                username: lv.openlistUsername || '',
                password: lv.openlistPassword || '',
                token: lv.openlistToken || '',
            });
        });
    });
}

export async function saveOpenListSettings(openlistSettings) {
    return new Promise((resolve) => {
        chrome.storage.local.get('lrc_toolkit_settings', (result) => {
            const settings = result.lrc_toolkit_settings || {};
            if (!settings.localView) settings.localView = {};
            settings.localView.openlistToken = openlistSettings.token;
            settings.localView.openlistConnected = !!openlistSettings.token;
            chrome.storage.local.set({ lrc_toolkit_settings: settings }, resolve);
        });
    });
}

export async function initOpenListClient() {
    const settings = await getOpenListSettings();
    _openListClient = new OpenListClient(settings.baseUrl, settings.token);
    if (!settings.token && settings.username) {
        try {
            const result = await _openListClient.login(settings.username, settings.password);
            // AList/OpenList API: { code: 200, data: { token: "xxx" }, message: "ok" }
            const token = result?.data?.token || result?.token || '';
            if (token) {
                settings.token = token;
                await saveOpenListSettings(settings);
            }
        } catch (e) {
            console.warn('[LRC Toolkit] OpenList login failed:', e);
        }
    }
    return _openListClient;
}

export function createOpenListBrowserModal() {
    // Remove existing modal if any
    const existing = document.getElementById('openlist-browser-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'openlist-browser-modal';
    modal.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:10000;display:flex;align-items:center;justify-content:center;';

    modal.innerHTML = `
        <div style="background:var(--bg-primary,#fff);border-radius:12px;width:90%;max-width:500px;max-height:80vh;display:flex;flex-direction:column;box-shadow:0 8px 32px rgba(0,0,0,0.2);">
            <div style="padding:16px;border-bottom:1px solid var(--border-color,#e5e7eb);display:flex;align-items:center;justify-content:space-between;">
                <h3 style="margin:0;font-size:16px;">浏览云盘文件</h3>
                <button id="openlist-close-btn" style="background:none;border:none;font-size:20px;cursor:pointer;color:var(--text-secondary,#6b7280);">✕</button>
            </div>
            <div style="padding:8px 16px;border-bottom:1px solid var(--border-color,#e5e7eb);display:flex;align-items:center;gap:8px;">
                <button id="openlist-back-btn" style="background:none;border:1px solid var(--border-color,#e5e7eb);border-radius:6px;padding:4px 10px;cursor:pointer;font-size:13px;">⬆ 上级</button>
                <span id="openlist-path" style="font-size:13px;color:var(--text-secondary,#6b7280);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">/</span>
                <button id="openlist-refresh-btn" style="background:none;border:1px solid var(--border-color,#e5e7eb);border-radius:6px;padding:4px 10px;cursor:pointer;font-size:13px;">🔄</button>
            </div>
            <div id="openlist-file-list" style="flex:1;overflow-y:auto;padding:8px 16px;min-height:200px;">
                <div style="text-align:center;color:var(--text-secondary,#6b7280);padding:40px 0;">加载中...</div>
            </div>
            <div style="padding:12px 16px;border-top:1px solid var(--border-color,#e5e7eb);display:flex;align-items:center;justify-content:space-between;">
                <span id="openlist-selection-info" style="font-size:12px;color:var(--text-secondary,#6b7280);">未选择文件</span>
                <button id="openlist-load-btn" style="background:var(--accent-color,#C4A77D);color:#fff;border:none;border-radius:8px;padding:8px 20px;cursor:pointer;font-size:14px;" disabled>加载选中文件</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    // Close button
    document.getElementById('openlist-close-btn').addEventListener('click', () => {
        modal.remove();
    });
    modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.remove();
    });

    // Back button
    document.getElementById('openlist-back-btn').addEventListener('click', () => {
        const parentPath = _openListCurrentPath === '/' ? '/' : _openListCurrentPath.split('/').slice(0, -1).join('/') || '/';
        openListNavigate(parentPath);
    });

    // Refresh button
    document.getElementById('openlist-refresh-btn').addEventListener('click', () => {
        openListNavigate(_openListCurrentPath);
    });

    // Load button
    document.getElementById('openlist-load-btn').addEventListener('click', () => {
        loadOpenListSelectedFiles();
    });

    return modal;
}

export async function openListNavigate(path) {
    _openListCurrentPath = path;
    _openListSelectedFiles = [];
    const pathEl = document.getElementById('openlist-path');
    if (pathEl) pathEl.textContent = path;

    const listEl = document.getElementById('openlist-file-list');
    if (!listEl) return;
    listEl.innerHTML = '<div style="text-align:center;color:var(--text-secondary,#6b7280);padding:40px 0;">加载中...</div>';

    try {
        if (!_openListClient) await initOpenListClient();
        console.log('[LRC Toolkit] OpenList client ready, token:', _openListClient.token ? 'yes' : 'no');
        const result = await _openListClient.listFiles(path);
        console.log('[LRC Toolkit] OpenList raw response:', JSON.stringify(result).slice(0, 500));

        // OpenList/AList API 返回: { code: 200, data: { content: [...], total, ... }, message }
        // 也可能直接返回: { content: [...], total: ... }（某些版本）
        let items = [];
        if (result?.data?.content && Array.isArray(result.data.content)) {
            items = result.data.content;
        } else if (result?.content && Array.isArray(result.content)) {
            items = result.content;
        } else if (Array.isArray(result?.data)) {
            items = result.data;
        } else if (Array.isArray(result)) {
            items = result;
        }
        console.log('[LRC Toolkit] OpenList items count:', items.length, 'path:', path);

        if (items.length === 0) {
            // 显示 API 返回的原始数据以便调试
            const debugInfo = result?.message ? `<br><span style="font-size:11px;color:#999;">API: ${result.message}, code: ${result.code}</span>` : '';
            listEl.innerHTML = `<div style="text-align:center;color:var(--text-secondary,#6b7280);padding:40px 0;">此目录为空${debugInfo}</div>`;
            return;
        }

        // Sort: folders first, then files
        items.sort((a, b) => {
            if (a.is_dir && !b.is_dir) return -1;
            if (!a.is_dir && b.is_dir) return 1;
            return (a.name || '').localeCompare(b.name || '');
        });

        listEl.innerHTML = '';
        for (const item of items) {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex;align-items:center;padding:8px 12px;border-radius:6px;cursor:pointer;gap:10px;';
            row.addEventListener('mouseenter', () => { row.style.background = 'var(--hover-bg,rgba(0,0,0,0.05))'; });
            row.addEventListener('mouseleave', () => { row.style.background = ''; });

            const icon = item.is_dir ? '📁' : (isMediaFile(item.name) ? '🎵' : (isSubtitleFile(item.name) ? '📄' : '📄'));
            const sizeStr = item.size ? ` (${(item.size / 1024 / 1024).toFixed(1)} MB)` : '';

            row.innerHTML = `
                <span style="font-size:18px;">${icon}</span>
                <span style="flex:1;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${item.name}</span>
                ${!item.is_dir ? `<span style="font-size:11px;color:var(--text-secondary,#6b7280);">${sizeStr}</span>` : ''}
            `;

            if (item.is_dir) {
                row.addEventListener('click', () => {
                    const newPath = path === '/' ? '/' + item.name : path + '/' + item.name;
                    openListNavigate(newPath);
                });
            } else {
                row.addEventListener('click', () => {
                    // Toggle selection
                    const idx = _openListSelectedFiles.findIndex(f => f.name === item.name);
                    if (idx >= 0) {
                        _openListSelectedFiles.splice(idx, 1);
                        row.style.background = '';
                    } else {
                        // Only allow one media + one subtitle
                        const isMedia = isMediaFile(item.name);
                        const isSub = isSubtitleFile(item.name);
                        // Remove existing same-type selection
                        _openListSelectedFiles = _openListSelectedFiles.filter(f => {
                            if (isMedia && isMediaFile(f.name)) return false;
                            if (isSub && isSubtitleFile(f.name)) return false;
                            return true;
                        });
                        _openListSelectedFiles.push({ name: item.name, path: path === '/' ? '/' + item.name : path + '/' + item.name, is_dir: false });
                        row.style.background = 'var(--accent-bg,rgba(196,167,125,0.15))';
                    }
                    updateOpenListSelectionInfo();
                });
            }

            listEl.appendChild(row);
        }
    } catch (e) {
        console.error('[LRC Toolkit] OpenList navigate error:', e);
        listEl.innerHTML = `<div style="text-align:center;color:#ef4444;padding:40px 0;">加载失败: ${e.message}<br><br>请检查 OpenList 设置（地址、用户名、密码）</div>`;
    }
}

export function updateOpenListSelectionInfo() {
    const infoEl = document.getElementById('openlist-selection-info');
    const loadBtn = document.getElementById('openlist-load-btn');
    if (!infoEl || !loadBtn) return;

    if (_openListSelectedFiles.length === 0) {
        infoEl.textContent = '未选择文件';
        loadBtn.disabled = true;
    } else {
        const names = _openListSelectedFiles.map(f => f.name).join(', ');
        infoEl.textContent = `已选: ${names}`;
        loadBtn.disabled = false;
    }
}

export async function loadOpenListSelectedFiles() {
    if (_openListSelectedFiles.length === 0) return;

    const loadBtn = document.getElementById('openlist-load-btn');
    if (loadBtn) {
        loadBtn.disabled = true;
        loadBtn.textContent = '加载中...';
    }

    try {
        if (!_openListClient) await initOpenListClient();

        let mediaUrl = null;
        let mediaType = 'video';
        let fileName = '';
        let subtitleData = null;

        // 获取媒体文件 URL
        for (const file of _openListSelectedFiles) {
            if (isMediaFile(file.name)) {
                const detail = await _openListClient.getFileDetail(file.path);
                const rawUrl = detail.data?.raw_url || detail.data?.url;
                if (!rawUrl) {
                    alert('无法获取文件播放链接: ' + file.name);
                    continue;
                }
                mediaUrl = rawUrl;
                mediaType = isVideoFile(file.name) ? 'video' : 'audio';
                fileName = file.name;
                break;
            }
        }

        // 获取字幕文件内容
        for (const file of _openListSelectedFiles) {
            if (isSubtitleFile(file.name)) {
                const detail = await _openListClient.getFileDetail(file.path);
                const rawUrl = detail.data?.raw_url || detail.data?.url;
                if (!rawUrl) {
                    alert('无法获取字幕文件链接: ' + file.name);
                    continue;
                }

                const resp = await fetch(rawUrl);
                const text = await resp.text();
                const ext = getFileExt(file.name);
                subtitleData = parseSubtitleText(text, ext);
                break;
            }
        }

        // 打开 player.html 标签页播放
        if (mediaUrl || subtitleData) {
            const tab = await chrome.tabs.create({
                url: chrome.runtime.getURL('src/player.html')
            });

            await new Promise(resolve => setTimeout(resolve, 500));

            if (mediaUrl) {
                chrome.tabs.sendMessage(tab.id, {
                    action: 'LOAD_MEDIA',
                    data: { mediaUrl, mediaType, fileName }
                });
            }

            if (subtitleData) {
                chrome.tabs.sendMessage(tab.id, {
                    action: 'LOAD_SUBTITLE',
                    data: subtitleData
                });
            }
        }

        // Close modal
        const modal = document.getElementById('openlist-browser-modal');
        if (modal) modal.remove();

    } catch (e) {
        console.error('[LRC Toolkit] OpenList load error:', e);
        alert('加载失败: ' + e.message);
    } finally {
        if (loadBtn) {
            loadBtn.disabled = false;
            loadBtn.textContent = '加载选中文件';
        }
    }
}

export async function openOpenListBrowser() {
    try {
        await initOpenListClient();
        const pingResult = await _openListClient.ping();
        if (!pingResult.ok) {
            alert('无法连接到 OpenList 服务。\n\n请检查：\n1. OpenList 服务是否运行\n2. 设置中的地址是否正确\n3. 网络是否可达');
            return;
        }
    } catch (e) {
        alert('无法连接到 OpenList 服务: ' + e.message);
        return;
    }

    _openListCurrentPath = '/';
    _openListSelectedFiles = [];
    createOpenListBrowserModal();
    openListNavigate('/');
}

export function initLocalViewUI() {
    const btnImportLocal = document.getElementById('btn-import-local');
    const localFileInput = document.getElementById('local-file-input');

    if (btnImportLocal && localFileInput) {
        btnImportLocal.addEventListener('click', () => localFileInput.click());
        localFileInput.addEventListener('change', handleLocalFileImport);
    }

    const btnOpenList = document.getElementById('btn-openlist');
    if (btnOpenList) {
        btnOpenList.addEventListener('click', openOpenListBrowser);
    }

    // 侧边栏设置 Tab 中的快捷入口
    const sidebarBrowseOpenlist = document.getElementById('sidebar-browse-openlist');
    if (sidebarBrowseOpenlist) {
        sidebarBrowseOpenlist.addEventListener('click', openOpenListBrowser);
    }

    const sidebarImportLocal = document.getElementById('sidebar-import-local');
    if (sidebarImportLocal && localFileInput) {
        sidebarImportLocal.addEventListener('click', () => localFileInput.click());
    }
}

export function setStatus(msg, type) {
    const el = document.getElementById('load-status');
    if (!el) return;
    if (msg) {
        el.style.display = 'block';
        el.textContent = msg;
        el.className = 'load-status' + (type === 'error' ? ' error' : type === 'info' ? ' info' : '');
    } else {
        el.style.display = 'none';
    }
}

export async function downloadDict() {
    const btn = document.getElementById('btn-download-dict');
    if (btn) {
        btn.disabled = true;
        btn.textContent = '下载中...';
    }
    try {
        await chrome.runtime.sendMessage({ type: 'INIT_DICT' });
        await updateDictUI();
    } catch (e) {
        console.error('[LRC Toolkit] Dict download failed:', e);
        if (btn) {
            btn.disabled = false;
            btn.textContent = '重试下载';
        }
    }
}

export async function clearDictCache() {
    if (!confirm('确定要清理字典缓存吗？清理后需要重新下载才能使用分词功能。')) return;
    try {
        await chrome.runtime.sendMessage({ type: 'CLEAR_CACHE' });
        await updateDictUI();
    } catch (e) {
        console.error('[LRC Toolkit] Clear cache failed:', e);
    }
}

export async function updateDictUI() {
    const dictStatus = document.getElementById('dict-status');
    const btnDownloadDict = document.getElementById('btn-download-dict');
    const btnClearDict = document.getElementById('btn-clear-dict');
    const dictCacheInfo = document.getElementById('dict-cache-info');
    const dictCacheSize = document.getElementById('dict-cache-size');

    try {
        const [statusResp, cacheResp] = await Promise.all([
            chrome.runtime.sendMessage({ type: 'CHECK_STATUS' }),
            chrome.runtime.sendMessage({ type: 'GET_CACHE_INFO' })
        ]);

        if (statusResp && statusResp.ready) {
            const sourceMap = {
                'indexeddb_cache': 'IndexedDB 缓存',
                'extension_bundle': '插件内置',
                'downloaded_and_cached': '已下载并缓存',
                'fallback': '简易分词（无字典）'
            };
            const sourceText = sourceMap[statusResp.source] || statusResp.source || '未知';
            if (dictStatus) dictStatus.innerHTML = `<span style="color:#00c853;">✅ 分词引擎就绪</span> <span style="color:#aaa;font-size:12px;">(${sourceText})</span>`;
            if (btnDownloadDict) btnDownloadDict.style.display = 'none';
            if (btnClearDict) btnClearDict.style.display = 'inline-block';
        } else {
            if (dictStatus) dictStatus.innerHTML = `<span style="color:#ff9100;">⏳ 字典未加载</span> <span style="color:#aaa;font-size:12px;">点击下方按钮下载</span>`;
            if (btnDownloadDict) btnDownloadDict.style.display = 'inline-block';
            if (btnClearDict) btnClearDict.style.display = 'none';
        }

        if (cacheResp && cacheResp.cached) {
            if (dictCacheInfo) dictCacheInfo.style.display = 'flex';
            if (dictCacheSize) dictCacheSize.textContent = `缓存: ${cacheResp.sizeMB} MB`;
        } else {
            if (dictCacheInfo) dictCacheInfo.style.display = 'none';
        }
    } catch (e) {
        if (dictStatus) dictStatus.innerHTML = `<span style="color:#ff1744;">❌ 状态检查失败</span>`;
    }
}

export function initChromeMessageListener() {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (message.type === 'DICT_DOWNLOAD_PROGRESS') {
            const dictProgress = document.getElementById('dict-progress');
            const dictProgressFill = document.getElementById('dict-progress-fill');
            const dictProgressText = document.getElementById('dict-progress-text');
            if (dictProgress) dictProgress.style.display = 'block';
            if (dictProgressFill) dictProgressFill.style.width = message.progress + '%';
            if (dictProgressText) {
                const rMB = (message.receivedBytes / 1024 / 1024).toFixed(1);
                const tMB = (message.totalBytes / 1024 / 1024).toFixed(1);
                dictProgressText.textContent = `${rMB} MB / ${tMB} MB`;
            }
        }

        if (message.type === 'CC_STATE_CHANGED') {
            setCcActive(message.active);
        }

        if (message.type === 'CC_ACTIVATE_REQUEST') {
            if (AppState.subtitlesData.length > 0 && mediaEngine._tabId) {
                activateCC();
            } else {
                loadYouTubeSubtitles().then(() => {
                    if (AppState.subtitlesData.length > 0) activateCC();
                });
            }
        }

        if (message.type === 'CC_DEACTIVATE_REQUEST') {
            deactivateCC();
        }

        if (message.type === 'LOOKUP_WORD') {
            (async () => {
                try {
                    const word = message.prototype || message.word;
                    const result = await dictManager.lookup(word, AppState.currentLanguage, message.prototype);
                    return result;
                } catch (e) { return null; }
            })().then(sendResponse);
            return true;
        }

        if (message.type === 'AUTO_LOAD_SUBTITLES') {
            if (AppState.subtitlesData.length === 0) {
                loadYouTubeSubtitles();
            }
        }
    });

    chrome.storage.session.get('autoLoadSubtitles').then((result) => {
        if (result.autoLoadSubtitles && AppState.subtitlesData.length === 0) {
            chrome.storage.session.remove('autoLoadSubtitles');
            loadYouTubeSubtitles();
        }
    });

    chrome.storage.session.get('lrc_migrated_state').then((result) => {
        const migratedState = result.lrc_migrated_state;
        if (migratedState && migratedState.source === 'player-tab' && AppState.subtitlesData.length === 0) {
            chrome.storage.session.remove('lrc_migrated_state');
            deserializeAndApplyState(migratedState);
        }
    });
}
