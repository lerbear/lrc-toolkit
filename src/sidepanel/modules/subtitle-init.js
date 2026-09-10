// ============================================================
// subtitle-init.js - 数据加载后渲染初始化编排
// ============================================================

import { AppState } from '../../modules/state.js';
import { Wordbook } from '../../modules/wordbook.js';
import { initGlobalScrollListeners, initSubtitles } from '../../player/modules/card-management.js';
import { generateOutline } from '../../player/modules/search-outline.js';
import { initSpeakerFilter } from '../../player/modules/speaker-filter.js';
import { bindGlobalCCSettings } from './sidepanel-cc-inject.js';
import { initDynamicTags, renderFiltersSidepanel } from '../app.js';
import { subtitlesContainer } from './sidepanel-shared.js';
import { maybeAutoTranslateOnLoad } from '../../modules/translate-auto.js';
import { translateAllSubtitles, initTranslateCoordinator } from './sidepanel-translate.js';

export async function _initAfterDataLoaded() {
    if (!AppState.subtitlesData || AppState.subtitlesData.length === 0) return;

    try {
        initDynamicTags();
        initGlobalScrollListeners();
        generateOutline();
        renderFiltersSidepanel();
    } catch (e) {
        subtitlesContainer.innerHTML = `<div style='color: red; padding: 20px;'>错误: 初始化失败: ${e.message}<br><pre>${e.stack}</pre></div>`;
        return;
    }

    try {
        initSubtitles();
        initSpeakerFilter();
    } catch (e) {
        console.error("Init subtitles error:", e);
    }

    try {
        bindGlobalCCSettings();
    } catch (e) {
        console.error("Init settings error:", e);
    }

    // 初始化单词本 Dashboard
    try {
        if (Wordbook?.updateDashboard) {
            Wordbook?.updateDashboard();
        }
    } catch (e) {
        console.error("Init wordbook dashboard error:", e);
    }

    initTranslateCoordinator(subtitlesContainer);

    await maybeAutoTranslateOnLoad('sidepanel', AppState.subtitlesData, translateAllSubtitles);
}