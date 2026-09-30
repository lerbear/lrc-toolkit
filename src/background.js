import * as LearningDB from './modules/learning-db.js';
import { synthesizeEdgeTTS, getVoiceForLang, EdgeTTSError } from './modules/edge-tts.js';
import { translateWithGLM, explainWordWithGLM } from './modules/glm-translate.js';
import { streamDictLookup } from './modules/readfrog-ai-client.js';
import { callThirdPartyDictAPI, PRESET_GLM } from './modules/third-party-ai-client.js';
import { _isAllowedBilibiliDomain } from './modules/bilibili-domain-allowlist.js';
import { classifyAbortReason, logTranslateAbort } from './modules/translate-abort-utils.js';

console.log('[BG] streamDictLookup loaded:', typeof streamDictLookup);

console.log('[BG] background.js loaded, message handlers registered');

// ============================================================
// Remote Source Bridge - 哔哩哔哩字幕 webRequest 监听
// ============================================================
const biliSubtitleUrls = new Map();


if (chrome.webRequest) {
  chrome.webRequest.onBeforeRequest.addListener(
    (details) => {
      if (details.url && details.url.includes('aisubtitle.hdslb.com')) {
        biliSubtitleUrls.set(details.tabId, { subtitleUrl: details.url, ts: Date.now() });
      }
    },
    { urls: ['https://*.hdslb.com/*'] }
  );
}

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
    refreshUARulesFromStorage();
    setupLearningTTL();
    probeGoogleEndpoint().then(reachable => {
        endpointReachable = reachable;
        defaultProvider = reachable ? 'google' : 'microsoft';
        console.log('[LRC Toolkit] Endpoint probe (onInstalled)', { reachable, defaultProvider });
    });
});

chrome.runtime.onStartup.addListener(() => {
    setupLearningTTL();
    probeGoogleEndpoint().then(reachable => {
        endpointReachable = reachable;
        defaultProvider = reachable ? 'google' : 'microsoft';
        console.log('[LRC Toolkit] Endpoint probe (onStartup)', { reachable, defaultProvider });
    });
});

// Service worker 每次加载时设置 QQ 音乐 Referer 规则
// (MV3 SW 可能被回收重启，模块级代码每次加载都会执行)
// 注意: onStartup 也会触发 SW 加载，所以不需要在 onStartup 中重复调用
setupQQMusicRefererRules();

// ============================================================
// 哔哩哔哩 Embed Player Referer DNR 规则
// player.bilibili.com/player.html 检测 Referer，非 bilibili.com 来源时
// 显示"回到bilibili更高清"而非正常播放。用 DNR 伪造 Referer。
// ============================================================
const BILI_REFERER_RULE_ID = 9401;

async function setupBilibiliRefererRules() {
    const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existingRules.filter(r => r.id === BILI_REFERER_RULE_ID).map(r => r.id);
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds });

    const biliRule = {
        id: BILI_REFERER_RULE_ID,
        priority: 1,
        action: {
            type: 'modifyHeaders',
            requestHeaders: [
                { header: 'Referer', operation: 'set', value: 'https://www.bilibili.com/' }
            ]
        },
        condition: {
            urlFilter: '||player.bilibili.com',
            resourceTypes: ['sub_frame']
        }
    };

    await chrome.declarativeNetRequest.updateDynamicRules({ addRules: [biliRule] });
    console.log('[BG] Bilibili Embed Player Referer DNR rule installed');
}

setupBilibiliRefererRules();

// ============================================================
// YouTube Embed Player Referer DNR 规则
// chrome-extension:// 页面加载 YouTube embed iframe 时不发送 Referer，
// YouTube 判定调用凭证非法抛 error 153。用 DNR 伪造 Referer。
// ============================================================
const YT_REFERER_RULE_ID = 9410;

async function setupYouTubeRefererRules() {
    const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existingRules.filter(r => r.id === YT_REFERER_RULE_ID).map(r => r.id);
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds });

    const ytRule = {
        id: YT_REFERER_RULE_ID,
        priority: 1,
        action: {
            type: 'modifyHeaders',
            requestHeaders: [
                { header: 'Referer', operation: 'set', value: 'https://www.youtube.com/' },
                { header: 'Origin', operation: 'set', value: 'https://www.youtube.com' }
            ]
        },
        condition: {
            urlFilter: '||youtube.com/',
            resourceTypes: ['sub_frame', 'xmlhttprequest']
        }
    };

    await chrome.declarativeNetRequest.updateDynamicRules({ addRules: [ytRule] });
    console.log('[BG] YouTube Embed Player Referer DNR rule installed');
}

setupYouTubeRefererRules().catch(e => console.warn('[BG] YouTube referer rules failed:', e.message));

// ============================================================

// 哔哩哔哩视频流防盗链 DNR 规则（session rules + tabIds）
// 只对 player.html 标签页的请求生效，不影响 bilibili 页面原生播放器。
// ============================================================
const BILI_STREAM_RULE_RANGE_START = 9402;
const BILI_STREAM_BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const BILI_STREAM_DOMAINS = [
    'hdslb.com',
    'bilivideo.com',
    'bilivideo.cn',
];

// 清理旧的 dynamic rules（从之前 excludedInitiatorDomains 方案遗留）
async function cleanupOldBiliDynamicRules() {
    const MAX_RETRIES = 3;
    const RETRY_DELAY_MS = 100;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
            const existing = await chrome.declarativeNetRequest.getDynamicRules();
            const removeIds = existing
                .filter(r => r.id >= 9402 && r.id < 9500)
                .map(r => r.id);
            if (removeIds.length > 0) {
                await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: removeIds });
                console.log(`[BG] Cleaned up ${removeIds.length} old bili dynamic rules (attempt ${attempt})`);
            }
            const remaining = await chrome.declarativeNetRequest.getDynamicRules();
            const residue = remaining.filter(r => r.id >= 9402 && r.id < 9500);
            if (residue.length === 0) return;
            if (attempt < MAX_RETRIES) {
                await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));
            }
        } catch (e) {
            console.error(`[BG] Failed to cleanup old bili dynamic rules (attempt ${attempt}):`, e);
            if (attempt < MAX_RETRIES) {
                await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));
            }
        }
    }
    console.error('[BG] Old bili dynamic rules still present after max retries');
}
cleanupOldBiliDynamicRules();

async function installBiliStreamRulesForTab(tabId) {
    try {
        const existing = await chrome.declarativeNetRequest.getSessionRules();
        const removeIds = existing
            .filter(r => r.id >= BILI_STREAM_RULE_RANGE_START && r.id < BILI_STREAM_RULE_RANGE_START + BILI_STREAM_DOMAINS.length)
            .map(r => r.id);
        await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: removeIds });

        const rules = BILI_STREAM_DOMAINS.map((domain, index) => ({
            id: BILI_STREAM_RULE_RANGE_START + index,
            priority: 1,
            action: {
                type: 'modifyHeaders',
                requestHeaders: [
                    { header: 'Referer', operation: 'set', value: 'https://www.bilibili.com/' },
                    { header: 'Origin', operation: 'set', value: 'https://www.bilibili.com' },
                    { header: 'User-Agent', operation: 'set', value: BILI_STREAM_BROWSER_UA }
                ]
            },
            condition: {
                requestDomains: [domain],
                resourceTypes: ['xmlhttprequest'],
                tabIds: [tabId]
            }
        }));

        await chrome.declarativeNetRequest.updateSessionRules({ addRules: rules });
        console.log(`[BG] Bili stream session rules installed for tab ${tabId}`);
    } catch (err) {
        console.error('[BG] Failed to install bili stream session rules:', err);
    }
}

async function removeBiliStreamRules() {
    try {
        const existing = await chrome.declarativeNetRequest.getSessionRules();
        const removeIds = existing
            .filter(r => r.id >= BILI_STREAM_RULE_RANGE_START && r.id < BILI_STREAM_RULE_RANGE_START + BILI_STREAM_DOMAINS.length)
            .map(r => r.id);
        if (removeIds.length > 0) {
            await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: removeIds });
            console.log(`[BG] Bili stream session rules removed (${removeIds.length})`);
        }
    } catch (err) {
        console.error('[BG] Failed to remove bili stream session rules:', err);
    }
}

// 清理孤儿 session rules（对应已关闭 tab 的规则）
async function cleanupOrphanSessionRules() {
    try {
        const sessionRules = await chrome.declarativeNetRequest.getSessionRules();
        const biliRules = sessionRules.filter(r => r.id >= BILI_STREAM_RULE_RANGE_START && r.id < BILI_STREAM_RULE_RANGE_START + BILI_STREAM_DOMAINS.length);
        if (biliRules.length === 0) return;
        const tabIds = [...new Set(biliRules.flatMap(r => r.condition?.tabIds || []))];
        const checks = await Promise.allSettled(
            tabIds.map(id => chrome.tabs.get(id).then(() => ({ id, alive: true })).catch(() => ({ id, alive: false })))
        );
        const orphanTabIds = checks.filter(r => r.status === 'fulfilled' && !r.value.alive).map(r => r.value.id);
        if (orphanTabIds.length > 0) {
            await removeBiliStreamRules();
            console.log(`[BG] Cleaned up orphan bili session rules for tabs: ${orphanTabIds}`);
        }
    } catch (e) {
        console.error('[BG] Failed to cleanup orphan session rules:', e);
    }
}
cleanupOrphanSessionRules();

// 监听标签页：player.html 加载完成时安装规则，关闭时移除
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.url && tab.url.includes('player.html')) {
        await installBiliStreamRulesForTab(tabId);
    }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
    const existing = await chrome.declarativeNetRequest.getSessionRules();
    const hasBiliRules = existing.some(r => r.id >= BILI_STREAM_RULE_RANGE_START && r.id < BILI_STREAM_RULE_RANGE_START + BILI_STREAM_DOMAINS.length);
    if (hasBiliRules) {
        await removeBiliStreamRules();
    }
});

// ============================================================
// sidepanel seek 回归根因诊断（仅调试模式使用）
// ============================================================
const DEBUG_SEEK_DIAGNOSE = false;

async function diagnoseSeekRegression(tabId) {
    const report = { tabId, timestamp: new Date().toISOString() };

    // 1. DNR dynamic rules（9402-9499 分段）
    try {
        const dynamicRules = await chrome.declarativeNetRequest.getDynamicRules();
        report.dnrDynamicRules = dynamicRules.filter(r => r.id >= 9402 && r.id < 9500);
        report.dnrDynamicResidue = report.dnrDynamicRules.length > 0;
    } catch (e) {
        report.dnrError = `dynamic: ${e.message}`;
    }

    // 2. DNR session rules（9402-9499 分段）
    try {
        const sessionRules = await chrome.declarativeNetRequest.getSessionRules();
        report.dnrSessionRules = sessionRules.filter(r => r.id >= 9402 && r.id < 9500);
        // 检查 tabIds 是否含非 player.html tab（session-misinclude）
        report.sessionTabIdsMisinclude = report.dnrSessionRules.some(r =>
            r.condition?.tabIds?.some(id => id !== tabId)
        );
        // 检查孤儿规则（对应已关闭 tab）
        const orphanChecks = await Promise.allSettled(
            [...new Set(report.dnrSessionRules.flatMap(r => r.condition?.tabIds || []))]
                .map(id => chrome.tabs.get(id).then(() => ({ id, alive: true })).catch(() => ({ id, alive: false })))
        );
        report.orphanRules = orphanChecks.filter(r => r.status === 'fulfilled' && !r.value.alive).map(r => r.value.id);
    } catch (e) {
        report.dnrError = (report.dnrError || '') + ` session: ${e.message}`;
    }

    // 3. tab 信息
    try {
        const tab = await chrome.tabs.get(tabId);
        report.tabUrl = tab.url;
    } catch (e) {
        report.tabError = e.message;
    }

    // 4. bilibili <video> seekable 范围
    try {
        const results = await chrome.scripting.executeScript({
            target: { tabId },
            world: 'MAIN',
            func: () => {
                const video = document.querySelector('video');
                if (!video) return { videoFound: false };
                return {
                    videoFound: true,
                    videoDuration: video.duration,
                    videoCurrentTime: video.currentTime,
                    seekable: video.seekable.length > 0
                        ? { start: video.seekable.start(0), end: video.seekable.end(0), length: video.seekable.length }
                        : { length: 0 },
                };
            },
        });
        const diag = results?.[0]?.result;
        if (diag) Object.assign(report, diag);
    } catch (e) {
        report.injectError = e.message;
    }

    // 5. 综合判定 rootCauseHint
    if (report.dnrDynamicResidue) {
        report.rootCauseHint = 'dynamic-residue';
    } else if (report.sessionTabIdsMisinclude) {
        report.rootCauseHint = 'session-misinclude';
    } else if (report.orphanRules?.length > 0) {
        report.rootCauseHint = 'orphan-rule';
    } else if (report.seekable && report.videoDuration &&
               report.seekable.end < report.videoDuration * 0.9) {
        report.rootCauseHint = 'non-dnr';
    } else {
        report.rootCauseHint = 'clean';
    }

    return report;
}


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

const GOOGLE_RETRY_INIT_DELAY_MS = 500;
const GOOGLE_RETRY_MAX_TIMES = 3;
const GOOGLE_RETRY_TOTAL_TIMEOUT_MS = 30000;
const GOOGLE_PARALLEL_CONCURRENCY = 5;
const GOOGLE_BATCH_TEXT_LIMIT = 50;
const GOOGLE_BATCH_CHAR_LIMIT = 5000;
const TRANSLATE_FETCH_TIMEOUT_MS = 10000;

const GOOGLE_TRANSLATE_HTML_ENDPOINT = 'https://translate-pa.googleapis.com/v1/translateHtml';
const GOOGLE_TRANSLATE_HTML_API_KEY = 'AIzaSyATBXajvzQLTDHEQbcpq0Ihe0vWDHmO520';
const GOOGLE_TRANSLATE_HTML_CLIENT = 'wt_lib';
const GOOGLE_TRANSLATE_HTML_CONTENT_TYPE = 'application/json+protobuf';
const ENDPOINT_PROBE_TIMEOUT_MS = 3000;

const MICROSOFT_TRANSLATE_TEXT_ENDPOINT = 'https://edge.microsoft.com/translate/translatetext';

const RATE_LIMIT_BASE_PAUSE_MS = 5000;

function escapeTextForTranslate(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const HTML_NAMED_ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0',
    copy: '\u00A9', reg: '\u00AE', trade: '\u2122', hellip: '\u2026',
    mdash: '\u2014', ndash: '\u2013', lsquo: '\u2018', rsquo: '\u2019',
    ldquo: '\u201C', rdquo: '\u201D', deg: '\u00B0', para: '\u00B6',
    middot: '\u00B7', laquo: '\u00AB', raquo: '\u00BB', times: '\u00D7',
    divide: '\u00F7', plusmn: '\u00B1', micro: '\u00B5', sup2: '\u00B2',
    sup3: '\u00B3', frac12: '\u00BD', frac14: '\u00BC', frac34: '\u00BE',
    aacute: '\u00E1', eacute: '\u00E9', iacute: '\u00ED', oacute: '\u00F3',
    uacute: '\u00FA', agrave: '\u00E0', egrave: '\u00E8', igrave: '\u00EC',
    ograve: '\u00F2', ugrave: '\u00F9', acirc: '\u00E2', ecirc: '\u00EA',
    icirc: '\u00EE', ocirc: '\u00F4', ucirc: '\u00FB', atilde: '\u00E3',
    ntilde: '\u00F1', ccedil: '\u00E7', auml: '\u00E4', euml: '\u00EB',
    iuml: '\u00EF', ouml: '\u00F6', uuml: '\u00FC', szlig: '\u00DF',
    aring: '\u00E5', elig: '\u00E6', oslash: '\u00F8',
};

function decodeHTMLStrictFromTranslate(text) {
    return text.replace(
        /&(?:([a-zA-Z]+)|#(\d+)|#x([0-9a-fA-F]+));/g,
        (match, named, dec, hex) => {
            if (named) return HTML_NAMED_ENTITIES[named] ?? match;
            if (dec) return String.fromCodePoint(parseInt(dec, 10));
            if (hex) return String.fromCodePoint(parseInt(hex, 16));
            return match;
        }
    );
}
const MAX_CONSECUTIVE_RATE_LIMIT_PAUSES = 5;

let endpointReachable = null;
let defaultProvider = 'google';

const translationQueue = {
    paused: false,
    resumeAt: 0,
    pendingResolvers: [],
    consecutiveRateLimits: 0,
};

function pauseQueue(pauseMs) {
    translationQueue.paused = true;
    translationQueue.resumeAt = Date.now() + pauseMs;
    translationQueue.consecutiveRateLimits++;
    console.warn('[LRC Toolkit] Translation queue paused', {
        pauseMs,
        consecutive: translationQueue.consecutiveRateLimits,
        pending: translationQueue.pendingResolvers.length,
    });
    setTimeout(() => {
        translationQueue.paused = false;
        const resolvers = translationQueue.pendingResolvers.splice(0);
        console.log('[LRC Toolkit] Translation queue resumed', { resolved: resolvers.length });
        resolvers.forEach(fn => fn());
    }, pauseMs);
}

function waitForQueueResume() {
    if (!translationQueue.paused) return Promise.resolve();
    return new Promise(resolve => {
        translationQueue.pendingResolvers.push(resolve);
    });
}

async function probeGoogleEndpoint(options) {
    const timeoutMs = options?.timeoutMs ?? ENDPOINT_PROBE_TIMEOUT_MS;
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        const resp = await fetch(GOOGLE_TRANSLATE_HTML_ENDPOINT, {
            method: 'POST',
            headers: {
                'Content-Type': GOOGLE_TRANSLATE_HTML_CONTENT_TYPE,
                'X-Goog-API-Key': GOOGLE_TRANSLATE_HTML_API_KEY,
            },
            body: JSON.stringify([[['hello'], 'en', 'zh-CN'], GOOGLE_TRANSLATE_HTML_CLIENT]),
            signal: controller.signal,
        });
        clearTimeout(timeout);
        if (!resp.ok) return false;
        const result = await resp.json();
        return Array.isArray(result) && Array.isArray(result[0]) && typeof result[0][0] === 'string' && result[0][0].trim().length > 0;
    } catch {
        return false;
    }
}

function resolveEffectiveProvider(provider) {
    return provider;
}

async function translateWithGoogleRetry(text, sl, tl, signal) {
    while (true) {
        if (signal?.aborted) {
            return { translation: '', errorType: 'aborted' };
        }

        await waitForQueueResume();

        if (signal?.aborted) {
            return { translation: '', errorType: 'aborted' };
        }

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), TRANSLATE_FETCH_TIMEOUT_MS);
        const onExternalAbort = () => controller.abort();
        if (signal) signal.addEventListener('abort', onExternalAbort, { once: true });

        try {
            const escapedText = escapeTextForTranslate(text);
            const resp = await fetch(GOOGLE_TRANSLATE_HTML_ENDPOINT, {
                method: 'POST',
                headers: {
                    'Content-Type': GOOGLE_TRANSLATE_HTML_CONTENT_TYPE,
                    'X-Goog-API-Key': GOOGLE_TRANSLATE_HTML_API_KEY,
                },
                body: JSON.stringify([[[escapedText], sl, tl], GOOGLE_TRANSLATE_HTML_CLIENT]),
                signal: controller.signal,
            });
            clearTimeout(timeout);
            if (signal) signal.removeEventListener('abort', onExternalAbort);

            if (resp.ok) {
                const result = await resp.json();
                if (Array.isArray(result) && Array.isArray(result[0]) && typeof result[0][0] === 'string') {
                    const translated = decodeHTMLStrictFromTranslate(result[0][0]);
                    return { translation: translated || '', errorType: translated ? undefined : 'empty' };
                }
                return { translation: '', errorType: 'empty' };
            }

            if (resp.status === 401 || resp.status === 403 || resp.status === 404) {
                console.warn(`[LRC Toolkit] Google Translate ${resp.status}, no retry (endpoint_auth)`);
                endpointReachable = false;
                return { translation: '', errorType: 'endpoint_auth', statusCode: resp.status };
            }

            if (resp.status === 429 || resp.status === 503) {
                if (translationQueue.consecutiveRateLimits >= MAX_CONSECUTIVE_RATE_LIMIT_PAUSES) {
                    return { translation: '', errorType: 'rate_limit' };
                }
                const pauseMs = RATE_LIMIT_BASE_PAUSE_MS * 2 ** translationQueue.consecutiveRateLimits;
                pauseQueue(pauseMs);
                continue;
            }

            console.error(`[LRC Toolkit] Google Translate HTTP ${resp.status}, no retry`);
            return { translation: '', errorType: 'unknown' };
        } catch (e) {
            clearTimeout(timeout);
            if (signal) signal.removeEventListener('abort', onExternalAbort);

            if (signal?.aborted) {
                return { translation: '', errorType: 'aborted' };
            }
            console.error('[LRC Toolkit] Google Translate error:', e.message);
            endpointReachable = false;
            return { translation: '', errorType: 'network' };
        }
    }
}

async function runParallelBatches(tasks, concurrency, worker, signal) {
    const results = new Array(tasks.length);
    let cursor = 0;

    async function runNext() {
        while (cursor < tasks.length) {
            if (signal?.aborted) return;
            const idx = cursor++;
            results[idx] = await worker(tasks[idx], idx);
        }
    }

    const workerCount = Math.min(concurrency, tasks.length);
    await Promise.all(Array.from({ length: workerCount }, () => runNext()));
    return results;
}

async function translateWithGoogle(texts, sourceLang, targetLang, signal) {
    const sl = sourceLang === 'auto' ? 'auto' : sourceLang;
    const tl = targetLang;
    const results = new Array(texts.length).fill('');

    const nonEmptyTasks = [];
    for (let i = 0; i < texts.length; i++) {
        if (texts[i] && texts[i].trim()) {
            nonEmptyTasks.push({ text: texts[i], idx: i });
        }
    }

    if (nonEmptyTasks.length === 0) return results;

    const subBatches = [];
    let currentBatch = [];
    let currentChars = 0;

    for (const task of nonEmptyTasks) {
        const textLen = task.text.length;
        if (currentBatch.length >= GOOGLE_BATCH_TEXT_LIMIT || currentChars + textLen > GOOGLE_BATCH_CHAR_LIMIT) {
            if (currentBatch.length > 0) subBatches.push(currentBatch);
            currentBatch = [];
            currentChars = 0;
        }
        currentBatch.push(task);
        currentChars += textLen;
    }
    if (currentBatch.length > 0) subBatches.push(currentBatch);

    console.log(`[LRC Toolkit] Google batch: ${nonEmptyTasks.length} texts → ${subBatches.length} requests`);

    await runParallelBatches(
        subBatches,
        GOOGLE_PARALLEL_CONCURRENCY,
        async (batch) => {
            const batchTexts = batch.map(t => t.text);
            const batchResults = await translateWithGoogleBatch(batchTexts, sl, tl, signal);
            for (let j = 0; j < batch.length; j++) {
                results[batch[j].idx] = batchResults[j];
            }
        },
        signal
    );

    return results;
}

async function translateWithGoogleBatch(texts, sl, tl, signal) {
    const empty = () => new Array(texts.length).fill('');

    while (true) {
        if (signal?.aborted) return empty();
        await waitForQueueResume();
        if (signal?.aborted) return empty();

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), TRANSLATE_FETCH_TIMEOUT_MS);
        const onExternalAbort = () => controller.abort();
        if (signal) signal.addEventListener('abort', onExternalAbort, { once: true });

        try {
            const escapedTexts = texts.map(t => escapeTextForTranslate(t));
            const resp = await fetch(GOOGLE_TRANSLATE_HTML_ENDPOINT, {
                method: 'POST',
                headers: {
                    'Content-Type': GOOGLE_TRANSLATE_HTML_CONTENT_TYPE,
                    'X-Goog-API-Key': GOOGLE_TRANSLATE_HTML_API_KEY,
                },
                body: JSON.stringify([[escapedTexts, sl, tl], GOOGLE_TRANSLATE_HTML_CLIENT]),
                signal: controller.signal,
            });
            clearTimeout(timeout);
            if (signal) signal.removeEventListener('abort', onExternalAbort);

            if (resp.ok) {
                const result = await resp.json();
                if (Array.isArray(result) && Array.isArray(result[0]) && result[0].length === texts.length) {
                    return result[0].map(t => typeof t === 'string' ? decodeHTMLStrictFromTranslate(t) : '');
                }
                if (Array.isArray(result) && Array.isArray(result[0])) {
                    return result[0].map(t => typeof t === 'string' ? decodeHTMLStrictFromTranslate(t) : '');
                }
                console.warn('[LRC Toolkit] Google batch: unexpected response format');
                return empty();
            }

            if (resp.status === 401 || resp.status === 403 || resp.status === 404) {
                console.warn(`[LRC Toolkit] Google batch ${resp.status} (endpoint_auth)`);
                endpointReachable = false;
                return empty();
            }

            if (resp.status === 429 || resp.status === 503) {
                if (translationQueue.consecutiveRateLimits >= MAX_CONSECUTIVE_RATE_LIMIT_PAUSES) {
                    return empty();
                }
                const pauseMs = RATE_LIMIT_BASE_PAUSE_MS * 2 ** translationQueue.consecutiveRateLimits;
                pauseQueue(pauseMs);
                continue;
            }

            console.error(`[LRC Toolkit] Google batch HTTP ${resp.status}`);
            return empty();
        } catch (e) {
            clearTimeout(timeout);
            if (signal) signal.removeEventListener('abort', onExternalAbort);
            const reason = classifyAbortReason(signal, controller);
            if (reason !== null) {
                logTranslateAbort(reason, texts.length, reason !== 'external-abort' ? TRANSLATE_FETCH_TIMEOUT_MS : undefined);
                return empty();
            }
            console.error('[LRC Toolkit] Google batch error:', e.message);
            endpointReachable = false;
            return empty();
        }
    }
}

async function translateWithMicrosoft(texts, sourceLang, targetLang, signal) {
    const results = new Array(texts.length).fill('');
    const nonEmptyTasks = [];
    for (let i = 0; i < texts.length; i++) {
        if (texts[i] && texts[i].trim()) {
            nonEmptyTasks.push({ text: texts[i], idx: i });
        }
    }
    if (nonEmptyTasks.length === 0) return results;

    const effectiveFromLang = sourceLang === 'auto' ? '' : sourceLang;
    const escapedTexts = nonEmptyTasks.map(t => escapeTextForTranslate(t.text));

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TRANSLATE_FETCH_TIMEOUT_MS);
    const onExternalAbort = () => controller.abort();
    if (signal) signal.addEventListener('abort', onExternalAbort, { once: true });

    try {
        const resp = await fetch(
            `${MICROSOFT_TRANSLATE_TEXT_ENDPOINT}?from=${encodeURIComponent(effectiveFromLang)}&to=${encodeURIComponent(targetLang)}&isEnterpriseClient=false`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(escapedTexts),
                signal: controller.signal,
            }
        );
        clearTimeout(timeout);
        if (signal) signal.removeEventListener('abort', onExternalAbort);

        if (!resp.ok) throw new Error(`Microsoft Translate HTTP ${resp.status}`);
        const data = await resp.json();

        if (!Array.isArray(data) || data.length !== nonEmptyTasks.length) {
            throw new Error(`Microsoft Translate response mismatch: expected ${nonEmptyTasks.length}, got ${Array.isArray(data) ? data.length : 'non-array'}`);
        }

        for (let j = 0; j < nonEmptyTasks.length; j++) {
            const item = data[j];
            const raw = item?.translations?.[0]?.text;
            if (typeof raw === 'string') {
                results[nonEmptyTasks[j].idx] = decodeHTMLStrictFromTranslate(raw);
            }
        }
    } catch (e) {
        clearTimeout(timeout);
        if (signal) signal.removeEventListener('abort', onExternalAbort);
        if (signal?.aborted) return results;
        console.error('[LRC Toolkit] Microsoft Translate error:', e.message);
    }
    return results;
}

async function translateTexts(texts, sourceLang, targetLang, provider, abortId, signal) {
    // 检查缓存
    const cacheKey = (text, prov) => `${prov}:${sourceLang}:${targetLang}:${text}`;
    const cached = [];
    const toTranslate = [];
    const toTranslateIndices = [];

    for (let i = 0; i < texts.length; i++) {
        const key = cacheKey(texts[i], provider);
        const hit = translationCache.get(key);
        if (typeof hit === 'string' && hit.length > 0) {
            cached[i] = hit;
        } else {
            cached[i] = null;
            toTranslate.push(texts[i]);
            toTranslateIndices.push(i);
        }
    }

    if (toTranslate.length > 0) {
        const effectiveProvider = resolveEffectiveProvider(provider);
        if (effectiveProvider !== provider) {
            console.warn('[LRC Toolkit] Provider fallback', { original: provider, effective: effectiveProvider, abortId });
        }

        let translated;
        if (effectiveProvider === 'microsoft') {
            translated = await translateWithMicrosoft(toTranslate, sourceLang, targetLang, signal);
        } else if (effectiveProvider === 'glm') {
            const settings = await chrome.storage.local.get('lrc_translation_settings');
            const apiKey = settings?.lrc_translation_settings?.glmApiKey;
            const model = settings?.lrc_translation_settings?.glmModel || 'glm-4-flash';
            if (!apiKey) {
                throw new Error('未配置 GLM API Key，请在选项页设置');
            }
            translated = await translateWithGLM(toTranslate, sourceLang, targetLang, apiKey, model, signal);
        } else {
            translated = await translateWithGoogle(toTranslate, sourceLang, targetLang, signal);
        }


        for (let j = 0; j < toTranslate.length; j++) {
            const idx = toTranslateIndices[j];
            cached[idx] = translated[j];
            const value = translated[j];
            if (typeof value === 'string' && value.length > 0) {
                const key = cacheKey(toTranslate[j], provider);
                translationCache.set(key, value);
            }
        }
    }

    return cached;
}

// ============================================================
// 消息路由
// ============================================================
const abortControllerMap = new Map();

chrome.tabs.onRemoved.addListener((tabId) => {
    const prefix = `${tabId}:`;
    for (const [key, controller] of abortControllerMap) {
        if (key.startsWith(prefix)) {
            controller.abort();
            abortControllerMap.delete(key);
            console.debug('[LRC Toolkit] Tab closed, aborted translate', { tabId, abortId: key });
        }
    }
});

function classifyTranslateError(err) {
    const msg = err?.message || String(err || '');
    if (/429|503|限流|rate.?limit/i.test(msg)) return 'rate_limit';
    if (/401|403|404|endpoint.?auth|不可达|unreachable/i.test(msg)) return 'endpoint_auth';
    if (/API Key|未配置|no.?api.?key/i.test(msg)) return 'no_api_key';
    if (/网络|network|fetch|abort/i.test(msg)) return 'network';
    return 'unknown';
}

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

    if (message.type === 'OPEN_REMOTE_VIDEO') {
        chrome.tabs.create({ url: message.url });
        sendResponse({ success: true });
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

    // sidepanel seek 根因诊断（仅调试模式）
    if (message.type === 'SEEK_DIAGNOSE' && DEBUG_SEEK_DIAGNOSE) {
        diagnoseSeekRegression(message.tabId).then(report => {
            console.warn('[SeekDiagnose]', report);
            sendResponse({ report });
        }).catch(e => {
            console.warn('[SeekDiagnose] error:', e.message);
            sendResponse({ error: e.message });
        });
        return true;
    }

    // 翻译取消
    if (message.type === 'TRANSLATE_ABORT') {
        const { abortId } = message;
        const controller = abortControllerMap.get(abortId);
        if (controller) {
            controller.abort();
            abortControllerMap.delete(abortId);
            console.debug('[LRC Toolkit BG] TRANSLATE_ABORT: aborted', abortId);
        } else {
            console.warn('[LRC Toolkit BG] TRANSLATE_ABORT: abortId not found', abortId);
        }
        sendResponse();
        return false;
    }

    // 翻译消息
    if (message.type === 'TRANSLATE') {
        const { texts, sourceLang, targetLang, provider, abortId } = message;
        console.log('[LRC Toolkit BG] TRANSLATE request:', { textCount: texts?.length, sourceLang, targetLang, provider, abortId });

        let bgSignal = undefined;
        if (abortId) {
            const bgController = new AbortController();
            abortControllerMap.set(abortId, bgController);
            bgSignal = bgController.signal;
        }

        translateTexts(texts || [], sourceLang || 'auto', targetLang || 'zh-CN', provider || 'google', abortId, bgSignal)
            .then(results => {
                console.log('[LRC Toolkit BG] TRANSLATE result:', results.length, 'translations, first:', results[0]);
                sendResponse({ translations: results });
            })
            .catch(err => {
                console.error('[LRC Toolkit BG] TRANSLATE error:', err);
                const errorType = classifyTranslateError(err);
                sendResponse({ error: { type: errorType, message: err.message }, translations: (texts || []).map(() => '') });
            })
            .finally(() => {
                if (abortId) abortControllerMap.delete(abortId);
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
        if (!_isAllowedBilibiliDomain(url)) {
            console.warn('[BG] BILIBILI_FETCH rejected — domain not allowed:', url);
            sendResponse({ ok: false, error: 'DOMAIN_NOT_ALLOWED' });
            return true;
        }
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

    // ============================================================
    // Remote Source Bridge - 哔哩哔哩字幕 URL 查询
    // ============================================================
    if (message.type === 'GET_BILI_SUBTITLE_URL') {
        const entry = biliSubtitleUrls.get(message.tabId);
        sendResponse(entry || { subtitleUrl: null });
        return false;
    }

    return false;
});

const captionTracksCache = new Map();
function _putCaptionTracksCache(videoId, tracks) {
    const now = Date.now();
    for (const [key, val] of captionTracksCache) {
        if (val.ts < now - 300000) captionTracksCache.delete(key);
    }
    if (captionTracksCache.size >= 10) {
        let oldestKey = null, oldestTs = Infinity;
        for (const [key, val] of captionTracksCache) {
            if (val.ts < oldestTs) { oldestTs = val.ts; oldestKey = key; }
        }
        if (oldestKey) captionTracksCache.delete(oldestKey);
    }
    captionTracksCache.set(videoId, { tracks, ts: now });
}
function _getCaptionTracksCache(videoId) {
    const entry = captionTracksCache.get(videoId);
    if (!entry) return undefined;
    if (entry.ts < Date.now() - 300000) { captionTracksCache.delete(videoId); return undefined; }
    return entry.tracks;
}

async function _waitForHiddenTabLoad(tabId) {
    return new Promise((resolve) => {
        let done = false;
        const listener = (tid, info) => {
            if (tid === tabId && info.status === 'complete' && !done) {
                done = true;
                chrome.tabs.onUpdated.removeListener(listener);
                resolve();
            }
        };
        chrome.tabs.onUpdated.addListener(listener);
        setTimeout(() => {
            if (!done) { done = true; chrome.tabs.onUpdated.removeListener(listener); resolve(); }
        }, 15000);
    });
}

async function listTracksHandler(msg, port) {
    try {
        const watchUrl = `https://www.youtube.com/watch?v=${msg.videoId}`;
        const tab = await chrome.tabs.create({ url: watchUrl, active: false });
        console.log('[BG] listTracks: Created hidden tab', tab.id, 'for', watchUrl);

        await _waitForHiddenTabLoad(tab.id);

        const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            world: 'MAIN',
            func: async (videoId) => {
                try {
                    let lrcToolkit = null;
                    for (let i = 0; i < 10; i++) {
                        lrcToolkit = window.__lrcToolkit;
                        if (lrcToolkit) break;
                        await new Promise(r => setTimeout(r, 500));
                    }
                    if (!lrcToolkit) return { error: '__lrcToolkit not available' };
                    if (typeof lrcToolkit.extractCaptionTracks !== 'function') return { error: 'extractCaptionTracks not available' };
                    return await lrcToolkit.extractCaptionTracks();
                } catch (e) { return { error: 'executeScript failed: ' + e.message }; }
            },
            args: [msg.videoId]
        });

        await chrome.tabs.remove(tab.id).catch(() => {});
        const result = results?.[0]?.result;
        console.log('[BG] listTracks result:', result?.error ? 'err=' + result.error : 'tracks=' + (result?.tracks?.length || 0), 'dbg:', JSON.stringify(result?.debugInfo || {}));

        if (!result || result.error || !result.tracks || result.tracks.length === 0) {
            port.postMessage({ error: result?.error || 'No caption tracks found', debugInfo: result?.debugInfo });
            return;
        }

        _putCaptionTracksCache(msg.videoId, result.tracks);
        const trackMetas = result.tracks.map((t, i) => ({
            languageCode: t.languageCode || '',
            kind: t.kind || '',
            name: (typeof t.name === 'string' ? t.name : (t.name?.simpleText || '')),
            origIndex: i
        }));
        port.postMessage({ ok: true, tracks: trackMetas, trackCount: trackMetas.length, debugInfo: result.debugInfo });
    } catch (e) {
        console.warn('[BG] listTracks error:', e.message);
        port.postMessage({ error: e.message });
    }
}

async function fetchTrackHandler(msg, port) {
    try {
        const cached = _getCaptionTracksCache(msg.videoId);
        if (!cached) { port.postMessage({ error: 'no cached tracks, listTracks required first' }); return; }
        if (msg.trackIndex < 0 || msg.trackIndex >= cached.length) { port.postMessage({ error: 'trackIndex out of range' }); return; }

        const trackObject = cached[msg.trackIndex];
        const watchUrl = `https://www.youtube.com/watch?v=${msg.videoId}`;
        const tab = await chrome.tabs.create({ url: watchUrl, active: false });
        console.log('[BG] fetchTrack: Created hidden tab', tab.id, 'for', watchUrl);

        await _waitForHiddenTabLoad(tab.id);

        const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            world: 'MAIN',
            func: async (videoId, trackObj) => {
                try {
                    const dbg = {};
                    let lrcToolkit = null, player = null;
                    for (let i = 0; i < 10; i++) {
                        lrcToolkit = window.__lrcToolkit;
                        player = document.getElementById('movie_player');
                        if (lrcToolkit && player) break;
                        await new Promise(r => setTimeout(r, 500));
                    }
                    dbg.playerFound = !!player;
                    dbg.lrcToolkitFound = !!lrcToolkit;
                    if (!lrcToolkit) return { error: '__lrcToolkit not available', dbg };
                    if (!player) return { error: 'movie_player not found', dbg };

                    try { player.loadModule('captions'); } catch (e) {}

                    let tracklist = [];
                    for (let i = 0; i < 30; i++) {
                        try { tracklist = player.getOption('captions', 'tracklist') || []; } catch (e) {}
                        if (tracklist.length) break;
                        await new Promise(r => setTimeout(r, 500));
                    }
                    dbg.tracklistLen = tracklist.length;

                    let matchedTrack = null;
                    if (tracklist.length) {
                        matchedTrack = tracklist.find(t => t.languageCode === trackObj.languageCode) || tracklist[0];
                    }
                    if (matchedTrack) {
                        try { player.setOption('captions', 'track', matchedTrack); } catch (e) { dbg.setOptionError = e.message; }
                    } else {
                        dbg.setOptionError = 'no tracklist to setOption';
                    }
                    try { player.playVideo(); } catch (e) {}

                    const capturedUrl = await lrcToolkit.waitForTimedtextUrl(videoId, 12000);
                    try { player.pauseVideo(); } catch (e) {}

                    dbg.capturedUrl = capturedUrl ? capturedUrl.substring(0, 100) : null;
                    if (!capturedUrl) return { error: 'waitForTimedtextUrl returned null', dbg };
                    dbg.hasPot = capturedUrl.includes('pot=');

                    const json3Url = capturedUrl.includes('fmt=')
                        ? capturedUrl.replace(/fmt=[^&]*/, 'fmt=json3')
                        : capturedUrl + (capturedUrl.includes('?') ? '&' : '?') + 'fmt=json3';

                    const resp = await fetch(json3Url, { credentials: 'include' });
                    const text = await resp.text();
                    if (!text || text.length < 10) return { error: `empty response (status ${resp.status})`, dbg, capturedUrl: capturedUrl.substring(0, 200) };

                    return { ok: true, text, status: resp.status, capturedUrl: capturedUrl.substring(0, 200), hasPot: capturedUrl.includes('pot='), dbg };
                } catch (e) { return { error: e.message }; }
            },
            args: [msg.videoId, trackObject]
        });

        await chrome.tabs.remove(tab.id).catch(() => {});
        const result = results?.[0]?.result;
        console.log('[BG] fetchTrack result:', result?.ok ? 'ok textLen=' + result.text?.length : 'err=' + result?.error, 'hasPot:', result?.hasPot, 'dbg:', JSON.stringify(result?.dbg || {}));

        if (!result || result.error || !result.ok) {
            port.postMessage({ error: result?.error || 'fetchTrack failed', debugInfo: result?.dbg });
            return;
        }

        let translationText = null;
        if (msg.translationTrackIndex !== undefined && msg.translationTrackIndex !== null) {
            const transTrack = cached[msg.translationTrackIndex];
            if (transTrack) {
                try {
                    const transLang = transTrack.languageCode;
                    let transUrl = result.capturedUrl;
                    if (transUrl.includes('lang=')) {
                        transUrl = transUrl.replace(/lang=[^&]*/, 'lang=' + transLang);
                    } else {
                        transUrl += '&lang=' + transLang;
                    }
                    if (!transUrl.includes('tlang=')) {
                        transUrl += '&tlang=' + transLang;
                    }
                    const transResp = await fetch(transUrl, { credentials: 'include' });
                    translationText = await transResp.text();
                    if (!translationText || translationText.length < 10) translationText = null;
                } catch (e) { console.warn('[BG] fetchTrack translation fetch failed:', e.message); }
            }
        }

        port.postMessage({
            ok: true,
            text: result.text,
            track: { languageCode: trackObject.languageCode || '', kind: trackObject.kind || '', name: (typeof trackObject.name === 'string' ? trackObject.name : (trackObject.name?.simpleText || '')) },
            trackCount: cached.length,
            hasPot: result.hasPot,
            capturedUrl: result.capturedUrl,
            translationText,
            translationTrack: msg.translationTrackIndex !== undefined ? { languageCode: cached[msg.translationTrackIndex]?.languageCode || '' } : null,
            useMachineTranslation: !!msg.useMachineTranslation
        });
    } catch (e) {
        console.warn('[BG] fetchTrack error:', e.message);
        port.postMessage({ error: e.message });
    }
}

chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== 'fetch-via-iframe') return;
    console.log('[BG] fetch-via-iframe port connected');
    port.onMessage.addListener(async (msg) => {
        const phase = msg.phase;
        if (phase === 'listTracks') {
            await listTracksHandler(msg, port);
        } else if (phase === 'fetchTrack') {
            await fetchTrackHandler(msg, port);
        } else {
            console.log('[BG] fetch-via-iframe received videoId:', msg.videoId);
            try {
            const watchUrl = `https://www.youtube.com/watch?v=${msg.videoId}`;
            const tab = await chrome.tabs.create({ url: watchUrl, active: false });
            console.log('[BG] Created hidden tab', tab.id, 'for', watchUrl);

            await new Promise((resolve) => {
                let done = false;
                const listener = (tabId, info) => {
                    if (tabId === tab.id && info.status === 'complete' && !done) {
                        done = true;
                        chrome.tabs.onUpdated.removeListener(listener);
                        resolve();
                    }
                };
                chrome.tabs.onUpdated.addListener(listener);
                setTimeout(() => {
                    if (!done) { done = true; chrome.tabs.onUpdated.removeListener(listener); resolve(); }
                }, 15000);
            });
            console.log('[BG] Hidden tab loaded');

            const results = await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                world: 'MAIN',
                func: async (videoId) => {
                    try {
                        const dbg = {};
                        let lrcToolkit = null, player = null;
                        for (let i = 0; i < 40; i++) {
                            lrcToolkit = window.__lrcToolkit;
                            player = document.getElementById('movie_player');
                            if (lrcToolkit && player) break;
                            await new Promise(r => setTimeout(r, 500));
                        }
                        dbg.playerFound = !!player;
                        dbg.lrcToolkitFound = !!lrcToolkit;
                        if (!lrcToolkit) return { error: '__lrcToolkit not available (content.js not injected?)', dbg };
                        if (!player) return { error: 'movie_player not found', dbg };

                        try { player.loadModule('captions'); } catch (e) { dbg.loadModuleError = e.message; }

                        let tracklist = [];
                        for (let i = 0; i < 60; i++) {
                            try { tracklist = player.getOption('captions', 'tracklist') || []; } catch (e) {}
                            if (tracklist.length) break;
                            await new Promise(r => setTimeout(r, 500));
                        }
                        dbg.tracklistLen = tracklist.length;
                        if (!tracklist.length) return { error: 'no caption tracks via player API', dbg };

                        const _isChineseLang = (code, name) => {
                            const lower = (code || '').toLowerCase();
                            if (lower.startsWith('zh') || lower.startsWith('yue') || lower.startsWith('ai-zh')) return true;
                            if (name && /中文|簡體|繁體|简体|繁体/.test(name)) return true;
                            return false;
                        };
                        let selectedIdx = 0;
                        for (let i = 0; i < tracklist.length; i++) {
                            const t = tracklist[i];
                            const name = t?.name?.simpleText || '';
                            if (!_isChineseLang(t.languageCode, name)) { selectedIdx = i; break; }
                        }

                        try { player.setOption('captions', 'track', tracklist[selectedIdx]); } catch (e) {}
                        try { player.playVideo(); } catch (e) {}

                        const capturedUrl = await lrcToolkit.waitForTimedtextUrl(videoId, 15000);
                        try { player.pauseVideo(); } catch (e) {}

                        dbg.capturedUrl = capturedUrl ? capturedUrl.substring(0, 100) : null;
                        if (!capturedUrl) return { error: 'waitForTimedtextUrl returned null (no XHR intercepted)', dbg };

                        const json3Url = capturedUrl.includes('fmt=')
                            ? capturedUrl.replace(/fmt=[^&]*/, 'fmt=json3')
                            : capturedUrl + (capturedUrl.includes('?') ? '&' : '?') + 'fmt=json3';

                        const resp = await fetch(json3Url, { credentials: 'include' });
                        const text = await resp.text();
                        if (!text || text.length < 10) return { error: `empty response from captured URL (status ${resp.status})`, capturedUrl: capturedUrl.substring(0, 200) };

                        return {
                            ok: true,
                            status: resp.status,
                            text: text,
                            track: { languageCode: tracklist[selectedIdx].languageCode || '', kind: '', name: tracklist[selectedIdx]?.name?.simpleText || '' },
                            trackCount: tracklist.length,
                            cueCount: -1,
                            capturedUrl: capturedUrl.substring(0, 200),
                            hasPot: capturedUrl.includes('pot='),
                        };
                    } catch (e) {
                        return { error: e.message };
                    }
                },
                args: [msg.videoId]
            });

            await chrome.tabs.remove(tab.id).catch(() => {});
            console.log('[BG] Hidden tab result:', results?.[0]?.result?.ok, 'textLen:', results?.[0]?.result?.text?.length, 'cueCount:', results?.[0]?.result?.cueCount, 'err:', results?.[0]?.result?.error, 'dbg:', JSON.stringify(results?.[0]?.result?.dbg));
            port.postMessage(results?.[0]?.result || { error: 'no result' });
        } catch (e) {
            console.warn('[BG] fetch-via-iframe error:', e.message);
            port.postMessage({ error: e.message });
        }
        }
    });
});
