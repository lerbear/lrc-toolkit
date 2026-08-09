/**
 * sidepanel-shared.js — Shared constants and state for sidepanel modules.
 * 
 * This module breaks circular dependencies between app.js and sidepanel-*.js modules.
 * All shared variables that were previously in app.js and imported by modules
 * are moved here to avoid esbuild bundling order issues with circular deps.
 */

export const OPTIONS_STORAGE_KEY = 'lrc_toolkit_settings';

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

export const SKIP_POS_JA = new Set(['助詞', '補助記号', '記号', '空白', '接尾辞']);

export const SKIP_WORDS_JA = new Set([
    'する', 'いる', 'ある', 'なる', 'できる', 'くる', 'いく', 'みる', 'いう',
    'これ', 'それ', 'あれ', 'ここ', 'そこ', 'あそこ', 'こちら', 'そちら', 'あちら',
    'この', 'その', 'あの', 'どの', 'こんな', 'そんな', 'あんな',
    'わたし', '私', 'あなた', '彼', '彼女',
    'もの', 'こと', 'ところ', 'とき', 'ひと', 'まえ', 'なか', 'うえ', 'した', 'そと', 'よこ',
    'いい', 'よい', 'わるい', 'おおきい', 'ちいさい', 'たかい', 'ひくい',
    'ひとつ', 'ふたつ', 'みっつ',
    'あ', 'い', 'う', 'え', 'お', 'か', 'き', 'く', 'け', 'こ',
    'さ', 'し', 'す', 'せ', 'そ', 'た', 'ち', 'つ', 'て', 'と',
    'な', 'に', 'ぬ', 'ね', 'の', 'は', 'ひ', 'ふ', 'へ', 'ほ',
    'ま', 'み', 'む', 'め', 'も', 'や', 'ゆ', 'よ', 'ら', 'り',
    'る', 'れ', 'ろ', 'わ', 'を', 'ん',
]);

export { subtitlesContainer, setSubtitlesContainer } from '../../player/modules/app-state.js';