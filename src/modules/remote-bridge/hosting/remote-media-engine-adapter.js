/**
 * @fileoverview RemoteMediaEngineAdapter - 远程 Runtime 适配为现有 mediaEngine 接口
 *
 * MediaRuntimeContract 的方法是异步的（返回 Promise<ActionResult>），
 * 而现有 mediaEngine 的方法是同步的（UI 层直接调用 getCurrentTime() 等）。
 * 本适配器通过订阅 Runtime 事件缓存时间/状态，提供同步接口使 UI 层无感。
 *
 * 经 setMediaEngine(adapter.adapt(runtime)) 替换，不修改 media-engine.js。
 * 对应 design.md §2.2.2 RemoteMediaEngineAdapter 与 §2.4.2 集成点 2。
 *
 * 关键约束：须实现现有 mediaEngine 的 UI 层依赖动作全集，
 * 缺一会导致 UI 分支报错（design.md §2.4.2 关键集成约束 3）。
 */

/**
 * 将 MediaRuntimeContract 实例适配为 mediaEngine 兼容对象。
 * @param {Object} runtime - 实现 MediaRuntimeContract 的实例
 * @returns {Object} - mediaEngine 兼容对象
 */
export function adapt(runtime) {
  let cachedTime = 0;
  let cachedDuration = 0;
  let cachedPaused = true;
  let cachedRate = 1;
  let cachedVolume = 1;
  let cachedMuted = false;
  let ready = true;

  const off = runtime.onEvent((event) => {
    if (event.type === 'ready') {
      ready = true;
      cachedPaused = false;
      runtime.getDuration().then((res) => {
        if (res.status === 'ok') cachedDuration = res.result;
      });
    }
    if (event.type === 'timeupdate') {
      cachedTime = event.currentTime;
      if (typeof event.paused === 'boolean') cachedPaused = event.paused;
    }
    if (event.type === 'disconnect') {
      ready = false;
    }
  });

  const videoEl = runtime.getVideoEl?.() ?? null;
  if (videoEl) {
    ready = true;
    videoEl.addEventListener('loadedmetadata', () => {
      if (videoEl.duration > 0 && !Number.isNaN(videoEl.duration)) {
        cachedDuration = videoEl.duration;
      }
    });
    videoEl.addEventListener('durationchange', () => {
      if (videoEl.duration > 0 && !Number.isNaN(videoEl.duration)) {
        cachedDuration = videoEl.duration;
      }
    });
    videoEl.addEventListener('timeupdate', () => {
      cachedTime = videoEl.currentTime;
    });
    videoEl.addEventListener('play', () => { cachedPaused = false; });
    videoEl.addEventListener('pause', () => { cachedPaused = true; });
  }

  return {
    type: 'remote',
    nativeEl: videoEl,
    ytPlayer: null,
    _offEvent: off,
    _runtime: runtime,

    hasMedia() {
      return ready || runtime.getVideoEl?.() != null;
    },

    getCurrentTime() {
      if (videoEl && Number.isFinite(videoEl.currentTime)) {
        cachedTime = videoEl.currentTime;
      }
      return cachedTime;
    },

    getDuration() {
      if (videoEl) {
        if (videoEl.seekable && videoEl.seekable.length > 0) {
          const end = videoEl.seekable.end(0);
          if (Number.isFinite(end) && end > 0) cachedDuration = end;
        }
        if (cachedDuration === 0 && Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
          cachedDuration = videoEl.duration;
        }
      }
      return cachedDuration;
    },

    seekTo(time) {
      runtime.seek(time);
    },

    setCurrentTime(time) {
      runtime.seek(time);
    },

    play() {
      cachedPaused = false;
      runtime.play();
    },

    pause() {
      cachedPaused = true;
      runtime.pause();
    },

    togglePlay() {
      if (cachedPaused) this.play();
      else this.pause();
    },

    isPaused() {
      return cachedPaused;
    },

    getVolume() {
      return cachedVolume;
    },

    setVolume(val) {
      cachedVolume = val;
      runtime.setPlaybackRate?.(cachedRate);
    },

    getMuted() {
      return cachedMuted;
    },

    setMuted(val) {
      cachedMuted = val;
    },

    setPlaybackRate(rate) {
      cachedRate = rate;
      runtime.setPlaybackRate(rate);
    },

    getPlaybackRate() {
      return cachedRate;
    },

    getNativeEl() {
      return runtime.getVideoEl?.() ?? null;
    },

    async refreshState() {
      const t = await runtime.getCurrentTime();
      const d = await runtime.getDuration();

      if (t.status === 'ok') cachedTime = t.result;
      if (d.status === 'ok') cachedDuration = d.result;
    },

    loadMedia() {
      console.warn('[RemoteMediaEngineAdapter] loadMedia not supported in remote mode');
    },

    destroy() {
      off();
      runtime.detach();
    },
  };
}