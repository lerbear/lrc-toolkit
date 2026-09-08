// ============================================================
// overlay-config.js — Overlay 配置 schema + chrome.storage 读写
// ============================================================
// design.md §2.3.2 数据模型（OverlayConfig / CCConfig）
// 持久化至 chrome.storage.local，key 前缀 overlay_
// ============================================================

const STORAGE_PREFIX = 'overlay_';

export const DEFAULT_OVERLAY_CONFIG = {
    active: false,
    autoActivate: false,
    panelPosition: 'right',
    panelWidth: 400,
    panelHeight: 600,
    furiganaEnabled: true,
};

export const DEFAULT_CC_CONFIG = {
    enabled: false,
    fontSize: 18,
    fontColor: '#ffffff',
    bgColor: 'rgba(0, 0, 0, 0.65)',
    position: 'bottom',
    showFurigana: true,
};

/**
 * 读取 overlay 配置（合并默认值）。
 * @returns {Promise<{ overlay: typeof DEFAULT_OVERLAY_CONFIG, cc: typeof DEFAULT_CC_CONFIG }>}
 */
export async function getOverlayConfig() {
    const keys = [
        STORAGE_PREFIX + 'config',
        STORAGE_PREFIX + 'cc_config',
    ];
    const stored = await chrome.storage.local.get(keys);
    const overlayRaw = stored[STORAGE_PREFIX + 'config'] || {};
    const ccRaw = stored[STORAGE_PREFIX + 'cc_config'] || {};
    return {
        overlay: { ...DEFAULT_OVERLAY_CONFIG, ...overlayRaw },
        cc: { ...DEFAULT_CC_CONFIG, ...ccRaw },
    };
}

/**
 * 写入 overlay 配置单个字段。
 * @param {string} key - 字段名（不含前缀）
 * @param {*} value - 字段值
 * @returns {Promise<void>}
 */
export async function setOverlayConfig(key, value) {
    const storageKey = STORAGE_PREFIX + 'config';
    const stored = await chrome.storage.local.get(storageKey);
    const current = stored[storageKey] || {};
    current[key] = value;
    await chrome.storage.local.set({ [storageKey]: current });
}

/**
 * 写入 CC 配置单个字段。
 * @param {string} key - 字段名（不含前缀）
 * @param {*} value - 字段值
 * @returns {Promise<void>}
 */
export async function setCCConfig(key, value) {
    const storageKey = STORAGE_PREFIX + 'cc_config';
    const stored = await chrome.storage.local.get(storageKey);
    const current = stored[storageKey] || {};
    current[key] = value;
    await chrome.storage.local.set({ [storageKey]: current });
}

/**
 * 批量写入 overlay 配置。
 * @param {Object} partial - 部分配置对象
 * @returns {Promise<void>}
 */
export async function setOverlayConfigBatch(partial) {
    const storageKey = STORAGE_PREFIX + 'config';
    const stored = await chrome.storage.local.get(storageKey);
    const current = { ...stored[storageKey], ...partial };
    await chrome.storage.local.set({ [storageKey]: current });
}

/**
 * 批量写入 CC 配置。
 * @param {Object} partial - 部分配置对象
 * @returns {Promise<void>}
 */
export async function setCCConfigBatch(partial) {
    const storageKey = STORAGE_PREFIX + 'cc_config';
    const stored = await chrome.storage.local.get(storageKey);
    const current = { ...stored[storageKey], ...partial };
    await chrome.storage.local.set({ [storageKey]: current });
}