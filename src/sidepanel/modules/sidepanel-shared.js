/**
 * sidepanel-shared.js — Shared constants and state for sidepanel modules.
 * 
 * This module breaks circular dependencies between app.js and sidepanel-*.js modules.
 * All shared variables that were previously in app.js and imported by modules
 * are moved here to avoid esbuild bundling order issues with circular deps.
 */

export { OPTIONS_STORAGE_KEY, SKIP_POS_JA, SKIP_WORDS_JA } from '../../modules/vocab-constants.js';

export const state = {
    videoTitle: '',
    videoId: '',
    ytTabId: null,
};

export const LANG_FLAGS = { ja: '🇯🇵', en: '🇬🇧', zh: '🇨🇳', ko: '🇰🇷', fr: '🇫🇷', de: '🇩🇪', es: '🇪🇸', ru: '🇷🇺', yue: '🇭🇰' };

export const MEDIA_EXTENSIONS = new Set([
    'mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a', 'wma', 'opus',
    'mp4', 'webm', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'm4v',
]);

export const SUBTITLE_EXTENSIONS = new Set(['srt', 'vtt', 'ass', 'lrc', 'json3', 'json']);

export const FILE_STORE_DB = 'LrcToolkitFileStore';
export const FILE_STORE_OBJ = 'files';

export { subtitlesContainer, setSubtitlesContainer } from '../../player/modules/app-state.js';