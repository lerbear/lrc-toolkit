document.getElementById('btn-study').addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
        // Set flag before opening sidepanel so it can auto-load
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
