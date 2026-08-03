import * as LearningDB from './modules/learning-db.js';
import { synthesizeEdgeTTS, getVoiceForLang, EdgeTTSError } from './modules/edge-tts.js';
import { translateWithGLM, explainWordWithGLM } from './modules/glm-translate.js';
import { streamDictLookup } from './modules/readfrog-ai-client.js';
import { callThirdPartyDictAPI, PRESET_GLM } from './modules/third-party-ai-client.js';

console.log('[BG] streamDictLookup loaded:', typeof streamDictLookup);

console.log('[BG] background.js loaded, message handlers registered');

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
    // 先清除旧的 UA 规则 (只清除 UA 规则范围 9001-9299，保留 QQ 音乐 Referer 规则 9300+)
    const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existingRules.filter(r => r.id >= 9001 && r.id < 9300).map(r => r.id);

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
// QQ 音乐 Referer 头 DNR 规则
// Fetch API 会静默剥离 Referer 头 (禁止头)，必须用 DNR 设置
// ============================================================
const QQ_MUSIC_REFERER_RULE_START_ID = 9301;

async function setupQQMusicRefererRules() {
    // 清除旧的 QQ 音乐 Referer 规则
    const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existingRules.filter(r => r.id >= QQ_MUSIC_REFERER_RULE_START_ID && r.id < QQ_MUSIC_REFERER_RULE_START_ID + 10).map(r => r.id);
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds });

    // 为 QQ 音乐 API 请求设置 Referer 头
    // c.y.qq.com 的搜索端点 (search_for_qq_cp, client_search_cp) 严格校验 Referer
    // u.y.qq.com 的 musicu.fcg 也需要正确的 Referer
    // 使用域名锚定语法 ||domain 匹配所有子路径
    const qqRules = [
        {
            id: QQ_MUSIC_REFERER_RULE_START_ID,
            priority: 1,
            action: {
                type: 'modifyHeaders',
                requestHeaders: [
                    { header: 'Referer', operation: 'set', value: 'https://y.qq.com/' }
                ]
            },
            condition: {
                urlFilter: '||c.y.qq.com',
                resourceTypes: ['xmlhttprequest']
            }
        },
        {
            id: QQ_MUSIC_REFERER_RULE_START_ID + 1,
            priority: 1,
            action: {
                type: 'modifyHeaders',
                requestHeaders: [
                    { header: 'Referer', operation: 'set', value: 'https://y.qq.com/' }
                ]
            },
            condition: {
                urlFilter: '||u.y.qq.com',
                resourceTypes: ['xmlhttprequest']
            }
        }
    ];

    await chrome.declarativeNetRequest.updateDynamicRules({ addRules: qqRules });
    const allRules = await chrome.declarativeNetRequest.getDynamicRules();
    const qqRefCount = allRules.filter(r => r.id >= QQ_MUSIC_REFERER_RULE_START_ID && r.id < QQ_MUSIC_REFERER_RULE_START_ID + 10).length;
    console.log('[BG] QQ Music Referer DNR rules installed:', qqRefCount, 'rules active, total dynamic rules:', allRules.length);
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
            reasons: ['WORKERS', 'AUDIO_PLAYBACK'],
            justification: 'kuromoji tokenizer engine and TTS audio playback'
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
    // 安装时设置 QQ 音乐 Referer 规则 (模块加载时已调用，这里不重复)
    // 安装时启动学习数据 TTL
    setupLearningTTL();
});

chrome.runtime.onStartup.addListener(() => {
    setupLearningTTL();
});

// Service worker 每次加载时设置 QQ 音乐 Referer 规则
// (MV3 SW 可能被回收重启，模块级代码每次加载都会执行)
// 注意: onStartup 也会触发 SW 加载，所以不需要在 onStartup 中重复调用
setupQQMusicRefererRules();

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
        } else if (provider === 'glm') {
            const settings = await chrome.storage.local.get('lrc_translation_settings');
            const apiKey = settings?.lrc_translation_settings?.glmApiKey;
            const model = settings?.lrc_translation_settings?.glmModel || 'glm-4-flash';
            if (!apiKey) {
                throw new Error('未配置 GLM API Key，请在选项页设置');
            }
            translated = await translateWithGLM(toTranslate, sourceLang, targetLang, apiKey, model);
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

    const needOffscreen = ['TOKENIZE', 'TOKENIZE_HYBRID', 'CHECK_STATUS', 'INIT_DICT', 'GET_CACHE_INFO', 'CLEAR_CACHE', 'SEGMENT_SUBTITLES', 'TTS_OFFSCREEN_PLAY', 'TTS_OFFSCREEN_STOP'];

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

    // QQ 音乐请求代理 (service worker 不受 CORS 限制，可设置 Cookie header)
    // 注意: Referer 头是 Fetch API 禁止头，不能通过 headers 设置
    // 已通过 DNR 规则 (setupQQMusicRefererRules) 为 QQ 音乐域名设置 Referer
    if (message.type === 'QQ_MUSIC_FETCH') {
        const { url, method, body, nmtid, referer } = message;
        // 生成随机中国 IP，绕过 QQ 音乐的地区/反爬检测 (参考 music-lib 项目的 WithRandomIPHeader)
        const chinaIpPrefixes = [
            [116, 255], [116, 228], [218, 192], [124, 0], [14, 132],
            [183, 14], [58, 14], [113, 116], [120, 230]
        ];
        const pfx = chinaIpPrefixes[Math.floor(Math.random() * chinaIpPrefixes.length)];
        const randomIp = `${pfx[0]}.${pfx[1]}.${Math.floor(Math.random() * 254) + 1}.${Math.floor(Math.random() * 254) + 1}`;

        const headers = {
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
            'X-Forwarded-For': randomIp,
            'X-Real-IP': randomIp
        };
        if (nmtid) {
            headers['Cookie'] = `NMTID=${nmtid}`;
        }
        console.log('[BG] QQ_MUSIC_FETCH:', url.slice(0, 80), 'IP:', randomIp);
        fetch(url, {
            method: method || 'POST',
            headers,
            body: body ? JSON.stringify(body) : undefined
        }).then(async resp => {
            const text = await resp.text();
            sendResponse({ ok: resp.ok, status: resp.status, text });
        }).catch(err => {
            console.error('[BG] QQ_MUSIC_FETCH error:', err.message);
            sendResponse({ ok: false, error: err.message });
        });
        return true;
    }

    // Edge TTS 合成（朗读用）
    if (message.type === 'EDGE_TTS_SYNTHESIZE') {
        const { text, voice, rate, pitch, volume, lang } = message;
        const finalVoice = voice || getVoiceForLang(lang);
        console.log('[BG] EDGE_TTS_SYNTHESIZE:', text.slice(0, 50), 'voice:', finalVoice);
        synthesizeEdgeTTS(text, finalVoice, { rate, pitch, volume })
            .then(result => {
                const bytes = new Uint8Array(result.audio);
                let binary = '';
                const chunkSize = 8192;
                for (let i = 0; i < bytes.length; i += chunkSize) {
                    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
                }
                const audioBase64 = btoa(binary);
                console.log('[BG] EDGE_TTS_SYNTHESIZE ok, size:', audioBase64.length, 'bytes (base64)');
                sendResponse({ audioBase64, contentType: result.contentType });
            })
            .catch(err => {
                const errMsg = err instanceof EdgeTTSError
                    ? `[${err.code}] ${err.message}`
                    : err.message;
                console.error('[BG] EDGE_TTS_SYNTHESIZE error:', errMsg);
                sendResponse({ error: errMsg });
            });
        return true;
    }

    // GLM AI 解释单词（查字典面板的 AI 兜底）
    if (message.type === 'GLM_EXPLAIN_WORD') {
        const { word, lang } = message;
        console.log('[BG] GLM_EXPLAIN_WORD:', word, lang);
        chrome.storage.local.get('lrc_translation_settings').then(settings => {
            const apiKey = settings?.lrc_translation_settings?.glmApiKey;
            const model = settings?.lrc_translation_settings?.glmModel || 'glm-4-flash';
            if (!apiKey) {
                sendResponse({ error: '未配置 GLM API Key，请在选项页设置' });
                return;
            }
            explainWordWithGLM(word, lang, apiKey, model)
                .then(result => sendResponse({ result }))
                .catch(err => {
                    console.error('[BG] GLM_EXPLAIN_WORD error:', err.message);
                    sendResponse({ error: err.message });
                });
        }).catch(err => {
            sendResponse({ error: 'Failed to read settings: ' + err.message });
        });
        return true;
    }

    // read-frog Free AI 字典查词
    if (message.type === 'AI_DICT_LOOKUP') {
        const { word, lang, prototype, context, targetLanguage } = message;
        console.log('[BG] AI_DICT_LOOKUP:', word, lang, 'typeof streamDictLookup:', typeof streamDictLookup);
        if (typeof streamDictLookup !== 'function') {
            console.error('[BG] streamDictLookup is not a function!');
            sendResponse({ error: 'streamDictLookup not loaded', errorType: 'service_unavailable' });
            return true;
        }
        streamDictLookup({ word, lang, prototype, context, targetLanguage })
            .then(result => {
                console.log('[BG] AI_DICT_LOOKUP result:', JSON.stringify(result).slice(0, 200));
                sendResponse(result);
            })
            .catch(err => {
                console.error('[BG] AI_DICT_LOOKUP error:', err.message, err.stack);
                sendResponse({ error: err.message, errorType: 'network' });
            });
        return true;
    }

    // 第三方 AI API 字典查词
    if (message.type === 'THIRD_PARTY_DICT_LOOKUP') {
        const { word, lang, prototype, context } = message;
        console.log('[BG] THIRD_PARTY_DICT_LOOKUP:', word, lang);
        chrome.storage.local.get('lrc_dict_ai_config').then(result => {
            const cfg = result?.lrc_dict_ai_config || {};
            let endpoint = cfg.endpoint || '';
            let apiKey = cfg.apiKey || '';
            let model = cfg.model || '';
            if (cfg.preset === 'glm') {
                endpoint = PRESET_GLM.endpoint;
                model = PRESET_GLM.model;
                if (!apiKey) {
                    chrome.storage.local.get('lrc_translation_settings').then(transResult => {
                        apiKey = transResult?.lrc_translation_settings?.glmApiKey || '';
                        doLookup();
                    });
                    return;
                }
            }
            doLookup();
            function doLookup() {
                callThirdPartyDictAPI({ word, lang, prototype, context }, { endpoint, apiKey, model })
                    .then(result => sendResponse(result))
                    .catch(err => sendResponse({ error: err.message, errorType: 'network' }));
            }
        }).catch(err => sendResponse({ error: err.message, errorType: 'network' }));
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

    // ============================================================
    // Bilibili API 代理（service worker 不受 CORS 限制）
    // 当 content.js 未加载或 MAIN world fetch 因 CORS 失败时使用
    // ============================================================
    if (message.type === 'BILIBILI_FETCH') {
        const { url, credentials } = message;
        console.log('[BG] BILIBILI_FETCH:', url.slice(0, 100));
        const fetchOptions = {};
        if (credentials === 'include') {
            fetchOptions.credentials = 'include';
        }
        fetch(url, fetchOptions)
            .then(async resp => {
                const text = await resp.text();
                sendResponse({ ok: resp.ok, status: resp.status, text });
            })
            .catch(err => {
                console.error('[BG] BILIBILI_FETCH error:', err.message);
                sendResponse({ ok: false, error: err.message });
            });
        return true;
    }

    return false;
});
