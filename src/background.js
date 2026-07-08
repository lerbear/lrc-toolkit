import * as LearningDB from './modules/learning-db.js';

const OFFSCREEN_DOCUMENT_PATH = 'src/offscreen.html';
let creating = null;

// ============================================================
// 百度网盘 UA 智能切换 - 默认 CDN 域名匹配规则
// ============================================================
const DEFAULT_BAIDU_CDN_DOMAINS = [
    'baidupcs.com',
    'pcs.baidu.com',
    'pan.baidu.com'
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
    const mountKeyword = localViewSettings.baiduMountKeyword || 'baidu';
    const newRules = [];

    // 规则1：匹配 OpenList 请求中的百度网盘挂载点关键词
    // 只对路径包含挂载点名称（如 /d/baidu/）的请求设置 UA
    // 不对 OpenList 的所有请求设置 UA，避免影响其他网盘（阿里/夸克等）
    if (localViewSettings.openlistUrl) {
        const openlistHost = new URL(localViewSettings.openlistUrl).host;
        // 匹配路径中包含挂载点关键词的请求
        // 例如: http://127.0.0.1:5244/d/baidu/xxx 会被匹配
        // 而:   http://127.0.0.1:5244/d/aliyun/xxx 不会被匹配
        newRules.push({
            id: UA_RULE_START_ID,
            priority: 2,
            action: {
                type: 'modifyHeaders',
                requestHeaders: [
                    { header: 'user-agent', operation: 'set', value: userAgent }
                ]
            },
            condition: {
                urlFilter: `*://${openlistHost}/*${mountKeyword}*`,
                resourceTypes: ['main_frame', 'sub_frame', 'xmlhttprequest', 'media', 'other']
            }
        });
    }

    // 规则2-N：匹配百度 CDN 域名（使用 declarativeNetRequest 域名锚定语法）
    domains.forEach((domain, idx) => {
        newRules.push({
            id: UA_RULE_START_ID + 200 + idx,
            priority: 1,
            action: {
                type: 'modifyHeaders',
                requestHeaders: [
                    { header: 'user-agent', operation: 'set', value: userAgent },
                    { header: 'referer', operation: 'set', value: referer }
                ]
            },
            condition: {
                urlFilter: `||${domain}`,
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
// 学习数据 TTL 自动清理
// ============================================================
async function setupLearningTTL() {
    await chrome.alarms.create('learning-ttl', { periodInMinutes: 1440 });
    try {
        await LearningDB.init();
        const result = await chrome.storage.local.get('lrc_toolkit_settings');
        const learning = result.lrc_toolkit_settings?.learning;
        const ttlEnabled = learning?.ttlEnabled !== false;
        const ttlDays = learning?.ttlDays || 30;
        if (ttlEnabled) {
            const deleted = await LearningDB.cleanExpiredCues(ttlDays);
            if (deleted > 0) console.log('[LRC Toolkit] TTL cleaned', deleted, 'parsed_cues');
        }
    } catch (e) {
        console.warn('[LRC Toolkit] Learning TTL setup failed:', e);
    }
}

chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== 'learning-ttl') return;
    (async () => {
        try {
            await LearningDB.init();
            const result = await chrome.storage.local.get('lrc_toolkit_settings');
            const learning = result.lrc_toolkit_settings?.learning;
            const ttlEnabled = learning?.ttlEnabled !== false;
            const ttlDays = learning?.ttlDays || 30;
            if (ttlEnabled) {
                const deleted = await LearningDB.cleanExpiredCues(ttlDays);
                console.log('[LRC Toolkit] TTL alarm cleaned', deleted, 'parsed_cues');
            }
        } catch (e) {
            console.warn('[LRC Toolkit] Learning TTL alarm failed:', e);
        }
    })();
});

// ============================================================
// 初始化
// ============================================================
chrome.runtime.onInstalled.addListener(() => {
    console.log('[LRC Toolkit] Extension installed');
    // 安装时初始化 UA 规则
    refreshUARulesFromStorage();
    // 安装时启动学习数据 TTL
    setupLearningTTL();
});

chrome.runtime.onStartup.addListener(() => {
    setupLearningTTL();
});

// 显式禁用侧边栏自动打开，确保 popup 正常显示
// （之前设置过 openPanelOnActionClick: true，Chrome 会持久化，必须显式关闭）
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });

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
// 翻译 API（Google Translate / Microsoft Translator）
// ============================================================
const translationCache = new Map();

async function translateWithGoogle(texts, sourceLang, targetLang) {
    // Google Translate 非官方 API（免费，无需 API Key）
    const sl = sourceLang === 'auto' ? 'auto' : sourceLang;
    const tl = targetLang;
    const results = [];

    // 逐条翻译
    for (const text of texts) {
        if (!text || !text.trim()) {
            results.push('');
            continue;
        }
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&q=${encodeURIComponent(text)}`;
        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 10000);
            const resp = await fetch(url, { signal: controller.signal });
            clearTimeout(timeout);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const data = await resp.json();
            if (data && data[0]) {
                const translated = data[0].map(item => item[0]).join('');
                results.push(translated || '');
            } else {
                results.push('');
            }
        } catch (e) {
            console.error('[LRC Toolkit] Google Translate error:', e.message);
            results.push('');
        }
    }
    return results;
}

async function translateWithMicrosoft(texts, sourceLang, targetLang) {
    // Microsoft Translator 非官方 API（免费，无需 API Key）
    const results = [];

    try {
        // Step 1: 获取 token
        const tokenController = new AbortController();
        const tokenTimeout = setTimeout(() => tokenController.abort(), 10000);
        const tokenResp = await fetch('https://edge.microsoft.com/translate/auth', {
            signal: tokenController.signal
        });
        clearTimeout(tokenTimeout);
        if (!tokenResp.ok) throw new Error(`Token HTTP ${tokenResp.status}`);
        const jwtToken = await tokenResp.text();

        // Step 2: 翻译
        const body = texts.map(text => ({ Text: text }));
        const transController = new AbortController();
        const transTimeout = setTimeout(() => transController.abort(), 15000);
        const translateResp = await fetch(
            `https://api.cognitive.microsofttranslator.com/translate?from=${sourceLang === 'auto' ? '' : sourceLang}&to=${targetLang}&api-version=3.0`,
            {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${jwtToken}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(body),
                signal: transController.signal
            }
        );
        clearTimeout(transTimeout);
        if (!translateResp.ok) throw new Error(`Translate HTTP ${translateResp.status}`);
        const data = await translateResp.json();

        for (const item of data) {
            if (item.translations && item.translations[0]) {
                results.push(item.translations[0].text);
            } else {
                results.push('');
            }
        }
    } catch (e) {
        console.error('[LRC Toolkit] Microsoft Translate error:', e);
        return texts.map(() => '');
    }
    return results;
}

async function translateTexts(texts, sourceLang, targetLang, provider) {
    // 检查缓存
    const cacheKey = (text, prov) => `${prov}:${sourceLang}:${targetLang}:${text}`;
    const cached = [];
    const toTranslate = [];
    const toTranslateIndices = [];

    for (let i = 0; i < texts.length; i++) {
        const key = cacheKey(texts[i], provider);
        if (translationCache.has(key)) {
            cached[i] = translationCache.get(key);
        } else {
            cached[i] = null;
            toTranslate.push(texts[i]);
            toTranslateIndices.push(i);
        }
    }

    if (toTranslate.length > 0) {
        let translated;
        if (provider === 'microsoft') {
            translated = await translateWithMicrosoft(toTranslate, sourceLang, targetLang);
        } else {
            translated = await translateWithGoogle(toTranslate, sourceLang, targetLang);
        }

        for (let j = 0; j < toTranslate.length; j++) {
            const idx = toTranslateIndices[j];
            cached[idx] = translated[j];
            const key = cacheKey(toTranslate[j], provider);
            translationCache.set(key, translated[j]);
        }
    }

    return cached;
}

// ============================================================
// 消息路由
// ============================================================
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.target === 'background') {
        return false;
    }

    const needOffscreen = ['TOKENIZE', 'TOKENIZE_HYBRID', 'CHECK_STATUS', 'INIT_DICT', 'GET_CACHE_INFO', 'CLEAR_CACHE', 'SEGMENT_SUBTITLES'];

    if (needOffscreen.includes(message.type)) {
        setupOffscreenDocument().then(() => {
            chrome.runtime.sendMessage({
                ...message,
                target: 'background'
            }).then(sendResponse).catch(err => {
                sendResponse({ error: err.message });
            });
        }).catch(err => {
            sendResponse({ error: 'Offscreen setup failed: ' + err.message });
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

    // 翻译消息
    if (message.type === 'TRANSLATE') {
        const { texts, sourceLang, targetLang, provider } = message;
        console.log('[LRC Toolkit BG] TRANSLATE request:', { textCount: texts?.length, sourceLang, targetLang, provider });
        translateTexts(texts || [], sourceLang || 'auto', targetLang || 'zh-CN', provider || 'google')
            .then(results => {
                console.log('[LRC Toolkit BG] TRANSLATE result:', results.length, 'translations, first:', results[0]);
                sendResponse({ translations: results });
            })
            .catch(err => {
                console.error('[LRC Toolkit BG] TRANSLATE error:', err);
                sendResponse({ error: err.message, translations: texts.map(() => '') });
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

    // ============================================================
    // 302 重定向解析（获取百度 CDN 真实 URL）
    // service worker 的 fetch 会自动跟随重定向，
    // 我们用 redirect: 'manual' 获取 Location header
    // ============================================================
    if (message.type === 'RESOLVE_REDIRECT') {
        const { url } = message;
        const headers = {};

        // Set UA/Referer for Baidu CDN
        const baiduPatterns = ['baidupcs.com', 'pcs.baidu.com', 'pan.baidu.com'];
        const isOpenList = url.includes('127.0.0.1') || url.includes('localhost');
        const isBaidu = baiduPatterns.some(p => url.includes(p));

        (async () => {
            if (isOpenList || isBaidu) {
                try {
                    const result = await chrome.storage.local.get('lrc_toolkit_settings');
                    const lv = result.lrc_toolkit_settings?.localView;
                    if (lv?.baiduUAEnabled !== false) {
                        headers['user-agent'] = lv?.baiduUserAgent || 'pan.baidu.com';
                        if (isBaidu) {
                            headers['referer'] = lv?.baiduReferer || 'https://pan.baidu.com/';
                        }
                    }
                } catch (e) {
                    headers['user-agent'] = 'pan.baidu.com';
                    if (isBaidu) headers['referer'] = 'https://pan.baidu.com/';
                }
            }

            // First try: follow redirect manually to get the final URL
            try {
                const resp = await fetch(url, {
                    method: 'GET',
                    headers,
                    redirect: 'manual', // Don't auto-follow, get the 302 Location
                });

                if (resp.status === 301 || resp.status === 302 || resp.status === 303 || resp.status === 307 || resp.status === 308) {
                    const location = resp.headers.get('location');
                    if (location) {
                        // Resolve relative URLs
                        const resolvedUrl = new URL(location, url).href;
                        console.log('[BG] Resolved redirect:', url, '->', resolvedUrl);
                        sendResponse({ url: resolvedUrl });
                        return;
                    }
                }

                // If no redirect (direct URL or already resolved), return original
                // But check if it's an OpenList URL that might need UA
                if (resp.ok) {
                    // This might be a direct file response (non-302 mode)
                    // Return original URL - declarativeNetRequest should handle it
                    sendResponse({ url: url });
                    return;
                }

                // Error case
                sendResponse({ error: `HTTP ${resp.status}`, url: url });
            } catch (e) {
                sendResponse({ error: e.message, url: url });
            }
        })();
        return true;
    }

    // ============================================================
    // OpenList API 代理（service worker 不受 CORS 限制）
    // 注意：declarativeNetRequest 对 service worker 请求可能不生效，
    // 所以对百度 CDN URL 需要手动设置 UA/Referer
    // ============================================================
    if (message.type === 'OPENLIST_API') {
        const { method, path, body, baseUrl, token } = message;
        // If baseUrl is 'DIRECT', path is already a full URL
        const url = (baseUrl === 'DIRECT' || path.startsWith('http')) ? path : `${baseUrl || 'http://127.0.0.1:5244'}${path}`;
        const isDirectFile = (baseUrl === 'DIRECT' || path.startsWith('http')) && (method || 'GET') === 'GET';
        const headers = {};
        // Only set Content-Type for API requests, not for direct file downloads
        if (!isDirectFile) {
            headers['Content-Type'] = 'application/json';
        }
        if (token) headers['Authorization'] = token;

        // For direct file downloads, check if URL matches Baidu CDN patterns
        // and manually set UA/Referer (since declarativeNetRequest may not work for SW fetch)
        (async () => {
            if (isDirectFile) {
                const baiduPatterns = ['baidupcs.com', 'pcs.baidu.com', 'pan.baidu.com'];
                const isBaiduCDN = baiduPatterns.some(p => url.includes(p));
                if (isBaiduCDN) {
                    // Read UA settings from storage
                    try {
                        const result = await chrome.storage.local.get('lrc_toolkit_settings');
                        const lv = result.lrc_toolkit_settings?.localView;
                        if (lv?.baiduUAEnabled !== false) {
                            headers['user-agent'] = lv?.baiduUserAgent || 'pan.baidu.com';
                            headers['referer'] = lv?.baiduReferer || 'https://pan.baidu.com/';
                        }
                    } catch (e) {
                        // Fallback to defaults
                        headers['user-agent'] = 'pan.baidu.com';
                        headers['referer'] = 'https://pan.baidu.com/';
                    }
                }
            }

            const options = { method: method || 'POST', headers };
            if (body) options.body = JSON.stringify(body);

            try {
                const resp = await fetch(url, options);
                if (!resp.ok) {
                    const text = await resp.text().catch(() => '');
                    sendResponse({ error: `HTTP ${resp.status}: ${text?.substring(0, 200) || resp.statusText}`, status: resp.status });
                    return;
                }
                const contentType = resp.headers.get('content-type') || '';
                if (contentType.includes('application/json')) {
                    const data = await resp.json();
                    sendResponse({ data });
                } else {
                    // Non-JSON response (e.g., HTML page, raw file)
                    const text = await resp.text();
                    sendResponse({ data: text });
                }
            } catch (err) {
                sendResponse({ error: err.message });
            }
        })();
        return true;
    }

    return false;
});
