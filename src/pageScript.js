(function () {
  'use strict';

  if (window.__lrcPageScriptReady) {
    if (!document.getElementById('lrc-cc-btn-host')) {
      if (typeof window.__lrcInitCCButton === 'function') {
        window.__lrcInitCCButton();
      }
    }
    return;
  }
  window.__lrcPageScriptReady = true;

  var HOST_ID = 'lrc-cc-subtitles-host';
  var HIDE_NATIVE_ID = 'lrc-cc-hide-native-captions';
  var isActive = false;
  var subtitleData = null;
  var currentLineIndex = -1;
  var currentTimeMs = 0;
  var shadowRoot = null;
  var ccOverlay = null;
  var ccTextArea = null;
  var ccContainer = null;
  var ccToolbar = null;
  var videoEl = null;

  var isDragging = false;
  var dragStartX = 0;
  var dragStartY = 0;
  var dragInitialLeft = 0;
  var dragInitialTop = 0;
  var dragOnMouseMove = null;
  var dragOnMouseUp = null;

  var showTranslation = true;
  var showRuby = true;
  var showHighlight = true;
  var showMarker = true;
  var ccFontSize = 18;
  var ccFullscreenFontSize = 36;

  function isBilibili() {
    return location.hostname.indexOf('bilibili.com') !== -1;
  }

  var SHADOW_CSS = [
    ':host { all: initial; position: absolute; top: 0; left: 0; right: 0; bottom: 0; pointer-events: none; z-index: 9999; overflow: visible; font-family: inherit; color-scheme: dark; }',

    '#cc-overlay { position: absolute; bottom: 60px; left: 50%; transform: translateX(-50%); z-index: 20; cursor: default; user-select: none; display: none; width: fit-content; max-width: 75%; transition: bottom 0.3s ease; }',

    '.cc-container { background: rgba(0, 0, 0, 0.65); border-radius: 8px; padding: 8px 12px; display: flex; align-items: center; gap: 12px; backdrop-filter: blur(4px); box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3); transition: font-size 0.2s; position: relative; pointer-events: auto; }',

    '.cc-container::before { content: ""; position: absolute; top: -70px; left: 50%; transform: translateX(-50%); width: 100%; height: 70px; pointer-events: auto; }',

    '.cc-content { color: #fff; text-align: center; text-shadow: 0 2px 4px rgba(0, 0, 0, 0.8); font-family: inherit; pointer-events: auto; user-select: text; }',

    '.cc-word { display: inline-flex; flex-direction: column; align-items: center; justify-content: flex-end; vertical-align: bottom; margin: 0 2px; position: relative; cursor: pointer; }',

    '.cc-ruby { font-size: 0.5em; line-height: 1; margin-bottom: 0px; color: rgba(255, 255, 255, 0.85); white-space: nowrap; display: block; height: 1em; overflow: hidden; }',

    '.cc-ruby:empty::before { display: none; }',

    '.cc-surface { font-size: 1em; line-height: 1.2; padding-bottom: 2px; position: relative; white-space: nowrap; }',

    '.cc-content .knowledge-point .cc-surface { position: relative; z-index: 0; cursor: pointer; border-bottom: none; padding-bottom: 0px; background-image: none; display: inline-block; }',

    '.cc-content .knowledge-point .cc-surface::before { content: ""; position: absolute; left: -2px; right: -2px; bottom: 1px; height: 0.6em; background-color: var(--marker-color, rgba(255, 255, 255, 0.5)); opacity: 0.35; z-index: -1; border-radius: 2px; transition: opacity 0.2s, height 0.2s; }',

    '.cc-container.hide-marker .knowledge-point .cc-surface::before { display: none; }',

    '.cc-content .knowledge-point:hover .cc-surface::before { opacity: 0.6; height: 0.8em; }',

    '.cc-content .active-word .cc-surface::after { content: ""; position: absolute; left: -2px; right: -2px; bottom: 0; top: 0; border: 2px solid #60a5fa; border-radius: 4px; box-shadow: 0 0 4px rgba(96, 165, 250, 0.5); pointer-events: none; }',

    '.cc-translation-line { display: block; margin-top: 2px; font-size: 0.8em; color: rgba(255, 255, 255, 0.8); border-top: none; padding-top: 0; line-height: 1.4; }',

    '.cc-translation-line.hidden { display: none; }',

    '.cc-container.hide-ruby .cc-ruby { display: none; }',
    '.cc-container.hide-ruby .cc-word { justify-content: center; vertical-align: middle; }',
    '.cc-container.hide-highlight .active-word .cc-surface::after { display: none; }',
    '.cc-container.hide-translation .cc-translation-line { display: none; }',

    '.cc-word[data-level="N1"] { --marker-color: rgba(255, 138, 128, 0.5); }',
    '.cc-word[data-level="N2"] { --marker-color: rgba(255, 209, 128, 0.5); }',
    '.cc-word[data-level="N3"] { --marker-color: rgba(255, 215, 120, 0.55); }',
    '.cc-word[data-level="N4"] { --marker-color: rgba(144, 202, 249, 0.5); }',
    '.cc-word[data-level="N5"] { --marker-color: rgba(128, 222, 234, 0.5); }',

    '.cc-toolbar { position: absolute; bottom: calc(100% + 8px); left: 50%; transform: translateX(-50%); background-color: rgba(30, 30, 35, 0.95); border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 8px; padding: 6px 10px; display: none; flex-direction: row; gap: 8px; backdrop-filter: blur(10px); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.6); z-index: 10000; pointer-events: auto; align-items: center; }',

    '.cc-toolbar.show { display: flex !important; }',

    '.cc-icon-btn { background: rgba(255, 255, 255, 0.08); border: none; color: rgba(255, 255, 255, 0.7); cursor: pointer; font-size: 14px; width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border-radius: 4px; transition: all 0.2s; }',

    '.cc-icon-btn:hover { color: #fff; background: rgba(255, 255, 255, 0.15); }',

    '.cc-icon-btn.active { color: #60a5fa; background: rgba(96, 165, 250, 0.05); }',

    '.cc-drag-btn { cursor: grab; }',
    '.cc-drag-btn:active { cursor: grabbing; }',

    '.cc-tooltip { position: fixed; z-index: 99999; background: rgba(30,28,26,0.95); border: 1px solid rgba(255,107,53,0.4); border-radius: 6px; padding: 8px 12px; max-width: 300px; font-size: 13px; color: #F5F2EB; pointer-events: none; box-shadow: 0 4px 12px rgba(0,0,0,0.5); line-height: 1.4; }',
    '.cc-tooltip .tt-surface { font-size: 16px; font-weight: 600; color: #FF6B35; }',
    '.cc-tooltip .tt-reading { font-size: 12px; color: #FFB74D; margin-left: 6px; }',
    '.cc-tooltip .tt-meaning { margin-top: 4px; color: #D4D0C9; }',
    '.cc-tooltip .tt-meta { display: flex; gap: 4px; margin-top: 4px; }',
    '.cc-tooltip .tt-tag { font-size: 10px; padding: 1px 5px; border-radius: 3px; background: rgba(255,255,255,0.1); color: #9A968F; }'
  ].join('\n');

  function hideNativeSubtitles() {
    if (document.getElementById(HIDE_NATIVE_ID)) return;
    var style = document.createElement('style');
    style.id = HIDE_NATIVE_ID;
    style.textContent = [
      '.ytp-caption-window-container, .ytp-caption-window-container * { display: none !important; opacity: 0 !important; visibility: hidden !important; }',
      '.bpx-player-subtitle-panel, .bpx-player-subtitle-panel *, .bilibili-player-video-subtitle, .bilibili-player-video-subtitle * { display: none !important; opacity: 0 !important; visibility: hidden !important; }'
    ].join('\n');
    document.head.appendChild(style);
  }

  function showNativeSubtitles() {
    var el = document.getElementById(HIDE_NATIVE_ID);
    if (el) el.remove();
  }

  function clearChildren(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function getOrCreateHost() {
    var playerContainer = document.querySelector('#shorts-player') || document.querySelector('#movie_player');
    if (!playerContainer && isBilibili()) {
      playerContainer = document.querySelector('.bpx-player-video-area')
        || document.querySelector('.bpx-player-container')
        || document.querySelector('.bilibili-player-video')
        || (document.querySelector('video') && document.querySelector('video').parentElement);
    }
    if (!playerContainer) {
      playerContainer = document.querySelector('.html5-video-container');
    }
    if (!playerContainer) return null;

    if (window.getComputedStyle(playerContainer).position === 'static') {
      playerContainer.style.position = 'relative';
    }

    var host = document.getElementById(HOST_ID);
    if (host) {
      if (host.parentElement !== playerContainer) {
        host.remove();
        shadowRoot = null;
        ccOverlay = null;
        host = null;
      }
    }

    if (!host) {
      host = document.createElement('div');
      host.id = HOST_ID;
      host.addEventListener('click', function (e) { e.stopPropagation(); }, false);
      host.addEventListener('mousedown', function (e) { e.stopPropagation(); }, false);
      host.addEventListener('mouseup', function (e) { e.stopPropagation(); }, false);
      host.addEventListener('dblclick', function (e) { e.stopPropagation(); e.preventDefault(); }, false);
      playerContainer.appendChild(host);
      shadowRoot = host.attachShadow({ mode: 'open' });
      var styleEl = document.createElement('style');
      styleEl.textContent = SHADOW_CSS;
      shadowRoot.appendChild(styleEl);
    }

    if (!shadowRoot) {
      shadowRoot = host.shadowRoot;
    }

    return host;
  }

  function renderCCOverlay() {
    if (!shadowRoot) return;

    var existing = shadowRoot.querySelector('#cc-overlay');
    if (existing) existing.remove();

    ccOverlay = document.createElement('div');
    ccOverlay.id = 'cc-overlay';
    ccOverlay.style.display = isActive ? 'block' : 'none';
    ccOverlay.addEventListener('click', function (e) { e.stopPropagation(); }, false);
    ccOverlay.addEventListener('mousedown', function (e) { e.stopPropagation(); }, false);
    ccOverlay.addEventListener('mouseup', function (e) {
      e.stopPropagation();
      if (isDragging && dragOnMouseUp) {
        dragOnMouseUp();
      }
    }, false);
    ccOverlay.addEventListener('dblclick', function (e) { e.stopPropagation(); e.preventDefault(); }, false);

    var containerClasses = 'cc-container';
    if (!showRuby) containerClasses += ' hide-ruby';
    if (!showTranslation) containerClasses += ' hide-translation';
    if (!showHighlight) containerClasses += ' hide-highlight';
    if (!showMarker) containerClasses += ' hide-marker';

    var toolbar = document.createElement('div');
    toolbar.className = 'cc-toolbar';
    toolbar.id = 'cc-toolbar';

    var btnMore = document.createElement('button');
    btnMore.className = 'cc-icon-btn cc-drag-btn';
    btnMore.id = 'btn-drag';
    btnMore.title = 'Drag to Move';
    btnMore.textContent = '···';

    toolbar.appendChild(btnMore);

    var contentEl = document.createElement('div');
    contentEl.className = 'cc-content';
    contentEl.id = 'cc-text-area';
    contentEl.style.fontSize = ccFontSize + 'px';
    contentEl.textContent = 'Waiting for text...';

    var containerEl = document.createElement('div');
    containerEl.className = containerClasses;
    containerEl.appendChild(toolbar);
    containerEl.appendChild(contentEl);

    ccOverlay.appendChild(containerEl);
    shadowRoot.appendChild(ccOverlay);

    ccContainer = containerEl;
    ccTextArea = containerEl.querySelector('#cc-text-area');
    ccToolbar = containerEl.querySelector('#cc-toolbar');

    bindCCEvents();
  }

  function bindCCEvents() {
    if (!ccOverlay) return;

    var dragHandle = ccOverlay.querySelector('#btn-drag');
    var toolbar = ccOverlay.querySelector('#cc-toolbar');
    var container = ccOverlay.querySelector('.cc-container');

    var toolbarHideTimeout = null;

    ccOverlay.addEventListener('mouseenter', function () {
      if (toolbarHideTimeout) { clearTimeout(toolbarHideTimeout); toolbarHideTimeout = null; }
      if (toolbar) toolbar.classList.add('show');
    });

    ccOverlay.addEventListener('mouseleave', function () {
      toolbarHideTimeout = setTimeout(function () {
        if (toolbar) toolbar.classList.remove('show');
        toolbarHideTimeout = null;
      }, 500);
    });

    if (dragHandle) {
      dragHandle.addEventListener('mousedown', function (e) {
        isDragging = false;
        dragStartX = e.clientX;
        dragStartY = e.clientY;

        var rect = ccOverlay.getBoundingClientRect();
        var parentRect = ccOverlay.offsetParent ? ccOverlay.offsetParent.getBoundingClientRect() : { left: 0, top: 0 };
        dragInitialLeft = rect.left - parentRect.left;
        dragInitialTop = rect.top - parentRect.top;

        ccOverlay.style.left = dragInitialLeft + 'px';
        ccOverlay.style.top = dragInitialTop + 'px';
        ccOverlay.style.transform = 'none';

        dragOnMouseMove = function (e) {
          var dx = e.clientX - dragStartX;
          var dy = e.clientY - dragStartY;
          if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
            if (!isDragging) { isDragging = true; if (toolbar) toolbar.classList.remove('show'); }
          }
          if (isDragging) {
            e.preventDefault();
            ccOverlay.style.left = (dragInitialLeft + dx) + 'px';
            ccOverlay.style.top = (dragInitialTop + dy) + 'px';
          }
        };

        dragOnMouseUp = function () {
          document.removeEventListener('mousemove', dragOnMouseMove);
          document.removeEventListener('mouseup', dragOnMouseUp);
          if (isDragging) {
            var parent = ccOverlay.offsetParent;
            if (parent) {
              var pWidth = parent.clientWidth;
              var pHeight = parent.clientHeight;
              var currentLeft = ccOverlay.offsetLeft;
              var currentTop = ccOverlay.offsetTop;
              ccOverlay.style.left = (currentLeft / pWidth * 100) + '%';
              ccOverlay.style.top = (currentTop / pHeight * 100) + '%';
            }
          }
          isDragging = false;
          dragOnMouseMove = null;
          dragOnMouseUp = null;
        };

        document.addEventListener('mousemove', dragOnMouseMove);
        document.addEventListener('mouseup', dragOnMouseUp);
      });
    }

  }

  function updateCCOverlayContent(timeMs) {
    if (!isActive || !ccTextArea) return;
    if (!subtitleData || !subtitleData.lines) {
      console.warn('[LRC Toolkit CC] No subtitle data yet, timeMs:', timeMs);
      return;
    }
    if (subtitleData.lines.length === 0) {
      console.warn('[LRC Toolkit CC] Empty subtitle data');
      return;
    }

    var idx = -1;
    for (var i = subtitleData.lines.length - 1; i >= 0; i--) {
      if (timeMs >= subtitleData.lines[i].tStartMs) { idx = i; break; }
    }
    if (idx === -1) {
      if (currentLineIndex !== -1) {
        // 仅在状态变化时更新 DOM，避免每 100ms 重复创建
        currentLineIndex = -1;
        ccTextArea.textContent = '';
        if (timeMs < subtitleData.lines[0].tStartMs) {
          var waitingEl = document.createElement('div');
          waitingEl.style.cssText = 'color: #888; font-size: 14px; text-align: center;';
          waitingEl.textContent = '字幕尚未开始...';
          ccTextArea.appendChild(waitingEl);
        }
      }
      return;
    }

    if (idx !== currentLineIndex) {
      var line = subtitleData.lines[idx];
      currentLineIndex = idx;
      while (ccTextArea.firstChild) ccTextArea.removeChild(ccTextArea.firstChild);

      var jpLine = document.createElement('div');
      jpLine.className = 'cc-jp-line';

      if (line.words && Array.isArray(line.words)) {
        line.words.forEach(function (word, wIdx) {
          var isKP = (word.isVocab || word.is_vocab) ? 'knowledge-point' : '';
          var meaning = word.vocabMeaning || word.vocab_meaning || word.meaning || '';
          var level = word.vocabLevel || word.vocab_level || word.jlpt || '';
          var prototype = word.dictionaryForm || word.prototype || word.surface;
          var reading = word.readingForm || word.reading || '';

          var wordSpan = document.createElement('span');
          wordSpan.className = 'cc-word' + (isKP ? ' ' + isKP : '');
          wordSpan.setAttribute('data-meaning', meaning);
          wordSpan.setAttribute('data-level', level ? level.toUpperCase() : '');
          wordSpan.setAttribute('data-prototype', prototype);
          wordSpan.setAttribute('data-surface', word.surface);
          wordSpan.setAttribute('data-start', word.tStartMs || 0);
          wordSpan.setAttribute('data-end', word.tEndMs || 0);

          var rubySpan = document.createElement('span');
          rubySpan.className = 'cc-ruby';
          if (showRuby && reading && reading !== word.surface) {
            rubySpan.textContent = reading;
          }

          var surfaceSpan = document.createElement('span');
          surfaceSpan.className = 'cc-surface';
          surfaceSpan.textContent = word.surface;

          wordSpan.appendChild(rubySpan);
          wordSpan.appendChild(surfaceSpan);
          jpLine.appendChild(wordSpan);

          var pos0 = Array.isArray(word.partOfSpeech) ? word.partOfSpeech[0] : (word.partOfSpeech || '');
          if ((pos0 === 'EN' || pos0 === 'Punctuation') && wIdx < line.words.length - 1) {
            jpLine.appendChild(document.createTextNode(' '));
          }
        });
      } else {
        var wordSpan = document.createElement('span');
        wordSpan.className = 'cc-word';
        var surfaceSpan = document.createElement('span');
        surfaceSpan.className = 'cc-surface';
        surfaceSpan.textContent = line.text || '';
        wordSpan.appendChild(surfaceSpan);
        jpLine.appendChild(wordSpan);
      }

      ccTextArea.appendChild(jpLine);

      if (line.translation) {
        var firstLine = line.translation.split('\n')[0];
        var transDiv = document.createElement('div');
        transDiv.className = 'cc-translation-line' + (!showTranslation ? ' hidden' : '');
        transDiv.textContent = firstLine;
        ccTextArea.appendChild(transDiv);
      }

      ccTextArea.dataset.lineIndex = idx;

      var newWords = ccTextArea.querySelectorAll('.cc-word');
      newWords.forEach(function (el) {
        el.style.cursor = 'pointer';

        el.addEventListener('click', function (e) {
          e.preventDefault();
          var startMs = parseInt(el.dataset.start);
          if (!isNaN(startMs)) {
            var player = getPlayer();
            if (player) {
              if (player.seekTo) player.seekTo(startMs / 1000, true);
              if (player.playVideo) player.playVideo();
            }
          }
        });

        if (el.classList.contains('knowledge-point') || el.dataset.meaning) {
          el.addEventListener('mouseenter', function () {
            highlightSameWords(el, true);
          });
          el.addEventListener('mouseleave', function () {
            highlightSameWords(el, false);
          });
        }
      });

    }

    var line = subtitleData.lines[idx];
    var words = ccTextArea.querySelectorAll('.cc-word');
    var lineWords = line.words || [];

    words.forEach(function (span, wIdx) {
      var word = lineWords[wIdx];
      if (!word) return;

      var wStart = word.tStartMs || 0;
      var nextWord = lineWords[wIdx + 1];
      var wEnd = word.tEndMs || (nextWord ? nextWord.tStartMs : (wStart + 1000));

      if (timeMs >= wStart && timeMs < wEnd) {
        span.classList.add('active-word');
      } else {
        span.classList.remove('active-word');
      }
    });
  }

  var tooltipEl = null;

  function showTooltipForWord(el, dictResult) {
    removeTooltip();
    if (!dictResult || !shadowRoot) return;

    tooltipEl = document.createElement('div');
    tooltipEl.className = 'cc-tooltip';

    var wrapper = document.createElement('div');
    wrapper.style.lineHeight = '1.4';

    var reading = dictResult.reading || el.dataset.reading || '';
    var prototype = el.dataset.prototype || '';
    var surface = el.dataset.surface || '';
    var pos = el.dataset.pos || '';
    var showReadingLine = false;

    if (reading) {
      if (pos === 'EN') {
        showReadingLine = true;
      } else {
        var cleanProto = prototype.replace(/[。.、，,？！?!]/g, '');
        var cleanSurface = surface.replace(/[。.、，,？！?!]/g, '');
        if (cleanProto !== cleanSurface) showReadingLine = true;
      }
    }

    if (showReadingLine) {
      var readingDiv = document.createElement('div');
      readingDiv.style.cssText = 'font-size: 1.1em; color: #FFD700;';
      if (pos === 'EN') {
        readingDiv.textContent = reading;
      } else {
        readingDiv.textContent = prototype;
      }
      wrapper.appendChild(readingDiv);
    }

    var meaning = dictResult.meaning || '';
    var level = dictResult.level || el.dataset.level || '';
    var meaningDiv = document.createElement('div');
    meaningDiv.style.cssText = 'font-size: 1em; color: white;';
    if (level) {
      meaningDiv.textContent = '\u3010' + level + '\u30FB' + meaning + '\u3011';
    } else {
      meaningDiv.textContent = '\u3010' + meaning + '\u3011';
    }
    wrapper.appendChild(meaningDiv);

    tooltipEl.appendChild(wrapper);
    shadowRoot.appendChild(tooltipEl);

    var rect = el.getBoundingClientRect();
    var hostRect = document.getElementById(HOST_ID).getBoundingClientRect();
    var top = rect.top - hostRect.top - tooltipEl.offsetHeight - 8;
    if (top < 0) top = rect.bottom - hostRect.top + 8;
    var left = rect.left - hostRect.left + rect.width / 2 - tooltipEl.offsetWidth / 2;
    if (left < 4) left = 4;
    if (left + tooltipEl.offsetWidth > hostRect.width - 4) {
      left = hostRect.width - tooltipEl.offsetWidth - 4;
    }
    tooltipEl.style.top = top + 'px';
    tooltipEl.style.left = left + 'px';
  }

  function removeTooltip() {
    if (tooltipEl) { tooltipEl.remove(); tooltipEl = null; }
  }

  function highlightSameWords(sourceEl, isActive2) {
    if (!ccTextArea) return;
    var prototype = sourceEl.dataset.prototype;
    if (!prototype) return;
    var elements = ccTextArea.querySelectorAll('.cc-word[data-prototype="' + prototype + '"]');
    elements.forEach(function (el) {
      if (isActive2) {
        el.classList.add('active-hover');
      } else {
        el.classList.remove('active-hover');
      }
    });
  }

  function getPlayer() {
    if (isBilibili()) return document.querySelector('video');
    return document.querySelector('#shorts-player') || document.querySelector('#movie_player');
  }

  function onVideoTimeUpdate() {
    if (!isActive) return;
    try {
      var player = getPlayer();
      var time = 0;
      if (player && isBilibili()) {
        time = player.currentTime || 0;
      } else if (player && player.getCurrentTime) {
        time = player.getCurrentTime();
      } else {
        var video = document.querySelector('video.html5-main-video');
        if (video && !isNaN(video.currentTime)) {
          time = video.currentTime;
        }
      }
      var newTimeMs = time * 1000;
      if (Math.abs(newTimeMs - currentTimeMs) > 30) {
        currentTimeMs = newTimeMs;
        updateCCOverlayContent(currentTimeMs);
      }
    } catch (e) {
      console.warn('[LRC Toolkit CC] Time update error:', e.message);
    }
  }

  function attachVideoListeners() {
    detachVideoListeners();
    videoEl = isBilibili() ? document.querySelector('video') : document.querySelector('video.html5-main-video');
    if (videoEl) {
      videoEl.addEventListener('timeupdate', onVideoTimeUpdate);
      videoEl.addEventListener('seeking', onVideoTimeUpdate);
    }
  }

  function detachVideoListeners() {
    if (videoEl) {
      videoEl.removeEventListener('timeupdate', onVideoTimeUpdate);
      videoEl.removeEventListener('seeking', onVideoTimeUpdate);
      videoEl = null;
    }
  }

  var pollingInterval = null;

  function startPolling() {
    stopPolling();
    attachVideoListeners();
    pollingInterval = setInterval(onVideoTimeUpdate, 100);
  }

  function stopPolling() {
    detachVideoListeners();
    if (pollingInterval) {
      clearInterval(pollingInterval);
      pollingInterval = null;
    }
  }

  function handleNavigation() {
    if (!isActive) return;
    subtitleData = null;
    currentLineIndex = -1;
    currentTimeMs = 0;
    if (ccTextArea) { while (ccTextArea.firstChild) ccTextArea.removeChild(ccTextArea.firstChild); ccTextArea.dataset.lineIndex = ''; }
    stopPolling();
    // 取消之前的导航定时器，防止多个定时器同时运行
    if (navigationTimer) { clearTimeout(navigationTimer); navigationTimer = null; }
    navigationTimer = setTimeout(function () {
      navigationTimer = null;
      if (!isActive) return;
      getOrCreateHost();
      renderCCOverlay();
      startPolling();
    }, 1500);
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window) return;
    var data = event.data;
    if (!data || !data.type) return;

    switch (data.type) {
      case 'LRC_CC_ACTIVATE':
        if (window.__lrcCCSubtitleData) {
          subtitleData = window.__lrcCCSubtitleData;
          currentLineIndex = -1;
          console.log('[LRC Toolkit CC] Subtitles loaded from window:', subtitleData?.lines?.length, 'lines');
        }
        if (isActive && subtitleData && subtitleData.lines) {
          if (ccTextArea) { ccTextArea.dataset.lineIndex = ''; }
          try {
            var player2 = getPlayer();
            if (player2 && isBilibili()) {
              currentTimeMs = (player2.currentTime || 0) * 1000;
            } else if (player2 && player2.getCurrentTime) {
              currentTimeMs = player2.getCurrentTime() * 1000;
            } else {
              var video2 = document.querySelector('video.html5-main-video');
              if (video2) currentTimeMs = video2.currentTime * 1000;
            }
          } catch (e) {}
          updateCCOverlayContent(currentTimeMs);
        } else {
          doActivate();
        }
        break;

      case 'LRC_CC_DEACTIVATE':
        console.log('[LRC Toolkit CC] Received LRC_CC_DEACTIVATE message');
        doDeactivate();
        break;

      case 'LRC_CC_SET_SUBTITLES':
        subtitleData = data.subtitles;
        currentLineIndex = -1;
        if (ccTextArea) { ccTextArea.dataset.lineIndex = ''; }
        if (isActive) {
          try {
            var player = getPlayer();
            if (player && isBilibili()) {
              currentTimeMs = (player.currentTime || 0) * 1000;
            } else if (player && player.getCurrentTime) {
              currentTimeMs = player.getCurrentTime() * 1000;
            } else {
              var video = document.querySelector('video.html5-main-video');
              if (video) currentTimeMs = video.currentTime * 1000;
            }
          } catch (e) {}
          updateCCOverlayContent(currentTimeMs);
        }
        console.log('[LRC Toolkit CC] Subtitles set:', subtitleData?.lines?.length, 'lines, timeMs:', currentTimeMs);
        break;

      case 'LRC_CC_SET_TIME':
        currentTimeMs = data.timeMs;
        if (isActive) updateCCOverlayContent(currentTimeMs);
        break;

      case 'LRC_CC_UPDATE_SETTINGS':
        if (data.settings) {
          if (data.settings.showReading !== undefined) showRuby = data.settings.showReading;
          if (data.settings.showVocab !== undefined) showMarker = data.settings.showVocab;
          if (data.settings.showPosColor !== undefined) showHighlight = data.settings.showPosColor;
          if (data.settings.fontSize !== undefined) ccFontSize = data.settings.fontSize;
          if (data.settings.fullscreenFontSize !== undefined) ccFullscreenFontSize = data.settings.fullscreenFontSize;
        }
        if (ccContainer) {
          ccContainer.classList.toggle('hide-ruby', !showRuby);
          ccContainer.classList.toggle('hide-marker', !showMarker);
          ccContainer.classList.toggle('hide-highlight', !showHighlight);
        }
        if (ccTextArea) ccTextArea.style.fontSize = ccFontSize + 'px';
        break;

      case 'LRC_LOOKUP_RESULT':
        break;
    }
  });

  var urlCheckInterval = setInterval(function () {
    if (!isActive) return;
    var player = getPlayer();
    if (player && !videoEl) {
      attachVideoListeners();
    }
  }, 3000);

  // 保存定时器引用以便清理
  var navigationTimer = null;
  // 保存 document click 监听器引用以便清理
  var documentClickHandler = null;

  console.log('[LRC Toolkit] PageScript ready (Shadow DOM + HTML CC replica)');

  var ccBtnObserver = null;

  var CC_BTN_HOST_ID = 'lrc-cc-btn-host';

  function waitForElement(selector, timeout) {
    return new Promise(function (resolve) {
      var el = document.querySelector(selector);
      if (el) { resolve(el); return; }
      var observer = new MutationObserver(function () {
        var el = document.querySelector(selector);
        if (el) { observer.disconnect(); resolve(el); }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      if (timeout) {
        setTimeout(function () { observer.disconnect(); resolve(null); }, timeout);
      }
    });
  }

  function injectCCButton() {
    var existingHost = document.getElementById(CC_BTN_HOST_ID);
    if (existingHost) return existingHost;

    var controls = document.querySelector('.ytp-right-controls');
    if (!controls && isBilibili()) {
      controls = document.querySelector('.bpx-player-control-bottom-right')
        || document.querySelector('.bpx-player-control-bottom')
        || document.querySelector('.bilibili-player-video-control-bottom-right');
    }
    if (!controls) return null;

    var host = document.createElement('div');
    host.id = CC_BTN_HOST_ID;
    host.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;height:100%;';

    var shadow = host.attachShadow({ mode: 'open' });

    var style = document.createElement('style');
    style.textContent = [
      ':host { all: initial; display: inline-flex; align-items: center; justify-content: center; vertical-align: middle; height: 100%; position: relative; }',
      '.cc-btn { width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; cursor: pointer; opacity: 0.9; transition: opacity 0.2s, filter 0.2s; border: none; background: none; padding: 0; outline: none; }',
      '.cc-btn:hover { opacity: 1; }',
      '.cc-btn.active { opacity: 1; filter: drop-shadow(0 0 4px rgba(96, 165, 250, 0.6)); }',
      '.cc-btn svg { fill: none; stroke: white; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }',
      '.cc-popup { display: none; position: absolute; bottom: 48px; right: -8px; width: 200px; background: rgba(28,28,30,0.95); border-radius: 10px; padding: 8px 0; box-shadow: 0 8px 24px rgba(0,0,0,0.5); z-index: 9999; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }',
      '.cc-popup.show { display: block; }',
      '.cc-popup-row { display: flex; align-items: center; justify-content: space-between; padding: 6px 14px; color: #e0e0e0; font-size: 13px; }',
      '.cc-popup-row:hover { background: rgba(255,255,255,0.08); }',
      '.cc-popup-divider { height: 1px; background: rgba(255,255,255,0.12); margin: 4px 10px; }',
      '.cc-popup-label { color: #ccc; }',
      '.cc-popup-slider-row { padding: 4px 14px 8px; }',
      '.cc-popup-slider-row .cc-popup-label { display: block; margin-bottom: 4px; font-size: 12px; color: #999; }',
      '.cc-popup-slider { width: 100%; height: 4px; -webkit-appearance: none; appearance: none; background: rgba(255,255,255,0.2); border-radius: 2px; outline: none; }',
      '.cc-popup-slider::-webkit-slider-thumb { -webkit-appearance: none; width: 14px; height: 14px; border-radius: 50%; background: #60A5FA; cursor: pointer; }',
      '.cc-toggle { position: relative; width: 32px; height: 18px; display: inline-block; }',
      '.cc-toggle input { opacity: 0; width: 0; height: 0; }',
      '.cc-toggle-track { position: absolute; cursor: pointer; top: 0; left: 0; right: 0; bottom: 0; background: rgba(255,255,255,0.2); transition: .25s; border-radius: 18px; }',
      '.cc-toggle-track:before { position: absolute; content: ""; height: 14px; width: 14px; left: 2px; bottom: 2px; background: white; transition: .25s; border-radius: 50%; }',
      '.cc-toggle input:checked + .cc-toggle-track { background: #60A5FA; }',
      '.cc-toggle input:checked + .cc-toggle-track:before { transform: translateX(14px); }'
    ].join('\n');
    shadow.appendChild(style);

    var btn = document.createElement('button');
    btn.className = 'cc-btn';
    btn.title = 'LRC CC 字幕';

    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');

    var rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', '2');
    rect.setAttribute('y', '4');
    rect.setAttribute('width', '20');
    rect.setAttribute('height', '14');
    rect.setAttribute('rx', '2');

    var line1 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line1.setAttribute('x1', '8');
    line1.setAttribute('y1', '12');
    line1.setAttribute('x2', '16');
    line1.setAttribute('y2', '12');

    var line2 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line2.setAttribute('x1', '10');
    line2.setAttribute('y1', '15');
    line2.setAttribute('x2', '14');
    line2.setAttribute('y2', '15');

    svg.appendChild(rect);
    svg.appendChild(line1);
    svg.appendChild(line2);
    btn.appendChild(svg);

    var popup = document.createElement('div');
    popup.className = 'cc-popup';

    function makeToggleRow(label, id, checked) {
      var row = document.createElement('div');
      row.className = 'cc-popup-row';
      var lbl = document.createElement('span');
      lbl.className = 'cc-popup-label';
      lbl.textContent = label;
      var toggle = document.createElement('label');
      toggle.className = 'cc-toggle';
      var input = document.createElement('input');
      input.type = 'checkbox';
      input.id = id;
      input.checked = checked;
      var track = document.createElement('span');
      track.className = 'cc-toggle-track';
      toggle.appendChild(input);
      toggle.appendChild(track);
      row.appendChild(lbl);
      row.appendChild(toggle);
      return row;
    }

    popup.appendChild(makeToggleRow('翻译', 'cc-opt-translation', showTranslation));
    popup.appendChild(makeToggleRow('假名标注', 'cc-opt-ruby', showRuby));
    popup.appendChild(makeToggleRow('生词标记', 'cc-opt-marker', showMarker));
    popup.appendChild(makeToggleRow('词性底色', 'cc-opt-highlight', showHighlight));

    var divider = document.createElement('div');
    divider.className = 'cc-popup-divider';
    popup.appendChild(divider);

    var centerRow = document.createElement('div');
    centerRow.className = 'cc-popup-row';
    centerRow.style.cursor = 'pointer';
    var centerLabel = document.createElement('span');
    centerLabel.className = 'cc-popup-label';
    centerLabel.textContent = '居中';
    centerRow.appendChild(centerLabel);
    centerRow.addEventListener('click', function (e) {
      e.stopPropagation();
      if (ccOverlay) {
        ccOverlay.style.left = '50%';
        ccOverlay.style.transform = 'translateX(-50%)';
      }
    });
    popup.appendChild(centerRow);

    var divider2 = document.createElement('div');
    divider2.className = 'cc-popup-divider';
    popup.appendChild(divider2);

    var sliderRow = document.createElement('div');
    sliderRow.className = 'cc-popup-slider-row';
    var sliderLabel = document.createElement('span');
    sliderLabel.className = 'cc-popup-label';
    sliderLabel.textContent = '字号 ' + ccFontSize + 'px';
    sliderLabel.id = 'cc-opt-size-label';
    var slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'cc-popup-slider';
    slider.min = '12';
    slider.max = '36';
    slider.step = '1';
    slider.value = String(ccFontSize);
    slider.id = 'cc-opt-size';
    sliderRow.appendChild(sliderLabel);
    sliderRow.appendChild(slider);
    popup.appendChild(sliderRow);

    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      e.preventDefault();
      e.stopImmediatePropagation();
      if (isActive) {
        doDeactivate();
        window.postMessage({ type: 'LRC_CC_DEACTIVATE_REQUEST' }, '*');
      } else {
        doActivate();
        window.postMessage({ type: 'LRC_CC_ACTIVATE_REQUEST' }, '*');
      }
    });

    btn.addEventListener('contextmenu', function (e) {
      e.stopPropagation();
      e.preventDefault();
      e.stopImmediatePropagation();
      var wasVisible = popup.classList.contains('show');
      popup.classList.toggle('show', !wasVisible);
    });

    popup.addEventListener('click', function (e) { e.stopPropagation(); });
    popup.addEventListener('mousedown', function (e) { e.stopPropagation(); });

    function syncSettings() {
      var optTrans = shadow.querySelector('#cc-opt-translation');
      var optRuby = shadow.querySelector('#cc-opt-ruby');
      var optMarker = shadow.querySelector('#cc-opt-marker');
      var optHighlight = shadow.querySelector('#cc-opt-highlight');
      var optSize = shadow.querySelector('#cc-opt-size');
      var optSizeLabel = shadow.querySelector('#cc-opt-size-label');

      if (optTrans) { showTranslation = optTrans.checked; }
      if (optRuby) { showRuby = optRuby.checked; }
      if (optMarker) { showMarker = optMarker.checked; }
      if (optHighlight) { showHighlight = optHighlight.checked; }
      if (optSize) { ccFontSize = parseInt(optSize.value); }
      if (optSizeLabel) { optSizeLabel.textContent = '字号 ' + ccFontSize + 'px'; }

      if (ccContainer) {
        ccContainer.classList.toggle('hide-translation', !showTranslation);
        ccContainer.classList.toggle('hide-ruby', !showRuby);
        ccContainer.classList.toggle('hide-marker', !showMarker);
        ccContainer.classList.toggle('hide-highlight', !showHighlight);
      }
      if (ccTextArea) ccTextArea.style.fontSize = ccFontSize + 'px';
    }

    popup.addEventListener('change', syncSettings);
    slider.addEventListener('input', syncSettings);

    // 移除旧的 document click 监听器（防止导航后累积泄漏）
    if (documentClickHandler) {
      document.removeEventListener('click', documentClickHandler);
    }
    documentClickHandler = function () {
      popup.classList.remove('show');
    };
    document.addEventListener('click', documentClickHandler);

    shadow.appendChild(btn);
    shadow.appendChild(popup);
    controls.insertBefore(host, controls.firstChild);
    console.log('[LRC Toolkit CC] Button injected into video controls');
    return host;
  }

  function doActivate() {
    if (isActive) return;
    try {
      isActive = true;
      hideNativeSubtitles();
      getOrCreateHost();
      renderCCOverlay();
      startPolling();
      // 重新启动视频监听定时器
      if (!urlCheckInterval) {
        urlCheckInterval = setInterval(function () {
          if (!isActive) return;
          var player = getPlayer();
          if (player && !videoEl) {
            attachVideoListeners();
          }
        }, 3000);
      }
      updateCCButtonState();
      if (subtitleData && subtitleData.lines && subtitleData.lines.length > 0) {
        try {
          var player = getPlayer();
          if (player && player.getCurrentTime) {
            currentTimeMs = player.getCurrentTime() * 1000;
          } else {
            var video = document.querySelector('video.html5-main-video');
            if (video) currentTimeMs = video.currentTime * 1000;
          }
        } catch (e) {}
        currentLineIndex = -1;
        updateCCOverlayContent(currentTimeMs);
      }
      window.postMessage({ type: 'LRC_CC_STATE_CHANGED', active: true }, '*');
      console.log('[LRC Toolkit CC] Activated, subtitleData:', subtitleData ? subtitleData.lines?.length : 0, 'lines, timeMs:', currentTimeMs);
    } catch (e) {
      console.error('[LRC Toolkit CC] Activate failed:', e);
      isActive = false;
      showNativeSubtitles();
    }
  }

  function doDeactivate() {
    if (!isActive) return;
    isActive = false;
    try {
      showNativeSubtitles();
      var host = document.getElementById(HOST_ID);
      if (host) host.remove();
      shadowRoot = null;
      ccOverlay = null;
      ccTextArea = null;
      ccContainer = null;
      ccToolbar = null;
      stopPolling();
      // 清理导航定时器
      if (navigationTimer) { clearTimeout(navigationTimer); navigationTimer = null; }
      // 清理定时检查
      if (urlCheckInterval) { clearInterval(urlCheckInterval); urlCheckInterval = null; }
      // 清理 document click 监听器
      if (documentClickHandler) { document.removeEventListener('click', documentClickHandler); documentClickHandler = null; }
      // 释放字幕数据
      subtitleData = null;
      currentLineIndex = -1;
      currentTimeMs = 0;
      updateCCButtonState();
      window.postMessage({ type: 'LRC_CC_STATE_CHANGED', active: false }, '*');
      console.log('[LRC Toolkit CC] Deactivated');
    } catch (e) {
      console.error('[LRC Toolkit CC] Deactivate error:', e);
    }
  }

  function updateCCButtonState() {
    var host = document.getElementById(CC_BTN_HOST_ID);
    if (!host) return;
    var shadow = host.shadowRoot;
    if (!shadow) return;
    var btn = shadow.querySelector('.cc-btn');
    if (!btn) return;
    if (isActive) {
      btn.classList.add('active');
      btn.title = 'LRC CC 字幕（开启）';
    } else {
      btn.classList.remove('active');
      btn.title = 'LRC CC 字幕（关闭）';
    }
  }

  async function initCCButton() {
    var controls = await waitForElement(isBilibili() ? '.bpx-player-control-bottom-right, .bpx-player-control-bottom, .bilibili-player-video-control-bottom-right' : '.ytp-right-controls', 15000);
    if (!controls) {
      console.warn('[LRC Toolkit CC] player controls not found within timeout');
      return;
    }
    injectCCButton();
  }

  function cleanupCCButton() {
    if (ccBtnObserver) {
      ccBtnObserver.disconnect();
      ccBtnObserver = null;
    }
    var host = document.getElementById(CC_BTN_HOST_ID);
    if (host) host.remove();
  }

  window.addEventListener('yt-navigate-finish', function () {
    console.log('[LRC Toolkit CC] Navigation detected');
    handleNavigation();
    cleanupCCButton();
    setTimeout(initCCButton, 500);
  });

  window.__lrcInitCCButton = initCCButton;

  initCCButton();
})();
