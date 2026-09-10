// media-loader.js — 媒体加载与学习记录关联
// 从 player.js 提取（C6 batch 4）

let _deps = {};

export function initMediaLoader(deps) {
    _deps = deps;
}

export function loadMediaWithLearning(url, title, file, sourceInfo, autoplay = true, seekTo = null) {
    const { initRemoteMode, mediaEngine, LearningDB } = _deps;

    const ytMatch = url?.match?.(/^.*(youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/);
    const ytId = (ytMatch && ytMatch[2].length === 11) ? ytMatch[2] : null;
    if (ytId) {
        console.log('[Player] YouTube URL detected, redirecting to remote-bridge mode: videoId=' + ytId);
        const params = new URLSearchParams({ platform: 'youtube', videoRef: ytId });
        initRemoteMode(params);
        return;
    }

    mediaEngine.loadMedia(url, title, file, autoplay);

    if (!sourceInfo) return;

    if (sourceInfo.source_id) {
        mediaEngine._currentSourceId = sourceInfo.source_id;
    }

    (async () => {
        let sourceId = null;
        try {
            await LearningDB.init();
            const pairing = await LearningDB.findOrCreatePairing(sourceInfo);
            sourceId = pairing.source_id;
            mediaEngine._currentSourceId = sourceId;
        } catch (e) {
            console.warn('[LearningDB] findOrCreatePairing failed:', e);
            return;
        }

        let actualSeekTo = seekTo;
        if (actualSeekTo == null) {
            try {
                const rec = await LearningDB.getRecord(sourceId);
                actualSeekTo = rec?.position || 0;
            } catch (e) {
                console.warn('[LearningDB] getRecord for restore failed:', e);
                actualSeekTo = 0;
            }
        }

        const el = mediaEngine.nativeEl;
        if (!el || !sourceId) return;

        let lastFlush = 0;
        el.addEventListener('loadedmetadata', () => {
            LearningDB.putRecord({
                source_id: sourceId,
                duration: el.duration || 0,
                increment_play: true,
            }).catch(e => console.warn('[LearningDB] putRecord failed:', e));

            if (actualSeekTo > 0 && typeof mediaEngine.seekTo === 'function') {
                try { mediaEngine.seekTo(actualSeekTo); }
                catch (e) { console.warn('[LearningDB] seekTo restore failed:', e); }
            }

            if (typeof window.renderRecentWatchList === 'function') {
                setTimeout(window.renderRecentWatchList, 1500);
            }
        }, { once: true });
        el.addEventListener('timeupdate', () => {
            const now = Date.now();
            if (now - lastFlush >= 5000) {
                lastFlush = now;
                LearningDB.putRecord({
                    source_id: sourceId,
                    position: el.currentTime || 0,
                    duration: el.duration || 0,
                }).catch(e => console.warn('[LearningDB] putRecord failed:', e));
            }
        });
    })();
}

export async function restoreCachedSubtitles(pairing) {
    const { LearningDB, _setSubtitlesData, _renderSubtitleCards, _initAfterDataLoaded } = _deps;
    try {
        const subRef = pairing?.subtitle_ref;
        if (!subRef?.cue_cache_id) return false;
        const cached = await LearningDB.getParsedCues(subRef.cue_cache_id);
        if (!cached?.cues?.lines?.length) return false;
        if (typeof _setSubtitlesData === 'function') {
            _setSubtitlesData(cached.cues.lines);
        }
        if (cached.cues.language) window.currentLanguage = cached.cues.language;
        if (typeof _renderSubtitleCards === 'function') _renderSubtitleCards();
        if (typeof _initAfterDataLoaded === 'function') _initAfterDataLoaded();
        const ws = document.getElementById('welcome-screen');
        if (ws) ws.style.display = 'none';
        console.log('[Restore] Subtitles restored from cache:', cached.cues.lines.length, 'lines');
        return true;
    } catch (e) {
        console.warn('[Restore] Subtitle restore failed:', e);
        return false;
    }
}