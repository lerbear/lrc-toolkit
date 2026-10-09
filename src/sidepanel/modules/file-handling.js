// ============================================================
// file-handling.js - 上传、类型判定、本地导入、文件存储
// ============================================================

import { AppState, AppConstants, _log, _warn } from '../../modules/state.js';
import { formatTime, downloadFile } from '../../modules/ui-utils.js';
import { _renderSubtitleCards } from '../../player/modules/subtitle-render.js';
import { showPlayer } from '../app.js';
import { state, OPTIONS_STORAGE_KEY, MEDIA_EXTENSIONS, SUBTITLE_EXTENSIONS, FILE_STORE_DB, FILE_STORE_OBJ } from './sidepanel-shared.js';
import { processSubtitles, parseSrtOrVtt, parseLrc, parseAss } from './subtitle-format-parser.js';
import { tokenizeSubtitleLines, convertLinesToSubtitlesData } from '../../modules/subtitle-annotate-core.js';
import { dictManager } from './sidepanel-chrome-bridge.js';
import { _initAfterDataLoaded } from './subtitle-init.js';

export async function handleFileUpload(e) {
    const file = e.target.files[0];
    if (!file) return;

    const text = await file.text();
    const ext = file.name.split('.').pop().toLowerCase();

    try {
        if (ext === 'json3' || ext === 'json') {
            const jsonData = JSON.parse(text);
            await processSubtitles(jsonData, 'auto');
        } else if (ext === 'srt' || ext === 'vtt') {
            const lines = parseSrtOrVtt(text, ext);
            if (lines.length === 0) {
                alert('未找到字幕内容');
                return;
            }
            await tokenizeSubtitleLines(lines, dictManager);
            AppState.subtitlesData = convertLinesToSubtitlesData(lines);
            _renderSubtitleCards();
            _initAfterDataLoaded();
            showPlayer();
        } else if (ext === 'lrc') {
            const lines = parseLrc(text);
            if (lines.length === 0) {
                alert('未找到字幕内容');
                return;
            }
            await tokenizeSubtitleLines(lines, dictManager);
            AppState.subtitlesData = convertLinesToSubtitlesData(lines);
            _renderSubtitleCards();
            _initAfterDataLoaded();
            showPlayer();
        } else if (ext === 'ass') {
            const lines = parseAss(text);
            if (lines.length === 0) {
                alert('未找到字幕内容');
                return;
            }
            await tokenizeSubtitleLines(lines, dictManager);
            AppState.subtitlesData = convertLinesToSubtitlesData(lines);
            _renderSubtitleCards();
            _initAfterDataLoaded();
            showPlayer();
        } else {
            alert('不支持的文件格式: .' + ext);
        }
    } catch (err) {
        console.error('[LRC Toolkit] File parse error:', err);
        alert('文件解析失败: ' + err.message);
    }

    e.target.value = '';
}

export function getFileExt(filename) {
    return filename.split('.').pop().toLowerCase();
}

export function isMediaFile(filename) {
    return MEDIA_EXTENSIONS.has(getFileExt(filename));
}

export function isSubtitleFile(filename) {
    return SUBTITLE_EXTENSIONS.has(getFileExt(filename));
}

export function isVideoFile(filename) {
    const ext = getFileExt(filename);
    return ['mp4', 'webm', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'm4v'].includes(ext);
}

export async function handleLocalFileImport(e) {
    const files = Array.from(e.target.files);
    if (!files || files.length === 0) return;

    const mediaFiles = files.filter(f => isMediaFile(f.name));
    const subtitleFiles = files.filter(f => isSubtitleFile(f.name));

    if (mediaFiles.length === 0 && subtitleFiles.length === 0) {
        alert('未检测到有效的媒体或字幕文件');
        return;
    }

    // 本地文件无法跨标签页传递（Object URL 不跨页面，Data URL 太大）
    // 方案：将文件暂存到 IndexedDB，然后在 player.html 中读取
    const fileStore = await openFileStore();
    const fileIds = [];
    for (const f of [...mediaFiles, ...subtitleFiles]) {
        const id = `file_${Date.now()}_${Math.random().toString(36).slice(2)}`;
        await fileStore.put(id, f);
        fileIds.push({ id, name: f.name, type: isMediaFile(f.name) ? 'media' : 'subtitle' });
    }

    // 打开 player.html，通过 URL 参数传递文件 ID
    const params = new URLSearchParams();
    params.set('files', JSON.stringify(fileIds));
    chrome.tabs.create({
        url: chrome.runtime.getURL('src/player.html') + '?' + params.toString()
    });
}

export async function openFileStore() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(FILE_STORE_DB, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(FILE_STORE_OBJ)) {
                db.createObjectStore(FILE_STORE_OBJ);
            }
        };
        req.onsuccess = () => {
            const db = req.result;
            resolve({
                async put(key, value) {
                    return new Promise((res, rej) => {
                        const tx = db.transaction(FILE_STORE_OBJ, 'readwrite');
                        tx.objectStore(FILE_STORE_OBJ).put(value, key);
                        tx.oncomplete = res;
                        tx.onerror = rej;
                    });
                },
                async get(key) {
                    return new Promise((res, rej) => {
                        const tx = db.transaction(FILE_STORE_OBJ, 'readonly');
                        const req2 = tx.objectStore(FILE_STORE_OBJ).get(key);
                        req2.onsuccess = () => res(req2.result);
                        req2.onerror = rej;
                    });
                },
                async delete(key) {
                    return new Promise((res, rej) => {
                        const tx = db.transaction(FILE_STORE_OBJ, 'readwrite');
                        tx.objectStore(FILE_STORE_OBJ).delete(key);
                        tx.oncomplete = res;
                        tx.onerror = rej;
                    });
                },
            });
        };
        req.onerror = reject;
    });
}

