// ============================================================
// track-selector-logic.js - 轨道选择纯逻辑（共享层叶子，零 import）
// ============================================================

const LANG_FLAGS = { ja: '🇯🇵', en: '🇬🇧', zh: '🇨🇳', ko: '🇰🇷', fr: '🇫🇷', de: '🇩🇪', es: '🇪🇸', ru: '🇷🇺', yue: '🇭🇰' };

export function normalizeLang(code) {
    const lower = (code || '').toLowerCase();
    if (lower.startsWith('ja')) return 'ja';
    if (lower.startsWith('zh') || lower.startsWith('yue')) return 'zh';
    if (lower.startsWith('en')) return 'en';
    if (lower.startsWith('ko')) return 'ko';
    if (lower.startsWith('fr')) return 'fr';
    if (lower.startsWith('de')) return 'de';
    if (lower.startsWith('es')) return 'es';
    if (lower.startsWith('ru')) return 'ru';
    return 'other';
}

export function isChineseLang(code, name) {
    const lower = (code || '').toLowerCase();
    if (lower.startsWith('zh') || lower.startsWith('yue') || lower.startsWith('ai-zh')) return true;
    // B站 lan_doc (stored in name) may contain Chinese characters even if lan code is unusual
    if (name && /中文|簡體|繁體|简体|繁体/.test(name)) return true;
    return false;
}

export function trackLabel(t) {
    const norm = normalizeLang(t.languageCode);
    const flag = LANG_FLAGS[norm] || '📝';
    const isAI = t.kind === 1 || (t.name && t.name.includes('AI')) || (t.name && t.name.includes('自动'));
    const label = t.name || t.languageCode || 'Unknown';
    const suffix = isAI ? ' (AI)' : '';
    return `${flag} ${label}${suffix}`;
}

export function sortTracksNonChineseFirst(tracks) {
    return tracks
        .map((t, i) => ({ ...t, _origIndex: i }))
        .sort((a, b) => {
            const aZh = isChineseLang(a.languageCode, a.name);
            const bZh = isChineseLang(b.languageCode, b.name);
            if (aZh !== bZh) return aZh ? 1 : -1;
            return a._origIndex - b._origIndex;
        });
}

export function pickDefaultNonChinese(tracks) {
    for (let i = 0; i < tracks.length; i++) {
        if (!isChineseLang(tracks[i].languageCode, tracks[i].name)) return i;
    }
    return 0;
}

export function buildTrackSelectorState(tracks) {
    const sorted = sortTracksNonChineseFirst(tracks);
    const defaultMain = pickDefaultNonChinese(sorted);

    let defaultTransValue = 'none';
    if (sorted.length > 1) {
        if (!isChineseLang(sorted[defaultMain].languageCode, sorted[defaultMain].name)) {
            const zhIdx = sorted.findIndex(t => isChineseLang(t.languageCode, t.name));
            if (zhIdx >= 0) defaultTransValue = 'track:' + zhIdx;
        } else {
            const foreignIdx = sorted.findIndex(t => !isChineseLang(t.languageCode, t.name));
            if (foreignIdx >= 0) defaultTransValue = 'track:' + foreignIdx;
        }
    }

    return { sorted, defaultMain, defaultTransValue };
}