const OFFSCREEN_DOCUMENT_PATH = 'src/offscreen.html';
let creating = null;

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

chrome.runtime.onInstalled.addListener(() => {
  console.log('[LRC Toolkit] Extension installed');
});

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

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

  return false;
});
