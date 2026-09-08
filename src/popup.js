document.getElementById('btn-study').addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) {
        window.close();
        return;
    }

    const { learn_button_behavior } = await chrome.storage.local.get('learn_button_behavior');
    const behavior = learn_button_behavior || 'sidepanel';

    const hostname = tab.url ? new URL(tab.url).hostname : '';
    const isTarget = hostname.includes('youtube.com') || hostname.includes('bilibili.com');

    if (behavior === 'overlay' && isTarget) {
        try {
            await chrome.tabs.sendMessage(tab.id, { type: 'OVERLAY_ACTIVATE', activate: true });
        } catch (e) {
            console.warn('[popup] OVERLAY_ACTIVATE 失败，降级至 sidepanel:', e);
            await chrome.sidePanel.open({ tabId: tab.id });
        }
    } else {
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

