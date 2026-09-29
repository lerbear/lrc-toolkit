if (window.parent !== window && location.pathname.startsWith('/embed/')) {
  try {
    let pollerStarted = false;
    const startPoller = () => {
      if (pollerStarted) return;
      const player = document.getElementById('movie_player');
      const video = document.querySelector('video');
      if (!player && !video) return;
      pollerStarted = true;
      setInterval(() => {
        const p = document.getElementById('movie_player');
        const v = document.querySelector('video');
        const time = p?.getCurrentTime?.() ?? v?.currentTime ?? 0;
        let dur = p?.getDuration?.();
        if (!dur || !Number.isFinite(dur) || dur <= 0) dur = v?.duration;
        if (!dur || !Number.isFinite(dur) || dur <= 0) dur = 0;
        const paused = v ? v.paused : (p?.getPlayerState?.() === 2);
        window.parent.postMessage({ type: 'YT_TIME_UPDATE', currentTime: time, duration: dur, paused }, '*');
      }, 200);
    };
    startPoller();
    setTimeout(startPoller, 1000);
    setTimeout(startPoller, 3000);
    setTimeout(startPoller, 5000);
  } catch {}
}