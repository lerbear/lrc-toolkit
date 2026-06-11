document.addEventListener('DOMContentLoaded', () => {
  const tokenizeInput = document.getElementById('tokenize-input');
  const tokenizeResult = document.getElementById('tokenize-result');
  const btnTokenize = document.getElementById('btn-tokenize');
  const btnPreset1 = document.getElementById('btn-tokenize-preset1');
  const btnPreset2 = document.getElementById('btn-tokenize-preset2');
  const btnFetchSubtitles = document.getElementById('btn-fetch-subtitles');
  const subtitleInfo = document.getElementById('subtitle-info');
  const subtitleTracks = document.getElementById('subtitle-tracks');
  const formatCompare = document.getElementById('format-compare');
  const formatResult = document.getElementById('format-result');
  const btnFmtSrv1 = document.getElementById('btn-fmt-srv1');
  const btnFmtSrv3 = document.getElementById('btn-fmt-srv3');
  const btnFmtJson3 = document.getElementById('btn-fmt-json3');

  let currentTrackUrl = null;
  let currentTrackLang = null;

  const testTokenizer = document.getElementById('test-tokenizer');
  const testSubtitles = document.getElementById('test-subtitles');
  const testOffscreen = document.getElementById('test-offscreen');

  const dictStatus = document.getElementById('dict-status');
  const dictProgress = document.getElementById('dict-progress');
  const dictProgressFill = document.getElementById('dict-progress-fill');
  const dictProgressText = document.getElementById('dict-progress-text');
  const btnDownloadDict = document.getElementById('btn-download-dict');
  const btnClearDict = document.getElementById('btn-clear-dict');
  const dictCacheInfo = document.getElementById('dict-cache-info');
  const dictCacheSize = document.getElementById('dict-cache-size');
  const dictCacheSource = document.getElementById('dict-cache-source');

  checkOffscreenStatus();
  updateDictUI();

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === 'DICT_DOWNLOAD_PROGRESS') {
      dictProgress.style.display = 'block';
      dictProgressFill.style.width = message.progress + '%';
      dictProgressFill.textContent = message.progress + '%';
      const receivedMB = (message.receivedBytes / 1024 / 1024).toFixed(1);
      const totalMB = (message.totalBytes / 1024 / 1024).toFixed(1);
      dictProgressText.textContent = `${receivedMB} MB / ${totalMB} MB`;
    }
  });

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
        dictStatus.innerHTML = `<span style="color:#00c853;">✅ 分词引擎就绪</span> <span style="color:#aaa;font-size:12px;">(${sourceText})</span>`;
        btnDownloadDict.style.display = 'none';
        btnClearDict.style.display = 'inline-block';
      } else {
        dictStatus.innerHTML = `<span style="color:#ff9100;">⏳ 字典未加载</span> <span style="color:#aaa;font-size:12px;">点击下方按钮下载</span>`;
        btnDownloadDict.style.display = 'inline-block';
        btnClearDict.style.display = 'none';
      }

      if (cacheResp && cacheResp.cached) {
        dictCacheInfo.style.display = 'flex';
        dictCacheSize.textContent = `缓存: ${cacheResp.sizeMB} MB`;
        dictCacheSource.textContent = '';
      } else {
        dictCacheInfo.style.display = 'none';
      }
    } catch (e) {
      dictStatus.innerHTML = `<span style="color:#ff1744;">❌ 状态检查失败</span>`;
    }
  }

  btnDownloadDict.addEventListener('click', async () => {
    btnDownloadDict.disabled = true;
    btnDownloadDict.textContent = '下载中...';
    dictProgress.style.display = 'block';
    dictProgressFill.style.width = '0%';
    dictProgressFill.textContent = '0%';
    dictProgressText.textContent = '准备下载...';
    dictStatus.innerHTML = `<span style="color:#ff9100;">⏳ 正在下载字典...</span>`;

    try {
      await chrome.runtime.sendMessage({ type: 'INIT_DICT' });
      dictProgress.style.display = 'none';
      await updateDictUI();
      checkOffscreenStatus();
    } catch (e) {
      dictStatus.innerHTML = `<span style="color:#ff1744;">❌ 下载失败: ${e.message}</span>`;
      btnDownloadDict.disabled = false;
      btnDownloadDict.textContent = '重试下载';
    }
  });

  btnClearDict.addEventListener('click', async () => {
    if (!confirm('确定要清理字典缓存吗？清理后需要重新下载才能使用分词功能。')) return;

    try {
      await chrome.runtime.sendMessage({ type: 'CLEAR_CACHE' });
      dictStatus.innerHTML = `<span style="color:#aaa;">缓存已清理</span>`;
      btnClearDict.style.display = 'none';
      btnDownloadDict.style.display = 'inline-block';
      btnDownloadDict.disabled = false;
      btnDownloadDict.textContent = '下载字典（~207MB）';
      dictCacheInfo.style.display = 'none';
      testTokenizer.textContent = '❌ 未加载';
      testTokenizer.className = 'status fail';
    } catch (e) {
      dictStatus.innerHTML = `<span style="color:#ff1744;">清理失败: ${e.message}</span>`;
    }
  });

  async function checkOffscreenStatus() {
    try {
      const response = await chrome.runtime.sendMessage({ type: 'CHECK_STATUS' });
      if (response && response.ready) {
        testTokenizer.textContent = '✅ 就绪';
        testTokenizer.className = 'status ok';
        testOffscreen.textContent = '✅ 就绪';
        testOffscreen.className = 'status ok';
      } else {
        testTokenizer.textContent = '⏳ 加载中';
        testTokenizer.className = 'status loading';
        testOffscreen.textContent = '⏳ 加载中';
        testOffscreen.className = 'status loading';
        setTimeout(checkOffscreenStatus, 1000);
      }
    } catch (e) {
      testTokenizer.textContent = '❌ 失败';
      testTokenizer.className = 'status fail';
      testOffscreen.textContent = '❌ 失败';
      testOffscreen.className = 'status fail';
    }
  }

  btnTokenize.addEventListener('click', async () => {
    const text = tokenizeInput.value.trim();
    if (!text) return;

    btnTokenize.disabled = true;
    btnTokenize.textContent = '分词中...';

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'TOKENIZE',
        text: text
      });

      if (response && (response.morphemes || response.tokens)) {
        const morphemes = response.morphemes || response.tokens;
        renderMorphemes(morphemes);
        testTokenizer.textContent = '✅ 通过';
        testTokenizer.className = 'status ok';
      } else if (response && response.error) {
        tokenizeResult.style.display = 'block';
        tokenizeResult.innerHTML = `<span class="error">Error: ${response.error}</span>`;
        testTokenizer.textContent = '❌ 失败';
        testTokenizer.className = 'status fail';
      }
    } catch (e) {
      tokenizeResult.style.display = 'block';
      tokenizeResult.innerHTML = `<span class="error">Communication error: ${e.message}</span>`;
    }

    btnTokenize.disabled = false;
    btnTokenize.textContent = '分词';
  });

  btnPreset1.addEventListener('click', () => {
    tokenizeInput.value = '大いなる愛の前に全ては巡り来る 星空の彼方に約束された場所';
  });

  btnPreset2.addEventListener('click', () => {
    tokenizeInput.value = '走った 走ります 食べたくない 飲ませられた 行ける 見られません';
  });

  function renderMorphemes(morphemes) {
    tokenizeResult.style.display = 'block';
    let html = `<div style="margin-bottom:4px;color:#888">共 ${morphemes.length} 个词素</div>`;
    for (const m of morphemes) {
      const posStr = Array.isArray(m.partOfSpeech) ? m.partOfSpeech.join('/') : (m.partOfSpeech || m.pos || '');
      const dictFormHtml = (m.dictionaryForm || m.basic_form || '') !== m.surface
        ? `<span class="dict-form">→${m.dictionaryForm || m.basic_form || ''}</span>`
        : '';
      html += `<div class="morpheme-row">
        <span class="surface">${m.surface}</span>
        <span class="reading">${m.readingForm || m.reading || ''}</span>
        <span class="pos">${posStr}</span>
        ${dictFormHtml}
      </div>`;
    }
    tokenizeResult.innerHTML = html;
  }

  btnFetchSubtitles.addEventListener('click', async () => {
    btnFetchSubtitles.disabled = true;
    btnFetchSubtitles.textContent = '获取中...';

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

      if (!tab || !tab.url || !tab.url.includes('youtube.com')) {
        subtitleInfo.style.display = 'block';
        subtitleInfo.innerHTML = '<span class="error">请先打开一个 YouTube 视频页面</span>';
        testSubtitles.textContent = '❌ 非YouTube';
        testSubtitles.className = 'status fail';
        btnFetchSubtitles.disabled = false;
        btnFetchSubtitles.textContent = '获取当前视频字幕';
        return;
      }

      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: 'MAIN',
        func: () => {
          if (typeof window.__LRC_TOOLKIT_EXTRACT_SUBTITLES === 'function') {
            return window.__LRC_TOOLKIT_EXTRACT_SUBTITLES();
          }

          const videoId = new URLSearchParams(window.location.search).get('v');
          if (!videoId) {
            const m = window.location.pathname.match(/\/shorts\/([a-zA-Z0-9_-]+)/);
            if (m) return { error: 'Shorts not fully supported yet, try a regular video.' };
            return { error: 'Cannot find video ID. Make sure you are on a YouTube video page.' };
          }

          if (typeof ytInitialPlayerResponse !== 'undefined') {
            const captions = ytInitialPlayerResponse?.captions?.playerCaptionsTracklistRenderer;
            if (captions?.captionTracks?.length) {
              return {
                source: 'global_var',
                videoId: videoId,
                title: ytInitialPlayerResponse?.videoDetails?.title || '',
                tracks: captions.captionTracks.map(t => ({
                  languageCode: t.languageCode || '',
                  name: t.name?.simpleText || '',
                  url: t.baseUrl || '',
                  kind: t.kind || ''
                }))
              };
            }
          }

          const scripts = document.querySelectorAll('script');
          for (const script of scripts) {
            const text = script.textContent || '';
            if (!text.includes('captionTracks')) continue;
            const match = text.match(/"captionTracks"\s*:\s*(\[[\s\S]*?\])/);
            if (!match) continue;
            try {
              const tracks = JSON.parse(match[1]);
              if (tracks && tracks.length > 0) {
                return {
                  source: 'script_tag',
                  videoId: videoId,
                  title: '',
                  tracks: tracks.map(t => ({
                    languageCode: t.languageCode || '',
                    name: t.name?.simpleText || '',
                    url: t.baseUrl || '',
                    kind: t.kind || ''
                  }))
                };
              }
            } catch (e) { /* skip */ }
          }

          return { error: 'No caption tracks found. Try refreshing the YouTube page (F5).' };
        }
      });

      if (results && results[0] && results[0].result) {
        const data = results[0].result;
        if (data.error) {
          subtitleInfo.style.display = 'block';
          subtitleInfo.innerHTML = `<span class="error">${data.error}</span>`;
          testSubtitles.textContent = '❌ 失败';
          testSubtitles.className = 'status fail';
        } else {
          subtitleInfo.style.display = 'block';
          subtitleInfo.innerHTML = `视频: ${data.title}\nID: ${data.videoId}\n字幕轨道数: ${data.tracks.length}\n提取方式: ${data.source || 'scripting_api'}`;
          testSubtitles.textContent = '✅ 通过';
          testSubtitles.className = 'status ok';

          subtitleTracks.innerHTML = '';
          for (const track of data.tracks) {
            const div = document.createElement('div');
            div.className = 'subtitle-track';
            div.innerHTML = `<span class="lang">${track.languageCode}</span> <span class="name">${track.name} ${track.kind ? '(' + track.kind + ')' : ''}</span>`;
            div.addEventListener('click', () => {
              currentTrackUrl = track.url;
              currentTrackLang = track.languageCode;
              formatCompare.style.display = 'block';
              fetchAndDisplaySubtitle(track.url, track.languageCode);
            });
            subtitleTracks.appendChild(div);
          }
        }
      }
    } catch (e) {
      subtitleInfo.style.display = 'block';
      subtitleInfo.innerHTML = `<span class="error">${e.message}</span>`;
      testSubtitles.textContent = '❌ 失败';
      testSubtitles.className = 'status fail';
    }

    btnFetchSubtitles.disabled = false;
    btnFetchSubtitles.textContent = '获取当前视频字幕';
  });

  async function fetchAndDisplaySubtitle(url, lang) {
    try {
      const jsonUrl = url + (url.includes('?') ? '&' : '?') + 'fmt=json3';
      const response = await fetch(jsonUrl);
      const data = await response.json();

      const lines = [];
      if (data.events) {
        for (const event of data.events) {
          if (!event.segs) continue;
          const text = event.segs.map(s => s.utf8 || '').join('').trim();
          if (!text) continue;
          const startSec = event.tStartMs ? (event.tStartMs / 1000).toFixed(2) : '';
          const durSec = event.dDurationMs ? (event.dDurationMs / 1000).toFixed(2) : '';
          lines.push({ start: startSec, dur: durSec, text });
        }
      }

      subtitleInfo.style.display = 'block';
      subtitleInfo.innerHTML = `字幕格式: JSON3\n语言: ${lang}\n行数: ${lines.length}\n\n` +
        lines.slice(0, 15).map(l => `[${l.start}s] ${l.text}`).join('\n') +
        (lines.length > 15 ? `\n... 共 ${lines.length} 行` : '');

      if (lang === 'ja' && lines.length > 0) {
        const sampleText = lines.slice(0, 5).map(l => l.text).join(' ');
        tokenizeInput.value = sampleText;
      }
    } catch (e) {
      subtitleInfo.style.display = 'block';
      subtitleInfo.innerHTML = `<span class="error">Fetch failed: ${e.message}</span>`;
    }
  }

  async function compareFormat(fmt) {
    if (!currentTrackUrl) return;
    formatResult.style.display = 'block';
    formatResult.innerHTML = '加载中...';

    try {
      const url = currentTrackUrl + (currentTrackUrl.includes('?') ? '&' : '?') + 'fmt=' + fmt;
      const response = await fetch(url);
      const rawText = await response.text();

      let analysis = '';

      if (fmt === 'srv1' || fmt === 'srv3') {
        analysis = `=== ${fmt.toUpperCase()} (XML) ===\n`;
        analysis += `大小: ${rawText.length} bytes\n\n`;

        const parser = new DOMParser();
        const doc = parser.parseFromString(rawText, 'text/xml');
        const textNodes = doc.querySelectorAll('text');
        analysis += `句子数: ${textNodes.length}\n\n`;

        if (fmt === 'srv1') {
          analysis += '结构: <text start="秒" dur="秒">整句文本</text>\n';
          analysis += '特点: 只有句子级时间戳，无词级信息\n\n';
          for (let i = 0; i < Math.min(5, textNodes.length); i++) {
            const node = textNodes[i];
            analysis += `[${node.getAttribute('start')}s] ${node.textContent}\n`;
          }
        } else {
          analysis += '结构: <text> 内含 <s tStartMs="" dDurationMs="">词</s></text>\n';
          analysis += '特点: 有词级时间戳（毫秒精度）\n\n';
          for (let i = 0; i < Math.min(3, textNodes.length); i++) {
            const node = textNodes[i];
            const sNodes = node.querySelectorAll('s');
            analysis += `[${node.getAttribute('start')}s] `;
            for (const s of sNodes) {
              const t = s.getAttribute('tStartMs') || '';
              const d = s.getAttribute('dDurationMs') || '';
              analysis += `{${t}ms+${d}ms:${s.textContent}} `;
            }
            analysis += '\n';
          }
        }

        if (textNodes.length > 5) analysis += `\n... 共 ${textNodes.length} 句`;

      } else if (fmt === 'json3') {
        analysis = `=== JSON3 (JSON) ===\n`;
        analysis += `大小: ${rawText.length} bytes\n\n`;

        const data = JSON.parse(rawText);
        const events = data.events || [];
        const textEvents = events.filter(e => e.segs);
        analysis += `事件总数: ${events.length}\n`;
        analysis += `文本事件数: ${textEvents.length}\n\n`;

        analysis += '结构: { events: [{ tStartMs, dDurationMs, segs: [{ utf8 }] }] }\n';
        analysis += '特点: 词级分段(segs) + 毫秒时间戳 + 纯JSON\n\n';

        for (let i = 0; i < Math.min(5, textEvents.length); i++) {
          const event = textEvents[i];
          const startMs = event.tStartMs || 0;
          const durMs = event.dDurationMs || 0;
          const segTexts = event.segs.map(s => s.utf8 || '').join('');
          const segDetail = event.segs.map(s => `"${s.utf8 || ''}"`).join(', ');
          analysis += `[${startMs}ms+${durMs}ms] ${segTexts}\n  segs: [${segDetail}]\n`;
        }

        if (textEvents.length > 5) analysis += `\n... 共 ${textEvents.length} 个文本事件`;
      }

      analysis += '\n\n--- 原始数据前500字符 ---\n' + rawText.substring(0, 500);

      formatResult.innerHTML = analysis;
    } catch (e) {
      formatResult.innerHTML = `<span class="error">Error: ${e.message}</span>`;
    }
  }

  btnFmtSrv1.addEventListener('click', () => compareFormat('srv1'));
  btnFmtSrv3.addEventListener('click', () => compareFormat('srv3'));
  btnFmtJson3.addEventListener('click', () => compareFormat('json3'));
});
