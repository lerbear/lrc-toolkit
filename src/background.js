const OFFSCREEN_DOCUMENT_PATH = 'src/offscreen.html';
let creating = null;

// ============================================================
// 百度网盘 UA 智能切换 - 默认 CDN 域名匹配规则
// ============================================================
const DEFAULT_BAIDU_CDN_DOMAINS = [
    '*://*.baidupcs.com/*',
    '*://*.pcs.baidu.com/*',
    '*://d.pcs.baidu.com/*',
    '*://nj.baidupcs.com/*',
    '*://pan.baidu.com/*'
];

const UA_RULE_START_ID = 9001;

/**
 * 根据设置更新 declarativeNetRequest UA 切换规则
 * @param {object} localViewSettings - localView 设置对象
 */
async function updateUARules(localViewSettings) {
    // 先清除旧规则
    const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existingRules.map(r => r.id);

    await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds
    });

    if (!localViewSettings || !localViewSettings.baiduUAEnabled) {
        return;
    }

    const domains = localViewSettings.baiduCustomDomains
        ? localViewSettings.baiduCDNDomains
        : DEFAULT_BAIDU_CDN_DOMAINS;

    const userAgent = localViewSettings.baiduUserAgent || 'pan.baidu.com';
    const referer = localViewSettings.baiduReferer || 'https://pan.baidu.com/';
    const newRules = [];

    // 规则1：匹配 OpenList 本地路径中的百度网盘关键词
    if (localViewSettings.openlistUrl) {
        const openlistHost = new URL(localViewSettings.openlistUrl).host;
        newRules.push({
            id: UA_RULE_START_ID,
            priority: 1,
            action: {
                type: 'modifyHeaders',
                requestHeaders: [
                    { header: 'user-agent', operation: 'set', value: userAgent }
                ]
            },
            condition: {
                urlFilter: `||${openlistHost}`,
                resourceTypes: ['main_frame', 'sub_frame', 'xmlhttprequest', 'media', 'other']
            }
        });
    }

    // 规则2-N：匹配百度 CDN 域名
    domains.forEach((domain, idx) => {
        newRules.push({
            id: UA_RULE_START_ID + 1 + idx,
            priority: 1,
            action: {
                type: 'modifyHeaders',
                requestHeaders: [
                    { header: 'user-agent', operation: 'set', value: userAgent },
                    { header: 'referer', operation: 'set', value: referer }
                ]
            },
            condition: {
                urlFilter: domain,
                resourceTypes: ['xmlhttprequest', 'media', 'other']
            }
        });
    });

    if (newRules.length > 0) {
        await chrome.declarativeNetRequest.updateDynamicRules({ addRules: newRules });
    }
}

/**
 * 从 chrome.storage.local 读取设置并更新 UA 规则
 */
async function refreshUARulesFromStorage() {
    try {
        const result = await chrome.storage.local.get('lrc_toolkit_settings');
        const settings = result.lrc_toolkit_settings;
        if (settings && settings.localView) {
            await updateUARules(settings.localView);
        }
    } catch (e) {
        console.error('[LRC Toolkit] Failed to refresh UA rules:', e);
    }
}

// ============================================================
// Offscreen Document 管理
// ============================================================
async function hasOffscreenDocument() {
    const existingContexts = await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [chrome.runtime.getURL(OFFSCREEN_DOCUMENT_PATH)]
    });
    return existingContexts.length > 0;
}

async function setupOffscreenDocument() {
    if (await hasOffscreenDocument()) {
        return;
    }
    if (creating) {
        await creating;
    } else {
        creating = chrome.offscreen.createDocument({
            url: OFFSCREEN_DOCUMENT_PATH,
            reasons: ['WORKERS'],
            justification: 'kuromoji tokenizer engine for Japanese text analysis'
        });
        await creating;
        creating = null;
    }
}

// ============================================================
// 初始化
// ============================================================
chrome.runtime.onInstalled.addListener(() => {
    console.log('[LRC Toolkit] Extension installed');
    // 安装时初始化 UA 规则
    refreshUARulesFromStorage();
});

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

// 监听设置变化，自动更新 UA 规则
chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.lrc_toolkit_settings) {
        const newSettings = changes.lrc_toolkit_settings.newValue;
        if (newSettings && newSettings.localView) {
            updateUARules(newSettings.localView);
        } else {
            // 设置被删除或 localView 不存在，清除规则
            updateUARules(null);
        }
    }
});

// ============================================================
// 消息路由
// ============================================================
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.target === 'background') {
        return false;
    }

    const needOffscreen = ['TOKENIZE', 'CHECK_STATUS', 'INIT_DICT', 'GET_CACHE_INFO', 'CLEAR_CACHE', 'SEGMENT_SUBTITLES'];

    if (needOffscreen.includes(message.type)) {
        setupOffscreenDocument().then(() => {
            chrome.runtime.sendMessage({
                ...message,
                target: 'background'
            }).then(sendResponse).catch(err => {
                sendResponse({ error: err.message });
            });
        });
        return true;
    }

    if (message.type === 'DICT_DOWNLOAD_PROGRESS') {
        chrome.runtime.sendMessage(message).catch(() => {});
        return false;
    }

    if (message.type === 'INJECT_PAGE_SCRIPT') {
        const tabId = message.tabId;
        if (!tabId) {
            sendResponse({ error: 'No tabId provided' });
            return false;
        }
        chrome.scripting.executeScript({
            target: { tabId },
            files: ['src/pageScript.js'],
            world: 'MAIN'
        }).then(() => {
            sendResponse({ success: true });
        }).catch(err => {
            sendResponse({ error: err.message });
        });
        return true;
    }

    // UA 规则管理消息
    if (message.type === 'UPDATE_UA_RULES') {
        updateUARules(message.localViewSettings).then(() => {
            sendResponse({ success: true });
        }).catch(err => {
            sendResponse({ error: err.message });
        });
        return true;
    }

    if (message.type === 'GET_UA_RULES') {
        chrome.declarativeNetRequest.getDynamicRules().then(rules => {
            sendResponse({ rules });
        }).catch(err => {
            sendResponse({ error: err.message });
        });
        return true;
    }

    return false;
});
