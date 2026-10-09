// player-setup.js — Player setup functions extracted from player.js (C6 batch 5+6)
// All external dependencies injected via initPlayerSetup(deps, state)

import { translateAllSubtitles } from './player-translate.js';
import { showTrackSelector } from './track-selector-ui.js';
import { parseJson3, detectLanguage, segmentJapaneseSubtitles, segmentEnglishSubtitles, segmentSubtitlesUnified } from '../../modules/subtitle-processor.js';
import { subtitleSegmenter } from '../../modules/subtitle-segmenter.js';
import { segmentWithTokenizer, annotateVocab, convertLinesToSubtitlesData } from '../../modules/subtitle-annotate-core.js';

let _deps = {};
let _state = {};

export function initPlayerSetup(deps, state) {
    _deps = deps;
    _state = state;
}

export async function loadAndApplySettings() {
    const result = await chrome.storage.local.get('lrc_toolkit_settings');
    const settings = result.lrc_toolkit_settings;
    if (!settings) return;
    if (settings.darkMode !== undefined) {
        document.body.classList.toggle('dark-mode', settings.darkMode);
    }
    if (settings.fontScale !== undefined) {
        document.documentElement.style.setProperty('--card-scale', settings.fontScale);
    }
    if (settings.cardWidth !== undefined) {
        document.documentElement.style.setProperty('--card-max-width', settings.cardWidth + 'px');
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
    if (settings.speakerMaskMode !== undefined) {
        window.isSpeakerMaskMode = settings.speakerMaskMode;
        const cb = document.getElementById('speaker-mask-mode-checkbox');
        if (cb) cb.checked = settings.speakerMaskMode;
    }
    if (settings.speakerMaskMute !== undefined) {
        window.isMuteOnSpeakerMask = settings.speakerMaskMute;
        const cb = document.getElementById('speaker-mask-mute-checkbox');
        if (cb) cb.checked = settings.speakerMaskMute;
    }
    if (settings.maskShowReading !== undefined) {
        document.body.classList.toggle('mask-show-reading', settings.maskShowReading);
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

export async function initOpenListClient() {
    const settings = await getOpenListSettings();
    _state._openListClient = new _deps.OpenListClient(settings.baseUrl, settings.token);
    if (!settings.token && settings.username) {
        try {
            const result = await _state._openListClient.login(settings.username, settings.password);
            const token = result?.data?.token || result?.token || '';
            if (token) {
                settings.token = token;
                chrome.storage.local.get('lrc_toolkit_settings', (res) => {
                    const s = res.lrc_toolkit_settings || {};
                    if (!s.localView) s.localView = {};
                    s.localView.openlistToken = token;
                    s.localView.openlistConnected = true;
                    chrome.storage.local.set({ lrc_toolkit_settings: s });
                });
            }
        } catch (e) {
            console.warn('[Player] OpenList login failed:', e);
        }
    }
    return _state._openListClient;
}

export function openOpenListBrowser(mode = 'media') {
    _state._openListMode = mode;
    const existing = document.getElementById('openlist-browser-modal');
    if (existing) existing.remove();

    const modeLabel = mode === 'media' ? '媒体文件' : '字幕文件';
    const overlay = document.createElement('div');
    overlay.id = 'openlist-browser-modal';
    overlay.className = 'openlist-modal-overlay';
    overlay.innerHTML = `
        <div class="openlist-modal">
            <div class="openlist-modal-header">
                <span class="openlist-modal-title">\u9009\u62e9${modeLabel}</span>
                <button class="openlist-modal-close" id="openlist-close-btn">\u00d7</button>
            </div>
            <div class="openlist-nav" id="openlist-nav"></div>
            <div class="openlist-file-list" id="openlist-file-list">
                <div class="openlist-loading">\u52a0\u8f7d\u4e2d...</div>
            </div>
            <div class="openlist-modal-footer">
                <div class="openlist-selection-info" id="openlist-selection-info">\u70b9\u51fb\u9009\u62e9\u6587\u4ef6</div>
                <button class="openlist-load-btn" id="openlist-load-btn" disabled>\u9009\u62e9</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    document.getElementById('openlist-close-btn').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

    _state._openListSelectedFiles = [];
    _state._openListCurrentPath = '/';
    openListNavigate('/');
}

export async function openListNavigate(path) {
    _state._openListCurrentPath = path;
    const listEl = document.getElementById('openlist-file-list');
    const navEl = document.getElementById('openlist-nav');
    if (!listEl) return;

    listEl.innerHTML = '<div class="openlist-loading">\u52a0\u8f7d\u4e2d...</div>';

    const parts = path.split('/').filter(Boolean);
    let navHtml = `<span class="openlist-nav-path" data-path="/">/</span>`;
    let accumulated = '';
    for (const part of parts) {
        accumulated += '/' + part;
        navHtml += `<span class="openlist-nav-separator">/</span><span class="openlist-nav-path" data-path="${accumulated}">${part}</span>`;
    }
    navEl.innerHTML = navHtml;
    navEl.querySelectorAll('.openlist-nav-path').forEach(el => {
        el.addEventListener('click', () => openListNavigate(el.dataset.path));
    });

    try {
        if (!_state._openListClient) await initOpenListClient();
        const result = await _state._openListClient.listFiles(path);

        let items = [];
        if (result?.data?.content && Array.isArray(result.data.content)) {
            items = result.data.content;
        } else if (result?.content && Array.isArray(result.content)) {
            items = result.content;
        } else if (Array.isArray(result?.data)) {
            items = result.data;
        }

        if (items.length === 0) {
            listEl.innerHTML = `<div style="text-align:center;color:#6b7280;padding:40px 0;">此目录为�?/div>`;
            return;
        }

        items.sort((a, b) => {
            if (a.is_dir && !b.is_dir) return -1;
            if (!a.is_dir && b.is_dir) return 1;
            return (a.name || '').localeCompare(b.name || '');
        });

        listEl.innerHTML = '';
        for (const item of items) {
            // Ensure item has a full path for getFileDetail
            if (!item.path) {
                item.path = _state._openListCurrentPath.replace(/\/$/, '') + '/' + item.name;
            }
            item.parentPath = _state._openListCurrentPath;

            const el = document.createElement('div');
            el.className = 'openlist-file-item';
            const icon = item.is_dir ? '📁' : (_deps.isMediaFile(item.name) ? '🎬' : (_deps.isSubtitleFile(item.name) ? '📄' : '📎'));
            const sizeStr = item.size ? _deps.formatFileSize(item.size) : '';
            el.innerHTML = `
                <span class="openlist-file-icon">${icon}</span>
                <span class="openlist-file-name">${item.name}</span>
                ${sizeStr ? `<span class="openlist-file-size">${sizeStr}</span>` : ''}
            `;

            if (item.is_dir) {
                el.addEventListener('click', () => openListNavigate(item.path || (_state._openListCurrentPath + '/' + item.name)));
            } else {
                el.addEventListener('click', (evt) => {
                    if (evt.ctrlKey || evt.metaKey) {
                        // Multi-select: toggle this item
                        const idx = _state._openListSelectedFiles.findIndex(f => f.path === item.path);
                        if (idx >= 0) {
                            _state._openListSelectedFiles.splice(idx, 1);
                            el.classList.remove('selected');
                        } else {
                            _state._openListSelectedFiles.push(item);
                            el.classList.add('selected');
                        }
                    } else {
                        // Single select
                        listEl.querySelectorAll('.openlist-file-item').forEach(e => e.classList.remove('selected'));
                        el.classList.add('selected');
                        _state._openListSelectedFiles = [item];
                    }
                    updateOpenListSelectionInfo();
                });
            }
            listEl.appendChild(el);
        }
    } catch (e) {
        listEl.innerHTML = `<div class="openlist-error">加载失败: ${e.message}<br><small>请确�?OpenList 正在运行且设置中已连�?/small></div>`;
    }
}

export function updateOpenListSelectionInfo() {
    const info = document.getElementById('openlist-selection-info');
    const loadBtn = document.getElementById('openlist-load-btn');
    if (_state._openListSelectedFiles.length > 0) {
        const mediaCount = _state._openListSelectedFiles.filter(f => _deps.isMediaFile(f.name)).length;
        const subCount = _state._openListSelectedFiles.filter(f => _deps.isSubtitleFile(f.name)).length;
        const parts = [];
        if (mediaCount > 0) parts.push(`${mediaCount} 个媒体`);
        if (subCount > 0) parts.push(`${subCount} 个字幕`);
        info.textContent = `已选择: ${parts.join(' + ')} (Ctrl+点击多选)`;
        loadBtn.disabled = false;
    } else {
        info.textContent = '点击选择文件 (Ctrl+点击多选)';
        loadBtn.disabled = true;
    }
}

export async function loadOpenListSelectedFiles() {
    if (_state._openListSelectedFiles.length === 0) return;

    const loadBtn = document.getElementById('openlist-load-btn');
    if (loadBtn) { loadBtn.disabled = true; loadBtn.textContent = '选择中...'; }

    try {
        // Store selected files in state variables based on mode
        console.log('[Player] loadOpenListSelectedFiles, mode:', _state._openListMode, 'files:', JSON.stringify(_state._openListSelectedFiles.map(f => ({name: f.name, path: f.path, is_dir: f.is_dir}))));
        if (_state._openListMode === 'media') {
            const mediaFiles = _state._openListSelectedFiles.filter(f => _deps.isMediaFile(f.name));
            if (mediaFiles.length > 0) {
                _state._cloudMediaFile = mediaFiles[0];
            } else if (_state._openListSelectedFiles.length > 0) {
                // If no media file detected by extension, use the first selected file anyway
                _state._cloudMediaFile = _state._openListSelectedFiles[0];
            }
            if (_state._cloudMediaFile) {
                const statusEl = document.getElementById('media-cloud-status');
                if (statusEl) statusEl.textContent = _state._cloudMediaFile.name;
            }
        } else if (_state._openListMode === 'subtitle') {
            const subFiles = _state._openListSelectedFiles.filter(f => _deps.isSubtitleFile(f.name));
            if (subFiles.length > 0) {
                _state._cloudSubFile = subFiles[0];
            } else if (_state._openListSelectedFiles.length > 0) {
                _state._cloudSubFile = _state._openListSelectedFiles[0];
            }
            if (_state._cloudSubFile) {
                const statusEl = document.getElementById('sub-cloud-status');
                if (statusEl) statusEl.textContent = _state._cloudSubFile.name;
            }
        }

        // Close modal
        const modal = document.getElementById('openlist-browser-modal');
        if (modal) modal.remove();

    } catch (e) {
        console.error('[Player] OpenList selection error:', e);
        alert('选择失败: ' + e.message);
    } finally {
        if (loadBtn) { loadBtn.disabled = false; loadBtn.textContent = '选择'; }
    }
}

export async function openFileStore() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(_deps.FILE_STORE_DB, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(_deps.FILE_STORE_OBJ)) {
                db.createObjectStore(_deps.FILE_STORE_OBJ);
            }
        };
        req.onsuccess = () => {
            const db = req.result;
            resolve({
                async get(key) {
                    return new Promise((res, rej) => {
                        const tx = db.transaction(_deps.FILE_STORE_OBJ, 'readonly');
                        const r = tx.objectStore(_deps.FILE_STORE_OBJ).get(key);
                        r.onsuccess = () => res(r.result);
                        r.onerror = rej;
                    });
                },
                async delete(key) {
                    return new Promise((res, rej) => {
                        const tx = db.transaction(_deps.FILE_STORE_OBJ, 'readwrite');
                        tx.objectStore(_deps.FILE_STORE_OBJ).delete(key);
                        tx.oncomplete = res;
                        tx.onerror = rej;
                    });
                },
            });
        };
        req.onerror = reject;
    });
}

export async function loadFilesFromUrlParams() {
    const params = new URLSearchParams(window.location.search);
    const filesParam = params.get('files');
    if (!filesParam) return;

    try {
        const fileIds = JSON.parse(filesParam);
        const store = await openFileStore();

        for (const fileInfo of fileIds) {
            const file = await store.get(fileInfo.id);
            if (!file) {
                console.warn('[Player] File not found in IndexedDB:', fileInfo.id);
                continue;
            }

            if (fileInfo.type === 'media') {
                const objectUrl = URL.createObjectURL(file);
                const mediaType = _deps.isVideoFile(file.name) ? 'video' : 'audio';
                if (_deps.mediaEngine) {
                    let sourceInfo = null;
                    try {
                        const fileHash = await _deps.LearningDB.computeFileHash(file);
                        sourceInfo = {
                            source_type: _deps.LearningDB.SOURCE_TYPES.LOCAL,
                            source_id: fileHash,
                            source_meta: { title: file.name },
                            video_ref: { type: 'object_url' },
                        };
                    } catch (e) { console.warn('[LearningDB] computeFileHash failed:', e); }
                    _deps.loadMediaWithLearning(objectUrl, file.name, file, sourceInfo, false);
                }
                // 更新 #media-title 为文件名（去扩展名）
                const titleEl = document.getElementById('media-title');
                if (titleEl) titleEl.textContent = file.name.replace(/\.[^/.]+$/, '');
            } else if (fileInfo.type === 'subtitle') {
                const text = await file.text();
                const ext = '.' + file.name.split('.').pop().toLowerCase();
                const format = { srt: 'srt', vtt: 'vtt', ass: 'ass', lrc: 'lrc', json3: 'json3', json: 'json3' }[ext.replace('.', '')] || 'srt';
                if (_deps.loadSubtitlesFromAPI) {
                    await _deps.loadSubtitlesFromAPI(text, format, 'auto', {});
                }
            }

            await store.delete(fileInfo.id);
        }
    } catch (e) {
        console.error('[Player] Failed to load files from URL params:', e);
    }
}

export function bindDataActions() {
    document.querySelectorAll('[data-action]').forEach(el => {
        const action = el.dataset.action;
        switch (action) {
            case 'toggle-theme':
                el.addEventListener('click', () => { if (_deps.toggleTheme) _deps.toggleTheme(); });
                break;
            case 'layout-top-bottom':
                el.addEventListener('click', () => { if (_deps.setLayout) _deps.setLayout('top-bottom'); });
                break;
            case 'layout-left-right':
                el.addEventListener('click', () => { if (_deps.setLayout) _deps.setLayout('left-right'); });
                break;
            case 'toggle-pip':
                el.addEventListener('click', () => { if (_deps.toggleDocumentPiP) _deps.toggleDocumentPiP(); });
                break;
            case 'toggle-drawer':
                el.addEventListener('click', () => { if (_deps.toggleDrawer) _deps.toggleDrawer(false); });
                break;
            case 'toggle-fullscreen':
                el.addEventListener('click', () => { if (_deps.toggleFullscreen) _deps.toggleFullscreen(); });
                break;
            case 'toggle-chapter-filter':
                el.addEventListener('click', () => { if (_deps.toggleChapterFilterMode) _deps.toggleChapterFilterMode(); });
                break;
            case 'toggle-filter':
                el.addEventListener('click', () => { _deps.toggleFilterSection(); });
                break;
            case 'switch-tab': {
                const tab = el.dataset.tab;
                el.addEventListener('click', () => { if (_deps.switchTab) _deps.switchTab(tab, el); });
                break;
            }
            case 'toggle-focus': {
                const target = el.dataset.target;
                el.addEventListener('click', () => { _deps.toggleFocusMode(el, target); });
                break;
            }
            case 'toggle-search': {
                const target = el.dataset.target;
                el.addEventListener('click', () => { _deps.toggleSearchBox(target); });
                break;
            }
        }
    });
}

export function setupWelcomeScreen() {
    const welcomeScreen = document.getElementById('welcome-screen');
    if (!welcomeScreen) return;

    // Media: cloud button -> open OpenList browser
    document.getElementById('media-cloud-btn')?.addEventListener('click', () => {
        openOpenListBrowser('media');
    });

    // Media: URL button -> show URL input overlay
    document.getElementById('media-url-btn')?.addEventListener('click', () => {
        document.getElementById('overlay-media-url').style.display = '';
        const input = document.getElementById('media-url-input');
        if (input) { input.value = _state._mediaUrlValue; input.focus(); }
    });

    // Subtitle: cloud button -> open OpenList browser
    document.getElementById('sub-cloud-btn')?.addEventListener('click', () => {
        openOpenListBrowser('subtitle');
    });

    // Subtitle: paste button -> show paste overlay
    document.getElementById('sub-paste-btn')?.addEventListener('click', () => {
        document.getElementById('overlay-sub-paste').style.display = '';
        const textarea = document.getElementById('subtitle-input');
        if (textarea) { textarea.value = _state._pastedSubContent; textarea.focus(); }
    });

    // Subtitle: music platform button -> show music search overlay
    document.getElementById('sub-music-btn')?.addEventListener('click', () => {
        document.getElementById('overlay-music-search').style.display = '';
    });

    // Music platform search functionality
    initMusicPlatformSearch();
    initCrossLyricOverlay();

    // Overlay close buttons
    welcomeScreen.querySelectorAll('[data-overlay-close]').forEach(btn => {
        btn.addEventListener('click', () => {
            btn.closest('.welcome-overlay').style.display = 'none';
        });
    });

    // Click overlay backdrop to close
    welcomeScreen.querySelectorAll('.welcome-overlay').forEach(overlay => {
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) overlay.style.display = 'none';
        });
    });

    // Media URL confirm
    document.getElementById('media-url-confirm')?.addEventListener('click', () => {
        _state._mediaUrlValue = document.getElementById('media-url-input')?.value?.trim() || '';
        const statusEl = document.getElementById('media-url-status');
        if (statusEl) statusEl.textContent = _state._mediaUrlValue ? '✓' : '';
        document.getElementById('overlay-media-url').style.display = 'none';
    });

    // Subtitle paste confirm
    document.getElementById('sub-paste-confirm')?.addEventListener('click', () => {
        _state._pastedSubContent = document.getElementById('subtitle-input')?.value?.trim() || '';
        const statusEl = document.getElementById('sub-paste-status');
        if (statusEl) statusEl.textContent = _state._pastedSubContent ? '✓' : '';
        document.getElementById('overlay-sub-paste').style.display = 'none';
    });

    // Auto-detect paste format hint
    const subTextarea = document.getElementById('subtitle-input');
    if (subTextarea) {
        subTextarea.addEventListener('input', () => {
            const hint = document.getElementById('paste-format-hint');
            if (hint) {
                const fmt = _deps.detectSubtitleFormat(subTextarea.value);
                hint.textContent = fmt ? `检测到格式: ${fmt.toUpperCase()}` : '';
            }
        });
    }

    // File input change -> display file name
    const fileInputs = {
        'file-lrc': 'sub-local-status',
        'file-media': 'media-local-status',
        'file-translation': 'file-translation-name',
        'file-ruby': 'file-ruby-name',
        'file-speaker': 'file-speaker-name',
        'file-chapter': 'file-chapter-name',
        'file-studylist': 'file-studylist-name',
    };
    for (const [inputId, nameId] of Object.entries(fileInputs)) {
        const input = document.getElementById(inputId);
        const nameEl = document.getElementById(nameId);
        if (input && nameEl) {
            input.addEventListener('change', () => {
                if (input.files.length > 0) {
                    nameEl.textContent = input.files[0].name;
                    nameEl.classList.add('has-file');
                } else {
                    nameEl.textContent = inputId === 'file-lrc' || inputId === 'file-media' ? '未选择' : '';
                    nameEl.classList.remove('has-file');
                }
            });
        }
    }

    // Drag & Drop on the whole welcome screen
    setupDragAndDrop();
}

export function initMusicPlatformSearch() {
    const searchInput = document.getElementById('music-search-input');
    const searchBtn = document.getElementById('music-search-btn');
    const resultsContainer = document.getElementById('music-search-results');
    const sourceTabs = document.querySelectorAll('.music-source-tab');

    // Source tab switching — 取消正在进行的搜索
    sourceTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            if (_state._searchAbortController) {
                _state._searchAbortController.abort();
                _state._searchAbortController = null;
                _state._isSearchingMusic = false;
            }
            sourceTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            _state._currentMusicSource = tab.dataset.source;
            resultsContainer.innerHTML = '<div class="music-search-placeholder">输入关键词搜索歌曲</div>';
        });
    });

    // Search button click
    searchBtn?.addEventListener('click', performMusicSearch);

    // Enter key in search input
    searchInput?.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            performMusicSearch();
        }
    });
}

export async function performMusicSearch() {
    const searchInput = document.getElementById('music-search-input');
    const resultsContainer = document.getElementById('music-search-results');
    const keyword = searchInput?.value?.trim();

    if (!keyword) return;

    if (_state._isSearchingMusic) return;
    _state._isSearchingMusic = true;

    // 创建新的 AbortController
    _state._searchAbortController = new AbortController();
    const signal = _state._searchAbortController.signal;

    resultsContainer.innerHTML = '<div class="music-search-loading">搜索中...</div>';

    try {
        let songs = [];
        if (_state._currentMusicSource === 'netease') {
            songs = await _deps.NetEaseAPI.searchSongs(keyword, 1, 20, signal);
        } else if (_state._currentMusicSource === 'qq') {
            songs = await _deps.QQMusicAPI.searchSongs(keyword, 0, 1, signal);
        } else if (_state._currentMusicSource === 'kugou') {
            songs = await _deps.KugouAPI.searchSongs(keyword, 1, 20, signal);
        }

        console.log(`[Player] ${_state._currentMusicSource} search for "${keyword}": ${songs.length} results`, songs.slice(0, 2));

        if (signal.aborted) return;

        if (songs.length === 0) {
            resultsContainer.innerHTML = '<div class="music-search-empty">未找到相关歌曲</div>';
            return;
        }

        renderMusicSearchResults(songs);
    } catch (error) {
        if (error.name === 'AbortError' || signal.aborted) return;
        console.error('Music search error:', error);
        resultsContainer.innerHTML = `<div class="music-search-error">搜索失败: ${error.message}</div>`;
    } finally {
        if (_state._searchAbortController === signal) {
            _state._searchAbortController = null;
        }
        _state._isSearchingMusic = false;
    }
}

export function renderMusicSearchResults(songs) {
    const resultsContainer = document.getElementById('music-search-results');

    const html = songs.map(song => {
        const thumbUrl = song.albumPic || '';
        const fallback = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
        return `
        <div class="music-search-item" data-song-id="${song.id}" data-song-mid="${song.mid || ''}">
            <img class="music-search-item-thumb" src="${thumbUrl || fallback}" alt="" onerror="this.src='${fallback}'">
            <div class="music-search-item-info">
                <div class="music-search-item-title">${_deps.escapeHtml(song.name)}</div>
                <div class="music-search-item-artist">${_deps.escapeHtml(song.artists)}</div>
                <div class="music-search-item-album">${_deps.escapeHtml(song.album)}</div>
            </div>
            <button class="music-search-item-btn" data-action="load-song">加载</button>
        </div>
    `}).join('');

    resultsContainer.innerHTML = html;

    // Add click handlers for load buttons
    resultsContainer.querySelectorAll('[data-action="load-song"]').forEach((btn, index) => {
        btn.addEventListener('click', () => loadMusicSong(songs[index]));
    });
}

export async function loadMusicSong(song) {
    const loadBtn = document.querySelector(`[data-song-id="${song.id}"] .music-search-item-btn`);
    if (loadBtn) {
        loadBtn.textContent = '加载中...';
        loadBtn.disabled = true;
    }

    try {
        let lyricData;
        let audioUrl = '';
        let lrcText = '';
        let verbatimLines = null; // YRC/QRC parsed lines with word-level timestamps

        if (song.source === 'netease') {
            // Get lyric and audio URL from NetEase
            const lyricResult = await _deps.NetEaseAPI.getLyric(song.id);
            lyricData = lyricResult;
            try {
                const audioUrls = await _deps.NetEaseAPI.getSongUrl([song.id]);
                audioUrl = audioUrls[song.id] || '';
            } catch (e) {
                console.warn('[Player] NetEase getSongUrl failed:', e.message);
            }

            // Try YRC first, then fall back to LRC
            const yrcLines = _deps.NetEaseAPI.parseYRC(lyricData.yrc);
            if (yrcLines.length > 0) {
                verbatimLines = yrcLines;
                // Also generate LRC text as fallback
                lrcText = yrcLines.map(line => {
                    const totalMs = line.startTime;
                    const min = Math.floor(totalMs / 60000);
                    const sec = Math.floor((totalMs % 60000) / 1000);
                    const ms = Math.round(totalMs % 1000);
                    return `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(ms).padStart(3, '0')}]${line.text}`;
                }).join('\n');
                console.log('[Player] Using YRC lyrics, lines:', yrcLines.length);
            } else {
                // Use raw LRC text directly
                lrcText = lyricData.lyric;
                console.log('[Player] Using LRC lyrics (no YRC), will prompt for cross-lyric');
                _state._pendingCrossLyricSong = song;
            }
        } else if (song.source === 'qq') {
            // Get lyric from QQ Music
            lyricData = await _deps.QQMusicAPI.getLyric(song.id, song.mid);

            // Try to get audio URL using mid (独立 try-catch)
            try {
                if (song.mid) {
                    audioUrl = await _deps.QQMusicAPI.getSongUrl(song.mid);
                }
            } catch (e) {
                console.warn('[Player] QQ Music getSongUrl failed:', e.message);
            }

            // Try QRC first, then fall back to LRC
            const qrcLines = _deps.QQMusicAPI.parseQRC(lyricData.qrc);
            if (qrcLines.length > 0) {
                verbatimLines = qrcLines;
                lrcText = qrcLines.map(line => {
                    const totalMs = line.startTime;
                    const min = Math.floor(totalMs / 60000);
                    const sec = Math.floor((totalMs % 60000) / 1000);
                    const ms = Math.round(totalMs % 1000);
                    return `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(ms).padStart(3, '0')}]${line.text}`;
                }).join('\n');
                console.log('[Player] Using QRC lyrics, lines:', qrcLines.length);
            } else {
                lrcText = lyricData.lyric;
                console.log('[Player] Using LRC lyrics (no QRC)');
            }
        } else if (song.source === 'kugou') {
            // Get lyric from Kugou Music
            lyricData = await _deps.KugouAPI.getLyric(song.hash || song.id, song.duration);

            // Get audio URL (独立 try-catch，播放链接失败不阻止歌词加载)
            try {
                audioUrl = await _deps.KugouAPI.getSongUrl(song.hash || song.id, song.extra?.album_id);
            } catch (e) {
                console.warn('[Player] Kugou getSongUrl failed:', e.message);
            }

            // KRC is already decoded to plain text by getLyric
            if (lyricData.isKRC && lyricData.krc) {
                const krcLines = _deps.KugouAPI.parseKRC(lyricData.krc);
                if (krcLines.length > 0) {
                    verbatimLines = krcLines;
                    lrcText = krcLines.map(line => {
                        const totalMs = line.startTime;
                        const min = Math.floor(totalMs / 60000);
                        const sec = Math.floor((totalMs % 60000) / 1000);
                        const ms = Math.round(totalMs % 1000);
                        return `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(ms).padStart(3, '0')}]${line.text}`;
                    }).join('\n');
                } else {
                    lrcText = lyricData.lyric;
                }
            } else {
                lrcText = lyricData.lyric;
            }
        }

        if (!lrcText || lrcText.trim().length === 0) {
            throw new Error('No lyrics available for this song');
        }

        // Set media URL if available
        if (audioUrl) {
            window._mediaUrlValue = audioUrl;
            // Load media
            if (_deps.mediaEngine) {
                const sourceType = song.source === 'qq' ? _deps.LearningDB.SOURCE_TYPES.QQMUSIC
                    : song.source === 'kugou' ? _deps.LearningDB.SOURCE_TYPES.KUGOU
                    : _deps.LearningDB.SOURCE_TYPES.NETEASE;
                const sourceInfo = {
                    source_type: sourceType,
                    source_id: _deps.LearningDB.makeSourceId(sourceType, song.id),
                    source_meta: { title: song.name, artist: song.artists },
                    video_ref: { type: 'url', url: audioUrl },
                };
                _deps.loadMediaWithLearning(audioUrl, song.name, null, sourceInfo, false);
            }
        }

        // Update status
        const statusEl = document.getElementById('sub-music-status');
        if (statusEl) statusEl.textContent = '✓';

        // Close overlay
        document.getElementById('overlay-music-search').style.display = 'none';

        // Hide welcome screen
        const welcomeScreen = document.getElementById('welcome-screen');
        if (welcomeScreen) welcomeScreen.style.display = 'none';

        if (verbatimLines) {
            await _deps.applyVerbatimLines(verbatimLines, lyricData.translation, _deps.dictManager);
        } else {
            // Regular LRC: go through the standard pipeline
            const extras = {};
            if (lyricData.translation) {
                console.log('[Player] QQ Music translation available, length:', lyricData.translation.length, 'preview:', lyricData.translation.slice(0, 200));
                extras.translation_content = lyricData.translation;
            }
            if (lyricData.transliteration) {
                extras.ruby_content = lyricData.transliteration;
            }
            await _deps.loadSubtitlesFromAPI(lrcText, 'lrc', 'auto', extras);

            // 拼拼乐: 网易云缺逐字时，LRC 渲染完成后提示从其他平台获取逐字歌词
            if (_state._pendingCrossLyricSong) {
                const pendingSong = _state._pendingCrossLyricSong;
                _state._pendingCrossLyricSong = null;
                openCrossLyricOverlay(pendingSong);
            }
        }

    } catch (error) {
        console.error('Failed to load music song:', error);
        alert(`加载失败: ${error.message}`);
    } finally {
        if (loadBtn) {
            loadBtn.textContent = '加载';
            loadBtn.disabled = false;
        }
    }
}

export async function openCrossLyricOverlay(netEaseSong) {
    const overlay = document.getElementById('overlay-cross-lyric');
    if (!overlay) return;

    const keyword = `${netEaseSong.name} ${netEaseSong.artists || ''}`.trim();
    const keywordInput = document.getElementById('cross-lyric-keyword');
    if (keywordInput) keywordInput.value = keyword;

    overlay.style.display = '';
    await performCrossLyricSearch(keyword);
}

export async function performCrossLyricSearch(keyword) {
    const resultsEl = document.getElementById('cross-lyric-results');
    if (!resultsEl) return;

    resultsEl.innerHTML = '<div class="music-search-placeholder">正在搜索 QQ 音乐和酷狗...</div>';

    try {
        const [qqResults, kugouResults] = await Promise.all([
            _deps.QQMusicAPI.searchSongs(keyword, 0, 3).catch(e => {
                console.warn('[CrossLyric] QQ search failed:', e);
                return [];
            }),
            _deps.KugouAPI.searchSongs(keyword, 1, 3).catch(e => {
                console.warn('[CrossLyric] Kugou search failed:', e);
                return [];
            })
        ]);

        _state._crossLyricCandidates = {
            qq: (qqResults || []).slice(0, 3),
            kugou: (kugouResults || []).slice(0, 3)
        };

        renderCrossLyricResults(_state._crossLyricCandidates);
    } catch (e) {
        console.error('[CrossLyric] search failed:', e);
        resultsEl.innerHTML = '<div class="music-search-placeholder">搜索失败，请重试</div>';
    }
}

export function renderCrossLyricResults(candidates) {
    const resultsEl = document.getElementById('cross-lyric-results');
    if (!resultsEl) return;

    const fallback = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';


    const renderSection = (label, color, songs, sourceKey) => {
        if (!songs || songs.length === 0) {
            return `<div class="cross-lyric-section">
                <div class="cross-lyric-section-header" style="color:${color}">${label}（无匹配）</div>
            </div>`;
        }
        const items = songs.map(song => `
            <div class="music-search-item" data-cross-source="${sourceKey}" data-cross-id="${_deps.escapeHtml(String(song.id))}">
                <img class="music-search-item-thumb" src="${song.albumPic || fallback}" alt="" onerror="this.src='${fallback}'">
                <div class="music-search-item-info">
                    <div class="music-search-item-title">${_deps.escapeHtml(song.name)}</div>
                    <div class="music-search-item-artist">${_deps.escapeHtml(song.artists)}</div>
                    <div class="music-search-item-album">${_deps.escapeHtml(song.album)}</div>
                </div>
                <button class="music-search-item-btn" data-action="use-cross-lyric">用此逐字</button>
            </div>
        `).join('');
        return `<div class="cross-lyric-section">
            <div class="cross-lyric-section-header" style="color:${color}">${label}</div>
            ${items}
        </div>`;
    };

    const html =
        renderSection('QQ音乐', '#4dd0e1', candidates.qq, 'qq') +
        renderSection('酷狗音乐', '#ffb347', candidates.kugou, 'kugou');
    resultsEl.innerHTML = html;

    // 绑定"用此逐字"按钮
    resultsEl.querySelectorAll('[data-action="use-cross-lyric"]').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const item = e.target.closest('.music-search-item');
            if (!item) return;
            const sourceKey = item.dataset.crossSource;
            const songId = item.dataset.crossId;
            const song = _state._crossLyricCandidates[sourceKey].find(s => String(s.id) === songId);
            if (!song) return;

            btn.textContent = '获取中...';
            btn.disabled = true;
            try {
                const ok = await applyCrossVerbatim(song);
                if (ok) {
                    document.getElementById('overlay-cross-lyric').style.display = 'none';
                } else {
                    alert('未能获取该歌曲的逐字歌词');
                }
            } catch (err) {
                console.error('[CrossLyric] apply failed:', err);
                alert(`获取失败: ${err.message}`);
            } finally {
                btn.textContent = '用此逐字';
                btn.disabled = false;
            }
        });
    });
}

export async function applyCrossVerbatim(song) {
    let crossVerbatim = null;
    let crossTranslation = '';

    if (song.source === 'qq') {
        const lyricData = await _deps.QQMusicAPI.getLyric(song.id, song.mid);
        const qrcLines = _deps.QQMusicAPI.parseQRC(lyricData.qrc);
        if (qrcLines.length > 0) {
            crossVerbatim = qrcLines;
            crossTranslation = lyricData.translation || '';
        }
    } else if (song.source === 'kugou') {
        const lyricData = await _deps.KugouAPI.getLyric(song.hash || song.id, song.duration);
        if (lyricData.isKRC && lyricData.krc) {
            const krcLines = _deps.KugouAPI.parseKRC(lyricData.krc);
            if (krcLines.length > 0) {
                crossVerbatim = krcLines;
            }
        }
    }

    if (!crossVerbatim || crossVerbatim.length === 0) {
        console.warn('[CrossLyric] no verbatim lyrics from', song.source, song.name);
        return false;
    }

    console.log(`[CrossLyric] applying verbatim from ${song.source}: ${song.name} (${crossVerbatim.length} lines)`);
    await _deps.applyVerbatimLines(crossVerbatim, crossTranslation, _deps.dictManager);
    return true;
}

export function initCrossLyricOverlay() {
    const overlay = document.getElementById('overlay-cross-lyric');
    if (!overlay) return;

    const closeBtn = overlay.querySelector('[data-overlay-close]');
    if (closeBtn) {
        closeBtn.addEventListener('click', () => { overlay.style.display = 'none'; });
    }

    const searchBtn = document.getElementById('cross-lyric-search-btn');
    const keywordInput = document.getElementById('cross-lyric-keyword');
    if (searchBtn && keywordInput) {
        const trigger = () => {
            const kw = keywordInput.value.trim();
            if (kw) performCrossLyricSearch(kw);
        };
        searchBtn.addEventListener('click', trigger);
        keywordInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') trigger();
        });
    }
}

export function setupDragAndDrop() {
    const welcomeScreen = document.getElementById('welcome-screen');
    if (!welcomeScreen) return;

    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(evt => {
        welcomeScreen.addEventListener(evt, (e) => { e.preventDefault(); e.stopPropagation(); });
    });

    welcomeScreen.addEventListener('dragenter', () => welcomeScreen.classList.add('drag-over'));
    welcomeScreen.addEventListener('dragover', () => welcomeScreen.classList.add('drag-over'));
    welcomeScreen.addEventListener('dragleave', (e) => {
        if (!welcomeScreen.contains(e.relatedTarget)) welcomeScreen.classList.remove('drag-over');
    });
    welcomeScreen.addEventListener('drop', (e) => {
        welcomeScreen.classList.remove('drag-over');
        handleDroppedFiles(e.dataTransfer.files);
    });
}

export function handleDroppedFiles(fileList) {
    if (!fileList || fileList.length === 0) return;

    for (const file of fileList) {
        const name = file.name.toLowerCase();
        const ext = name.split('.').pop();

        if (_deps.isSubtitleFile(name)) {
            _deps.assignFileToInput(document.getElementById('file-lrc'), file);
            const nameEl = document.getElementById('sub-local-status');
            if (nameEl) { nameEl.textContent = file.name; nameEl.classList.add('has-file'); }
        } else if (_deps.isMediaFile(name)) {
            _deps.assignFileToInput(document.getElementById('file-media'), file);
            const nameEl = document.getElementById('media-local-status');
            if (nameEl) { nameEl.textContent = file.name; nameEl.classList.add('has-file'); }
        } else if (ext === 'txt') {
            if (name.includes('trans')) {
                _deps.assignFileToInput(document.getElementById('file-translation'), file);
                const el = document.getElementById('file-translation-name');
                if (el) { el.textContent = file.name; el.classList.add('has-file'); }
            } else if (name.includes('ruby') || name.includes('kana')) {
                _deps.assignFileToInput(document.getElementById('file-ruby'), file);
                const el = document.getElementById('file-ruby-name');
                if (el) { el.textContent = file.name; el.classList.add('has-file'); }
            } else if (name.includes('speaker')) {
                _deps.assignFileToInput(document.getElementById('file-speaker'), file);
                const el = document.getElementById('file-speaker-name');
                if (el) { el.textContent = file.name; el.classList.add('has-file'); }
            } else if (name.includes('chapter')) {
                _deps.assignFileToInput(document.getElementById('file-chapter'), file);
                const el = document.getElementById('file-chapter-name');
                if (el) { el.textContent = file.name; el.classList.add('has-file'); }
            } else if (name.includes('study') || name.includes('vocab')) {
                _deps.assignFileToInput(document.getElementById('file-studylist'), file);
                const el = document.getElementById('file-studylist-name');
                if (el) { el.textContent = file.name; el.classList.add('has-file'); }
            }
        }
    }
}

export function setupLoadButton() {
    const loadBtn = document.getElementById('load-btn');
    if (!loadBtn) return;

    loadBtn.addEventListener('click', async () => {
        loadBtn.textContent = '加载中...';
        loadBtn.disabled = true;

        try {
            const language = document.getElementById('lang-select')?.value || 'auto';

            // ---- Media source (priority: local > cloud > URL) ----
            const fileMedia = document.getElementById('file-media')?.files?.[0];
            if (fileMedia) {
                const mediaUrl = URL.createObjectURL(fileMedia);
                if (_deps.mediaEngine) {
                    let sourceInfo = null;
                    try {
                        const fileHash = await _deps.LearningDB.computeFileHash(fileMedia);
                        sourceInfo = {
                            source_type: _deps.LearningDB.SOURCE_TYPES.LOCAL,
                            source_id: fileHash,
                            source_meta: { title: fileMedia.name },
                            video_ref: { type: 'object_url' },
                        };
                    } catch (e) { console.warn('[LearningDB] computeFileHash failed:', e); }
                    _deps.loadMediaWithLearning(mediaUrl, fileMedia.name, fileMedia, sourceInfo, false);
                }
                // 更新 #media-title 为文件名（去扩展名），供收藏时使用
                const titleEl = document.getElementById('media-title');
                if (titleEl) titleEl.textContent = fileMedia.name.replace(/\.[^/.]+$/, '');
            } else if (_state._cloudMediaFile) {
                if (!_state._openListClient) await initOpenListClient();
                // Build the full path: use item.path if available, otherwise construct from parent + name
                const mediaPath = _state._cloudMediaFile.path || (_state._cloudMediaFile.parentPath + '/' + _state._cloudMediaFile.name);
                console.log('[Player] Cloud media file:', _state._cloudMediaFile, 'resolved path:', mediaPath);
                const detail = await _state._openListClient.getFileDetail(mediaPath);
                let rawUrl = detail?.data?.raw_url || detail?.data?.url;
                console.log('[Player] Cloud media detail:', mediaPath, 'rawUrl:', rawUrl);

                if (rawUrl) {
                    // For Baidu CDN URLs, we need to resolve the 302 redirect first
                    // because declarativeNetRequest may not work for <video> element requests
                    const baiduPatterns = ['baidupcs.com', 'pcs.baidu.com', 'pan.baidu.com'];
                    const isOpenListRedirect = rawUrl.includes('127.0.0.1') || rawUrl.includes('localhost');

                    if (isOpenListRedirect || baiduPatterns.some(p => rawUrl.includes(p))) {
                        // Try to resolve the redirect via background proxy to get the real CDN URL
                        try {
                            const resolvedUrl = await new Promise((resolve, reject) => {
                                chrome.runtime.sendMessage({
                                    type: 'RESOLVE_REDIRECT',
                                    url: rawUrl,
                                }, (response) => {
                                    if (response?.error) reject(new Error(response.error));
                                    else resolve(response?.url || rawUrl);
                                });
                            });
                            if (resolvedUrl && resolvedUrl !== rawUrl) {
                                console.log('[Player] Resolved redirect:', rawUrl, '->', resolvedUrl);
                                rawUrl = resolvedUrl;
                            }
                        } catch (e) {
                            console.warn('[Player] Failed to resolve redirect, using original URL:', e);
                        }
                    }

                    if (rawUrl && _deps.mediaEngine) {
                        const sourceInfo = {
                            source_type: _deps.LearningDB.SOURCE_TYPES.OPENLIST,
                            source_id: _deps.LearningDB.makeSourceId(_deps.LearningDB.SOURCE_TYPES.OPENLIST, mediaPath),
                            source_meta: { title: _state._cloudMediaFile.name, path: mediaPath },
                            video_ref: { type: 'openlist_path', path: mediaPath },
                        };
                        _deps.loadMediaWithLearning(rawUrl, _state._cloudMediaFile.name, null, sourceInfo, false);
                    }
                }
            } else if (_state._mediaUrlValue) {
                const lowerUrl = _state._mediaUrlValue.toLowerCase();
                if (lowerUrl.includes('bilibili.com') || lowerUrl.includes('b23.tv')) {
                    const bvidMatch = _state._mediaUrlValue.match(/\/(BV[\w]+)(?:\/|\?|#|$)/);
                    const avidMatch = _state._mediaUrlValue.match(/\/av(\d+)(?:\/|\?|#|$)/);
                    if (bvidMatch || avidMatch) {
                        const urlParams = new URLSearchParams();
                        urlParams.set('mode', 'remote');
                        urlParams.set('platform', 'bilibili');
                        urlParams.set('videoRef', bvidMatch ? bvidMatch[1] : 'av' + avidMatch[1]);
                        loadBtn.textContent = '加载中...';
                        loadBtn.disabled = true;
                        await initRemoteMode(urlParams);
                        loadBtn.textContent = '加载';
                        loadBtn.disabled = false;
                        return;
                    }
                    chrome.runtime.sendMessage({ type: 'OPEN_REMOTE_VIDEO', url: _state._mediaUrlValue });
                    loadBtn.textContent = '加载';
                    loadBtn.disabled = false;
                    return;
                }
                if (lowerUrl.includes('youtube.com') || lowerUrl.includes('youtu.be')) {
                    const ytMatch = _state._mediaUrlValue.match(/^.*(youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/);
                    const videoId = (ytMatch && ytMatch[2].length === 11) ? ytMatch[2] : null;
                    if (videoId) {
                        const urlParams = new URLSearchParams();
                        urlParams.set('mode', 'remote');
                        urlParams.set('platform', 'youtube');
                        urlParams.set('videoRef', videoId);
                        loadBtn.textContent = '加载中...';
                        loadBtn.disabled = true;
                        await initRemoteMode(urlParams);
                        loadBtn.textContent = '加载';
                        loadBtn.disabled = false;
                        return;
                    }
                    console.warn('[Player] YouTube URL detected but videoId invalid:', _state._mediaUrlValue);
                }
                if (_deps.mediaEngine) {
                    const sourceInfo = {
                        source_type: _deps.LearningDB.SOURCE_TYPES.OPENLIST,
                        source_id: _deps.LearningDB.makeSourceId(_deps.LearningDB.SOURCE_TYPES.OPENLIST, _state._mediaUrlValue),
                        source_meta: { title: 'Media' },
                        video_ref: { type: 'url', url: _state._mediaUrlValue },
                    };
                    _deps.loadMediaWithLearning(_state._mediaUrlValue, 'Media', null, sourceInfo, false);
                }
            }

            // ---- Subtitle source (priority: local > cloud > paste) ----
            const fileLrc = document.getElementById('file-lrc')?.files?.[0];
            let lrcContent = null;
            let lrcFormat = null;

            if (fileLrc) {
                lrcContent = await fileLrc.text();
                lrcFormat = _deps.getFormat(fileLrc.name);
            } else if (_state._cloudSubFile) {
                if (!_state._openListClient) await initOpenListClient();
                const subPath = _state._cloudSubFile.path || (_state._cloudSubFile.parentPath + '/' + _state._cloudSubFile.name);
                console.log('[Player] Cloud subtitle file:', _state._cloudSubFile, 'resolved path:', subPath);
                const detail = await _state._openListClient.getFileDetail(subPath);
                const rawUrl = detail?.data?.raw_url || detail?.data?.url;
                if (rawUrl) {
                    // Try direct fetch first, then fall back to background proxy
                    try {
                        const resp = await fetch(rawUrl);
                        if (resp.ok) {
                            lrcContent = await resp.text();
                        } else {
                            throw new Error(`HTTP ${resp.status}`);
                        }
                    } catch (e) {
                        // Use background proxy - pass full URL as path with empty baseUrl
                        // background.js will use path directly if it starts with http
                        const resp = await new Promise((resolve, reject) => {
                            chrome.runtime.sendMessage({
                                type: 'OPENLIST_API', method: 'GET', path: rawUrl, baseUrl: 'DIRECT', token: '',
                            }, (response) => {
                                if (response?.error) reject(new Error(response.error));
                                else resolve(response);
                            });
                        });
                        lrcContent = resp?.data || '';
                    }
                    lrcFormat = _deps.getFormat(_state._cloudSubFile.name);
                }
            } else if (_state._pastedSubContent) {
                lrcContent = _state._pastedSubContent;
                lrcFormat = _deps.detectSubtitleFormat(lrcContent) || 'lrc';
            }

            if (lrcContent && lrcFormat) {
                // Read optional files
                const extras = {};
                const optFiles = {
                    translation_content: 'file-translation',
                    ruby_content: 'file-ruby',
                    speaker_content: 'file-speaker',
                    chapter_content: 'file-chapter',
                    vocab_content: 'file-studylist',
                };
                for (const [key, inputId] of Object.entries(optFiles)) {
                    const f = document.getElementById(inputId)?.files?.[0];
                    if (f) extras[key] = await f.text();
                }

                await _deps.loadSubtitlesFromAPI(lrcContent, lrcFormat, language, extras);

                // Persist parsed cues for future restore
                const _sid = _deps.mediaEngine?._currentSourceId;
                if (_sid && window.subtitlesData?.length > 0) {
                    try {
                        await _deps.LearningDB.init();
                        const cueCacheId = 'cues:' + _sid;
                        await _deps.LearningDB.putParsedCues(cueCacheId, lrcFormat, {
                            lines: window.subtitlesData,
                            language: window.currentLanguage,
                        });
                        const pairing = await _deps.LearningDB.getPairing(_sid);
                        if (pairing) {
                            await _deps.LearningDB.putPairing({
                                ...pairing,
                                subtitle_ref: { cue_cache_id: cueCacheId, format: lrcFormat },
                            });
                        }
                    } catch (e) { console.warn('[LearningDB] save cues failed:', e); }
                }
            }

            // Hide welcome screen if anything was loaded
            const hasMedia = fileMedia || _state._cloudMediaFile || _state._mediaUrlValue;
            const hasSub = (lrcContent && lrcFormat) || window.subtitlesData?.length > 0;
            if (hasMedia || hasSub) {
                const welcomeScreen = document.getElementById('welcome-screen');
                if (welcomeScreen) welcomeScreen.style.display = 'none';
            }
        } catch (e) {
            alert('加载失败: ' + e.message);
            console.error(e);
        } finally {
            loadBtn.textContent = '加载';
            loadBtn.disabled = false;
        }
    });

    setupLocalFilePickerWithHandle();
}

export async function setupLocalFilePickerWithHandle() {
    const fileMediaInput = document.getElementById('file-media');
    if (!fileMediaInput) return;

    if (typeof window.showOpenFilePicker !== 'function') {
        return; // API not supported, use default <input type="file">
    }

    fileMediaInput.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
            const [handle] = await window.showOpenFilePicker({
                types: [
                    {
                        description: 'Media',
                        accept: { 'video/*': ['.mp4', '.webm', '.mkv', '.avi', '.mov'], 'audio/*': ['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac'] },
                    },
                ],
                multiple: false,
            });
            const file = await handle.getFile();
            _deps.assignFileToInput(fileMediaInput, file);

            // Persist handle for future restore (keyed by file_hash)
            try {
                const fileHash = await _deps.LearningDB.computeFileHash(file);
                await _deps.LearningDB.putHandle({
                    handle_id: fileHash,
                    file_hash: fileHash,
                    handle,
                    file_name: file.name,
                    file_size: file.size,
                });
                console.log('[LRC Toolkit] Stored file handle for', file.name);
            } catch (err) {
                console.warn('[LRC Toolkit] Failed to store handle:', err);
            }

            // Update UI status
            const statusEl = document.getElementById('media-local-status');
            if (statusEl) { statusEl.textContent = file.name; statusEl.classList.add('has-file'); }
        } catch (err) {
            if (err.name === 'AbortError') return; // user cancelled
            console.error('[LRC Toolkit] showOpenFilePicker failed:', err);
            // Fallback: trigger default input behavior
            const newInput = fileMediaInput.cloneNode(true);
            fileMediaInput.parentNode.replaceChild(newInput, fileMediaInput);
            newInput.click();
        }
    });
}

export function setupPlayerPopups() {
    // Close popups when clicking outside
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

    // Display Settings popup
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

    // Speed popup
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

    // CC popup
    const ccBtn = document.getElementById('cc-btn');
    const ccPopup = document.getElementById('cc-popup');
    if (ccBtn && ccPopup) {
        ccBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const wasVisible = ccPopup.classList.contains('show');
            document.querySelectorAll('.popup-menu').forEach(p => p.classList.remove('show'));
            if (!wasVisible) ccPopup.classList.add('show');
        });
    }

    // Speed slider
    const speedSlider = document.getElementById('speed-slider');
    const speedVal = document.getElementById('speed-val');
    if (speedSlider && _deps.mediaEngine) {
        speedSlider.addEventListener('input', () => {
            const speed = parseFloat(speedSlider.value);
            if (speedVal) speedVal.textContent = speed.toFixed(1) + 'x';
            if (_deps.mediaEngine && _deps.mediaEngine.setPlaybackRate) {
                _deps.mediaEngine.setPlaybackRate(speed);
            }
        });
    }

    // Reset speed button
    const resetSpeedBtn = document.getElementById('reset-speed-btn');
    if (resetSpeedBtn && speedSlider) {
        resetSpeedBtn.addEventListener('click', () => {
            speedSlider.value = 1;
            if (speedVal) speedVal.textContent = '1.0x';
            if (_deps.mediaEngine && _deps.mediaEngine.setPlaybackRate) {
                _deps.mediaEngine.setPlaybackRate(1);
            }
        });
    }

    // CC font size slider
    const ccFontSizeSlider = document.getElementById('cc-font-size-slider');
    const ccFontSizeVal = document.getElementById('cc-font-size-val');
    if (ccFontSizeSlider) {
        ccFontSizeSlider.addEventListener('input', () => {
            const size = parseInt(ccFontSizeSlider.value);
            if (ccFontSizeVal) ccFontSizeVal.textContent = size + 'px';
            // Apply CC font size
            document.documentElement.style.setProperty('--cc-font-size', size + 'px');
        });
    }
}

function _formatSrtTime(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    const ms = Math.round((seconds % 1) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

async function _applyJson3DirectPath(rawJson3, lang, cues) {
    const parseResult = parseJson3(rawJson3, lang);
    if (!parseResult.wordsWithTime || parseResult.wordsWithTime.length === 0) {
        alert('未找到字幕内容');
        return { linesCount: 0, wordsCount: 0, preciseCount: 0 };
    }

    if (lang === 'auto') lang = detectLanguage(parseResult);
    if (_state) _state.currentLanguage = lang;
    if (typeof window !== 'undefined') window.currentLanguage = lang;

    let lines;
    if (lang === 'ja') {
        let kuromojiReady = false;
        try {
            const statusResp = await chrome.runtime.sendMessage({ type: 'CHECK_STATUS' });
            kuromojiReady = statusResp?.ready;
        } catch (e) {}

        if (kuromojiReady) {
            try {
                lines = await segmentWithTokenizer(parseResult);
            } catch (e) {
                console.warn('[Player] Kuromoji segmentation failed, falling back to BudouX:', e);
                try {
                    lines = segmentSubtitlesUnified(parseResult, lang, subtitleSegmenter);
                } catch (e2) {
                    lines = segmentJapaneseSubtitles(parseResult, null);
                }
            }
        } else {
            try {
                lines = segmentSubtitlesUnified(parseResult, lang, subtitleSegmenter);
            } catch (e) {
                console.warn('[Player] BudouX segmentation failed, falling back:', e);
                lines = segmentJapaneseSubtitles(parseResult, null);
            }
        }
    } else {
        try {
            lines = segmentSubtitlesUnified(parseResult, lang, subtitleSegmenter);
        } catch (e) {
            console.warn('[Player] Unified segmentation failed, falling back:', e);
            lines = segmentEnglishSubtitles(parseResult);
        }
    }

    for (let i = 0; i < lines.length; i++) {
        if (!lines[i].durationMs) {
            if (i + 1 < lines.length) {
                lines[i].durationMs = lines[i + 1].tStartMs - lines[i].tStartMs;
            } else {
                lines[i].durationMs = 3000;
            }
        }
    }

    if (lang === 'ja') {
        try { await annotateVocab(lines, _deps.dictManager); } catch (e) { console.warn('[Player] annotateVocab failed:', e.message); }
    }

    const subtitlesData = convertLinesToSubtitlesData(lines);
    if (typeof _deps._setSubtitlesData === 'function') _deps._setSubtitlesData(subtitlesData);
    if (typeof _deps._renderSubtitleCards === 'function') _deps._renderSubtitleCards();
    if (typeof _deps._initAfterDataLoaded === 'function') _deps._initAfterDataLoaded();

    const preciseCount = parseResult.wordsWithTime.filter(w => w.isPrecise).length;
    const wordsCount = parseResult.wordsWithTime.length;
    return { linesCount: lines.length, wordsCount, preciseCount };
}

async function _applySrtPath(cues, lang, firstVersion) {
    const srtLines = cues.map((cue, i) => {
        const start = _formatSrtTime(cue.start);
        const end = _formatSrtTime(cue.end);
        return `${i + 1}\n${start} --> ${end}\n${cue.text}\n`;
    });
    const srtContent = srtLines.join('\n');
    if (typeof _deps.loadSubtitlesFromAPI === 'function') {
        await _deps.loadSubtitlesFromAPI(srtContent, 'srt', lang);
        console.log('[Player] Remote subtitles loaded via loadSubtitlesFromAPI (tokenized)');
    } else {
        const subtitlesData = cues.map((cue) => ({
            timestamp: Math.round(cue.start * 1000),
            start: cue.start,
            end: cue.end,
            text: cue.text,
            translation: cue.translation || '',
            language: firstVersion.language,
        }));
        if (typeof _deps._setSubtitlesData === 'function') _deps._setSubtitlesData(subtitlesData);
        if (typeof _deps._renderSubtitleCards === 'function') _deps._renderSubtitleCards();
        if (typeof _deps._initAfterDataLoaded === 'function') _deps._initAfterDataLoaded();
    }
}

async function _loadRemoteSubtitles(runtime, platform, ctx) {
    try {
        const tracksRes = await runtime.listTracks();
        console.log('[Player] listTracks result:', tracksRes.status, tracksRes.reason || '');
        if (tracksRes.status === 'error') {
            const reason = tracksRes.reason || 'listTracks error';
            if (ctx?.onError) ctx.onError(reason);
            return { status: 'error', reason };
        }
        if (tracksRes.status === 'ok' && tracksRes.result?.noSubtitle) {
            console.warn('[Player] No subtitle available for this video');
            if (ctx?.onNoSubtitle) ctx.onNoSubtitle();
            return { status: 'noSubtitle' };
        }
        const tracks = tracksRes.result?.tracks || [];
        console.log('[Player] listTracks tracks count:', tracks.length, 'langs:', tracks.map(t => `${t.languageCode}(${t.name})`).join(', '));
        if (tracks.length === 0) {
            console.warn('[Player] No subtitle available for this video');
            if (ctx?.onNoSubtitle) ctx.onNoSubtitle();
            return { status: 'noSubtitle' };
        }

        let selection;
        if (tracks.length === 1) {
            selection = { trackIndex: 0 };
        } else {
            selection = await showTrackSelector(tracks, platform);
            if (selection === null) {
                console.log('[Player] Track selection cancelled');
                if (ctx?.onNoSubtitle) ctx.onNoSubtitle();
                return { status: 'noSubtitle' };
            }
        }

        const transcriptRes = await runtime.fetchTrack(selection);
        console.log('[Player] Remote transcript result:', transcriptRes.status, transcriptRes.reason || '');
        if (transcriptRes.status === 'ok' && !transcriptRes.result.noSubtitle) {
            const transcript = transcriptRes.result;
            const firstVersion = transcript.versions?.[0];
            console.log('[Player] Remote subtitle versions:', transcript.versions?.length, 'cues:', firstVersion?.cues?.length);
            if (firstVersion?.cues?.length > 0) {
                const cues = firstVersion.cues;
                const lang = firstVersion.language?.startsWith('zh') ? 'zh' : 'auto';
                if (platform === 'youtube' && transcript.rawJson3) {
                    try {
                        const stats = await _applyJson3DirectPath(transcript.rawJson3, lang, cues);
                        console.log('[Player] json3 direct path:', stats);
                    } catch (e) {
                        console.warn('[Player] json3 direct path failed, fallback to srt:', e.message);
                        await _applySrtPath(cues, lang, firstVersion);
                    }
                } else {
                    if (platform === 'youtube' && !transcript.rawJson3) {
                        console.warn('[Player] rawJson3 missing, fallback to srt path');
                    }
                    await _applySrtPath(cues, lang, firstVersion);
                }

                const hasTrackTranslation = cues.some(c => c.translation);
                if (hasTrackTranslation && window.subtitlesData) {
                    for (let i = 0; i < window.subtitlesData.length && i < cues.length; i++) {
                        if (cues[i].translation) window.subtitlesData[i].translation = cues[i].translation;
                    }
                    console.log('[Player] Track translation applied to subtitlesData');
                }

                if (transcriptRes.useMachineTranslation) {
                    console.log('[Player] Triggering machine translation');
                    try { await translateAllSubtitles(false); } catch (e) { console.warn('[Player] Machine translation failed:', e.message); }
                }

                if (ctx?.onSuccess) ctx.onSuccess(transcript);
                return { status: 'ok' };
            }
            console.warn('[Player] No subtitle available for this video');
            if (ctx?.onNoSubtitle) ctx.onNoSubtitle();
            return { status: 'noSubtitle' };
        } else if (transcriptRes.status === 'ok' && transcriptRes.result?.noSubtitle) {
            console.warn('[Player] No subtitle available for this video');
            if (ctx?.onNoSubtitle) ctx.onNoSubtitle();
            return { status: 'noSubtitle' };
        } else if (transcriptRes.status === 'error') {
            const reason = transcriptRes.reason || 'unknown error';
            if (platform === 'youtube') {
                console.warn('[Player] YouTube subtitle fetch failed, using embed built-in captions:', reason);
            } else {
                console.warn('[Player] Subtitle fetch failed:', reason);
            }
            if (ctx?.onError) ctx.onError(reason);
            return { status: 'error', reason };
        }
        const reason = `unexpected status: ${transcriptRes.status}`;
        if (ctx?.onError) ctx.onError(reason);
        return { status: 'error', reason };
    } catch (err) {
        console.warn('[Player] Failed to load remote subtitles:', err);
        if (platform === 'youtube') {
            console.warn('[Player] YouTube subtitle fetch failed, using embed built-in captions as fallback');
        }
        const reason = err.message || 'exception';
        if (ctx?.onError) ctx.onError(reason);
        return { status: 'error', reason };
    }
}

function createRetryButtonController(container) {
    let state = 'hidden';
    let clickHandler = null;
    let blockEl = null;

    const _ensureDom = (failReason) => {
        if (blockEl) blockEl.remove();
        blockEl = document.createElement('div');
        blockEl.className = 'retry-subtitle-block';
        blockEl.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:10px;padding:40px 20px;';

        if (failReason) {
            const reasonEl = document.createElement('div');
            reasonEl.className = 'retry-subtitle-reason';
            reasonEl.style.cssText = 'font-size:13px;color:#6b7280;text-align:center;max-width:400px;';
            reasonEl.textContent = failReason;
            blockEl.appendChild(reasonEl);
        }

        const btn = document.createElement('button');
        btn.className = 'retry-subtitle-btn';
        btn.textContent = '再次获取字幕';
        btn.title = '重新获取当前视频字幕';
        btn.setAttribute('aria-label', '重新获取当前视频字幕');
        btn.style.cssText = 'padding:8px 24px;border-radius:8px;border:none;background:#4f86f7;color:#fff;font-size:14px;cursor:pointer;font-weight:500;';
        btn.addEventListener('click', () => {
            if (state === 'loading') return;
            if (clickHandler) clickHandler();
        });
        blockEl.appendChild(btn);

        container.appendChild(blockEl);
        return btn;
    };

    return {
        show(failReason) {
            _ensureDom(failReason);
            state = 'visible';
        },
        hide() {
            if (blockEl) { blockEl.remove(); blockEl = null; }
            state = 'hidden';
        },
        setLoading(loading) {
            const btn = blockEl?.querySelector('.retry-subtitle-btn');
            if (!btn) return;
            if (loading) {
                state = 'loading';
                btn.disabled = true;
                btn.textContent = '加载中…';
            } else {
                state = 'visible';
                btn.disabled = false;
                btn.textContent = '再次获取字幕';
            }
        },
        onClick(handler) { clickHandler = handler; },
        destroy() {
            if (blockEl) { blockEl.remove(); blockEl = null; }
            clickHandler = null;
            state = 'hidden';
        }
    };
}

async function runAutoRetry(task, options) {
    const { maxCount = 2, intervalMs = 2000, signal } = options || {};
    let lastResult = { status: 'error', reason: 'no attempt' };

    for (let attempt = 0; attempt <= maxCount; attempt++) {
        if (signal?.aborted) return { ...lastResult, retryCount: attempt };

        try {
            lastResult = await task();
        } catch (e) {
            lastResult = { status: 'error', reason: e.message || 'exception' };
        }

        if (lastResult.status === 'ok') {
            return { ...lastResult, retryCount: attempt };
        }

        if (attempt < maxCount) {
            console.log(`[Player] auto retry ${attempt + 1}/${maxCount} result: ${lastResult.status}`);
            if (signal?.aborted) return { ...lastResult, retryCount: attempt + 1 };
            await new Promise((resolve) => {
                const timer = setTimeout(resolve, intervalMs);
                if (signal) {
                    signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
                }
            });
        }
    }

    return { ...lastResult, retryCount: maxCount };
}

export async function initRemoteMode(urlParams) {
    const platform = urlParams.get('platform');
    const videoRefRaw = urlParams.get('videoRef');
    if (!platform || !videoRefRaw) {
        console.warn('[Player] Remote mode requires platform and videoRef params');
        return;
    }

    console.log(`[Player] Initializing remote mode: platform=${platform} (v=20260921-r5)`);

    const videoRef = {};
    if (platform === 'youtube') {
        videoRef.videoId = videoRefRaw;
    } else if (platform === 'bilibili') {
        if (videoRefRaw.startsWith('BV')) videoRef.bvid = videoRefRaw;
        else if (videoRefRaw.startsWith('av')) videoRef.avid = videoRefRaw.slice(2);
        else videoRef.bvid = videoRefRaw;
    }

    const coordinator = new _deps.RemoteBridgeCoordinator();
    const offState = coordinator.onState((state) => {
        console.log('[Player] Remote bridge state:', state.phase);
        if (state.phase === 'degraded') {
            console.warn('[Player] Remote bridge degraded:', state.mode, state.reason);
        }
    });

    const result = await coordinator.host({ platform, videoRef });
    if (result.status !== 'ok' && result.status !== 'degraded') {
        console.error('[Player] Remote bridge failed:', result.reason);
    }

    const runtime = coordinator.getRuntime();
    if (!runtime) {
        console.error('[Player] No runtime available after host');
        offState();
        return;
    }

    const remoteMediaEngine = _deps.adaptRemoteRuntime(runtime);
    _deps.setMediaEngine(remoteMediaEngine);
    console.log('[Player] Remote mediaEngine set, nativeEl=', remoteMediaEngine.nativeEl?.tagName);

    setupYouTubeTimePolling(remoteMediaEngine, _deps.updateSubtitleHighlight, _deps.updateUI);

    const welcomeScreen = document.getElementById('welcome-screen');
    if (welcomeScreen) welcomeScreen.style.display = 'none';

    const remoteVideoEl = remoteMediaEngine.nativeEl;
    if (remoteVideoEl && typeof _deps.updateUI === 'function') {
        console.log('[Player] Binding remote video event listeners for UI updates');
        remoteVideoEl.addEventListener('timeupdate', () => {
            _deps.updateUI();
            if (typeof _deps.updateSubtitleHighlight === 'function') _deps.updateSubtitleHighlight();
        });
        remoteVideoEl.addEventListener('loadedmetadata', () => {
            if (remoteVideoEl.duration > 0) remoteMediaEngine._cachedDuration = remoteVideoEl.duration;
            if (typeof _deps.updateMediaInfo === 'function') _deps.updateMediaInfo();
        });
        remoteVideoEl.addEventListener('durationchange', () => {
            if (typeof _deps.updateMediaInfo === 'function') _deps.updateMediaInfo();
        });
    }

    const subtitlesContainer = document.getElementById('subtitles-container');
    let retryBtn = null;
    let abortController = null;

    const _manualRetry = async () => {
        if (abortController) abortController.abort();
        abortController = new AbortController();
        if (retryBtn) retryBtn.setLoading(true);
        if (subtitlesContainer) subtitlesContainer.innerHTML = '';
        const result = await _loadRemoteSubtitles(runtime, platform, null);
        if (result.status === 'ok') {
            if (retryBtn) retryBtn.hide();
        } else {
            const reason = result.status === 'noSubtitle' ? '该视频无字幕' : (result.reason || '获取失败');
            if (retryBtn) { retryBtn.show(reason); retryBtn.setLoading(false); }
        }
    };

    const firstResult = await _loadRemoteSubtitles(runtime, platform, null);
    if (firstResult.status !== 'ok') {
        const reason = firstResult.status === 'noSubtitle' ? '该视频无字幕' : (firstResult.reason || '获取失败');
        if (subtitlesContainer) {
            retryBtn = createRetryButtonController(subtitlesContainer);
            retryBtn.show(reason);
            retryBtn.onClick(() => _manualRetry());
        }

        abortController = new AbortController();
        if (retryBtn) retryBtn.setLoading(true);
        const autoResult = await runAutoRetry(
            () => _loadRemoteSubtitles(runtime, platform, null),
            { maxCount: 2, intervalMs: 2000, signal: abortController.signal }
        );

        if (autoResult.status === 'ok') {
            if (retryBtn) retryBtn.hide();
        } else {
            const autoReason = autoResult.status === 'noSubtitle' ? '该视频无字幕' : (autoResult.reason || '获取失败');
            if (retryBtn) { retryBtn.show(autoReason); retryBtn.setLoading(false); }
        }
    }

    window.__remoteBridgeCoordinator = coordinator;
}

export async function initYouTubeMode() {
    console.log('[Player] Initializing YouTube mode...');

    try {
        // Read migrated state from session storage
        const result = await chrome.storage.session.get('lrc_migrated_state');
        const migratedState = result.lrc_migrated_state;

        if (!migratedState || !migratedState.subtitlesData || migratedState.subtitlesData.length === 0) {
            console.warn('[Player] No migrated state found, falling back to normal mode');
            return;
        }

        // Clear the session storage to prevent stale data
        await chrome.storage.session.remove('lrc_migrated_state');

        // Create YouTube mediaEngine (similar to app.js)
        const ytTabId = migratedState.ytTabId;
        const ytMediaEngine = {
            type: 'youtube',
            _tabId: ytTabId,
            _currentTime: migratedState.currentTime || 0,
            _duration: 0,
            _paused: true,
            _volume: 1,
            _muted: false,
            _playbackRate: 1,

            async _executeInMainWorld(fn, args = []) {
                if (!this._tabId) return null;
                try {
                    const results = await chrome.scripting.executeScript({
                        target: { tabId: this._tabId },
                        world: 'MAIN',
                        func: fn,
                        args: args,
                    });
                    return results?.[0]?.result;
                } catch (e) { return null; }
            },

            async play() {
                await this._executeInMainWorld(() => {
                    const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
                    if (player && player.playVideo) player.playVideo();
                });
                this._paused = false;
            },
            async pause() {
                await this._executeInMainWorld(() => {
                    const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
                    if (player && player.pauseVideo) player.pauseVideo();
                });
                this._paused = true;
            },
            async togglePlay() {
                if (this._paused) await this.play(); else await this.pause();
            },
            getCurrentTime() { return this._currentTime; },
            getDuration() { return this._duration; },
            isPaused() { return this._paused; },
            hasMedia() { return this._tabId !== null; },
            getVolume() { return this._volume; },
            getMuted() { return this._muted; },
            async setCurrentTime(time) {
                await this._executeInMainWorld((t) => {
                    const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
                    if (player && player.seekTo) player.seekTo(t, true);
                }, [time]);
                this._currentTime = time;
            },
            async seekTo(time) { await this.setCurrentTime(time); },
            async setVolume(vol) {
                await this._executeInMainWorld((v) => {
                    const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
                    if (player && player.setVolume) player.setVolume(Math.round(v * 100));
                }, [vol]);
                this._volume = vol;
            },
            async setMuted(muted) {
                await this._executeInMainWorld((m) => {
                    const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
                    if (player) { m ? player.mute() : player.unMute(); }
                }, [muted]);
                this._muted = muted;
            },
            async setPlaybackRate(rate) {
                await this._executeInMainWorld((r) => {
                    const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
                    if (player && player.setPlaybackRate) player.setPlaybackRate(r);
                }, [rate]);
                this._playbackRate = rate;
            },
            async refreshState() {
                const result = await this._executeInMainWorld(() => {
                    try {
                        const player = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
                        if (!player) return null;
                        return {
                            currentTime: player.getCurrentTime ? player.getCurrentTime() : 0,
                            duration: player.getDuration ? player.getDuration() : 0,
                            state: player.getPlayerState ? player.getPlayerState() : -1,
                            volume: player.getVolume ? player.getVolume() / 100 : 1,
                            muted: player.isMuted ? player.isMuted() : false,
                        };
                    } catch (e) { return null; }
                });
                if (result) {
                    this._currentTime = result.currentTime || 0;
                    this._duration = result.duration || 0;
                    this._paused = result.state !== 1;
                    this._volume = result.volume || 1;
                    this._muted = result.muted || false;
                }
            },
        };

        // Replace mediaEngine with YouTube engine via setter (ESM live binding)
        _deps.setMediaEngine(ytMediaEngine);
        // 标记 YouTube 模式，供 _detectMediaTypeForTooltip 识别
        document.body.classList.add('youtube-mode');

        // Apply migrated subtitle data
        window.subtitlesData = migratedState.subtitlesData;
        if (typeof _deps._setSubtitlesData === 'function') {
            _deps._setSubtitlesData(migratedState.subtitlesData);
        }

        // Hide welcome screen, show subtitles
        const welcomeScreen = document.getElementById('welcome-screen');
        if (welcomeScreen) welcomeScreen.style.display = 'none';

        // Render subtitles
        if (typeof _deps._renderSubtitleCards === 'function') _deps._renderSubtitleCards();
        if (typeof _deps._initAfterDataLoaded === 'function') _deps._initAfterDataLoaded();

        // Update title
        const mediaTitle = document.getElementById('media-title');
        if (mediaTitle && migratedState.videoTitle) {
            mediaTitle.textContent = migratedState.videoTitle;
        }

        // Show the "move to sidebar" button
        const moveToSidebarBtn = document.getElementById('move-to-sidebar-btn');
        if (moveToSidebarBtn) moveToSidebarBtn.style.display = '';

        // Start time polling for YouTube
        setupYouTubeTimePolling(ytMediaEngine);

        // YouTube 写 pairing（不写 position，YouTube 原生"继续观看"已处理）
        try {
            const videoId = migratedState.videoId;
            if (videoId) {
                const sourceId = _deps.LearningDB.makeSourceId(_deps.LearningDB.SOURCE_TYPES.YOUTUBE, videoId);
                const pairing = await _deps.LearningDB.findOrCreatePairing({
                    source_type: _deps.LearningDB.SOURCE_TYPES.YOUTUBE,
                    source_id: sourceId,
                    source_meta: { title: migratedState.videoTitle || document.title },
                    video_ref: { type: 'youtube', video_id: videoId, tab_id: ytTabId },
                });
                ytMediaEngine._currentSourceId = pairing.source_id;
                await _deps.LearningDB.putRecord({
                    source_id: pairing.source_id,
                    duration: ytMediaEngine._duration,
                    increment_play: true,
                });
            }
        } catch (e) {
            console.warn('[LearningDB] YouTube pairing failed:', e);
        }

        // Seek to saved position
        if (migratedState.currentTime && ytMediaEngine.hasMedia()) {
            ytMediaEngine.setCurrentTime(migratedState.currentTime);
        }

        // Apply CC state
        if (migratedState.ccActive && typeof window.activateCC === 'function') {
            window.activateCC();
        }

        console.log('[Player] YouTube mode initialized, lines:', migratedState.subtitlesData.length);
    } catch (e) {
        console.error('[Player] Failed to initialize YouTube mode:', e);
    }
}

export function setupYouTubeTimePolling(ytEngine, updateSubtitleHighlight, updateUI) {

    const formatTime = (s) => {
        const m = Math.floor(s / 60);
        const sec = Math.floor(s % 60);
        return `${m}:${sec.toString().padStart(2, '0')}`;
    };
    async function poll() {
        if (!ytEngine.hasMedia()) return;

        await ytEngine.refreshState();

        const currentTime = ytEngine.getCurrentTime();
        const duration = ytEngine.getDuration();


        if (typeof updateUI === 'function') {
            updateUI();
        } else {
            const seekBar = document.getElementById('seek-bar');
            if (seekBar && duration > 0) {
                seekBar.value = (currentTime / duration) * 100;
            }
            const currentTimeEl = document.getElementById('current-time');
            if (currentTimeEl) currentTimeEl.textContent = formatTime(currentTime);
            const totalTimeEl = document.getElementById('total-time');
            if (totalTimeEl) totalTimeEl.textContent = formatTime(duration);
        }

        if (typeof updateSubtitleHighlight === 'function') {
            updateSubtitleHighlight();
        }

        const playPauseBtn = document.getElementById('custom-play-btn');
        if (playPauseBtn) {
            const isPaused = ytEngine.isPaused();
            const icon = playPauseBtn.querySelector('.btn-icon');
            if (icon) {
                icon.textContent = isPaused ? '▶' : '⏸';
            }
        }
    }

    setInterval(poll, 500);
    poll();
}
