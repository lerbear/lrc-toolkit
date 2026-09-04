document.getElementById('btn-study').addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
        await chrome.storage.session.set({ autoLoadSubtitles: true });
        await chrome.sidePanel.open({ tabId: tab.id });
    }
    window.close();
});

document.getElementById('btn-local').addEventListener('click', () => {
    chrome.tabs.create({
        url: chrome.runtime.getURL('src/player.html')
    });
    window.close();
});

document.getElementById('btn-settings').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
    window.close();
});

document.getElementById('btn-help').addEventListener('click', () => {
    chrome.tabs.create({
        url: 'https://github.com/user/lrc-toolkit'
    });
    window.close();
});

// ============================================================
// 主题模式（跟随侧边栏设置）
// ============================================================
function applyTheme(theme) {
    if (theme === 'dark') {
        document.body.classList.add('dark-mode');
    } else {
        document.body.classList.remove('dark-mode');
    }
}

// 从 storage 读取主题设置
chrome.storage.local.get('lrc_theme', (result) => {
    const theme = result.lrc_theme;
    if (theme === 'light' || theme === 'dark') {
        applyTheme(theme);
    } else {
        // 默认跟随系统偏好（系统 dark 时添加 dark-mode）
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        applyTheme(prefersDark ? 'dark' : 'light');
    }
});

// 监听主题变化
chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.lrc_theme) {
        applyTheme(changes.lrc_theme.newValue);
    }
});

// ============================================================
// 翻译设置
// ============================================================
const translateProviderSelect = document.getElementById('translate-provider-select');
const translateTargetLangSelect = document.getElementById('translate-target-lang-select');
const btnTranslate = document.getElementById('btn-translate');
const translateStatusEl = document.getElementById('translate-status');

// 从 storage 加载设置
chrome.storage.local.get('lrc_translation_settings', (result) => {
    const settings = result.lrc_translation_settings || {};
    translateProviderSelect.value = settings.provider || 'google';
    translateTargetLangSelect.value = settings.targetLang || 'zh-CN';
});

// 保存设置到 storage
function saveTranslationSettings() {
    const settings = {
        provider: translateProviderSelect.value,
        targetLang: translateTargetLangSelect.value,
    };
    chrome.storage.local.set({ lrc_translation_settings: settings });
}

translateProviderSelect.addEventListener('change', saveTranslationSettings);
translateTargetLangSelect.addEventListener('change', saveTranslationSettings);

// 翻译按钮：通过 chrome.storage 通知 sidepanel 执行翻译
btnTranslate.addEventListener('click', async () => {
    saveTranslationSettings();
    try {
        await chrome.storage.local.set({
            lrc_translate_request: {
                timestamp: Date.now(),
                forceRetranslate: true
            }
        });
    } catch (e) {
        console.warn('[LRC Toolkit] Failed to write translate request:', e);
    }
    updateTranslateStatus('translating', '翻译请求已发送');
    window.close();
});

// ============================================================
// 翻译状态显示
// ============================================================
function updateTranslateStatus(status, detail) {
    if (!translateStatusEl) return;

    translateStatusEl.className = 'translate-status';

    if (status === 'translating') {
        const text = detail ? `⏳ ${detail}` : '⏳ 翻译中...';
        translateStatusEl.textContent = text;
        translateStatusEl.classList.add('translating');
    } else if (status === 'done') {
        translateStatusEl.textContent = '✅ 翻译完成';
        translateStatusEl.classList.add('done');
        setTimeout(() => {
            translateStatusEl.textContent = '';
            translateStatusEl.className = 'translate-status';
        }, 3000);
    } else if (status === 'error') {
        translateStatusEl.textContent = '❌ 翻译失败';
        translateStatusEl.classList.add('error');
        setTimeout(() => {
            translateStatusEl.textContent = '';
            translateStatusEl.className = 'translate-status';
        }, 3000);
    } else {
        translateStatusEl.textContent = '';
    }
}

// 加载当前翻译状态
const STATUS_VALIDITY_MS = 120000;
chrome.storage.local.get('lrc_translate_status', (result) => {
    const status = result.lrc_translate_status;
    if (status && Date.now() - status.timestamp < STATUS_VALIDITY_MS) {
        updateTranslateStatus(status.status, status.detail);
    }
});

// 监听翻译状态变化
chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.lrc_translate_status) {
        const status = changes.lrc_translate_status.newValue;
        if (status) {
            updateTranslateStatus(status.status, status.detail);
        }
    }
});
