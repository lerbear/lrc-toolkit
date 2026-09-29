(function () {
  'use strict';

  console.log('[LRC Toolkit MAIN] content.js loaded in', location.hostname, 'URL:', location.href);


  const timedtextUrlMap = new Map();
  const pendingTimedtext = new Map();
  const TIMEDTEXT_PATTERN = /api\/timedtext/;

  function getSite() {
    if (location.hostname.includes('bilibili.com')) return 'bilibili';
    return 'youtube';
  }

  function getVideoId() {
    if (getSite() === 'bilibili') {
      const bv = location.pathname.match(/\/video\/(BV[a-zA-Z0-9]+)/);
      if (bv) return bv[1];
      const av = location.pathname.match(/\/video\/av(\d+)/i);
      if (av) return 'av' + av[1];
      return '';
    }
    const urlParams = new URLSearchParams(window.location.search);
    let videoId = urlParams.get('v');
    if (!videoId) {
      const m = window.location.pathname.match(/\/shorts\/([a-zA-Z0-9_-]+)/);
      if (m) videoId = m[1];
    }
    if (!videoId) {
      const m = window.location.pathname.match(/\/watch\/([a-zA-Z0-9_-]+)/);
      if (m) videoId = m[1];
    }
    return videoId;
  }

  function interceptXHR() {
    const OrigOpen = XMLHttpRequest.prototype.open;
    const OrigSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this._lrcUrl = url ? url.toString() : '';
      return OrigOpen.apply(this, [method, url, ...rest]);
    };

    XMLHttpRequest.prototype.send = function (...args) {
      if (this._lrcUrl && TIMEDTEXT_PATTERN.test(this._lrcUrl)) {
        this.addEventListener('load', function () {
          captureTimedtextUrl(this.responseURL || this._lrcUrl);
        });
      }
      return OrigSend.apply(this, args);
    };
  }

  function captureTimedtextUrl(url) {
    try {
      if (!TIMEDTEXT_PATTERN.test(url)) return;
      const u = new URL(url, location.origin);
      const videoId = u.searchParams.get('v');
      const pot = u.searchParams.get('pot');
      if (videoId) {
        const existing = timedtextUrlMap.get(videoId);
        // 优先缓存带pot参数的URL；如果没有已缓存的URL，也缓存不带pot的
        if (!existing || (pot && !existing.includes('pot='))) {
          timedtextUrlMap.set(videoId, url);
          console.log('[LRC Toolkit] Captured timedtext URL for video:', videoId, pot ? '(with pot)' : '(no pot)');
        }
        const resolvers = pendingTimedtext.get(videoId);
        if (resolvers) {
          pendingTimedtext.delete(videoId);
          resolvers.forEach(fn => fn(url));
        }
      }
    } catch (e) { /* skip */ }
  }

  function waitForTimedtextUrl(videoId, timeoutMs) {
    const cached = timedtextUrlMap.get(videoId);
    if (cached) return Promise.resolve(cached);
    return new Promise((resolve) => {
      const resolvers = pendingTimedtext.get(videoId) || [];
      resolvers.push(resolve);
      pendingTimedtext.set(videoId, resolvers);
      setTimeout(() => {
        const list = pendingTimedtext.get(videoId);
        if (list) {
          const idx = list.indexOf(resolve);
          if (idx >= 0) list.splice(idx, 1);
          if (list.length === 0) pendingTimedtext.delete(videoId);
        }
        resolve(null);
      }, timeoutMs || 15000);
    });
  }

  interceptXHR();

  function extractCaptionTracks() {
    try {
      if (getSite() === 'bilibili') return extractBilibiliCaptionTracks();

      const videoId = getVideoId();
      console.log('[LRC Toolkit MAIN] extractCaptionTracks called, videoId:', videoId, 'URL:', window.location.href);
      if (!videoId) return { error: 'Cannot find video ID. URL: ' + window.location.href };

      let title = '';
      let captionTracks = [];
      let debugInfo = {};

      try {
        const player = document.querySelector('#movie_player');
        debugInfo.playerFound = !!player;
        debugInfo.playerHasGetPlayerResponse = !!(player && player.getPlayerResponse);

        if (player && player.getPlayerResponse) {
          const response = player.getPlayerResponse();
          debugInfo.playerResponseFound = !!response;

          if (response) {
            const respVideoId = response.videoDetails?.videoId || '';
            debugInfo.respVideoId = respVideoId;
            debugInfo.videoIdMatch = respVideoId === videoId;

            if (!respVideoId || respVideoId === videoId) {
              title = response.videoDetails?.title || '';
              const captions = response.captions?.playerCaptionsTracklistRenderer;
              debugInfo.captionsFound = !!captions;
              debugInfo.captionTracksCount = captions?.captionTracks?.length || 0;

              if (captions?.captionTracks?.length) {
                captionTracks = captions.captionTracks.map(t => ({
                  ...t,
                  baseUrl: t.baseUrl && !t.baseUrl.includes('://')
                    ? `${location.origin}${t.baseUrl}`
                    : t.baseUrl
                }));
                console.log('[LRC Toolkit MAIN] Method 1 (player API) found', captionTracks.length, 'tracks');
              }
            }
          }
        }
      } catch (e) {
        debugInfo.method1Error = e.message;
        console.warn('[LRC Toolkit MAIN] Method 1 error:', e.message);
      }

      if (captionTracks.length === 0) {
        try {
          debugInfo.ytInitialPlayerResponseExists = typeof ytInitialPlayerResponse !== 'undefined';

          if (typeof ytInitialPlayerResponse !== 'undefined') {
            const respVideoId = ytInitialPlayerResponse?.videoDetails?.videoId || '';
            debugInfo.ytInitialVideoId = respVideoId;

            if (!respVideoId || respVideoId === videoId) {
              if (!title) title = ytInitialPlayerResponse?.videoDetails?.title || '';
              const captions = ytInitialPlayerResponse?.captions?.playerCaptionsTracklistRenderer;
              debugInfo.ytInitialCaptionsFound = !!captions;
              debugInfo.ytInitialCaptionTracksCount = captions?.captionTracks?.length || 0;

              if (captions?.captionTracks?.length) {
                captionTracks = captions.captionTracks.map(t => ({
                  ...t,
                  baseUrl: t.baseUrl && !t.baseUrl.includes('://')
                    ? `${location.origin}${t.baseUrl}`
                    : t.baseUrl
                }));
                console.log('[LRC Toolkit MAIN] Method 2 (ytInitialPlayerResponse) found', captionTracks.length, 'tracks');
              }
            }
          }
        } catch (e) {
          debugInfo.method2Error = e.message;
          console.warn('[LRC Toolkit MAIN] Method 2 error:', e.message);
        }
      }

      if (captionTracks.length === 0) {
        try {
          const scripts = document.querySelectorAll('script');
          debugInfo.scriptCount = scripts.length;

          for (const script of scripts) {
            const text = script.textContent || '';
            if (!text.includes('captionTracks')) continue;
            debugInfo.foundCaptionTracksScript = true;

            const match = text.match(/"captionTracks"\s*:\s*(\[[\s\S]*?\])/);
            debugInfo.regexMatch = !!match;

            if (!match) continue;
            try {
              const tracks = JSON.parse(match[1]);
              debugInfo.parsedTracksCount = tracks?.length || 0;

              if (tracks?.length) {
                captionTracks = tracks.map(t => ({
                  ...t,
                  baseUrl: t.baseUrl && !t.baseUrl.includes('://')
                    ? `${location.origin}${t.baseUrl}`
                    : t.baseUrl
                }));
                console.log('[LRC Toolkit MAIN] Method 3 (script tags) found', captionTracks.length, 'tracks');
                break;
              }
            } catch (e) {
              debugInfo.method3ParseError = e.message;
            }
          }
        } catch (e) {
          debugInfo.method3Error = e.message;
          console.warn('[LRC Toolkit MAIN] Method 3 error:', e.message);
        }
      }

      if (captionTracks.length === 0) {
        console.warn('[LRC Toolkit MAIN] No caption tracks found. Debug info:', JSON.stringify(debugInfo));
        return { error: 'No caption tracks found. Try: 1) Refresh page 2) Turn on CC first', debugInfo };
      }

      const sortedTracks = [...captionTracks].sort((a, b) => {
        const aKind = a.kind || '';
        const bKind = b.kind || '';
        if (aKind === 'asr' && bKind !== 'asr') return 1;
        if (aKind !== 'asr' && bKind === 'asr') return -1;
        return 0;
      });

      return {
        videoId,
        title,
        tracks: sortedTracks.map(t => ({
          languageCode: t.languageCode || '',
          name: t.name?.simpleText || t.name?.runs?.map(r => r.text).join('') || '',
          url: t.baseUrl || '',
          kind: t.kind || ''
        })),
        debugInfo
      };
    } catch (e) {
      console.error('[LRC Toolkit MAIN] extractCaptionTracks error:', e);
      return { error: 'Extraction error: ' + e.message };
    }
  }

  function getBilibiliInitialState() {
    try {
      if (typeof window.__INITIAL_STATE__ !== 'undefined') return window.__INITIAL_STATE__;
    } catch (e) { /* skip */ }
    return null;
  }

  function getBilibiliVideoInfo() {
    const state = getBilibiliInitialState() || {};
    const videoData = state.videoData || state.videoInfo || {};
    const pages = videoData.pages || state.pages || [];
    const bvid = videoData.bvid || state.bvid || getVideoId();
    const aid = videoData.aid || state.aid || null;
    const title = videoData.title || state.title || document.title.replace(/_哔哩哔哩_bilibili.*$/, '').trim();

    // cid获取：多种来源按优先级尝试
    let cid = 0;
    // 1. URL参数
    const urlCid = new URLSearchParams(location.search).get('cid');
    if (urlCid) cid = Number(urlCid);
    // 2. __INITIAL_STATE__
    if (!cid) cid = Number(videoData.cid || (pages[0] && pages[0].cid) || 0);
    // 3. __playinfo__
    if (!cid) {
      try {
        if (typeof window.__playinfo__ !== 'undefined' && window.__playinfo__) {
          cid = Number(window.__playinfo__.cid || 0);
        }
      } catch (e) { /* skip */ }
    }
    // 4. 播放器DOM属性
    if (!cid) {
      try {
        const playerEl = document.querySelector('.bpx-player-container') || document.querySelector('#bilibili-player');
        if (playerEl) {
          cid = Number(playerEl.getAttribute('data-cid') || 0);
        }
      } catch (e) { /* skip */ }
    }

    return { bvid, aid, cid, title, pages };
  }

  function normalizeBilibiliSubtitleUrl(url) {
    if (!url) return '';
    // vcaption的逻辑：//开头加https:，http://开头的转为https://
    if (url.startsWith('//')) return 'https:' + url;
    if (url.startsWith('http://')) return url.replace('http://', 'https://');
    if (url.startsWith('/')) return 'https://api.bilibili.com' + url;
    return url;
  }

  async function extractBilibiliCaptionTracks() {
    const info = getBilibiliVideoInfo();
    const debugInfo = {
      site: 'bilibili',
      href: location.href,
      bvid: info.bvid,
      aid: info.aid,
      cid: info.cid,
    };

    if (!info.bvid && !info.aid) {
      return { error: 'Cannot find Bilibili video ID', debugInfo };
    }

    const tracks = [];
    const seen = new Set();
    function addTrack(item) {
      const rawUrl = item && (item.subtitle_url || item.subtitle_url_v2 || item.url);
      const url = normalizeBilibiliSubtitleUrl(rawUrl);
      if (!url || seen.has(url)) return;
      seen.add(url);
      tracks.push({
        languageCode: item.lan || item.languageCode || 'auto',
        name: item.lan_doc || item.name || item.lan || 'Bilibili subtitle',
        url,
        kind: item.type || '',
        id: item.id || item.id_str || '',
      });
    }

    try {
      const state = getBilibiliInitialState() || {};
      const subtitle = state.videoData?.subtitle || state.videoInfo?.subtitle || state.subtitle;
      if (subtitle && Array.isArray(subtitle.list)) {
        subtitle.list.forEach(addTrack);
      }
      debugInfo.initialStateTracks = tracks.length;
    } catch (e) {
      debugInfo.initialStateError = e.message;
    }

    if (tracks.length > 0) {
      return {
        site: 'bilibili',
        videoId: info.bvid || String(info.aid || ''),
        bvid: info.bvid,
        aid: info.aid,
        cid: info.cid,
        title: info.title,
        tracks,
        debugInfo,
      };
    }

    // __INITIAL_STATE__无字幕，尝试直接从B站API获取
    // 先确保有cid：如果cid为0，通过view API获取
    if (info.cid === 0 && (info.bvid || info.aid)) {
      try {
        const viewParams = new URLSearchParams();
        if (info.bvid) viewParams.set('bvid', info.bvid);
        else if (info.aid) viewParams.set('aid', String(info.aid));
        const viewResp = await fetch('https://api.bilibili.com/x/web-interface/view?' + viewParams.toString(), { credentials: 'include' });
        const viewJson = await viewResp.json();
        if (viewJson?.data?.cid) {
          info.cid = viewJson.data.cid;
          debugInfo.cidFromViewApi = true;
        }
        // 也从view API获取字幕列表（新版本B站可能直接在view中提供）
        const viewSubtitles = viewJson?.data?.subtitle?.list || [];
        if (viewSubtitles.length > 0) {
          viewSubtitles.forEach(addTrack);
          debugInfo.viewApiTracks = tracks.length;
        }
      } catch (e) {
        debugInfo.viewApiError = e.message;
      }
    }

    // 如果还是没有字幕，尝试 /x/player/wbi/v2 API（vcaption使用此端点）
    if (tracks.length === 0 && info.cid > 0 && (info.bvid || info.aid)) {
      try {
        const params = new URLSearchParams();
        if (info.aid) params.set('aid', String(info.aid));
        if (info.bvid) params.set('bvid', info.bvid);
        params.set('cid', String(info.cid));
        const resp = await fetch('https://api.bilibili.com/x/player/wbi/v2?' + params.toString(), { credentials: 'include' });
        const json = await resp.json();
        debugInfo.playerV2Status = resp.status;
        debugInfo.playerV2Code = json?.code;
        const list = json?.data?.subtitle?.subtitles || json?.data?.subtitle?.list || [];
        debugInfo.playerV2SubtitleCount = list.length;
        list.forEach(addTrack);
        debugInfo.playerV2Tracks = tracks.length;
      } catch (e) {
        debugInfo.playerV2Error = e.message;
      }
    }

    return {
      site: 'bilibili',
      videoId: info.bvid || String(info.aid || ''),
      bvid: info.bvid,
      aid: info.aid,
      cid: info.cid,
      title: info.title,
      tracks,
      needsApiFetch: tracks.length === 0,
      debugInfo,
    };
  }

  function extractChapters() {
    try {
      let playerResponse = null;
      try {
        const player = document.querySelector('#movie_player');
        if (player && player.getPlayerResponse) {
          playerResponse = player.getPlayerResponse();
        }
      } catch (e) { /* skip */ }
      if (!playerResponse) {
        try {
          if (typeof ytInitialPlayerResponse !== 'undefined') {
            playerResponse = ytInitialPlayerResponse;
          }
        } catch (e) { /* skip */ }
      }
      if (!playerResponse) return [];

      const markersMap = playerResponse.playerMarkersRenderer
        ?.decoratedPlayerBarRenderer
        ?.decoratedPlayerBar
        ?.markersMap;
      if (!markersMap?.perMarkerMap) return [];

      const chapters = [];
      for (const entry of markersMap.perMarkerMap) {
        const chaptersRenderer = entry.value?.chaptersRenderer;
        if (!chaptersRenderer?.chapters) continue;
        for (const ch of chaptersRenderer.chapters) {
          const renderer = ch.chapterRenderer;
          if (renderer) {
            chapters.push({
              title: renderer.title?.simpleText || '',
              timeRangeStartMillis: renderer.timeRangeStartMillis || 0
            });
          }
        }
      }
      chapters.sort((a, b) => a.timeRangeStartMillis - b.timeRangeStartMillis);
      return chapters;
    } catch (e) {
      return [];
    }
  }

  function fetchJson3Subtitle(baseUrl) {
    if (getSite() === 'bilibili') {
      return fetchBilibiliSubtitle(baseUrl);
    }
    let url = baseUrl;
    if (url.includes('fmt=')) {
      url = url.replace(/fmt=[^&]*/, 'fmt=json3');
    } else {
      url += (url.includes('?') ? '&' : '?') + 'fmt=json3';
    }
    console.log('[LRC Toolkit MAIN] Fetching json3:', url.substring(0, 100) + '...');
    return fetch(url, { credentials: 'include' })
      .then(resp => {
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.json();
      })
      .then(data => {
        if (data.events || data.xml || data.body) {
          console.log('[LRC Toolkit MAIN] json3 fetch success, events:', data.events?.length || 0);
          return { data, format: 'json3' };
        }
        throw new Error('No events in json3 response');
      })
      .catch(err => {
        console.warn('[LRC Toolkit MAIN] json3 fetch error:', err.message);
        return { error: err.message };
      });
  }

  function fetchBilibiliSubtitle(baseUrl) {
    const url = normalizeBilibiliSubtitleUrl(baseUrl);
    // vcaption使用same-origin；aisubtitle.hdslb.com返回Access-Control-Allow-Origin: *
    // 与credentials:'include'冲突导致CORS失败，用same-origin或省略credentials
    return fetch(url, { credentials: 'same-origin' })
      .then(resp => {
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.json();
      })
      .then(data => ({ data, format: 'bilibili-json' }))
      .catch(err => ({ error: err.message }));
  }

  function getPlayerState() {
    try {
      if (getSite() === 'bilibili') {
        const video = document.querySelector('video');
        if (!video) return null;
        return {
          currentTime: video.currentTime || 0,
          duration: video.duration || 0,
          state: video.paused ? 2 : 1,
          volume: video.volume || 1,
          muted: !!video.muted,
        };
      }
      const player = document.querySelector('#movie_player');
      if (!player) return null;
      return {
        currentTime: player.getCurrentTime ? player.getCurrentTime() : 0,
        duration: player.getDuration ? player.getDuration() : 0,
        state: player.getPlayerState ? player.getPlayerState() : -1
      };
    } catch (e) {
      return null;
    }
  }

  function playerCommand(action, params) {
    try {
      if (getSite() === 'bilibili') {
        const video = document.querySelector('video');
        if (!video) return;
        switch (action) {
          case 'play': video.play(); break;
          case 'pause': video.pause(); break;
          case 'seekTo': video.currentTime = params.time || 0; break;
          case 'setPlaybackRate': video.playbackRate = params.rate || 1; break;
          case 'setVolume': video.volume = Math.max(0, Math.min(1, params.volume || 0)); break;
          case 'setMuted': video.muted = !!params.muted; break;
        }
        return;
      }
      const isShorts = window.location.pathname.includes('/shorts/');
      const player = isShorts
        ? (document.querySelector('#shorts-player') || document.querySelector('#movie_player'))
        : document.querySelector('#movie_player');
      if (!player) return;
      switch (action) {
        case 'play': if (player.playVideo) player.playVideo(); break;
        case 'pause': if (player.pauseVideo) player.pauseVideo(); break;
        case 'seekTo': if (player.seekTo) player.seekTo(params.time, true); break;
        case 'setPlaybackRate': if (player.setPlaybackRate) player.setPlaybackRate(params.rate); break;
        case 'toggleSubtitles': if (player.toggleSubtitles) player.toggleSubtitles(); break;
        case 'setCaptionTrack':
          if (player.setOption) {
            try { player.setOption('captions', 'track', { languageCode: params.languageCode }); } catch (e) { /* skip */ }
          }
          break;
      }
    } catch (e) { /* skip */ }
  }

  function ensureSubtitlesOn() {
    try {
      if (getSite() === 'bilibili') return;
      const btn = document.querySelector('.ytp-subtitles-button');
      if (btn && btn.getAttribute('aria-pressed') !== 'true') {
        btn.click();
      }
    } catch (e) { /* skip */ }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || !data._type) return;

    const callbackId = data._callbackId;

    switch (data._type) {
      case 'LRC_GET_CAPTION_TRACKS': {
        console.log('[LRC Toolkit MAIN] Received LRC_GET_CAPTION_TRACKS request');
        Promise.resolve(extractCaptionTracks()).then(result => {
          if (callbackId) {
            window.postMessage({ _type: 'LRC_BRIDGE_RESPONSE', _callbackId: callbackId, _result: result }, '*');
          }
        });
        break;
      }

      case 'LRC_FETCH_JSON3': {
        console.log('[LRC Toolkit MAIN] Received LRC_FETCH_JSON3 request');
        fetchJson3Subtitle(data.baseUrl).then(result => {
          if (callbackId) {
            window.postMessage({ _type: 'LRC_BRIDGE_RESPONSE', _callbackId: callbackId, _result: result }, '*');
          }
        });
        break;
      }

      case 'LRC_GET_CHAPTERS': {
        const result = extractChapters();
        if (callbackId) {
          window.postMessage({ _type: 'LRC_BRIDGE_RESPONSE', _callbackId: callbackId, _result: result }, '*');
        }
        break;
      }

      case 'LRC_GET_PLAYER_STATE': {
        const result = getPlayerState();
        if (callbackId) {
          window.postMessage({ _type: 'LRC_BRIDGE_RESPONSE', _callbackId: callbackId, _result: result }, '*');
        }
        break;
      }

      case 'LRC_PLAYER_COMMAND': {
        playerCommand(data.action, data.params || {});
        break;
      }

      case 'LRC_ENSURE_SUBTITLES': {
        ensureSubtitlesOn();
        break;
      }

      case 'LRC_PING': {
        console.log('[LRC Toolkit MAIN] Received PING, responding with PONG');
        if (callbackId) {
          window.postMessage({
            _type: 'LRC_BRIDGE_RESPONSE',
            _callbackId: callbackId,
            _result: { pong: true, videoId: getVideoId(), url: window.location.href }
          }, '*');
        }
        break;
      }
    }
  });

  window.__lrcToolkit = {
    getVideoId,
    extractCaptionTracks,
    extractChapters,
    getPlayerState,
    getTimedtextUrls: () => Object.fromEntries(timedtextUrlMap),
    waitForTimedtextUrl,
    version: '0.4.2'
  };


  console.log('[LRC Toolkit] Interceptor ready. Video ID:', getVideoId());
})();
