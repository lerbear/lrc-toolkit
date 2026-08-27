// ============================================================
// music-search.js - 音乐搜索、歌词加载、源标识
// ============================================================

import { AppState, AppConstants, _log, _warn } from '../../modules/state.js';
import * as NetEaseAPI from '../../modules/netease-api.js';
import * as QQMusicAPI from '../../modules/qqmusic-api.js';
import * as KugouAPI from '../../modules/kugou-api.js';
import { formatTime } from '../../modules/ui-utils.js';
import { state, OPTIONS_STORAGE_KEY } from './sidepanel-shared.js';
import { _applyVerbatimLinesInSidepanel, loadSubtitleFromLrcText } from './translation-apply.js';

export let _sidepanelMusicSource = 'netease';

export async function performSidepanelMusicSearch(keyword) {
    const resultsContainer = document.getElementById('music-search-results-sidepanel');
    if (!resultsContainer) return;

    // 获取当前选中的平台
    const activeTab = document.querySelector('#overlay-music-search-sidepanel .music-source-tab.active');
    _sidepanelMusicSource = activeTab?.dataset.source || 'netease';

    resultsContainer.innerHTML = '<div class="music-search-loading">搜索中...</div>';

    try {
        let songs = [];
        if (_sidepanelMusicSource === 'netease') {
            songs = await NetEaseAPI.searchSongs(keyword, 1, 20);
        } else if (_sidepanelMusicSource === 'qq') {
            songs = await QQMusicAPI.searchSongs(keyword, 0, 1);
        } else if (_sidepanelMusicSource === 'kugou') {
            songs = await KugouAPI.searchSongs(keyword, 1, 20);
        }

        if (songs.length === 0) {
            resultsContainer.innerHTML = '<div class="music-search-empty">未找到相关歌曲</div>';
            return;
        }

        // 渲染搜索结果（只有"仅歌词"按钮）
        const html = songs.map(song => {
            const thumbUrl = song.albumPic || '';
            const fallback = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
            return `
            <div class="music-search-item" data-song-id="${song.id}" data-song-mid="${song.mid || ''}">
                <img class="music-search-item-thumb" src="${thumbUrl || fallback}" alt="" onerror="this.src='${fallback}'">
                <div class="music-search-item-info">
                    <div class="music-search-item-title">${escapeHtmlSidepanel(song.name)}</div>
                    <div class="music-search-item-artist">${escapeHtmlSidepanel(song.artists)}</div>
                    <div class="music-search-item-album">${escapeHtmlSidepanel(song.album)}</div>
                </div>
                <button class="music-search-item-btn" data-action="load-lyric-only">仅歌词</button>
            </div>
        `}).join('');

        resultsContainer.innerHTML = html;

        // 点击"仅歌词"按钮
        resultsContainer.querySelectorAll('[data-action="load-lyric-only"]').forEach((btn, index) => {
            btn.addEventListener('click', () => loadMusicLyricOnlyInSidepanel(songs[index], btn));
        });
    } catch (error) {
        console.error('Sidepanel music search error:', error);
        resultsContainer.innerHTML = `<div class="music-search-error">搜索失败: ${error.message}</div>`;
    }
}

export function escapeHtmlSidepanel(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export async function loadMusicLyricOnlyInSidepanel(song, btn) {
    if (btn) { btn.textContent = '加载中...'; btn.disabled = true; }

    try {
        let lrcText = '';
        let verbatimLines = null;
        let translationText = '';

        if (song.source === 'netease') {
            const lyricResult = await NetEaseAPI.getLyric(song.id);
            const yrcLines = NetEaseAPI.parseYRC(lyricResult.yrc);
            if (yrcLines.length > 0) {
                verbatimLines = yrcLines;
            } else {
                lrcText = lyricResult.lyric;
            }
            translationText = lyricResult.translation || '';
        } else if (song.source === 'qq') {
            const lyricResult = await QQMusicAPI.getLyric(song.id, song.mid);
            const qrcLines = QQMusicAPI.parseQRC(lyricResult.qrc || lyricResult.lyric);
            if (qrcLines.length > 0) {
                verbatimLines = qrcLines;
            } else {
                lrcText = lyricResult.lyric || '';
            }
            translationText = lyricResult.translation || '';
        } else if (song.source === 'kugou') {
            const lyricResult = await KugouAPI.getLyric(song.hash || song.id, song.duration);
            const krcLines = KugouAPI.parseKRC ? KugouAPI.parseKRC(lyricResult.krc || lyricResult.raw) : [];
            if (krcLines.length > 0) {
                verbatimLines = krcLines;
            } else {
                lrcText = lyricResult.lyric || '';
            }
            translationText = lyricResult.translation || '';
        }

        if (!lrcText && !verbatimLines) {
            if (btn) { btn.textContent = '无歌词'; btn.disabled = true; }
            return;
        }

        // 关闭搜索弹窗
        const overlay = document.getElementById('overlay-music-search-sidepanel');
        if (overlay) overlay.style.display = 'none';

        if (verbatimLines && verbatimLines.length > 0) {
            // Verbatim (逐字) path: same as player.js applyVerbatimLines
            await _applyVerbatimLinesInSidepanel(verbatimLines, translationText);
        } else {
            // Plain LRC path: parse + segment
            await loadSubtitleFromLrcText(lrcText, song.name + ' - ' + song.artists, translationText);
        }

        const mediaTitle = document.getElementById('media-title');
        if (mediaTitle) mediaTitle.textContent = song.name + ' - ' + song.artists;

    } catch (error) {
        console.error('Load lyric only error:', error);
        if (btn) { btn.textContent = '失败'; btn.disabled = true; }
    }
}

