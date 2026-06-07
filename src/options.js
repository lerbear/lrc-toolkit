const STORAGE_KEY = 'lrc_toolkit_settings';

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
};

async function loadSettings() {
    return new Promise((resolve) => {
        chrome.storage.local.get(STORAGE_KEY, (result) => {
            if (result[STORAGE_KEY]) {
                resolve({ ...DEFAULT_SETTINGS, ...result[STORAGE_KEY] });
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
    initCCSubtitles(settings);
    initMask(settings);
    initDictionary();
    initData();
    initAbout();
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
}

function initCCSubtitles(settings) {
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

document.addEventListener('DOMContentLoaded', init);
