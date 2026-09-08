import { OpenListClient } from './modules/openlist-client.js';
import * as LearningDB from './modules/learning-db.js';
import './modules/wordbook.js';

const STORAGE_KEY = 'lrc_toolkit_settings';

const DEFAULT_BAIDU_CDN_DOMAINS = [
    'baidupcs.com',
    'pcs.baidu.com',
    'pan.baidu.com'
];

const DEFAULT_SETTINGS = {
    darkMode: false,
    fontScale: 1.0,
    cardWidth: 800,
    showRuby: true,
    showSpeaker: true,
    showTranslation: true,
    showNotes: true,
    showPosColor: true,
    showUnderline: true,
    showHighlight: true,
    selectionToolbarEnabled: true,
    ccFontSize: 18,
    ccFsFontSize: 36,
    ccVerticalPos: 10,
    ccBgOpacity: 50,
    maskShowReading: false,
    maskShowTranslation: false,
    speakerMaskMute: false,
    levelN5: true,
    levelN4: true,
    levelN3: true,
    levelN2: true,
    levelN1: true,
    levelUnknown: true,
    localView: {
        openlistUrl: 'http://127.0.0.1:5244',
        openlistUsername: 'admin',
        openlistPassword: '',
        openlistToken: '',
        openlistConnected: false,
        openlistPath: '',
        autoStartOpenlist: false,
        baiduUAEnabled: true,
        baiduMountKeyword: 'baidu',
        baiduUserAgent: 'pan.baidu.com',
        baiduReferer: 'https://pan.baidu.com/',
        baiduCustomDomains: false,
        baiduCDNDomains: DEFAULT_BAIDU_CDN_DOMAINS,
    },
    learning: {
        ttlEnabled: true,
        ttlDays: 30,
    }
};

async function loadSettings() {
    return new Promise((resolve) => {
        chrome.storage.local.get(STORAGE_KEY, (result) => {
            if (result[STORAGE_KEY]) {
                const loaded = result[STORAGE_KEY];
                // 确保 localView 子对象完整
                if (!loaded.localView) {
                    loaded.localView = { ...DEFAULT_SETTINGS.localView };
                } else {
                    loaded.localView = { ...DEFAULT_SETTINGS.localView, ...loaded.localView };
                    // 确保 CDN 域名数组存在
                    if (!loaded.localView.baiduCDNDomains || !Array.isArray(loaded.localView.baiduCDNDomains)) {
                        loaded.localView.baiduCDNDomains = [...DEFAULT_BAIDU_CDN_DOMAINS];
                    }
                }
                resolve({ ...DEFAULT_SETTINGS, ...loaded });
            } else {
                resolve({ ...DEFAULT_SETTINGS });
            }
        });
    });
}

async function saveSettings(settings) {
    return new Promise((resolve) => {
        chrome.storage.local.set({ [STORAGE_KEY]: settings }, resolve);
    });
}

async function init() {
    const settings = await loadSettings();

    if (settings.darkMode) {
        document.body.classList.add('dark-mode');
    }

    initNavigation();
    initAppearance(settings);
    initLearnButtonBehavior();
    initCCSubtitles(settings);
    initMask(settings);
    initDictionary();
    initLocalView(settings);
    initAITranslate();
    initData();
    initWordbook();
    initAbout();
    initLearningSection();
}

async function initLearningSection() {
    try {
        await LearningDB.init();

        const ttlEnabled = document.getElementById('opt-learning-ttl-enabled');
        const ttlDays = document.getElementById('opt-learning-ttl-days');
        const btnClearCues = document.getElementById('opt-btn-clear-learning-cues');
        const btnClearRecords = document.getElementById('opt-btn-clear-learning-records');
        const btnClearPairings = document.getElementById('opt-btn-clear-learning-pairings');

        if (!ttlEnabled) return;

        const result = await chrome.storage.local.get(STORAGE_KEY);
        const learning = result[STORAGE_KEY]?.learning || { ttlEnabled: true, ttlDays: 30 };
        ttlEnabled.checked = learning.ttlEnabled !== false;
        ttlDays.value = learning.ttlDays || 30;

        async function saveLearning() {
            const all = await chrome.storage.local.get(STORAGE_KEY);
            const s = all[STORAGE_KEY] || {};
            s.learning = { ttlEnabled: ttlEnabled.checked, ttlDays: parseInt(ttlDays.value) || 30 };
            await chrome.storage.local.set({ [STORAGE_KEY]: s });
        }
        ttlEnabled.addEventListener('change', saveLearning);
        ttlDays.addEventListener('change', saveLearning);

        if (btnClearCues) {
            btnClearCues.addEventListener('click', async () => {
                if (!confirm('确定清理解析缓存吗？不影响配对和学习记录。')) return;
                try {
                    await LearningDB.clearAllParsedCues();
                    alert('解析缓存已清理');
                } catch (e) { alert('清理失败: ' + e.message); }
            });
        }

        if (btnClearRecords) {
            btnClearRecords.addEventListener('click', async () => {
                if (!confirm('确定删除全部学习记录吗？保留配对，仅清播放记录。')) return;
                try {
                    await LearningDB.clearAllRecords();
                    alert('学习记录已删除');
                    await renderRecentWatchList();
                } catch (e) { alert('删除失败: ' + e.message); }
            });
        }

        if (btnClearPairings) {
            btnClearPairings.addEventListener('click', async () => {
                if (!confirm('确定删除全部配对吗？\n\n这会同时删除所有配对和播放记录，不可恢复。')) return;
                try {
                    await LearningDB.clearAllPairings();
                    alert('全部配对已删除');
                    await renderRecentWatchList();
                } catch (e) { alert('删除失败: ' + e.message); }
            });
        }

        await renderRecentWatchList();
    } catch (e) {
        console.error('[Options] initLearningSection failed:', e);
    }
}

function _escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function _formatTime(seconds) {
    if (!seconds || seconds < 0) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
}

async function renderRecentWatchList() {
    const container = document.getElementById('opt-recent-watch-list');
    if (!container) return;
    try {
        const records = await LearningDB.listRecords({ limit: 10 });
        if (records.length === 0) {
            container.innerHTML = '<div style="font-size:13px;color:var(--text-secondary);padding:10px 0;">暂无学习记录</div>';
            return;
        }
        const html = await Promise.all(records.map(async (rec) => {
            const pairing = await LearningDB.getPairing(rec.source_id);
            const title = pairing?.source_meta?.title || rec.source_id;
            const position = rec.position || 0;
            const updated = new Date((pairing?.updated_at || rec.last_played_at) * 1000);
            const updatedStr = updated.toLocaleString();
            const typeLabel = pairing?.source_type ? `[${pairing.source_type}] ` : '';
            return `
                <div class="setting-row" data-source-id="${_escapeHtml(rec.source_id)}"
                     style="cursor:pointer;align-items:flex-start;">
                    <div class="setting-info">
                        <div class="setting-label">${_escapeHtml(typeLabel + title)}</div>
                        <div class="setting-hint">上次看到 ${_formatTime(position)} · ${updatedStr}</div>
                    </div>
                    <button class="btn-secondary" style="font-size:12px;padding:4px 10px;">打开</button>
                </div>
            `;
        }));
        container.innerHTML = html.join('');
        container.querySelectorAll('[data-source-id]').forEach(el => {
            el.addEventListener('click', () => openRecentItem(el.dataset.sourceId));
        });
    } catch (e) {
        console.warn('[Options] renderRecentWatchList failed:', e);
        container.innerHTML = '<div style="font-size:13px;color:var(--text-secondary);padding:10px 0;">加载失败</div>';
    }
}

async function openRecentItem(source_id) {
    try {
        const pairing = await LearningDB.getPairing(source_id);
        if (!pairing) {
            alert('该记录的配对信息不存在');
            return;
        }

        // YouTube 直接开新标签（YouTube 原生有"继续观看"功能）
        if (pairing.source_type === LearningDB.SOURCE_TYPES.YOUTUBE) {
            const videoId = pairing.source_id.replace(/^yt:/, '');
            chrome.tabs.create({ url: `https://youtu.be/${videoId}` });
            return;
        }

        // 其他类型统一通过 player.html 的 LOAD_RESTORE 流程恢复
        const playerUrl = chrome.runtime.getURL('src/player.html');
        await chrome.tabs.create({ url: playerUrl });
        setTimeout(() => {
            chrome.runtime.sendMessage({
                action: 'LOAD_RESTORE',
                data: { source_id }
            }).catch(() => {
                alert('player.html 未就绪，请稍后重试');
            });
        }, 800);
    } catch (e) {
        console.error('[Options] openRecentItem failed:', e);
        alert('打开失败: ' + e.message);
    }
}

function initNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    const sections = document.querySelectorAll('.section');

    navItems.forEach(item => {
        item.addEventListener('click', () => {
            const sectionId = item.dataset.section;

            navItems.forEach(n => n.classList.remove('active'));
            item.classList.add('active');

            sections.forEach(s => s.classList.remove('active'));
            const target = document.getElementById(`section-${sectionId}`);
            if (target) target.classList.add('active');
        });
    });
}

function initAppearance(settings) {
    const darkModeToggle = document.getElementById('opt-dark-mode');
    const fontScaleRange = document.getElementById('opt-font-scale');
    const fontScaleVal = document.getElementById('opt-font-scale-val');
    const cardWidthRange = document.getElementById('opt-card-width');
    const cardWidthVal = document.getElementById('opt-card-width-val');

    darkModeToggle.checked = settings.darkMode;
    darkModeToggle.addEventListener('change', async () => {
        const isChecked = darkModeToggle.checked;
        document.body.classList.toggle('dark-mode', isChecked);
        settings.darkMode = isChecked;
        await saveSettings(settings);
    });

    fontScaleRange.value = settings.fontScale;
    fontScaleVal.textContent = settings.fontScale.toFixed(2);
    fontScaleRange.addEventListener('input', async () => {
        const val = parseFloat(fontScaleRange.value);
        fontScaleVal.textContent = val.toFixed(2);
        settings.fontScale = val;
        await saveSettings(settings);
    });

    cardWidthRange.value = settings.cardWidth;
    cardWidthVal.textContent = `${settings.cardWidth}px`;
    cardWidthRange.addEventListener('input', async () => {
        const val = parseInt(cardWidthRange.value);
        cardWidthVal.textContent = `${val}px`;
        settings.cardWidth = val;
        await saveSettings(settings);
    });

    const toggleMap = {
        'opt-show-ruby': 'showRuby',
        'opt-show-speaker': 'showSpeaker',
        'opt-show-translation': 'showTranslation',
        'opt-show-notes': 'showNotes',
        'opt-show-pos-color': 'showPosColor',
        'opt-show-underline': 'showUnderline',
        'opt-show-highlight': 'showHighlight',
        'opt-selection-toolbar': 'selectionToolbarEnabled',
    };

    Object.entries(toggleMap).forEach(([id, key]) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.checked = settings[key];
        el.addEventListener('change', async () => {
            settings[key] = el.checked;
            await saveSettings(settings);
        });
    });

    const levelMap = {
        'opt-level-n5': 'levelN5',
        'opt-level-n4': 'levelN4',
        'opt-level-n3': 'levelN3',
        'opt-level-n2': 'levelN2',
        'opt-level-n1': 'levelN1',
        'opt-level-unknown': 'levelUnknown',
    };

    Object.entries(levelMap).forEach(([id, key]) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.checked = settings[key];
        el.addEventListener('change', async () => {
            settings[key] = el.checked;
            await saveSettings(settings);
        });
    });

    // AI 字典查词配置
    initAIDictConfig();
}

function initLearnButtonBehavior() {
    const select = document.getElementById('opt-learn-button-behavior');
    if (!select) return;

    chrome.storage.local.get('learn_button_behavior', (result) => {
        select.value = result.learn_button_behavior || 'sidepanel';
    });

    select.addEventListener('change', async () => {
        await chrome.storage.local.set({ learn_button_behavior: select.value });
    });
}

function initAIDictConfig() {
    const PRESET_GLM = { endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions', model: 'glm-4-flash' };

    const priorityEl = document.getElementById('opt-dict-priority');
    const presetEl = document.getElementById('opt-dict-preset');
    const endpointEl = document.getElementById('opt-dict-endpoint');
    const apiKeyEl = document.getElementById('opt-dict-api-key');
    const modelEl = document.getElementById('opt-dict-model');

    if (!priorityEl) return;

    chrome.storage.local.get('lrc_dict_ai_config', (result) => {
        const cfg = result.lrc_dict_ai_config ||4 || {};
        priorityEl.value = cfg.priority || 'readfrog-first';
        presetEl.value = cfg.preset || 'custom';
        endpointEl.value = cfg.endpoint || '';
        apiKeyEl.value = cfg.apiKey || '';
        modelEl.value = cfg.model || '';
        updatePresetFields();
    });

    function updatePresetFields() {
        const isGLM = presetEl.value === 'glm';
        endpointEl.value = isGLM ? PRESET_GLM.endpoint : (endpointEl.value || '');
        modelEl.value = isGLM ? PRESET_GLM.model : (modelEl.value || '');
        endpointEl.disabled = isGLM;
        modelEl.disabled = isGLM;
        if (isGLM) {
            apiKeyEl.placeholder = '与翻译 API Key 共享';
        } else {
            apiKeyEl.placeholder = 'sk-...';
        }
    }

    presetEl.addEventListener('change', () => {
        updatePresetFields();
        saveDictConfig();
    });

    function saveDictConfig() {
        const cfg = {
            priority: priorityEl.value,
            preset: presetEl.value,
            endpoint: endpointEl.value,
            apiKey: apiKeyEl.value,
            model: modelEl.value,
        };
        chrome.storage.local.set({ lrc_dict_ai_config: cfg });
    }

    priorityEl.addEventListener('change', saveDictConfig);
    endpointEl.addEventListener('input', saveDictConfig);
    apiKeyEl.addEventListener('input', saveDictConfig);
    modelEl.addEventListener('input', saveDictConfig);
}

function initCCSubtitles(settings) {
    // 自动翻译 YouTube
    const autoTranslateYouTube = document.getElementById('opt-auto-translate-youtube');
    // 从 lrc_translation_settings 读取
    chrome.storage.local.get('lrc_translation_settings', (result) => {
        const ts = result.lrc_translation_settings || {};
        autoTranslateYouTube.checked = ts.autoTranslateYouTube !== false;
    });
    autoTranslateYouTube.addEventListener('change', async () => {
        const result = await chrome.storage.local.get('lrc_translation_settings');
        const ts = result.lrc_translation_settings || {};
        ts.autoTranslateYouTube = autoTranslateYouTube.checked;
        await chrome.storage.local.set({ lrc_translation_settings: ts });
    });

    const ccFontSizeRange = document.getElementById('opt-cc-font-size');
    const ccFontSizeVal = document.getElementById('opt-cc-font-size-val');
    const ccFsFontSizeRange = document.getElementById('opt-cc-fs-font-size');
    const ccFsFontSizeVal = document.getElementById('opt-cc-fs-font-size-val');
    const ccVerticalPosRange = document.getElementById('opt-cc-vertical-pos');
    const ccVerticalPosVal = document.getElementById('opt-cc-vertical-pos-val');
    const ccBgOpacityRange = document.getElementById('opt-cc-bg-opacity');
    const ccBgOpacityVal = document.getElementById('opt-cc-bg-opacity-val');

    ccFontSizeRange.value = settings.ccFontSize;
    ccFontSizeVal.textContent = `${settings.ccFontSize}px`;
    ccFontSizeRange.addEventListener('input', async () => {
        const val = parseInt(ccFontSizeRange.value);
        ccFontSizeVal.textContent = `${val}px`;
        settings.ccFontSize = val;
        await saveSettings(settings);
    });

    ccFsFontSizeRange.value = settings.ccFsFontSize;
    ccFsFontSizeVal.textContent = `${settings.ccFsFontSize}px`;
    ccFsFontSizeRange.addEventListener('input', async () => {
        const val = parseInt(ccFsFontSizeRange.value);
        ccFsFontSizeVal.textContent = `${val}px`;
        settings.ccFsFontSize = val;
        await saveSettings(settings);
    });

    ccVerticalPosRange.value = settings.ccVerticalPos;
    ccVerticalPosVal.textContent = `${settings.ccVerticalPos}%`;
    ccVerticalPosRange.addEventListener('input', async () => {
        const val = parseInt(ccVerticalPosRange.value);
        ccVerticalPosVal.textContent = `${val}%`;
        settings.ccVerticalPos = val;
        await saveSettings(settings);
    });

    ccBgOpacityRange.value = settings.ccBgOpacity;
    ccBgOpacityVal.textContent = `${settings.ccBgOpacity}%`;
    ccBgOpacityRange.addEventListener('input', async () => {
        const val = parseInt(ccBgOpacityRange.value);
        ccBgOpacityVal.textContent = `${val}%`;
        settings.ccBgOpacity = val;
        await saveSettings(settings);
    });
}

function initAITranslate() {
    const apiKeyInput = document.getElementById('opt-glm-api-key');
    const modelInput = document.getElementById('opt-glm-model');
    const providerSelect = document.getElementById('opt-translate-provider');

    if (!apiKeyInput || !modelInput || !providerSelect) return;

    chrome.storage.local.get('lrc_translation_settings', (result) => {
        const ts = result.lrc_translation_settings || {};
        apiKeyInput.value = ts.glmApiKey || '';
        modelInput.value = ts.glmModel || 'glm-4-flash';
        providerSelect.value = ts.translateProvider || 'google';
    });

    apiKeyInput.addEventListener('change', async () => {
        const result = await chrome.storage.local.get('lrc_translation_settings');
        const ts = result.lrc_translation_settings || {};
        ts.glmApiKey = apiKeyInput.value.trim();
        await chrome.storage.local.set({ lrc_translation_settings: ts });
    });

    modelInput.addEventListener('change', async () => {
        const result = await chrome.storage.local.get('lrc_translation_settings');
        const ts = result.lrc_translation_settings || {};
        ts.glmModel = modelInput.value.trim() || 'glm-4-flash';
        await chrome.storage.local.set({ lrc_translation_settings: ts });
    });

    providerSelect.addEventListener('change', async () => {
        const result = await chrome.storage.local.get('lrc_translation_settings');
        const ts = result.lrc_translation_settings || {};
        ts.translateProvider = providerSelect.value;
        await chrome.storage.local.set({ lrc_translation_settings: ts });
    });

    const subtitleProviderSelect = document.getElementById('opt-subtitle-translate-provider');
    const subtitleTargetLangSelect = document.getElementById('opt-subtitle-translate-target-lang');

    if (subtitleProviderSelect && subtitleTargetLangSelect) {
        chrome.storage.local.get('lrc_translation_settings', (result) => {
            const ts = result.lrc_translation_settings || {};
            subtitleProviderSelect.value = ts.provider || 'google';
            subtitleTargetLangSelect.value = ts.targetLang || 'zh-CN';
        });

        subtitleProviderSelect.addEventListener('change', async () => {
            const result = await chrome.storage.local.get('lrc_translation_settings');
            const ts = result.lrc_translation_settings || {};
            ts.provider = subtitleProviderSelect.value;
            await chrome.storage.local.set({ lrc_translation_settings: ts });
        });

        subtitleTargetLangSelect.addEventListener('change', async () => {
            const result = await chrome.storage.local.get('lrc_translation_settings');
            const ts = result.lrc_translation_settings || {};
            ts.targetLang = subtitleTargetLangSelect.value;
            await chrome.storage.local.set({ lrc_translation_settings: ts });
        });
    }
}

function initMask(settings) {
    const maskShowReading = document.getElementById('opt-mask-show-reading');
    const maskShowTranslation = document.getElementById('opt-mask-show-translation');
    const speakerMaskMute = document.getElementById('opt-speaker-mask-mute');

    maskShowReading.checked = settings.maskShowReading;
    maskShowReading.addEventListener('change', async () => {
        settings.maskShowReading = maskShowReading.checked;
        await saveSettings(settings);
    });

    maskShowTranslation.checked = settings.maskShowTranslation;
    maskShowTranslation.addEventListener('change', async () => {
        settings.maskShowTranslation = maskShowTranslation.checked;
        await saveSettings(settings);
    });

    speakerMaskMute.checked = settings.speakerMaskMute;
    speakerMaskMute.addEventListener('change', async () => {
        settings.speakerMaskMute = speakerMaskMute.checked;
        await saveSettings(settings);
    });
}

function initDictionary() {
    const dictStatus = document.getElementById('opt-dict-status');
    const dictProgress = document.getElementById('opt-dict-progress');
    const dictProgressFill = document.getElementById('opt-dict-progress-fill');
    const dictProgressText = document.getElementById('opt-dict-progress-text');
    const dictCacheInfo = document.getElementById('opt-dict-cache-info');
    const btnDownload = document.getElementById('opt-btn-download-dict');
    const btnClear = document.getElementById('opt-btn-clear-dict');
    const btnClearDictCache = document.getElementById('opt-btn-clear-dict-cache');
    const dictCacheSize = document.getElementById('opt-dict-cache-size');

    chrome.runtime.onMessage.addListener((message) => {
        if (message.type === 'DICT_DOWNLOAD_PROGRESS') {
            dictProgress.style.display = 'block';
            dictProgressFill.style.width = message.progress + '%';
            const receivedMB = (message.receivedBytes / 1024 / 1024).toFixed(1);
            const totalMB = (message.totalBytes / 1024 / 1024).toFixed(1);
            dictProgressText.textContent = `${receivedMB} MB / ${totalMB} MB (${message.progress}%)`;
        }
    });

    updateDictUI();

    async function updateDictUI() {
        try {
            const [statusResp, cacheResp] = await Promise.all([
                chrome.runtime.sendMessage({ type: 'CHECK_STATUS' }),
                chrome.runtime.sendMessage({ type: 'GET_CACHE_INFO' })
            ]);

            if (statusResp && statusResp.ready) {
                const sourceMap = {
                    'indexeddb_cache': 'IndexedDB 缓存',
                    'extension_bundle': '插件内置',
                    'downloaded_and_cached': '已下载并缓存',
                    'fallback': '简易分词（无字典）'
                };
                const sourceText = sourceMap[statusResp.source] || statusResp.source || '未知';
                dictStatus.innerHTML = `<span class="status-dot ok"></span><span>分词引擎就绪 (${sourceText})</span>`;
                btnDownload.style.display = 'none';
                btnClear.style.display = 'inline-flex';
            } else {
                dictStatus.innerHTML = `<span class="status-dot loading"></span><span>字典未加载，点击下载</span>`;
                btnDownload.style.display = 'inline-flex';
                btnClear.style.display = 'none';
            }

            if (cacheResp && cacheResp.cached) {
                dictCacheInfo.textContent = `缓存大小: ${cacheResp.sizeMB} MB`;
                dictCacheSize.textContent = `${cacheResp.sizeMB} MB (IndexedDB)`;
            } else {
                dictCacheInfo.textContent = '无缓存（使用内置字典）';
                dictCacheSize.textContent = '未缓存';
            }
        } catch (e) {
            dictStatus.innerHTML = `<span class="status-dot error"></span><span>状态检查失败</span>`;
            dictCacheInfo.textContent = '无法获取';
            dictCacheSize.textContent = '未知';
        }
    }

    btnDownload.addEventListener('click', async () => {
        btnDownload.disabled = true;
        btnDownload.textContent = '下载中...';
        dictProgress.style.display = 'block';
        dictProgressFill.style.width = '0%';
        dictProgressText.textContent = '准备下载...';
        dictStatus.innerHTML = `<span class="status-dot loading"></span><span>正在下载字典...</span>`;

        try {
            await chrome.runtime.sendMessage({ type: 'INIT_DICT' });
            dictProgress.style.display = 'none';
            await updateDictUI();
        } catch (e) {
            dictStatus.innerHTML = `<span class="status-dot error"></span><span>下载失败: ${e.message}</span>`;
            btnDownload.disabled = false;
            btnDownload.textContent = '重试下载';
        }
    });

    btnClear.addEventListener('click', async () => {
        if (!confirm('确定要清理分词引擎缓存吗？清理后需要重新下载才能使用分词功能。')) return;

        try {
            await chrome.runtime.sendMessage({ type: 'CLEAR_CACHE' });
            dictStatus.innerHTML = `<span class="status-dot loading"></span><span>缓存已清理</span>`;
            btnClear.style.display = 'none';
            btnDownload.style.display = 'inline-flex';
            btnDownload.disabled = false;
            btnDownload.textContent = '下载字典';
            dictProgress.style.display = 'none';
            await updateDictUI();
        } catch (e) {
            dictStatus.innerHTML = `<span class="status-dot error"></span><span>清理失败: ${e.message}</span>`;
        }
    });

    btnClearDictCache.addEventListener('click', async () => {
        if (!confirm('确定要清理词典查询缓存吗？清理后下次查询会重新加载词典文件。')) return;

        try {
            const dbs = await indexedDB.databases();
            for (const dbInfo of dbs) {
                if (dbInfo.name && dbInfo.name.includes('LrcToolkit')) {
                    await new Promise((resolve, reject) => {
                        const req = indexedDB.deleteDatabase(dbInfo.name);
                        req.onsuccess = resolve;
                        req.onerror = reject;
                    });
                }
            }
            dictCacheSize.textContent = '已清理';
            alert('词典缓存已清理');
            await updateDictUI();
        } catch (e) {
            alert('清理失败: ' + e.message);
        }
    });
}

// ============================================================
// 本地观看设置初始化
// ============================================================
function initLocalView(settings) {
    const lv = settings.localView;
    const openlistUrl = document.getElementById('opt-openlist-url');
    const openlistStatus = document.getElementById('opt-openlist-status');
    const openlistUsername = document.getElementById('opt-openlist-username');
    const openlistPassword = document.getElementById('opt-openlist-password');
    const btnTest = document.getElementById('opt-btn-test-openlist');
    const btnConnect = document.getElementById('opt-btn-connect-openlist');
    const autoStartToggle = document.getElementById('opt-auto-start-openlist');
    const openlistPath = document.getElementById('opt-openlist-path');
    const btnGenerateScript = document.getElementById('opt-btn-generate-script');
    const btnOpenOpenlist = document.getElementById('opt-btn-open-openlist');

    const baiduUAEnabled = document.getElementById('opt-baidu-ua-enabled');
    const baiduMountKeyword = document.getElementById('opt-baidu-mount-keyword');
    const baiduUserAgent = document.getElementById('opt-baidu-user-agent');
    const baiduReferer = document.getElementById('opt-baidu-referer');
    const baiduCustomDomains = document.getElementById('opt-baidu-custom-domains');
    const cdnDomainsArea = document.getElementById('opt-baidu-cdn-domains-area');
    const cdnDomainsList = document.getElementById('opt-cdn-domains-list');
    const btnAddCdnDomain = document.getElementById('opt-btn-add-cdn-domain');
    const btnResetCdnDomains = document.getElementById('opt-btn-reset-cdn-domains');

    // 初始化值
    openlistUrl.value = lv.openlistUrl;
    openlistUsername.value = lv.openlistUsername;
    openlistPassword.value = lv.openlistPassword || '';
    autoStartToggle.checked = lv.autoStartOpenlist;
    openlistPath.value = lv.openlistPath || '';
    baiduUAEnabled.checked = lv.baiduUAEnabled;
    baiduMountKeyword.value = lv.baiduMountKeyword || 'baidu';
    baiduUserAgent.value = lv.baiduUserAgent;
    baiduReferer.value = lv.baiduReferer;
    baiduCustomDomains.checked = lv.baiduCustomDomains;
    cdnDomainsArea.style.display = lv.baiduCustomDomains ? 'block' : 'none';

    // 如果已连接，显示状态
    if (lv.openlistConnected) {
        updateOpenlistStatus(true);
    }

    // 渲染 CDN 域名列表
    renderCdnDomains(lv.baiduCDNDomains);

    // --- OpenList 连接 ---

    openlistUrl.addEventListener('change', async () => {
        lv.openlistUrl = openlistUrl.value.trim();
        await saveSettings(settings);
    });

    openlistUsername.addEventListener('change', async () => {
        lv.openlistUsername = openlistUsername.value.trim();
        await saveSettings(settings);
    });

    openlistPassword.addEventListener('change', async () => {
        lv.openlistPassword = openlistPassword.value;
        await saveSettings(settings);
    });

    autoStartToggle.addEventListener('change', async () => {
        lv.autoStartOpenlist = autoStartToggle.checked;
        await saveSettings(settings);
    });

    openlistPath.addEventListener('change', async () => {
        lv.openlistPath = openlistPath.value.trim();
        await saveSettings(settings);
    });

    // 检测按钮
    btnTest.addEventListener('click', async () => {
        btnTest.disabled = true;
        btnTest.textContent = '检测中...';
        updateOpenlistStatus(null); // loading

        const client = new OpenListClient(openlistUrl.value.trim());
        const result = await client.ping();

        if (result.ok) {
            updateOpenlistStatus(true, '服务在线');
        } else {
            updateOpenlistStatus(false, result.error || '无法连接');
        }

        btnTest.disabled = false;
        btnTest.textContent = '检测';
    });

    // 连接按钮
    btnConnect.addEventListener('click', async () => {
        btnConnect.disabled = true;
        btnConnect.textContent = '连接中...';
        updateOpenlistStatus(null);

        const client = new OpenListClient(openlistUrl.value.trim());
        try {
            // 先 ping
            const pingResult = await client.ping();
            if (!pingResult.ok) {
                updateOpenlistStatus(false, '服务未启动');
                return;
            }

            // 登录
            const loginResult = await client.login(
                openlistUsername.value.trim(),
                openlistPassword.value
            );

            if (loginResult.code === 200 || client.token) {
                lv.openlistToken = client.token;
                lv.openlistConnected = true;
                lv.openlistUrl = openlistUrl.value.trim();
                lv.openlistUsername = openlistUsername.value.trim();
                await saveSettings(settings);
                updateOpenlistStatus(true, '已连接');
            } else {
                const msg = loginResult.message || loginResult.msg || '登录失败';
                updateOpenlistStatus(false, msg);
            }
        } catch (e) {
            updateOpenlistStatus(false, e.message);
        } finally {
            btnConnect.disabled = false;
            btnConnect.textContent = '连接';
        }
    });

    // 生成启动脚本
    btnGenerateScript.addEventListener('click', () => {
        const path = openlistPath.value.trim();
        if (!path) {
            alert('请先配置 OpenList 路径');
            return;
        }
        // 生成 .bat 脚本，保留终端窗口可以看到密码
        const script = `@echo off\r\nchcp 65001 >nul\r\ntitle OpenList Server\r\necho ========================================\r\necho   OpenList 正在启动...\r\necho   关闭此窗口将停止 OpenList\r\necho   初始密码会在下方显示\r\necho ========================================\r\necho.\r\ncd /d "${path}"\r\nopenlist.exe server\r\npause\r\n`;
        const blob = new Blob([script], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'start_openlist.bat';
        a.click();
        URL.revokeObjectURL(url);
    });

    // 打开 OpenList 管理页
    btnOpenOpenlist.addEventListener('click', () => {
        window.open(openlistUrl.value.trim(), '_blank');
    });

    // 重置密码
    const btnResetPassword = document.getElementById('opt-btn-reset-password');
    if (btnResetPassword) {
        btnResetPassword.addEventListener('click', () => {
            const path = openlistPath.value.trim();
            const steps = path
                ? `重置 OpenList 密码步骤：\n\n1. 关闭 OpenList 进程\n   打开任务管理器 (Ctrl+Shift+Esc)，找到 openlist.exe，结束进程\n\n2. 删除配置文件\n   删除目录下的 data\\config.json\n   路径: ${path}\\data\\config.json\n\n3. 重新启动 OpenList\n   在终端运行: ${path}\\openlist.exe\n   启动时会打印新的初始密码\n\n4. 用新密码登录后，回到此页面点击"连接"`
                : `重置 OpenList 密码步骤：\n\n1. 关闭 OpenList 进程\n   打开任务管理器 (Ctrl+Shift+Esc)，找到 openlist.exe，结束进程\n\n2. 删除配置文件\n   在 OpenList 目录下删除 data\\config.json\n\n3. 重新启动 OpenList\n   在终端运行: openlist.exe\n   启动时会打印新的初始密码\n\n4. 用新密码登录后，回到此页面点击"连接"`;
            alert(steps);
        });
    }

    // --- 百度网盘 UA 设置 ---

    baiduUAEnabled.addEventListener('change', async () => {
        lv.baiduUAEnabled = baiduUAEnabled.checked;
        await saveSettings(settings);
        // 通知 background 更新 UA 规则
        chrome.runtime.sendMessage({ type: 'UPDATE_UA_RULES', localViewSettings: lv });
    });

    baiduMountKeyword.addEventListener('change', async () => {
        lv.baiduMountKeyword = baiduMountKeyword.value.trim();
        await saveSettings(settings);
        chrome.runtime.sendMessage({ type: 'UPDATE_UA_RULES', localViewSettings: lv });
    });

    baiduUserAgent.addEventListener('change', async () => {
        lv.baiduUserAgent = baiduUserAgent.value.trim();
        await saveSettings(settings);
        chrome.runtime.sendMessage({ type: 'UPDATE_UA_RULES', localViewSettings: lv });
    });

    baiduReferer.addEventListener('change', async () => {
        lv.baiduReferer = baiduReferer.value.trim();
        await saveSettings(settings);
        chrome.runtime.sendMessage({ type: 'UPDATE_UA_RULES', localViewSettings: lv });
    });

    baiduCustomDomains.addEventListener('change', async () => {
        lv.baiduCustomDomains = baiduCustomDomains.checked;
        cdnDomainsArea.style.display = baiduCustomDomains.checked ? 'block' : 'none';
        await saveSettings(settings);
        chrome.runtime.sendMessage({ type: 'UPDATE_UA_RULES', localViewSettings: lv });
    });

    // 添加 CDN 域名
    btnAddCdnDomain.addEventListener('click', async () => {
        const newItem = document.createElement('div');
        newItem.className = 'cdn-domain-item';
        newItem.innerHTML = `
            <input type="text" class="setting-input cdn-domain-input" value="" placeholder="example.com">
            <button class="btn-icon-small cdn-remove-btn" title="删除">&times;</button>
        `;
        cdnDomainsList.appendChild(newItem);
        bindCdnRemoveBtn(newItem);
        await collectAndSaveCdnDomains(settings);
    });

    // 恢复预设 CDN 域名
    btnResetCdnDomains.addEventListener('click', async () => {
        lv.baiduCDNDomains = [...DEFAULT_BAIDU_CDN_DOMAINS];
        renderCdnDomains(lv.baiduCDNDomains);
        await saveSettings(settings);
        chrome.runtime.sendMessage({ type: 'UPDATE_UA_RULES', localViewSettings: lv });
    });

    // 绑定已有的删除按钮
    cdnDomainsList.querySelectorAll('.cdn-remove-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            btn.closest('.cdn-domain-item').remove();
            collectAndSaveCdnDomains(settings);
        });
    });

    // CDN 域名输入变化时保存
    cdnDomainsList.addEventListener('change', () => {
        collectAndSaveCdnDomains(settings);
    });

    // --- 辅助函数 ---

    function updateOpenlistStatus(connected, message) {
        if (connected === null) {
            openlistStatus.innerHTML = `<span class="status-dot loading"></span><span>${message || '连接中...'}</span>`;
        } else if (connected) {
            openlistStatus.innerHTML = `<span class="status-dot ok"></span><span>${message || '已连接'}</span>`;
        } else {
            openlistStatus.innerHTML = `<span class="status-dot error"></span><span>${message || '未连接'}</span>`;
        }
    }

    function renderCdnDomains(domains) {
        cdnDomainsList.innerHTML = '';
        domains.forEach(domain => {
            const item = document.createElement('div');
            item.className = 'cdn-domain-item';
            item.innerHTML = `
                <input type="text" class="setting-input cdn-domain-input" value="${domain}">
                <button class="btn-icon-small cdn-remove-btn" title="删除">&times;</button>
            `;
            cdnDomainsList.appendChild(item);
            bindCdnRemoveBtn(item);
        });
    }

    function bindCdnRemoveBtn(item) {
        const btn = item.querySelector('.cdn-remove-btn');
        btn.addEventListener('click', () => {
            item.remove();
            collectAndSaveCdnDomains(settings);
        });
    }

    async function collectAndSaveCdnDomains(settings) {
        const inputs = cdnDomainsList.querySelectorAll('.cdn-domain-input');
        const domains = [];
        inputs.forEach(input => {
            const val = input.value.trim();
            if (val) domains.push(val);
        });
        lv.baiduCDNDomains = domains;
        await saveSettings(settings);
        chrome.runtime.sendMessage({ type: 'UPDATE_UA_RULES', localViewSettings: lv });
    }
}

function initData() {
    const storageFill = document.getElementById('opt-storage-fill');
    const storageDetail = document.getElementById('opt-storage-detail');
    const storageKuromoji = document.getElementById('opt-storage-kuromoji');
    const storageDictCache = document.getElementById('opt-storage-dict-cache');
    const storageSettings = document.getElementById('opt-storage-settings');
    const btnClearTokenizer = document.getElementById('opt-btn-clear-tokenizer-cache');
    const btnClearDictQuery = document.getElementById('opt-btn-clear-dict-query-cache');
    const btnClearAll = document.getElementById('opt-btn-clear-all-cache');
    const btnExportSettings = document.getElementById('opt-btn-export-settings');
    const btnImportSettings = document.getElementById('opt-btn-import-settings');
    const importSettingsInput = document.getElementById('opt-import-settings-input');
    const btnResetSettings = document.getElementById('opt-btn-reset-settings');

    calculateStorage();

    async function calculateStorage() {
        try {
            let totalBytes = 0;
            let kuromojiBytes = 0;
            let dictCacheBytes = 0;

            const dbs = await indexedDB.databases();
            for (const dbInfo of dbs) {
                if (dbInfo.name && dbInfo.name.includes('LrcToolkit')) {
                    try {
                        const estimate = await navigator.storage.estimate();
                        if (estimate.usage) {
                            dictCacheBytes = estimate.usage;
                        }
                    } catch (e) { /* ignore */ }
                }
            }

            try {
                const data = await chrome.storage.local.get(null);
                const jsonStr = JSON.stringify(data);
                const settingsBytes = new Blob([jsonStr]).size;
                totalBytes = kuromojiBytes + dictCacheBytes + settingsBytes;

                storageKuromoji.textContent = formatBytes(kuromojiBytes);
                storageDictCache.textContent = formatBytes(dictCacheBytes);
                storageSettings.textContent = formatBytes(settingsBytes);

                const maxStorage = 100 * 1024 * 1024;
                const usagePercent = Math.min((totalBytes / maxStorage) * 100, 100);
                storageFill.style.width = usagePercent + '%';
                storageDetail.textContent = `已使用 ${formatBytes(totalBytes)}`;
            } catch (e) {
                storageDetail.textContent = '无法计算存储使用量';
            }
        } catch (e) {
            storageDetail.textContent = '无法访问存储';
        }
    }

    function formatBytes(bytes) {
        if (bytes === 0) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
    }

    btnClearTokenizer.addEventListener('click', async () => {
        if (!confirm('确定要清理分词引擎缓存吗？清理后需要重新下载才能使用分词功能。')) return;
        try {
            await chrome.runtime.sendMessage({ type: 'CLEAR_CACHE' });
            alert('分词引擎缓存已清理');
            await calculateStorage();
        } catch (e) {
            alert('清理失败: ' + e.message);
        }
    });

    btnClearDictQuery.addEventListener('click', async () => {
        if (!confirm('确定要清理词典查询缓存吗？')) return;
        try {
            const dbs = await indexedDB.databases();
            for (const dbInfo of dbs) {
                if (dbInfo.name && dbInfo.name.includes('LrcToolkit')) {
                    await new Promise((resolve, reject) => {
                        const req = indexedDB.deleteDatabase(dbInfo.name);
                        req.onsuccess = resolve;
                        req.onerror = reject;
                    });
                }
            }
            alert('词典查询缓存已清理');
            await calculateStorage();
        } catch (e) {
            alert('清理失败: ' + e.message);
        }
    });

    btnClearAll.addEventListener('click', async () => {
        if (!confirm('确定要清理所有缓存吗？这将删除分词引擎缓存和词典缓存，恢复到初始状态。')) return;
        try {
            await chrome.runtime.sendMessage({ type: 'CLEAR_CACHE' });

            const dbs = await indexedDB.databases();
            for (const dbInfo of dbs) {
                if (dbInfo.name && dbInfo.name.includes('LrcToolkit')) {
                    await new Promise((resolve, reject) => {
                        const req = indexedDB.deleteDatabase(dbInfo.name);
                        req.onsuccess = resolve;
                        req.onerror = reject;
                    });
                }
            }

            alert('所有缓存已清理');
            await calculateStorage();
        } catch (e) {
            alert('清理失败: ' + e.message);
        }
    });

    btnExportSettings.addEventListener('click', async () => {
        try {
            const settings = await loadSettings();
            const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `lrc-toolkit-settings-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
        } catch (e) {
            alert('导出失败: ' + e.message);
        }
    });

    btnImportSettings.addEventListener('click', () => {
        importSettingsInput.click();
    });

    importSettingsInput.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        try {
            const text = await file.text();
            const imported = JSON.parse(text);
            const settings = { ...DEFAULT_SETTINGS, ...imported };
            await saveSettings(settings);
            alert('设置已导入，页面将刷新以应用新设置。');
            location.reload();
        } catch (e) {
            alert('导入失败: 文件格式不正确');
        }

        importSettingsInput.value = '';
    });

    btnResetSettings.addEventListener('click', async () => {
        if (!confirm('确定要重置所有设置到默认值吗？此操作不可撤销。')) return;
        try {
            await saveSettings({ ...DEFAULT_SETTINGS });
            alert('设置已重置，页面将刷新。');
            location.reload();
        } catch (e) {
            alert('重置失败: ' + e.message);
        }
    });
}

function initAbout() {
}

// ============================================================
// 单词本
// ============================================================
function initWordbook() {
    // 等待 Wordbook 初始化完成
    if (window.Wordbook && window.Wordbook._ready) {
        window.Wordbook._ready.then(() => {
            renderWordbookOptions();
        });
    }

    // 搜索和筛选
    const searchInput = document.getElementById('wordbook-options-search');
    const filterType = document.getElementById('wordbook-options-filter-type');
    const filterLevel = document.getElementById('wordbook-options-filter-level');

    if (searchInput) searchInput.addEventListener('input', renderWordbookOptions);
    if (filterType) filterType.addEventListener('change', renderWordbookOptions);
    if (filterLevel) filterLevel.addEventListener('change', renderWordbookOptions);

    // 导出按钮
    const exportCsvBtn = document.getElementById('wordbook-export-csv-options-btn');
    const exportAnkiBtn = document.getElementById('wordbook-export-anki-options-btn');
    const clearAllBtn = document.getElementById('wordbook-clear-all-btn');

    if (exportCsvBtn) exportCsvBtn.addEventListener('click', () => window.exportWordbook?.('csv'));
    if (exportAnkiBtn) exportAnkiBtn.addEventListener('click', () => window.exportWordbook?.('anki'));
    if (clearAllBtn) clearAllBtn.addEventListener('click', async () => {
        if (!confirm('确定要清空所有收藏吗？此操作不可撤销。')) return;
        if (!window.Wordbook) return;
        const all = Wordbook.getAllBookmarks();
        for (const b of all) {
            await Wordbook.removeBookmark(b.word);
        }
        renderWordbookOptions();
    });

    // 监听变更
    document.addEventListener('wordbook:changed', renderWordbookOptions);

    // 跨页面监听：player.html 收藏后刷新本页面缓存
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            if (message.type === 'WORDBOOK_CHANGED') {
                if (window.Wordbook && window.Wordbook.refresh) {
                    window.Wordbook.refresh().then(() => {
                        renderWordbookOptions();
                    });
                }
            }
        });
    }
}

function renderWordbookOptions() {
    if (!window.Wordbook) return;

    const stats = Wordbook.getStats();
    const mediaTypeIcons = { video: '🎬', audio: '🎵', text: '📄' };

    // 统计概览
    const statsEl = document.getElementById('wordbook-options-stats');
    if (statsEl) {
        const statCards = [
            { label: '总词汇', value: stats.total, icon: '📖' },
            { label: '视频来源', value: stats.byMediaType.video || 0, icon: '🎬' },
            { label: '音频来源', value: stats.byMediaType.audio || 0, icon: '🎵' },
            { label: '文本来源', value: stats.byMediaType.text || 0, icon: '📄' },
        ];
        statsEl.innerHTML = statCards.map(c => `
            <div style="background:var(--bg-secondary); border-radius:8px; padding:12px; text-align:center;">
                <div style="font-size:20px; margin-bottom:4px;">${c.icon}</div>
                <div style="font-size:20px; font-weight:700; color:var(--text-primary);">${c.value}</div>
                <div style="font-size:11px; color:var(--text-secondary);">${c.label}</div>
            </div>
        `).join('');
    }

    // 词汇列表
    const listEl = document.getElementById('wordbook-options-list');
    const footerEl = document.getElementById('wordbook-options-footer');
    if (!listEl) return;

    let bookmarks = Wordbook.getAllBookmarks();

    // 筛选
    const searchInput = document.getElementById('wordbook-options-search');
    const filterType = document.getElementById('wordbook-options-filter-type');
    const filterLevel = document.getElementById('wordbook-options-filter-level');

    const search = searchInput?.value?.trim()?.toLowerCase() || '';
    const type = filterType?.value || '';
    const level = filterLevel?.value || '';

    if (search) {
        bookmarks = bookmarks.filter(b =>
            b.word.toLowerCase().includes(search) ||
            b.reading.toLowerCase().includes(search) ||
            b.meaning.toLowerCase().includes(search)
        );
    }
    if (type) bookmarks = bookmarks.filter(b => b.type === type);
    if (level) bookmarks = bookmarks.filter(b => b.level === level);

    bookmarks.sort((a, b) => b.createdAt - a.createdAt);

    if (bookmarks.length === 0) {
        listEl.innerHTML = '<div style="text-align:center; padding:40px; color:var(--text-tertiary);">还没有收藏任何词汇</div>';
    } else {
        const typeLabels = { 'word': '单词', 'phrase': '词组', 'grammar': '语法', 'structure': '语法' };
        listEl.innerHTML = bookmarks.map(b => {
            const sourcesHtml = b.sources.map(s => {
                const icon = mediaTypeIcons[s.mediaType] || '📄';
                const time = s.timestamp != null ? ` (${_formatTimestamp(s.timestamp)})` : '';
                const context = s.contextSentence ? ` "${s.contextSentence.substring(0, 40)}${s.contextSentence.length > 40 ? '...' : ''}"` : '';
                return `<div style="display:flex; align-items:center; gap:6px; font-size:11px; color:var(--text-tertiary); padding:2px 0;">
                    <span>${icon}</span>
                    <span>${s.mediaTitle}${time}</span>
                    ${context ? `<span style="font-style:italic;">${context}</span>` : ''}
                </div>`;
            }).join('');

            const typeLabel = typeLabels[b.type] || b.type;
            return `<div style="padding:12px 0; border-bottom:1px solid var(--border-subtle); display:flex; justify-content:space-between; align-items:flex-start;">
                <div style="flex:1;">
                    <div style="display:flex; align-items:baseline; gap:6px; margin-bottom:4px;">
                        <span style="font-weight:600; font-size:15px; color:var(--text-primary);">${b.word}</span>
                        ${b.reading ? `<span style="color:var(--text-secondary); font-size:0.9em;">${b.reading}</span>` : ''}
                        <span style="font-size:10px; padding:2px 6px; border-radius:10px; background:#e0e7ff; color:#4f46e5; font-weight:600;">${typeLabel}</span>
                        ${b.level ? `<span style="font-size:10px; padding:2px 6px; border-radius:10px; background:#f3f4f6; color:#6b7280; font-weight:600;">${b.level}</span>` : ''}
                    </div>
                    <div style="font-size:13px; color:var(--text-secondary); margin-bottom:6px; line-height:1.4;">${(b.meaning || '').replace(/\n/g, '<br>')}</div>
                    ${b.sources.length > 0 ? `<div style="padding-top:6px; border-top:1px dashed var(--border-subtle);">${sourcesHtml}</div>` : ''}
                </div>
                <button data-remove-word="${b.word}" title="移除收藏" style="background:none; border:none; cursor:pointer; color:var(--text-tertiary); padding:4px 8px; font-size:16px; transition:color 0.2s;">✕</button>
            </div>`;
        }).join('');

        // 绑定删除按钮
        listEl.querySelectorAll('[data-remove-word]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const word = btn.getAttribute('data-remove-word');
                if (!word || !confirm(`确定要移除「${word}」吗？`)) return;
                await Wordbook.removeBookmark(word);
                renderWordbookOptions();
            });
            btn.addEventListener('mouseenter', () => { btn.style.color = '#ef4444'; });
            btn.addEventListener('mouseleave', () => { btn.style.color = 'var(--text-tertiary)'; });
        });
    }

    if (footerEl) {
        footerEl.innerHTML = `<span>共 ${bookmarks.length} 词</span><span>总计 ${stats.total} 词已收藏</span>`;
    }
}

function _formatTimestamp(ms) {
    if (ms == null) return '';
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${sec.toString().padStart(2, '0')}`;
}

document.addEventListener('DOMContentLoaded', init);
