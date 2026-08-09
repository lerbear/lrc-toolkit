// ============================================================
// sidepanel-tab-migration.js - Phase 6 extracted module
// ============================================================

import { AppState, AppConstants, _log, _warn } from '../../modules/state.js';

import { _renderSubtitleCards } from '../../player/modules/subtitle-render.js';
import * as LearningDB from '../../modules/learning-db.js';

import { mediaEngine } from './sidepanel-media-engine.js';
import { _initAfterDataLoaded } from './sidepanel-subtitle-fetch.js';
import { ccActive, setCcActive, activateCC } from './sidepanel-cc-inject.js';
import { translationSettings } from './sidepanel-translate.js';
import { showPlayer } from '../app.js';
import { state } from './sidepanel-shared.js';;

export function detectCompanionPlatform(url) {
    if (!url) return null;
    if (url.includes('youtube.com') || url.includes('youtu.be')) return 'youtube';
    if (url.includes('bilibili.com/video/')) return 'bilibili';
    return null;
}

export function isVideoUrlForPlatform(url, platform) {
    if (!url) return false;
    if (platform === 'youtube') {
        return url.includes('/watch?') || url.includes('/shorts/') || url.includes('/live/') || url.includes('youtu.be/');
    }
    if (platform === 'bilibili') {
        return /\/video\/(BV[a-zA-Z0-9]+|av\d+)/i.test(url);
    }
    return false;
}

export async function findCompanionVideoTab() {
    try {
        const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        const activePlatform = detectCompanionPlatform(activeTab?.url || '');
        if (activeTab && activePlatform && isVideoUrlForPlatform(activeTab.url, activePlatform)) {
            return { ...activeTab, platform: activePlatform };
        }

        const candidates = [
            ...(await chrome.tabs.query({ url: 'https://www.youtube.com/*', currentWindow: true })),
            ...(await chrome.tabs.query({ url: 'https://www.bilibili.com/*', currentWindow: true })),
        ];
        const videoTabs = candidates
            .map(tab => ({ ...tab, platform: detectCompanionPlatform(tab.url || '') }))
            .filter(tab => tab.platform && isVideoUrlForPlatform(tab.url, tab.platform));
        if (videoTabs.length > 0) return videoTabs.find(tab => tab.active) || videoTabs[0];

        const allCandidates = [
            ...(await chrome.tabs.query({ url: 'https://www.youtube.com/*' })),
            ...(await chrome.tabs.query({ url: 'https://www.bilibili.com/*' })),
        ];
        const allVideoTabs = allCandidates
            .map(tab => ({ ...tab, platform: detectCompanionPlatform(tab.url || '') }))
            .filter(tab => tab.platform && isVideoUrlForPlatform(tab.url, tab.platform));
        if (allVideoTabs.length > 0) return allVideoTabs[0];
    } catch (e) {
        console.error('[LRC Toolkit] findCompanionVideoTab error:', e);
    }
    return null;
}

export async function findYouTubeVideoTab() {
    try {
        // 最高优先级：直接获取当前激活的标签页，判断是否为YouTube视频页
        // 这解决了侧边栏跨标签页共享时，currentWindow查询可能返回错误标签的问题
        const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (activeTab && activeTab.url && activeTab.url.includes('youtube.com') &&
            (activeTab.url.includes('/watch?') || activeTab.url.includes('/shorts/') || activeTab.url.includes('/live/'))) {
            console.log('[LRC Toolkit] findYouTubeVideoTab: using active tab', activeTab.id, activeTab.url);
            return activeTab;
        }

        // 次优先级：在当前活动窗口查找YouTube视频标签页
        const activeWindowTabs = await chrome.tabs.query({ url: 'https://www.youtube.com/*', currentWindow: true });
        const activeVideoTabs = activeWindowTabs.filter(t =>
            t.url.includes('/watch?') || t.url.includes('/shorts/') || t.url.includes('/live/')
        );
        if (activeVideoTabs.length > 0) {
            // 优先选择当前激活的tab
            const active = activeVideoTabs.find(t => t.active);
            console.log('[LRC Toolkit] findYouTubeVideoTab: found', activeVideoTabs.length, 'YT video tabs, active:', active?.id, 'first:', activeVideoTabs[0]?.id);
            return active || activeVideoTabs[0];
        }

        // 回退到所有窗口查找
        const allYtTabs = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
        const videoTabs = allYtTabs.filter(t =>
            t.url.includes('/watch?') || t.url.includes('/shorts/') || t.url.includes('/live/')
        );
        if (videoTabs.length > 0) return videoTabs[0];
        if (allYtTabs.length > 0) return { id: null, url: allYtTabs[0].url, noVideoId: true };
    } catch (e) {
        console.error('[LRC Toolkit] findYouTubeVideoTab error:', e);
    }
    return null;
}

export function serializeCurrentState() {
    const exportState = {
        // 字幕数据
        subtitlesData: AppState.subtitlesData,
        currentLanguage: AppState.currentLanguage,
        videoId: state.videoId,
        videoTitle: state.videoTitle,
        ytTabId: state.ytTabId,

        // 播放位置
        currentTime: mediaEngine.getCurrentTime(),

        // 翻译设置
        translationSettings: translationSettings,

        // CC 状态
        ccActive: ccActive,

        // 章节数据
        chaptersData: AppState.chaptersData,

        // UI 设置
        isRubyVisible: AppState.isRubyVisible,
        isTranslationVisible: AppState.isTranslationVisible,

        // 来源标识
        source: 'sidepanel',
        timestamp: Date.now()
    };
    return exportState;
}

export function deserializeAndApplyState(migratedState) {
    if (!migratedState) return false;

    try {
        // 恢复字幕数据
        if (migratedState.subtitlesData && migratedState.subtitlesData.length > 0) {
            AppState.subtitlesData = migratedState.subtitlesData;
            AppState.currentLanguage = migratedState.currentLanguage || 'ja';
        }

        // 恢复视频信息
        if (migratedState.videoId) state.videoId = migratedState.videoId;
        if (migratedState.videoTitle) state.videoTitle = migratedState.videoTitle;
        if (migratedState.ytTabId) {
            state.ytTabId = migratedState.ytTabId;
            mediaEngine.setTabId(migratedState.ytTabId);
        }

        // 恢复翻译设置
        if (migratedState.translationSettings) {
            Object.assign(translationSettings, migratedState.translationSettings);
        }

        // 恢复CC状态
        if (migratedState.ccActive) setCcActive(migratedState.ccActive);

        // 恢复章节数据
        if (migratedState.chaptersData) AppState.chaptersData = migratedState.chaptersData;

        // 恢复UI设置
        if (migratedState.isRubyVisible !== undefined) AppState.isRubyVisible = migratedState.isRubyVisible;
        if (migratedState.isTranslationVisible !== undefined) AppState.isTranslationVisible = migratedState.isTranslationVisible;

        // 渲染
        if (AppState.subtitlesData.length > 0) {
            _renderSubtitleCards();
            _initAfterDataLoaded();
            showPlayer();

            // 恢复播放位置
            if (migratedState.currentTime && mediaEngine.hasMedia()) {
                mediaEngine.setCurrentTime(migratedState.currentTime);
            }

            // 恢复CC
            if (ccActive) activateCC();

            // 更新标题
            const mediaTitle = document.getElementById('media-title');
            if (mediaTitle && state.videoTitle) mediaTitle.textContent = state.videoTitle;
        }

        console.log('[LRC Toolkit] State restored from migration:', {
            lines: AppState.subtitlesData.length,
            videoId: state.videoId,
            currentTime: migratedState.currentTime
        });
        return true;
    } catch (e) {
        console.error('[LRC Toolkit] Failed to restore migrated state:', e);
        return false;
    }
}

export async function migrateToTab() {
    if (AppState.subtitlesData.length === 0) {
        console.warn('[LRC Toolkit] No data to migrate');
        return;
    }

    const exportState = serializeCurrentState();
    console.log('[LRC Toolkit] Migrating state to tab, lines:', exportState.subtitlesData?.length);

    try {
        // 将状态写入 session storage
        await chrome.storage.session.set({ lrc_migrated_state: exportState });

        // 打开 player.html 标签页，带 YouTube 模式参数
        const playerUrl = chrome.runtime.getURL('src/player.html') + '?mode=youtube';
        await chrome.tabs.create({ url: playerUrl });
    } catch (e) {
        console.error('[LRC Toolkit] Migration failed:', e);
    }
}

export async function restoreOpenlistPairing(pairing, seekTo = 0) {
    try {
        const result = await chrome.storage.local.get('lrc_toolkit_settings');
        const openlistUrl = result.lrc_toolkit_settings?.localView?.openlistUrl;
        if (!openlistUrl) {
            alert('请先在"设置 → 本地观看"中配置 OpenList 服务地址');
            return false;
        }

        if (!window._openListClient) {
            const { OpenListClient } = await import('./modules/openlist-client.js');
            window._openListClient = new OpenListClient(openlistUrl);
            const username = result.lrc_toolkit_settings?.localView?.openlistUsername || '';
            const password = result.lrc_toolkit_settings?.localView?.openlistPassword || '';
            if (username) {
                try { await window._openListClient.login(username, password); }
                catch (e) { console.warn('[Restore] OpenList login failed:', e); }
            }
        }

        const mediaPath = pairing.video_ref?.path;
        if (!mediaPath) {
            alert('该配对缺少 OpenList 路径信息');
            return false;
        }

        const detail = await window._openListClient.getFileDetail(mediaPath);
        let rawUrl = detail?.data?.raw_url || detail?.data?.url;
        if (!rawUrl) {
            alert('OpenList 获取文件链接失败（文件可能已移动）');
            return false;
        }

        // 百度 CDN / OpenList 重定向解析
        const baiduPatterns = ['baidupcs.com', 'pcs.baidu.com', 'pan.baidu.com'];
        const isOpenListRedirect = rawUrl.includes('127.0.0.1') || rawUrl.includes('localhost');
        if (isOpenListRedirect || baiduPatterns.some(p => rawUrl.includes(p))) {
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
                    rawUrl = resolvedUrl;
                }
            } catch (e) {
                console.warn('[Restore] Failed to resolve redirect:', e);
            }
        }

        if (typeof window.loadMediaWithLearning !== 'function') {
            alert('player.html 未加载完成，请稍后重试');
            return false;
        }

        window.loadMediaWithLearning(rawUrl, pairing.source_meta?.title || 'Media', null, {
            source_type: pairing.source_type,
            source_id: pairing.source_id,
            source_meta: pairing.source_meta,
            video_ref: pairing.video_ref,
        }, false, seekTo);
        return true;
    } catch (e) {
        console.error('[Restore] restoreOpenlistPairing failed:', e);
        alert('OpenList 恢复失败: ' + e.message);
        return false;
    }
}
