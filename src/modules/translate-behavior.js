// ============================================================
// translate-behavior.js - 翻译行为偏好共享层（按 scope 独立读写）
// ============================================================

export const BEHAVIOR_STORAGE_KEY = 'lrc_translate_behavior';

const DEFAULTS = {
    sidepanel: true,
    player: false,
};

export function getDefaultAutoTranslateOnLoad(scope) {
    return DEFAULTS[scope] ?? false;
}

export async function loadTranslateBehavior(scope) {
    try {
        const result = await chrome.storage.local.get(BEHAVIOR_STORAGE_KEY);
        const behavior = result[BEHAVIOR_STORAGE_KEY];
        const scoped = behavior?.[scope];
        if (scoped && typeof scoped.autoTranslateOnLoad === 'boolean') {
            return scoped.autoTranslateOnLoad;
        }
        return getDefaultAutoTranslateOnLoad(scope);
    } catch (e) {
        console.warn(`[Translate] Failed to load behavior for ${scope}:`, e);
        return getDefaultAutoTranslateOnLoad(scope);
    }
}

export async function saveTranslateBehavior(scope, behavior) {
    const result = await chrome.storage.local.get(BEHAVIOR_STORAGE_KEY);
    const current = result[BEHAVIOR_STORAGE_KEY] || {};
    current[scope] = { ...current[scope], ...behavior };
    await chrome.storage.local.set({ [BEHAVIOR_STORAGE_KEY]: current });
}