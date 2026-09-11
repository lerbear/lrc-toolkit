// ============================================================
// activation-store.js — overlay 激活态偏好持久化
// ============================================================
// design.md §2.6 激活控制：overlay 受 Popup 学习按钮控制，不自动出现
// 持久化至 chrome.storage.local，首次 shouldAutoActivate 返回 false
// ============================================================

const OVERLAY_STORAGE_KEY = 'overlay_activation_pref';
const SUPPORTED_PLATFORMS = ['bilibili', 'youtube'];
const DEFAULT_PREFERENCES = { bilibili: false, youtube: false };

function isValidPlatform(platform) {
    return SUPPORTED_PLATFORMS.includes(platform);
}

async function readAllPreferences() {
    const stored = await chrome.storage.local.get(OVERLAY_STORAGE_KEY);
    return { ...DEFAULT_PREFERENCES, ...(stored[OVERLAY_STORAGE_KEY] || {}) };
}

async function writeAllPreferences(prefs) {
    await chrome.storage.local.set({ [OVERLAY_STORAGE_KEY]: prefs });
}

/**
 * 读取指定平台的激活偏好。
 * @param {string} platform - 'bilibili' | 'youtube'
 * @returns {Promise<boolean>} 是否激活
 */
export async function getActivationPreference(platform) {
    if (!isValidPlatform(platform)) return false;
    const prefs = await readAllPreferences();
    return prefs[platform] === true;
}

/**
 * 写入指定平台的激活偏好。
 * @param {string} platform - 'bilibili' | 'youtube'
 * @param {boolean} active - 激活态
 * @returns {Promise<void>}
 */
export async function setActivationPreference(platform, active) {
    if (!isValidPlatform(platform)) return;
    const prefs = await readAllPreferences();
    prefs[platform] = active === true;
    await writeAllPreferences(prefs);
}

/**
 * 判断是否应自动激活（首次无记录返回 false，硬约束：不自动出现）。
 * @param {string} platform - 'bilibili' | 'youtube'
 * @returns {Promise<boolean>}
 */
export async function shouldAutoActivate(platform) {
    if (!isValidPlatform(platform)) return false;
    const stored = await chrome.storage.local.get(OVERLAY_STORAGE_KEY);
    if (!stored[OVERLAY_STORAGE_KEY]) return false;
    return stored[OVERLAY_STORAGE_KEY][platform] === true;
}

export { OVERLAY_STORAGE_KEY, SUPPORTED_PLATFORMS };