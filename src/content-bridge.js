(function () {
  'use strict';

  const pendingCallbacks = new Map();
  let callbackId = 0;

  function sendToMainWorld(type, data = {}) {
    return new Promise((resolve) => {
      const id = String(++callbackId);
      const timeout = setTimeout(() => {
        pendingCallbacks.delete(id);
        console.warn('[LRC Toolkit Bridge] Timeout waiting for response to:', type);
        resolve(null);
      }, 15000);

      pendingCallbacks.set(id, { resolve, timeout });

      data._callbackId = id;
      data._type = type;
      window.postMessage(data, '*');
    });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || !data._type) return;

    if (data._type === 'LRC_BRIDGE_RESPONSE') {
      const cb = pendingCallbacks.get(data._callbackId);
      if (cb) {
        clearTimeout(cb.timeout);
        pendingCallbacks.delete(data._callbackId);
        cb.resolve(data._result);
      }
    }
  });

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.type !== 'LRC_LOOKUP_WORD') return;

    chrome.runtime.sendMessage({
      type: 'LOOKUP_WORD',
      word: data.word,
      prototype: data.prototype || '',
      requestId: data.requestId
    }).then(result => {
      window.postMessage({
        type: 'LRC_LOOKUP_RESULT',
        requestId: data.requestId,
        result: result || null
      }, '*');
    }).catch(() => {
      window.postMessage({
        type: 'LRC_LOOKUP_RESULT',
        requestId: data.requestId,
        result: null
      }, '*');
    });
  });

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.type !== 'LRC_CC_STATE_CHANGED') return;

    chrome.runtime.sendMessage({
      type: 'CC_STATE_CHANGED',
      active: data.active
    }).catch(() => {});
  });

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.type !== 'LRC_CC_ACTIVATE_REQUEST') return;

    chrome.runtime.sendMessage({
      type: 'CC_ACTIVATE_REQUEST'
    }).catch(() => {});
  });

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.type !== 'LRC_CC_DEACTIVATE_REQUEST') return;

    chrome.runtime.sendMessage({
      type: 'CC_DEACTIVATE_REQUEST'
    }).catch(() => {});
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.target === 'background') return false;

    console.log('[LRC Toolkit Bridge] Received message:', message.type);

    switch (message.type) {
      case 'PING': {
        sendToMainWorld('LRC_PING').then(result => {
          sendResponse({ bridgeReady: true, mainWorld: result, frameId: sender.frameId, inIframe: window !== window.top });
        });
        return true;
      }

      case 'GET_CAPTION_TRACKS': {
        sendToMainWorld('LRC_GET_CAPTION_TRACKS').then(result => {
          console.log('[LRC Toolkit Bridge] GET_CAPTION_TRACKS result:', result ? 'success' : 'null');
          sendResponse(result);
        });
        return true;
      }

      case 'FETCH_JSON3': {
        sendToMainWorld('LRC_FETCH_JSON3', { baseUrl: message.baseUrl }).then(result => {
          console.log('[LRC Toolkit Bridge] FETCH_JSON3 result:', result ? (result.data ? 'success' : result.error) : 'null');
          sendResponse(result);
        });
        return true;
      }

      case 'FETCH_URL': {
        fetch(message.url, { credentials: 'include' })
          .then(async resp => {
            const text = await resp.text();
            sendResponse({ ok: resp.ok, status: resp.status, text });
          })
          .catch(err => {
            sendResponse({ ok: false, error: err.message });
          });
        return true;
      }

      case 'GET_CHAPTERS': {
        sendToMainWorld('LRC_GET_CHAPTERS').then(result => {
          sendResponse(result);
        });
        return true;
      }

      case 'GET_PLAYER_STATE': {
        sendToMainWorld('LRC_GET_PLAYER_STATE').then(result => {
          sendResponse(result);
        });
        return true;
      }

      case 'PLAYER_COMMAND': {
        sendToMainWorld('LRC_PLAYER_COMMAND', { action: message.action, params: message.params || {} });
        return false;
      }

      case 'ENSURE_SUBTITLES': {
        sendToMainWorld('LRC_ENSURE_SUBTITLES');
        return false;
      }

      case 'CC_ACTIVATE': {
        window.postMessage({ type: 'LRC_CC_ACTIVATE' }, '*');
        return false;
      }

      case 'CC_DEACTIVATE': {
        window.postMessage({ type: 'LRC_CC_DEACTIVATE' }, '*');
        return false;
      }

      case 'CC_SET_SUBTITLES': {
        window.postMessage({ type: 'LRC_CC_SET_SUBTITLES', subtitles: message.subtitles }, '*');
        return false;
      }

      case 'CC_UPDATE_SETTINGS': {
        window.postMessage({ type: 'LRC_CC_UPDATE_SETTINGS', settings: message.settings }, '*');
        return false;
      }

      case 'INJECT_PAGE_SCRIPT': {
        const script = document.createElement('script');
        script.src = chrome.runtime.getURL('src/pageScript.js');
        (document.head || document.documentElement).appendChild(script);
        script.onload = () => script.remove();
        sendResponse({ success: true });
        return false;
      }
    }

    return false;
  });

  console.log('[LRC Toolkit] Bridge ready');
})();
