// ============================================================
// app.js - LRC HTML Player 主应用逻辑
// ============================================================
// 模块依赖: state.js (必须在此文件之前加载)
// 状态管理: 所有状态变量集中在 AppState (state.js)
// state.js 通过 Object.defineProperty 在 window 上创建 getter/setter
// 本文件直接使用变量名即可自动同步到 AppState
// ============================================================

let subtitlesContainer;

// ============================================================
// DOMAIN: Theme / Fullscreen (主题 / 全屏)
// ============================================================
function toggleTheme() {
    const body = document.body;
    const sunIcon = document.getElementById('theme-icon-sun');
    const moonIcon = document.getElementById('theme-icon-moon');

    if (body.classList.contains('dark-mode')) {
        body.classList.remove('dark-mode');
        sunIcon.style.display = 'none';
        moonIcon.style.display = 'block';
        localStorage.setItem('theme', 'light');
    } else {
        body.classList.add('dark-mode');
        sunIcon.style.display = 'block';
        moonIcon.style.display = 'none';
        localStorage.setItem('theme', 'dark');
    }
}

// Initialize theme from localStorage or system preference
function initTheme() {
    const savedTheme = localStorage.getItem('theme');
    const sunIcon = document.getElementById('theme-icon-sun');
    const moonIcon = document.getElementById('theme-icon-moon');

    if (savedTheme === 'dark') {
        document.body.classList.add('dark-mode');
        sunIcon.style.display = 'block';
        moonIcon.style.display = 'none';
    } else if (savedTheme === 'light') {
        document.body.classList.remove('dark-mode');
        sunIcon.style.display = 'none';
        moonIcon.style.display = 'block';
    } else {
        // Use system preference
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        if (prefersDark) {
            document.body.classList.add('dark-mode');
            sunIcon.style.display = 'block';
            moonIcon.style.display = 'none';
        } else {
            sunIcon.style.display = 'none';
            moonIcon.style.display = 'block';
        }
    }
}

// Make toggleTheme globally accessible
window.toggleTheme = toggleTheme;
window.initTheme = initTheme;

// Initialize theme on DOM load
document.addEventListener('DOMContentLoaded', initTheme);

// --- Fullscreen Logic ---
function toggleFullscreen() {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(err => {
            console.error(`Error attempting to enable fullscreen: ${err.message}`);
        });
    } else {
        if (document.exitFullscreen) {
            document.exitFullscreen();
        }
    }
}

// Make toggleFullscreen globally accessible
window.toggleFullscreen = toggleFullscreen;

// Fullscreen Change Listener
document.addEventListener('fullscreenchange', () => {
    const body = document.body;
    if (document.fullscreenElement) {
        body.classList.add('fullscreen-mode');
        body.classList.add('show-controls'); // Show initially
        startControlsTimer();
        setCCOverlayPosition(); // Update CC position on fullscreen enter
    } else {
        body.classList.remove('fullscreen-mode');
        body.classList.remove('show-controls');
        clearControlsTimer();
        setCCOverlayPosition(); // Update CC position on fullscreen exit
    }
});

// Auto-Hide Controls Logic
function startControlsTimer() {
    clearTimeout(controlsTimer);
    document.body.classList.add('show-controls');
    updateCCPositionForControls(); // Update CC position when controls show
    controlsTimer = setTimeout(() => {
        if (document.fullscreenElement) {
            document.body.classList.remove('show-controls');
            updateCCPositionForControls(); // Update CC position when controls hide
        }
    }, 3000); // 3 seconds
}

function clearControlsTimer() {
    clearTimeout(controlsTimer);
}

// Mouse Move Listener for Fullscreen - Only detect in header/footer
const header = document.getElementById('header');
const footer = document.querySelector('.player-footer');

function showFullscreenControls() {
    document.body.classList.add('show-controls');
    clearTimeout(controlsTimer);
}

function hideFullscreenControls() {
    document.body.classList.remove('show-controls');
}

function startHideTimer() {
    clearTimeout(controlsTimer);
    controlsTimer = setTimeout(() => {
        if (document.fullscreenElement) {
            hideFullscreenControls();
        }
    }, 2000); // 2 seconds after mouse leaves
}

// Header events
if (header) {
    header.addEventListener('mouseenter', () => {
        if (document.fullscreenElement) {
            showFullscreenControls();
        }
    });

    header.addEventListener('mouseleave', () => {
        if (document.fullscreenElement) {
            startHideTimer();
        }
    });
}

// Footer events
if (footer) {
    footer.addEventListener('mouseenter', () => {
        if (document.fullscreenElement) {
            showFullscreenControls();
        }
    });

    footer.addEventListener('mouseleave', () => {
        if (document.fullscreenElement) {
            startHideTimer();
        }
    });
}

// Click to show controls (works anywhere)
document.addEventListener('click', () => {
    if (document.fullscreenElement) {
        showFullscreenControls();
        startHideTimer();
    }
});

// ============================================================
// DOMAIN: State / Data (状态 / 数据)
// ============================================================
const BATCH_SIZE = AppConstants.BATCH_SIZE;
const MAX_CARDS = AppConstants.MAX_CARDS;

// ============================================================
// DOMAIN: Display Settings (显示设置)
// ============================================================

// ============================================================
// DOMAIN: Speaker Filter (说话人筛选)
// ============================================================

const filterState = AppState.filterState;

const COLOR_PALETTE = AppConstants.COLOR_PALETTE;

// ============================================================
// DOMAIN: Focus / Repeat (聚焦 / 复读)
// ============================================================
const focusState = AppState.focusState;

// ============================================================
// DOMAIN: Scroll (滚动)
// ============================================================
const SCROLL_LOCK_TIME = AppConstants.SCROLL_LOCK_TIME;
const SCROLL_THROTTLE = AppConstants.SCROLL_THROTTLE;

const TIMING = AppConstants.TIMING;
const RERENDER_COOLDOWN = AppConstants.RERENDER_COOLDOWN;

// ============================================================
// DOMAIN: Layout (布局)
// ============================================================
const stageElement = document.getElementById('stage');
const resizeHandle = document.getElementById('resize-handle');

if (resizeHandle) {
    resizeHandle.addEventListener('mousedown', function (e) {
        isResizing = true;
        resizeHandle.classList.add('active');
        document.body.style.cursor = 'row-resize';
        document.body.style.userSelect = 'none'; // Prevent text selection
        // Disable transition for smooth dragging
        stageElement.style.transition = 'none';

        // Prevent default drag behaviors
        e.preventDefault();
    });

    document.addEventListener('mousemove', function (e) {
        if (!isResizing) return;
        e.preventDefault();

        // Calculate new height (Cursor Y - Stage Top)
        const stageRect = stageElement.getBoundingClientRect();
        // Use clientY relative to stage top
        const newHeight = e.clientY - stageRect.top;

        // Min/Max constraints (Lowered min to 50px for Audio Mode)
        if (newHeight > 50 && newHeight < window.innerHeight * 0.8) {
            stageElement.style.height = newHeight + 'px';
        }
    });

    document.addEventListener('mouseup', function (e) {
        if (isResizing) {
            isResizing = false;
            resizeHandle.classList.remove('active');
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
            // Restore transition
            stageElement.style.transition = '';
        }
    });
}


// Helper to update resize handle visibility
function updateResizeHandleVisibility() {
    const stage = document.getElementById('stage');
    const handle = document.getElementById('resize-handle');
    if (!stage || !handle) return;

    // Show if (has-video) OR (audio-mode AND cc-active)
    const hasVideo = stage.classList.contains('has-video');
    const isAudioCC = stage.classList.contains('audio-mode') && stage.classList.contains('cc-active');

    if (hasVideo || isAudioCC) {
        handle.classList.remove('hidden');
    } else {
        handle.classList.add('hidden');
    }
}



const posColors = AppConstants.posColors;

// ============================================================
// DOMAIN: Player / Media (播放器 / 媒体)
// ============================================================

// ============================================================
// DOMAIN: YouTube API (YouTube API 加载)
// ============================================================
function loadYouTubeAPI(callback) {
    if (youtubeApiLoaded) {
        if (callback) callback();
        return;
    }

    if (callback) {
        youtubeApiCallbacks.push(callback);
    }

    if (!window.onYouTubeIframeAPIReady) {
        window.onYouTubeIframeAPIReady = function () {
            youtubeApiLoaded = true;
            youtubeApiCallbacks.forEach(cb => cb());
            youtubeApiCallbacks = [];
        };

        const tag = document.createElement('script');
        tag.src = "https://www.youtube.com/iframe_api";
        tag.async = true;
        tag.onerror = function() {
            console.error('YouTube IFrame API 加载失败，可能被网络或广告拦截器阻止');
            alert('YouTube API 加载失败。请检查网络连接或关闭广告拦截器后重试。');
        };
        document.body.appendChild(tag);

        setTimeout(function() {
            if (!youtubeApiLoaded) {
                console.warn('YouTube API 加载超时（10秒），可能被阻止');
            }
        }, 10000);
    }
}

// --- 辅助函数：从URL提取YouTube ID ---
function getYouTubeID(url) {
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
    const match = url.match(regExp);
    return (match && match[2].length === 11) ? match[2] : null;
}

// --- 升级版多态媒体引擎 ---
function setupSidebarScrollListeners() {
    const dp = document.getElementById('drawer-panel');
    if (dp) {
        dp.addEventListener('scroll', () => {
            if (ignoreSidebarScroll) return;
            userScrollingSidebar = true;
        }, { passive: true });
    }

    ['tab-outline', 'tab-study'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('scroll', () => {
                if (ignoreSidebarScroll) return;
                userScrollingSidebar = true;
            }, { passive: true });
        }
    });
}

// ============================================================
// DOMAIN: MediaEngine (多态媒体引擎 - Native + YouTube)
// ============================================================
const mediaEngine = {
    type: 'none', // 'native' 或 'youtube'
    nativeEl: null,
    ytPlayer: null,
    ytTimer: null,
    mediaTitle: "未选择媒体文件",
    _duration: 0,
    _paused: true,
    _volume: 1.0,
    _muted: false,
    currentUrl: null,  // 新增：当前加载的URL
    currentFile: null, // 新增：当前加载的文件对象
    currentBlobUrl: null, // 新增：当前Blob URL，用于内存管理

    // 加载媒体
    loadMedia: function (url, title, file = null, autoplay = true) {
        this.stop(); // 停止并清理当前媒体

        // 保存当前媒体信息
        this.currentUrl = url;
        this.currentFile = file;

        const stage = document.getElementById('stage');
        stage.innerHTML = ''; // 清空舞台
        if (typeof renderCCOverlay === 'function') renderCCOverlay(); // Re-render CC Overlay logic structure
        stage.classList.remove('no-media');

        const ytId = getYouTubeID(url);

        if (ytId) {
            // --- YouTube 模式 ---
            this.type = 'youtube';
            this.mediaTitle = title;

            _log(`YouTube 模式: videoId=${ytId}, 开始加载 API...`);

            loadYouTubeAPI(() => {
                _log('YouTube API 已就绪，创建播放器...');
                const ytDiv = document.createElement('div');
                ytDiv.id = 'yt-player';
                ytDiv.style.width = "100%";
                ytDiv.style.height = "100%";
                stage.appendChild(ytDiv);
                stage.classList.add('has-video');

                // 初始化 Player
                this.ytPlayer = new YT.Player('yt-player', {
                    height: '100%',
                    width: '100%',
                    videoId: ytId,
                    playerVars: {
                        'playsinline': 1,
                        'autoplay': autoplay ? 1 : 0, // 根据参数决定是否自动播放
                        'enablejsapi': 1,
                        'controls': 1 // 显示YouTube原生控件
                    },
                    events: {
                        'onReady': (event) => {
                            this._duration = event.target.getDuration();
                            updateMediaInfo();
                            this.setVolume(this._volume);
                            // 根据参数决定是否自动播放
                            if (autoplay) {
                                event.target.playVideo();
                            }
                        },
                        'onStateChange': (event) => {
                            // YT.PlayerState.PLAYING = 1, PAUSED = 2, ENDED = 0
                            if (event.data === YT.PlayerState.PLAYING) {
                                this._paused = false;
                                this.startYTPolling();
                                updatePlayState();
                            } else if (event.data === YT.PlayerState.PAUSED) {
                                this._paused = true;
                                this.stopYTPolling();
                                updatePlayState();
                            } else if (event.data === YT.PlayerState.ENDED) {
                                this._paused = true;
                                this.stopYTPolling();
                                updatePlayState();
                                handleMediaEnded();
                            }
                        }
                    }
                });
            });

        } else {
            // --- Native 模式 (Video/Audio) ---
            this.type = 'native';
            this.mediaTitle = title;

            let mediaEl;
            // 判断是否是音频文件：通过file.type或URL扩展名
            const isAudio = (file && file.type.startsWith('audio')) ||
                (!file && /\.(mp3|wav|ogg|m4a|aac|flac)(\?.*)?$/i.test(url));

            if (isAudio) {
                mediaEl = document.createElement('audio');
                mediaEl.preload = 'metadata'; // 确保浏览器正确加载时长信息
                stage.classList.remove('has-video');
                stage.classList.add('audio-mode');
                // stage.style.display = 'none';
                updateResizeHandleVisibility();
            } else {
                mediaEl = document.createElement('video');
                mediaEl.style.width = '100%';
                mediaEl.style.height = '100%';
                mediaEl.style.objectFit = 'contain'; // 保持样式
                mediaEl.controls = true; // 使用自定义控件
                stage.classList.add('has-video');
                stage.style.display = '';
                updateResizeHandleVisibility();
            }

            mediaEl.src = url;
            mediaEl.autoplay = autoplay; // 根据参数决定是否自动播放
            stage.appendChild(mediaEl);
            this.nativeEl = mediaEl;

            this.setupNativeListeners();
        }

        // document.getElementById('media-title').textContent = title;
        // document.title = title;

        // Reset UI - 根据autoplay参数设置正确的播放按钮图标
        if (playBtn) {
            if (autoplay) {
                playBtn.innerHTML = '<span class="btn-icon">⏸</span>'; // 正在播放，显示暂停图标
            } else {
                playBtn.innerHTML = '<span class="btn-icon">▶</span>'; // 已暂停，显示播放图标
            }
        }

        // 更新URL输入框显示
        if (typeof updateMediaUrlDisplay === 'function') updateMediaUrlDisplay();
    },

    setupNativeListeners: function () {
        const el = this.nativeEl;
        if (!el) return;

        el.addEventListener('loadedmetadata', () => {
            // 延迟读取duration，确保浏览器完全加载音频信息
            setTimeout(() => {
                // 使用seekable.end(0)而不是duration，因为seekable通常更准确
                if (el.seekable && el.seekable.length > 0) {
                    this._duration = el.seekable.end(0);
                } else {
                    this._duration = el.duration;
                }
                updateMediaInfo();
                _log('Loaded metadata - duration:', this._duration);
            }, 100);
            el.volume = this._volume;
        });

        el.addEventListener('durationchange', () => {
            // 当duration变化时更新
            if (el.seekable && el.seekable.length > 0) {
                this._duration = el.seekable.end(0);
            } else {
                this._duration = el.duration;
            }
            updateMediaInfo();
            _log('Duration changed:', this._duration);
        });

        el.addEventListener('timeupdate', () => {
            this._paused = el.paused;
            updateUI();
            updateSubtitleHighlight();
            if (typeof updateCCOverlayContent === 'function') updateCCOverlayContent(el.currentTime);
            if (typeof updateChapterStatus === 'function') updateChapterStatus(el.currentTime);
        });

        el.addEventListener('play', () => {
            this._paused = false;
            updatePlayState();
        });

        el.addEventListener('pause', () => {
            this._paused = true;
            updatePlayState();
        });

        el.addEventListener('ended', handleMediaEnded);
    },

    startYTPolling: function () {
        if (this.ytTimer) clearInterval(this.ytTimer);
        this.ytTimer = setInterval(() => {
            if (this.ytPlayer && this.ytPlayer.getCurrentTime) {
                updateUI();
                updateSubtitleHighlight();
                if (typeof updateCCOverlayContent === 'function') updateCCOverlayContent(this.ytPlayer.getCurrentTime());
                if (typeof updateChapterStatus === 'function') updateChapterStatus(this.ytPlayer.getCurrentTime());
            }
        }, 50); // 20Hz polling - 提高频率以改善字幕同步精度
    },

    stopYTPolling: function () {
        if (this.ytTimer) clearInterval(this.ytTimer);
        this.ytTimer = null;
    },

    stop: function () {
        this.stopYTPolling();
        if (this.nativeEl) {
            this.nativeEl.pause();
            this.nativeEl.src = "";
            this.nativeEl.remove();
            this.nativeEl = null;
        }
        if (this.ytPlayer) {
            try { this.ytPlayer.destroy(); } catch (e) { }
            this.ytPlayer = null;
        }
        const stage = document.getElementById('stage');
        stage.innerHTML = '';
        stage.style.height = ''; // Clear resizing
        stage.classList.remove('has-video', 'no-media', 'audio-mode'); // Reset classes
        updateResizeHandleVisibility();
        this.type = 'none';
        this._paused = true;
        this._duration = 0;
    },

    // --- Unified API ---

    hasMedia: function () {
        return this.type !== 'none';
    },

    getCurrentTime: function () {
        if (this.type === 'native' && this.nativeEl) {
            return this.nativeEl.currentTime;
        } else if (this.type === 'youtube' && this.ytPlayer && this.ytPlayer.getCurrentTime) {
            return this.ytPlayer.getCurrentTime();
        }
        return 0;
    },

    getDuration: function () {
        if (this.type === 'native' && this.nativeEl) {
            // 使用seekable.end(0)而不是duration，因为seekable通常更准确
            if (this.nativeEl.seekable && this.nativeEl.seekable.length > 0) {
                const seekableDuration = this.nativeEl.seekable.end(0);
                const audioDuration = this.nativeEl.duration;

                // 如果两者差异太大（超过10秒），使用seekable的值
                if (Math.abs(seekableDuration - audioDuration) > 10) {
                    _log(`Duration mismatch detected! Using seekable: ${seekableDuration}s vs audio: ${audioDuration}s`);
                    return seekableDuration;
                }
                return audioDuration || 0;
            }
            return this.nativeEl.duration || 0;
        } else if (this.type === 'youtube' && this.ytPlayer && this.ytPlayer.getDuration) {
            return this.ytPlayer.getDuration() || 0;
        }
        return this._duration || 0;
    },

    setCurrentTime: function (time) {
        if (this.type === 'native' && this.nativeEl) {
            this.nativeEl.currentTime = time;
        } else if (this.type === 'youtube' && this.ytPlayer && this.ytPlayer.seekTo) {
            this.ytPlayer.seekTo(time, true);
        }
    },

    seekTo: function (time) {
        this.setCurrentTime(time);
    },

    play: function () {
        if (this.type === 'native' && this.nativeEl) {
            this.nativeEl.play().catch(e => console.error(e));
        } else if (this.type === 'youtube' && this.ytPlayer && this.ytPlayer.playVideo) {
            this.ytPlayer.playVideo();
        }
        this._paused = false;
        updatePlayState();
    },

    pause: function () {
        if (this.type === 'native' && this.nativeEl) {
            this.nativeEl.pause();
        } else if (this.type === 'youtube' && this.ytPlayer && this.ytPlayer.pauseVideo) {
            this.ytPlayer.pauseVideo();
        }
        this._paused = true;
        updatePlayState();
    },

    togglePlay: function () {
        if (this.isPaused()) {
            this.play();
        } else {
            this.pause();
        }
    },

    isPaused: function () {
        if (this.type === 'native' && this.nativeEl) {
            return this.nativeEl.paused;
        }
        // YouTube state tracked manually via events + local override
        return this._paused;
    },

    getVolume: function () {
        if (this.type === 'native' && this.nativeEl) {
            return this.nativeEl.volume;
        } else if (this.type === 'youtube' && this.ytPlayer && this.ytPlayer.getVolume) {
            return this.ytPlayer.getVolume() / 100;
        }
        return this._volume;
    },

    setVolume: function (val) {
        this._volume = val;
        if (this.type === 'native' && this.nativeEl) {
            this.nativeEl.volume = val;
        } else if (this.type === 'youtube' && this.ytPlayer && this.ytPlayer.setVolume) {
            this.ytPlayer.setVolume(val * 100);
        }
    },

    isMuted: function () {
        if (this.type === 'native' && this.nativeEl) {
            return this.nativeEl.muted;
        } else if (this.type === 'youtube' && this.ytPlayer && this.ytPlayer.isMuted) {
            return this.ytPlayer.isMuted();
        }
        return this._muted;
    },

    setMuted: function (val) {
        this._muted = val;
        if (this.type === 'native' && this.nativeEl) {
            this.nativeEl.muted = val;
        } else if (this.type === 'youtube' && this.ytPlayer) {
            if (val) this.ytPlayer.mute(); else this.ytPlayer.unMute();
        }
    },

    setPlaybackRate: function (rate) {
        if (this.type === 'native' && this.nativeEl) {
            this.nativeEl.playbackRate = rate;
        } else if (this.type === 'youtube' && this.ytPlayer && this.ytPlayer.setPlaybackRate) {
            this.ytPlayer.setPlaybackRate(rate);
        }
    }
};

// Expose globally
window.mediaEngine = mediaEngine;

// Playback Rate Control
// ============================================================
// DOMAIN: Player Controls (播放器控件)
// ============================================================
window.setPlaybackRate = function (rate) {
    mediaEngine.setPlaybackRate(rate);

    // Update UI
    const speedSlider = document.getElementById('speed-slider');
    const speedVal = document.getElementById('speed-val');

    if (speedSlider) speedSlider.value = rate;
    if (speedVal) speedVal.textContent = rate.toFixed(1) + "x";

    // Also update popup slider background if needed (optional)
};

// 销毁（重置）旧媒体

// --- 自定义 UI 更新逻辑 ---

const playBtn = document.getElementById('custom-play-btn');
const seekBar = document.getElementById('seek-bar');
const currentTimeEl = document.getElementById('current-time');
const totalTimeEl = document.getElementById('total-time');

// 播放按钮点击
if (playBtn) {
    playBtn.addEventListener('click', function () {
        mediaEngine.togglePlay();
    });
}

// 进度条拖动
if (seekBar) {
    seekBar.addEventListener('input', function () {
        if (mediaEngine.hasMedia()) {
            const duration = mediaEngine.getDuration();
            if (duration > 0) {
                // Use mapped time if in filter mode
                const time = mapFilteredToGlobalTime(this.value);
                mediaEngine.setCurrentTime(time);
                if (currentTimeEl) currentTimeEl.textContent = formatTime(time);
                updateSliderBackground(this.value);
    
                // 进度条跳转时，重置自动滚动状态
                autoScrollEnabled = true;
                userScrolling = false;
                if (scrollTimeout) clearTimeout(scrollTimeout);
    
                // Point 4: 立即更新 lastActiveLineIndex，以便聚焦按钮能找到正确的词汇
                updateSubtitleHighlight();
            }
        }
    });}

function updateUI() {
    if (!mediaEngine.hasMedia()) return;
    const duration = mediaEngine.getDuration();
    if (!duration) return;

    const currentTime = mediaEngine.getCurrentTime();

    // Check if we should stop at chapter end in filter mode
    if (filteredChapterIndex >= 0 && chapterEndTime > 0) {
        if (currentTime >= chapterEndTime) {
            mediaEngine.pause();
            // Seek to chapter end to show complete progress
            mediaEngine.setCurrentTime(chapterEndTime);
            return;
        }
    }

    // Use mapped progress if in filter mode
    const percent = mapGlobalToFilteredProgress(currentTime);

    if (seekBar) {
        // Check if user is dragging? (implied safe based on prev code)
        seekBar.value = percent;
        updateSliderBackground(percent);
    }
    if (currentTimeEl) currentTimeEl.textContent = formatTime(currentTime);
}

// 更新播放按钮图标
// 更新播放按钮图标
function updatePlayState() {
    if (!mediaEngine.isPaused()) {
        playBtn.innerHTML = '<span class="btn-icon">⏸</span>';
    } else {
        playBtn.innerHTML = '<span class="btn-icon">▶</span>';
    }
}

// 更新Slider背景
function updateSliderBackground(value) {
    if (seekBar) {
        const isDarkMode = document.body.classList.contains('dark-mode');
        if (isDarkMode) {
            // Dark mode: use warm beige colors
            seekBar.style.background = `linear-gradient(to right, #C4A77D ${value}%, rgba(150, 130, 110, 0.3) ${value}%)`;
        } else {
            // Light mode: use white for played part, light gray for unplayed part
            seekBar.style.background = `linear-gradient(to right, #C4A77D ${value}%, rgba(210, 180, 140, 0.4) ${value}%)`;
        }
    }
}

// 元素获取
const stage = document.getElementById("stage");

// --- 音量控制逻辑 ---
const volumeSlider = document.getElementById('volume-slider');
const muteBtn = document.getElementById('mute-btn');
const volumeIcon = document.getElementById('volume-icon');
function updateVolumeIcon(volume, muted) {
    if (!volumeIcon) return;

    if (muted || volume === 0) {
        // Mute Icon
        volumeIcon.innerHTML = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line>';
    } else if (volume < 0.5) {
        // Low Volume
        volumeIcon.innerHTML = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>';
    } else {
        // High Volume
        volumeIcon.innerHTML = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>';
    }
}

if (volumeSlider) {
    volumeSlider.addEventListener('input', function () {
        // User manually adjusted volume
        isMutedByMask = false; // Reset system control flag

        const val = parseFloat(this.value);
        mediaEngine.setVolume(val);
        const isZero = (val === 0);
        mediaEngine.setMuted(isZero);

        if (val > 0) {
            lastVolume = val;
        }

        updateVolumeIcon(val, isZero);
    });
}

// ==========================================
//   更新后的导出逻辑 (直接下载 + 修复弹窗)
// ==========================================

// ============================================================
// DOMAIN: Export (导出功能) → 已迁移到 export.js
// ============================================================

if (muteBtn) {
    muteBtn.addEventListener('click', function () {
        // User manually clicked mute/unmute
        isMutedByMask = false; // Reset system control flag

        const isMuted = mediaEngine.getMuted();

        if (isMuted) {
            // Unmute -- simply unset muted state
            mediaEngine.setMuted(false);

            // If current volume is effectively 0 (from being dragged to 0), restore default or last
            let currentVol = mediaEngine.getVolume();
            if (currentVol === 0) {
                currentVol = (lastVolume > 0) ? lastVolume : 0.5;
                mediaEngine.setVolume(currentVol);
            }

            if (volumeSlider) volumeSlider.value = currentVol;
            updateVolumeIcon(currentVol, false);
        } else {
            // Mute -- set muted state only (preserve volume under the hood)
            // But update Slider UI to 0 to indicate silence
            mediaEngine.setMuted(true);

            // Update UI only
            if (volumeSlider) volumeSlider.value = 0;
            updateVolumeIcon(0, true);
        }
    });
}


// --- PiP Settings Logic ---
function initPiPSettings() {
    const pipBgColorInput = document.getElementById('pip-bg-color');
    const pipBgColorVal = document.getElementById('pip-bg-color-val');
    const pipFontSizeValue = document.getElementById('pip-font-size-value');
    const pipRubyScaleValue = document.getElementById('pip-ruby-scale-value');
    const pipTransSizeValue = document.getElementById('pip-trans-size-value');

    _log('[PiP Settings] Initializing...', {
        pipFontSizeValue: !!pipFontSizeValue,
        pipRubyScaleValue: !!pipRubyScaleValue,
        pipTransSizeValue: !!pipTransSizeValue
    });

    // PiP设置变量（用于存储当前值）
    let pipFontSize = 18;
    let pipRubyScale = 0.7;
    let pipTransSize = 14;

    function updatePiPStyles() {
        // Determine target: Document body or PiP Window body if open
        const targets = [document.body];
        if (window.pipWindowLocal && window.pipWindowLocal.document) {
            targets.push(window.pipWindowLocal.document.body);
        }

        targets.forEach(target => {
            if (target) {
                if (pipBgColorInput) target.style.setProperty('--pip-bg-color', pipBgColorInput.value);
                target.style.setProperty('--pip-font-size', pipFontSize + 'px');
                target.style.setProperty('--pip-ruby-scale', pipRubyScale);
                target.style.setProperty('--pip-translation-size', pipTransSize + 'px');
            }
        });
    }

    // PiP字体大小控件
    if (pipFontSizeValue) {
        const min = parseInt(pipFontSizeValue.dataset.min) || 10;
        const max = parseInt(pipFontSizeValue.dataset.max) || 60;
        const step = parseInt(pipFontSizeValue.dataset.step) || 1;
        const unit = pipFontSizeValue.dataset.unit || 'px';

        _log('[PiP Settings] Setting up font size control');

        // 更新显示值
        const updateValue = (value) => {
            pipFontSizeValue.textContent = `[${value}${unit}]`;
            pipFontSize = value;
            updatePiPStyles();
        };

        // 滚轮事件
        pipFontSizeValue.addEventListener('wheel', (e) => {
            _log('[PiP Settings] Font size wheel event', e.deltaY);
            if (pipFontSizeValue.querySelector('.cc-value-menu')) return;
            e.preventDefault();
            const delta = e.deltaY > 0 ? -step : step;
            let newValue = pipFontSize + delta;
            newValue = Math.max(min, Math.min(max, newValue));
            if (newValue !== pipFontSize) {
                updateValue(newValue);
            }
        });

        // 点击事件 - 显示数值列表
        pipFontSizeValue.addEventListener('click', (e) => {
            _log('[PiP Settings] Font size click event triggered');
            e.stopPropagation();
            const existingMenu = pipFontSizeValue.querySelector('.cc-value-menu');
            if (existingMenu) {
                _log('[PiP Settings] Removing existing menu');
                existingMenu.remove();
                return;
            }

            _log('[PiP Settings] Creating menu');
            const menu = document.createElement('div');
            menu.className = 'cc-value-menu';
            menu.style.cssText = `
                position: absolute;
                right: 0;
                top: 100%;
                margin-top: 4px;
                background: white;
                border: 1px solid #ddd;
                border-radius: 6px;
                box-shadow: 0 4px 12px rgba(0,0,0,0.15);
                max-height: 200px;
                overflow-y: auto;
                z-index: 1000;
            `;

            for (let i = min; i <= max; i += step) {
                const item = document.createElement('div');
                item.textContent = `${i}${unit}`;
                item.style.cssText = `
                    padding: 8px 16px;
                    cursor: pointer;
                    font-family: monospace;
                    font-size: 14px;
                    ${i === pipFontSize ? 'background: #F5F2EB; color: #5E5A56;' : ''}
                    ${i !== max ? 'border-bottom: 1px solid #f0f0f0;' : ''}
                `;
                item.addEventListener('click', (e) => {
                    e.stopPropagation();
                    updateValue(i);
                    menu.remove();
                });
                item.addEventListener('mouseenter', () => {
                    item.style.background = '#F5F2EB';
                    item.style.color = '#5E5A56';
                });
                item.addEventListener('mouseleave', () => {
                    if (i !== pipFontSize) {
                        item.style.background = '';
                        item.style.color = '';
                    }
                });
                menu.appendChild(item);
            }

            pipFontSizeValue.appendChild(menu);
            _log('[PiP Settings] Menu created and appended');
            
            // 滚动到当前值的位置
            setTimeout(() => {
                const currentItem = Array.from(menu.children).find(item => 
                    item.textContent === `${pipFontSize}${unit}`
                );
                if (currentItem) {
                    currentItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }
            }, 0);
            
            const closeMenu = (e) => {
                if (!pipFontSizeValue.contains(e.target)) {
                    menu.remove();
                    document.removeEventListener('click', closeMenu);
                }
            };
            setTimeout(() => document.addEventListener('click', closeMenu), 0);
        });

        // 初始化显示
        updateValue(pipFontSize);
        _log('[PiP Settings] Font size control initialized');
    } else {
        _log('[PiP Settings] pipFontSizeValue not found');
    }

    // PiP注音大小控件
    if (pipRubyScaleValue) {
        const min = parseFloat(pipRubyScaleValue.dataset.min) || 0.2;
        const max = parseFloat(pipRubyScaleValue.dataset.max) || 1.0;
        const step = parseFloat(pipRubyScaleValue.dataset.step) || 0.05;
        const unit = pipRubyScaleValue.dataset.unit || 'x';
        const precision = parseInt(pipRubyScaleValue.dataset.precision) || 2;

        // 更新显示值
        const updateValue = (value) => {
            pipRubyScaleValue.textContent = `[${value.toFixed(precision)}${unit}]`;
            pipRubyScale = value;
            updatePiPStyles();
        };

        // 滚轮事件
        pipRubyScaleValue.addEventListener('wheel', (e) => {
            if (pipRubyScaleValue.querySelector('.cc-value-menu')) return;
            e.preventDefault();
            const delta = e.deltaY > 0 ? -step : step;
            let newValue = parseFloat((pipRubyScale + delta).toFixed(precision));
            newValue = Math.max(min, Math.min(max, newValue));
            if (Math.abs(newValue - pipRubyScale) >= step / 2) {
                newValue = Math.round(newValue / step) * step;
                newValue = parseFloat(newValue.toFixed(precision));
                if (newValue !== pipRubyScale) {
                    updateValue(newValue);
                }
            }
        });

        // 点击事件 - 显示数值列表
        pipRubyScaleValue.addEventListener('click', (e) => {
            e.stopPropagation();
            const existingMenu = pipRubyScaleValue.querySelector('.cc-value-menu');
            if (existingMenu) {
                existingMenu.remove();
                return;
            }

            const menu = document.createElement('div');
            menu.className = 'cc-value-menu';
            menu.style.cssText = `
                position: absolute;
                right: 0;
                top: 100%;
                margin-top: 4px;
                background: white;
                border: 1px solid #ddd;
                border-radius: 6px;
                box-shadow: 0 4px 12px rgba(0,0,0,0.15);
                max-height: 200px;
                overflow-y: auto;
                z-index: 1000;
            `;

            for (let i = min; i <= max; i = parseFloat((i + step).toFixed(precision))) {
                const item = document.createElement('div');
                item.textContent = `${i.toFixed(precision)}${unit}`;
                item.style.cssText = `
                    padding: 8px 16px;
                    cursor: pointer;
                    font-family: monospace;
                    font-size: 14px;
                    ${Math.abs(i - pipRubyScale) < step / 10 ? 'background: #F5F2EB; color: #5E5A56;' : ''}
                    ${i !== max ? 'border-bottom: 1px solid #f0f0f0;' : ''}
                `;
                item.addEventListener('click', (e) => {
                    e.stopPropagation();
                    updateValue(i);
                    menu.remove();
                });
                item.addEventListener('mouseenter', () => {
                    item.style.background = '#F5F2EB';
                    item.style.color = '#5E5A56';
                });
                item.addEventListener('mouseleave', () => {
                    if (Math.abs(i - pipRubyScale) >= step / 10) {
                        item.style.background = '';
                        item.style.color = '';
                    }
                });
                menu.appendChild(item);
            }

            pipRubyScaleValue.appendChild(menu);
            
            // 滚动到当前值的位置
            setTimeout(() => {
                const currentItem = Array.from(menu.children).find(item => 
                    item.textContent === `${pipRubyScale.toFixed(precision)}${unit}`
                );
                if (currentItem) {
                    currentItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }
            }, 0);
            
            const closeMenu = (e) => {
                if (!pipRubyScaleValue.contains(e.target)) {
                    menu.remove();
                    document.removeEventListener('click', closeMenu);
                }
            };
            setTimeout(() => document.addEventListener('click', closeMenu), 0);
        });

        // 初始化显示
        updateValue(pipRubyScale);
    }

    // PiP翻译大小控件
    if (pipTransSizeValue) {
        const min = parseInt(pipTransSizeValue.dataset.min) || 10;
        const max = parseInt(pipTransSizeValue.dataset.max) || 40;
        const step = parseInt(pipTransSizeValue.dataset.step) || 1;
        const unit = pipTransSizeValue.dataset.unit || 'px';

        // 更新显示值
        const updateValue = (value) => {
            pipTransSizeValue.textContent = `[${value}${unit}]`;
            pipTransSize = value;
            updatePiPStyles();
        };

        // 滚轮事件
        pipTransSizeValue.addEventListener('wheel', (e) => {
            if (pipTransSizeValue.querySelector('.cc-value-menu')) return;
            e.preventDefault();
            const delta = e.deltaY > 0 ? -step : step;
            let newValue = pipTransSize + delta;
            newValue = Math.max(min, Math.min(max, newValue));
            if (newValue !== pipTransSize) {
                updateValue(newValue);
            }
        });

        // 点击事件 - 显示数值列表
        pipTransSizeValue.addEventListener('click', (e) => {
            e.stopPropagation();
            const existingMenu = pipTransSizeValue.querySelector('.cc-value-menu');
            if (existingMenu) {
                existingMenu.remove();
                return;
            }

            const menu = document.createElement('div');
            menu.className = 'cc-value-menu';
            menu.style.cssText = `
                position: absolute;
                right: 0;
                top: 100%;
                margin-top: 4px;
                background: white;
                border: 1px solid #ddd;
                border-radius: 6px;
                box-shadow: 0 4px 12px rgba(0,0,0,0.15);
                max-height: 200px;
                overflow-y: auto;
                z-index: 1000;
            `;

            for (let i = min; i <= max; i += step) {
                const item = document.createElement('div');
                item.textContent = `${i}${unit}`;
                item.style.cssText = `
                    padding: 8px 16px;
                    cursor: pointer;
                    font-family: monospace;
                    font-size: 14px;
                    ${i === pipTransSize ? 'background: #F5F2EB; color: #5E5A56;' : ''}
                    ${i !== max ? 'border-bottom: 1px solid #f0f0f0;' : ''}
                `;
                item.addEventListener('click', (e) => {
                    e.stopPropagation();
                    updateValue(i);
                    menu.remove();
                });
                item.addEventListener('mouseenter', () => {
                    item.style.background = '#F5F2EB';
                    item.style.color = '#5E5A56';
                });
                item.addEventListener('mouseleave', () => {
                    if (i !== pipTransSize) {
                        item.style.background = '';
                        item.style.color = '';
                    }
                });
                menu.appendChild(item);
            }

            pipTransSizeValue.appendChild(menu);
            
            // 滚动到当前值的位置
            setTimeout(() => {
                const currentItem = Array.from(menu.children).find(item => 
                    item.textContent === `${pipTransSize}${unit}`
                );
                if (currentItem) {
                    currentItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }
            }, 0);
            
            const closeMenu = (e) => {
                if (!pipTransSizeValue.contains(e.target)) {
                    menu.remove();
                    document.removeEventListener('click', closeMenu);
                }
            };
            setTimeout(() => document.addEventListener('click', closeMenu), 0);
        });

        // 初始化显示
        updateValue(pipTransSize);
    }

    if (pipBgColorInput) {
        pipBgColorInput.addEventListener('input', function () {
            if (pipBgColorVal) pipBgColorVal.textContent = this.value.toUpperCase();
            updatePiPStyles();
        });
    }
}

// Background image feature removed
// if (pipBgImageInput) {
//     pipBgImageInput.addEventListener('input', updatePiPStyles);
// }

// Add file upload handler for background image - REMOVED
// const pipBgImageFileInput = document.getElementById('pip-bg-image-file');
// if (pipBgImageFileInput) {
//     pipBgImageFileInput.addEventListener('change', function (e) {
//         const file = e.target.files[0];
//         if (file && file.type.startsWith('image/')) {
//             const reader = new FileReader();
//             reader.onload = function (event) {
//                 const dataURL = event.target.result;
//                 // Set the data URL to the text input
//                 if (pipBgImageInput) {
//                     pipBgImageInput.value = dataURL;
//                     updatePiPStyles();
//                 }
//             };
//             reader.readAsDataURL(file);
//         }
//     });
// }

// ============================================================
// DOMAIN: App Init (应用初始化)
// ============================================================
function initApp() {
    subtitlesContainer = document.getElementById("subtitles-container");

    if (typeof initExportBindings === 'function') initExportBindings();

    const subtitlesDataElement = document.getElementById("subtitles-data");
    if (subtitlesDataElement) {
        try {
            subtitlesData = JSON.parse(subtitlesDataElement.textContent);
        } catch (e) {
            subtitlesContainer.innerHTML = `<div style='color: red; padding: 20px;'>错误: 字幕数据解析失败: ${e.message}</div>`;
            return;
        }
        _initAfterDataLoaded();
    }

    const mediaInfoElement = document.getElementById("media-info");
    if (mediaInfoElement) {
        try {
            const mediaInfo = JSON.parse(mediaInfoElement.textContent);
            let titleNoExt = "媒体";
            if (mediaInfo && mediaInfo.subtitle_filename) {
                titleNoExt = mediaInfo.subtitle_filename.replace(/\.[^/.]+$/, "");
                document.title = titleNoExt;
                const mediaTitleElement = document.getElementById('media-title');
                if (mediaTitleElement) mediaTitleElement.textContent = titleNoExt;
            }
            if (mediaInfo && mediaInfo.default_media_src) {
                _log('Auto-loading default media:', mediaInfo.default_media_src);
                mediaEngine.loadMedia(mediaInfo.default_media_src, titleNoExt, null, false);
            } else {
                if (mediaUrlInput) {
                    mediaUrlInput.value = "";
                    mediaUrlInput.placeholder = "输入媒体URL（按回车导入）";
                }
            }
        } catch (e) {
            _log('Media info not available or invalid', e);
        }
    }

    const chaptersDataElement = document.getElementById("chapters-data");
    if (chaptersDataElement) {
        try {
            chaptersData = JSON.parse(chaptersDataElement.textContent);
        } catch (e) {
            chaptersData = [];
        }
    }
}

// ============================================================
// DOMAIN: Subtitle Rendering (字幕渲染)
// ============================================================
function _renderSubtitleCards() {
    if (!subtitlesData || subtitlesData.length === 0) {
        return;
    }
    const container = document.getElementById('subtitles-container');
    if (!container) {
        return;
    }
    const htmlParts = [];
    let lastSpeaker = null;

    for (let lineIdx = 0; lineIdx < subtitlesData.length; lineIdx++) {
        const line = subtitlesData[lineIdx];
        const lineTimestamp = line.timestamp || 0;
        const speaker = line.speaker;

        let hasTag = false;
        let displaySpeaker = null;
        const effectiveSpeaker = speaker || '-';

        if (effectiveSpeaker !== '-' && effectiveSpeaker !== lastSpeaker) {
            hasTag = true;
            displaySpeaker = effectiveSpeaker;
            lastSpeaker = effectiveSpeaker;
        } else if (effectiveSpeaker === '-') {
            lastSpeaker = '-';
        } else {
            lastSpeaker = effectiveSpeaker;
        }

        let cardClass = 'subtitle-card';
        if (hasTag) cardClass += ' has-tag';
        if (displaySpeaker === '-') cardClass += ' narrator-card';

        htmlParts.push(`<div class="${cardClass}" data-timestamp="${lineTimestamp}" data-line-index="${lineIdx}" data-lang="${currentLanguage || 'ja'}">`);

        if (hasTag && displaySpeaker) {
            htmlParts.push(`<div class="speaker-tag">${displaySpeaker}</div>`);
        }

        htmlParts.push('<div class="subtitle-words">');

        const words = line.words || [];
        if (!words.length) {
            htmlParts.push(`<span class="word" style="padding: 2px 4px;">${line.text || ''}</span>`);
        } else {
            for (let wordIdx = 0; wordIdx < words.length; wordIdx++) {
                const word = words[wordIdx];
                if (typeof word !== 'object') continue;

                const surface = word.surface || '';
                const reading = word.reading || '';
                const pos = word.pos || 'その他';
                const timestamp = word.timestamp !== undefined ? word.timestamp : lineTimestamp;

                const classes = ['word'];
                if (surface.length === 1) classes.push('single-char');

                const isVocab = word.is_vocab || false;
                if (isVocab) classes.push('ai-vocab');
                if (word.is_grammar) classes.push('grammar-tag');

                const jlpt = word.jlpt || word.vocab_level;
                if (jlpt && jlpt !== '0' && jlpt !== 'Unknown') {
                    classes.push(`jlpt-${jlpt.toLowerCase()}`);
                }

                let attrs = `class="${classes.join(' ')}" data-timestamp="${timestamp}" data-line-index="${lineIdx}" data-word-index="${wordIdx}" data-pos="${pos}"`;

                if (isVocab) {
                    if (word.vocab_meaning) attrs += ` data-meaning="${word.vocab_meaning}"`;
                    if (word.vocab_prototype) attrs += ` data-prototype="${word.vocab_prototype}"`;
                    if (word.vocab_orig_text) attrs += ` data-orig-text="${word.vocab_orig_text}"`;
                    if (word.vocab_level) attrs += ` data-level="${word.vocab_level}"`;
                    if (word.vocab_reading) attrs += ` data-reading="${word.vocab_reading}"`;
                }

                htmlParts.push(`<span ${attrs}>`);

                if (reading) {
                    htmlParts.push(`<span class="reading">${reading}</span>`);
                }

                let bgStyle = '';
                if (pos !== 'EN' && pos !== 'Punctuation') {
                    const bgColor = posColors[pos] || posColors['その他'];
                    bgStyle = ` style="background-color: ${bgColor};"`;
                }
                htmlParts.push(`<span class="pos-bg"${bgStyle}>`);
                htmlParts.push(`<span class="surface">${surface}</span>`);
                htmlParts.push('</span>');
                htmlParts.push('</span>');

                if (wordIdx < words.length - 1) {
                    htmlParts.push('<span class="word-space"> </span>');
                }
            }
        }

        htmlParts.push('</div>');

        const translation = line.translation || '';
        const notes = line.notes || '';
        const contentParts = [];

        if (translation) {
            contentParts.push(`<div class="subtitle-translation">${renderMarkdown(translation)}</div>`);
        }
        if (notes) {
            contentParts.push(`<div class="subtitle-notes">${renderMarkdown(notes)}</div>`);
        }

        if (contentParts.length > 0) {
            htmlParts.push('<div class="subtitle-translation-box">');
            htmlParts.push(...contentParts);
            htmlParts.push('</div>');
        }

        htmlParts.push('</div>');
    }

    container.innerHTML = htmlParts.join('');
}
window._renderSubtitleCards = _renderSubtitleCards;

function _initAfterDataLoaded() {
    if (!subtitlesData || subtitlesData.length === 0) {
        return;
    }

    try {
        initDynamicTags();
        initGlobalScrollListeners();
        generateOutline();
        renderFilters();
    } catch (e) {
        subtitlesContainer.innerHTML = `<div style='color: red; padding: 20px;'>错误: 初始化失败: ${e.message}<br><pre>${e.stack}</pre></div>`;
        return;
    }

    try {
        initSubtitles();
        initSpeakerFilter();
    } catch (e) {
        console.error("Init subtitles error:", e);
        subtitlesContainer.innerHTML += `<div style='color: red; padding: 20px;'>错误: 初始化失败: ${e.message}</div>`;
    }

    try {
        bindGlobalCCSettings();
        initPiPSettings();
    } catch (e) {
        console.error("Init settings error:", e);
    }
}
window._initAfterDataLoaded = _initAfterDataLoaded;
window._setSubtitlesData = function(data) { subtitlesData = data; };

window.loadSubtitlesFromAPI = async function(content, format, language, extras) {
    try {
        const body = { content, format, language };
        if (extras) {
            if (extras.translation_content) body.translation_content = extras.translation_content;
            if (extras.ruby_content) body.ruby_content = extras.ruby_content;
            if (extras.speaker_content) body.speaker_content = extras.speaker_content;
            if (extras.chapter_content) body.chapter_content = extras.chapter_content;
            if (extras.vocab_content) body.vocab_content = extras.vocab_content;
        }

        _log(`loadSubtitlesFromAPI: sending request, content length=${content.length}`);
        const response = await fetch('/api/subtitles/process', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        if (!response.ok) {
            const err = await response.json().catch(() => ({ detail: response.statusText }));
            throw new Error(err.detail || `HTTP ${response.status}`);
        }
        const data = await response.json();
        subtitlesData = data.lines || [];
        chaptersData = data.chapters || [];
        window.currentLanguage = data.detected_language || 'ja';

        _log(`loadSubtitlesFromAPI: got ${subtitlesData.length} lines, ${chaptersData.length} chapters, lang=${window.currentLanguage}`);

        document.querySelectorAll('.subtitle-card').forEach(c => c.remove());
        _renderSubtitleCards();
        _initAfterDataLoaded();
        return data;
    } catch (e) {
        console.error('loadSubtitlesFromAPI failed:', e);
        throw e;
    }
};

// initApp(); // Moved to the end of file to prevent ReferenceError

function initDynamicTags() {
    if (!subtitlesData) return;

    // 1. Scan data for tags (types and levels)
    const typeSet = new Set();
    const levelSet = new Set();
    subtitlesData.forEach(line => {
        if (line.words) {
            line.words.forEach(w => {
                if (w.is_vocab) {
                    if (w.vocab_type) {
                        typeSet.add(w.vocab_type);
                    }
                    if (w.vocab_level) {
                        levelSet.add(w.vocab_level);
                    }
                }
            });
        }
    });
    // Sort
    allTypes = Array.from(typeSet).sort();
    allLevels = Array.from(levelSet).sort();

    // Initialize filterState (Select all by default)
    filterState.type = new Set(allTypes);
    filterState.level = new Set(allLevels);

    _log(`initDynamicTags完成: allTypes=${JSON.stringify(allTypes)}, allLevels=${JSON.stringify(allLevels)}`);
    _log(`filterState.type=${JSON.stringify(Array.from(filterState.type))}, filterState.level=${JSON.stringify(Array.from(filterState.level))}`);

    // 2. Dynamic CSS Generation
    const styleId = 'dynamic-tag-styles';
    let styleEl = document.getElementById(styleId);
    if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = styleId;
        document.head.appendChild(styleEl);
    }

    let cssRules = '';
    allLevels.forEach((tag, index) => {
        const color = COLOR_PALETTE[index % COLOR_PALETTE.length];
        // Safe CSS string for attribute selector (escape quotes)
        const safeTag = tag.replace(/"/g, '\\"');

        // Color Rule
        cssRules += `
                    .word[data-level="${safeTag}"] {
                        --marker-color: ${color};
                    }
                `;

        // Mask Exception Rule (Uncheck = Unmask)
        // body.mask-mode.unmask-tag-{index} .word...
        cssRules += `
                    body.mask-mode.unmask-tag-${index} .word.ai-vocab[data-level="${safeTag}"] .surface,
                    body.mask-mode.unmask-tag-${index} .word.ai-vocab[data-level="${safeTag}"] .reading {
                        color: inherit !important;
                    }
                `;
    });
    styleEl.textContent = cssRules;

    // 3. Render Filters
    renderFilters();
}

// 右侧面板相关元素
// 右侧面板相关元素 (Updated for Drawer)
const moreBtn = document.getElementById("more-btn");
const drawerPanel = document.getElementById("drawer-panel");
const drawerOverlay = document.getElementById("drawer-overlay");


// 媒体导入相关元素
const mediaFileInput = document.getElementById("media-file-input");
const importFileBtn = document.getElementById("import-file-btn");
const mediaUrlInput = document.getElementById("media-url-input");
// const importUrlBtn = document.getElementById("import-url-btn"); // Removed
const resetMediaBtn = document.getElementById("reset-media-btn"); // New
const saveDefaultMediaBtn = document.getElementById("save-default-media-btn"); // New

// 显示控制相关元素
const toggleRubyBtn = document.getElementById("toggle-ruby-btn");
const toggleTranslationBtn = document.getElementById("toggle-translation-btn");
const mediaTitle = document.getElementById("media-title");

// 复读模式相关元素
const repeatBtn = document.getElementById("repeat-btn");
const repeatInfo = document.getElementById("repeat-info");
const repeatStartEl = document.getElementById("repeat-start");
const repeatEndEl = document.getElementById("repeat-end");


// --- Markdown Helpers ---
function renderMarkdown(text) {
    if (!text) return '';

    // 1. Escape HTML (Basic XSS prevention)
    let html = text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

    // 2. Code Blocks (```block```)
    // Note: We handle this first to avoid parsing internal markdown
    const codeBlockRegex = /```([\s\S]*?)```/g;
    const codeBlocks = [];
    html = html.replace(codeBlockRegex, (match, code) => {
        codeBlocks.push(code);
        return `__CODE_BLOCK_${codeBlocks.length - 1}__`;
    });

    // 3. Inline Code (`code`)
    const inlineCodeRegex = /`([^`]+)`/g;
    const inlineCodes = [];
    html = html.replace(inlineCodeRegex, (match, code) => {
        inlineCodes.push(code);
        return `__INLINE_CODE_${inlineCodes.length - 1}__`;
    });

    // 4. Bold (**text**)
    html = html.replace(/\*\*(.*?)\*\*/g, '<b>$1</b>');

    // 5. Highlight (==text==)
    html = html.replace(/==(.*?)==/g, '<mark>$1</mark>');

    // 6. Underline
    // Handle both __text__ and <u>text</u> (which is escaped to &lt;u&gt;)
    // Use [\s\S] to match across newlines
    html = html.replace(/__(.*?)__/g, '<u>$1</u>');
    html = html.replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/gi, '<u>$1</u>');

    // 7. Restore Code
    html = html.replace(/__INLINE_CODE_(\d+)__/g, (match, index) => {
        return `<code>${inlineCodes[index]}</code>`;
    });
    html = html.replace(/__CODE_BLOCK_(\d+)__/g, (match, index) => {
        return `<pre><code>${codeBlocks[index]}</code></pre>`;
    });

    // 8. Line breaks to <br>
    html = html.replace(/\n/g, '<br>');

    return html;
}

function insertMarkdownSyntax(textarea, prefix, suffix) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value;
    const before = text.substring(0, start);
    const selected = text.substring(start, end);
    const after = text.substring(end);

    textarea.value = before + prefix + selected + suffix + after;

    // Restore selection (wrapping the content)
    textarea.selectionStart = start + prefix.length;
    textarea.selectionEnd = end + prefix.length;
    textarea.focus();
}

// ---------------------------


// 编辑模式函数 - 支持点击任意卡片进行编辑，不依赖active状态
// ============================================================
// DOMAIN: Edit Mode (编辑模式)
// ============================================================
function toggleEditMode(card = null) {
    // 如果没有提供卡片，查找当前活跃卡片或第一个卡片
    let targetCard = card;

    // 如果没有提供卡片，检查当前是否有编辑框
    if (!targetCard) {
        const existingEditor = subtitlesContainer.querySelector('.line-editor');
        if (existingEditor) {
            // 移除编辑器
            existingEditor.remove();
            return;
        }

        // 如果没有编辑框，选择第一个卡片
        targetCard = subtitlesContainer.querySelector('.subtitle-card:first-child');
    }

    // 如果还是没有卡片，直接返回
    if (!targetCard) {
        return;
    }

    // 检查是否已经处于编辑模式
    const existingEditor = targetCard.querySelector('.line-editor');
    if (existingEditor) {
        // 移除编辑器
        existingEditor.remove();
        return;
    }

    // 自动暂停播放（如果有媒体的话）
    if (mediaEngine.hasMedia()) {
        mediaEngine.pause();
    }

    // 移除其他卡片上的编辑器
    document.querySelectorAll('.line-editor').forEach(editor => editor.remove());

    // 获取当前行索引
    const lineIndex = parseInt(targetCard.dataset.lineIndex);
    const lineData = subtitlesData[lineIndex];

    // 生成当前行的ruby格式文本
    let rubyText = '';
    lineData.words.forEach(word => {
        const surface = word.surface;
        const reading = word.reading;

        if (reading) {
            // 有注音标记(或者有读音)，输出带注音的格式
            rubyText += `${surface}[${reading}]`;
        } else {
            // 没有注音标记，只输出原文
            rubyText += surface;
        }
    });

    // 创建编辑器容器
    const editorContainer = document.createElement('div');
    editorContainer.className = 'line-editor';
    editorContainer.style.marginTop = '10px';
    editorContainer.style.padding = '15px';
    editorContainer.style.backgroundColor = '#f8f9fa';
    editorContainer.style.border = '1px solid #dee2e6';
    editorContainer.style.borderRadius = '4px';
    editorContainer.style.display = 'flex';
    editorContainer.style.flexDirection = 'column';
    editorContainer.style.gap = '15px';

    // 阻止编辑框内的点击事件冒泡，防止触发播放
    editorContainer.addEventListener('click', function (e) {
        e.stopPropagation();
    });

    // 阻止编辑框内的上下文菜单事件
    editorContainer.addEventListener('contextmenu', function (e) {
        e.stopPropagation();
    });

    // 阻止编辑框内的按键冒泡，防止触发全局快捷键
    editorContainer.addEventListener('keydown', function (e) {
        e.stopPropagation();
    });

    // 辅助函数：实现textarea自动扩展
    function setupAutoExpandTextarea(textarea, initialValue) {
        // 设置初始值
        textarea.value = initialValue;

        // 设置基础样式
        textarea.style.width = '100%';
        textarea.style.minHeight = '45px'; // 保底高度，确保有足够的初始高度
        textarea.style.padding = '8px';
        textarea.style.border = '1px solid #ced4da';
        textarea.style.borderRadius = '4px';
        textarea.style.fontSize = '14px';
        textarea.style.fontFamily = 'inherit'; // Changed from monospace to avoid font issues with CJK
        textarea.setAttribute('lang', 'ja'); // Ensure correct font fallback
        textarea.style.resize = 'none'; // 禁用手动调整大小
        textarea.style.overflow = 'hidden';
        textarea.style.whiteSpace = 'pre-wrap';
        textarea.style.wordWrap = 'break-word';

        // 实现自动扩展功能
        function autoExpand() {
            // 重置高度以获取正确的scrollHeight
            this.style.height = 'auto';
            // 设置新高度，考虑padding和border
            this.style.height = this.scrollHeight + 16 + 'px'; // 16px是上下padding的总和
        }

        // 监听多种事件以确保自动扩展
        textarea.addEventListener('input', autoExpand);
        textarea.addEventListener('change', autoExpand);
        textarea.addEventListener('keydown', function (e) {
            // 回车和换行时也触发自动扩展
            if (e.code === 'Enter') {
                setTimeout(autoExpand.bind(this), TIMING.IMMEDIATE);
            }
        });

        // 初始化高度
        autoExpand.call(textarea);

        // 阻止空格键触发播放
        textarea.addEventListener('keydown', function (e) {
            if (e.code === 'Space') {
                // 允许输入空格，不阻止默认行为
                return;
            }
        });
    }

    // 1. 假名/原文编辑区
    const rubyEditorDiv = document.createElement('div');
    rubyEditorDiv.innerHTML = '<strong>假名/原文编辑：</strong>';
    rubyEditorDiv.style.marginBottom = '5px';

    const rubyTextarea = document.createElement('textarea');
    setupAutoExpandTextarea(rubyTextarea, rubyText);
    rubyEditorDiv.appendChild(rubyTextarea);
    editorContainer.appendChild(rubyEditorDiv);

    // 笔记编辑区
    const noteEditorDiv = document.createElement('div');
    noteEditorDiv.innerHTML = '<strong>笔记/翻译编辑 (支持Markdown)：</strong>';
    noteEditorDiv.style.marginBottom = '5px';

    const noteTextarea = document.createElement('textarea');
    // 编辑框显示合并后的内容：translation + notes
    let initialContent = lineData.translation || '';
    if (lineData.notes) {
        // 只有当translation不为空时才添加换行符
        if (initialContent) {
            initialContent = initialContent + '\n' + lineData.notes;
        } else {
            initialContent = lineData.notes;
        }
    }
    setupAutoExpandTextarea(noteTextarea, initialContent);

    // Markdown Shortcuts
    noteTextarea.addEventListener('keydown', function (e) {
        // Ctrl/Cmd + B (Bold)
        if ((e.ctrlKey || e.metaKey) && e.key === 'b') {
            e.preventDefault();
            insertMarkdownSyntax(this, '**', '**');
        }
        // Ctrl/Cmd + H (Highlight)
        else if ((e.ctrlKey || e.metaKey) && e.key === 'h') {
            e.preventDefault();
            insertMarkdownSyntax(this, '==', '==');
        }
        // Ctrl/Cmd + U (Underline)
        else if ((e.ctrlKey || e.metaKey) && e.key === 'u') {
            e.preventDefault();
            insertMarkdownSyntax(this, '__', '__');
        }
        // Ctrl/Cmd + ` (Inline Code)
        else if ((e.ctrlKey || e.metaKey) && e.key === '`') {
            e.preventDefault();
            insertMarkdownSyntax(this, '`', '`');
        }
    });

    noteEditorDiv.appendChild(noteTextarea);
    editorContainer.appendChild(noteEditorDiv);

    // 创建按钮容器
    const buttonContainer = document.createElement('div');
    buttonContainer.style.display = 'flex';
    buttonContainer.style.gap = '10px';
    buttonContainer.style.marginTop = '10px';
    buttonContainer.style.justifyContent = 'flex-start';

    // 创建保存按钮
    const saveBtn = document.createElement('button');
    saveBtn.textContent = '保存';
    saveBtn.style.padding = '6px 12px';
    saveBtn.style.backgroundColor = '#28a745';
    saveBtn.style.color = 'white';
    saveBtn.style.border = 'none';
    saveBtn.style.borderRadius = '4px';
    saveBtn.style.cursor = 'pointer';
    saveBtn.addEventListener('click', function () {
        saveEdit(lineIndex, rubyTextarea.value, noteTextarea.value);
        // 移除编辑器
        editorContainer.remove();
    });
    buttonContainer.appendChild(saveBtn);

    // 创建取消按钮
    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = '取消';
    cancelBtn.style.padding = '6px 12px';
    cancelBtn.style.backgroundColor = '#dc3545';
    cancelBtn.style.color = 'white';
    cancelBtn.style.border = 'none';
    cancelBtn.style.borderRadius = '4px';
    cancelBtn.style.cursor = 'pointer';
    cancelBtn.addEventListener('click', function () {
        // 移除编辑器
        editorContainer.remove();
    });
    buttonContainer.appendChild(cancelBtn);

    editorContainer.appendChild(buttonContainer);

    // 添加编辑器到卡片
    targetCard.appendChild(editorContainer);

    // 自动聚焦到第一个编辑框
    rubyTextarea.focus();

    // 监听 Ctrl+Enter 和 Ctrl+S 保存
    editorContainer.addEventListener('keydown', function (e) {
        if (e.ctrlKey && (e.code === 'Enter' || e.key === 's')) {
            saveEdit(lineIndex, rubyTextarea.value, noteTextarea.value);
            editorContainer.remove();
        }
    });
}

// 保存编辑内容
function saveEdit(lineIndex, rubyText, noteText) {
    const lineData = subtitlesData[lineIndex];

    // 更新假名/原文
    parseAndSaveRubyText(lineIndex, rubyText);

    // 更新翻译和笔记
    // 将noteText按换行符拆分，第一行是translation，后续行是notes
    const lines = noteText.split('\n').filter(line => line.trim() !== '');
    
    if (lines.length > 0) {
        // 第一行是翻译
        lineData.translation = lines[0];
        
        // 剩余行是笔记
        if (lines.length > 1) {
            lineData.notes = lines.slice(1).join('\n');
        } else {
            // 如果只有一行，清除notes字段
            lineData.notes = '';
        }
    } else {
        // 如果内容为空，清空translation和notes
        lineData.translation = '';
        lineData.notes = '';
    }
    
    // 重新生成当前卡片 DOM
    updateCardDOM(lineIndex);
}

// 解析并保存ruby文本 - 实现"有即战队"的原则 (Sequential Consumption Fix)
function parseAndSaveRubyText(lineIndex, rubyText) {
    const lineData = subtitlesData[lineIndex];

    // 1. 重置所有词语的reading
    lineData.words.forEach(word => {
        word.reading = "";
    });

    // 2. 顺序消耗逻辑 (Sequential Consumption)
    // 这种逻辑假设用户不会打乱词语的顺序，只修改注音或做微小的修正
    let remainingText = rubyText.trim();

    for (let i = 0; i < lineData.words.length; i++) {
        const word = lineData.words[i];
        const surface = word.surface;

        // 跳过开头的空白字符
        remainingText = remainingText.trim();

        // 检查是否匹配当前的词语原文
        // 注意：如果用户修改了原文 (Surface)，这种严格匹配会失败
        // 但这是预期的：用户应该只修改注音，或者在不改变分词结构的前提下修改

        if (remainingText.startsWith(surface)) {
            // 消耗掉原文部分
            remainingText = remainingText.substring(surface.length);

            // 检查紧接着是否有注音标记 [...]
            // 允许原文和注音之间有空格吗？通常没有，但可以容错
            const nextOpenBracket = remainingText.trim().indexOf('[');

            // 如果[在最前面（或者只隔了空格）
            if (nextOpenBracket === 0) {
                // 找到闭合的 ]
                // 注意：这里需要处理原始 remainingText (trim可能去掉了空格)
                // 简单起见，我们对 remainingText 再做一次 trimStart 处理
                remainingText = remainingText.trim();

                const closeBracket = remainingText.indexOf(']');
                if (closeBracket !== -1) {
                    // 提取读音
                    const newReading = remainingText.substring(1, closeBracket); // 去掉 [
                    word.reading = newReading;
                    word.need_annotation = true; // 确保下次编辑时能正确生成 [Annotation]

                    // 消耗掉注音部分
                    remainingText = remainingText.substring(closeBracket + 1);
                }
            } else {
                // 没有注音，或者注音离得很远 (可能是下一个词的)
                // 这种情况认为该词没有注音，reading 保持为空
                word.need_annotation = false;
            }

        } else {
            console.warn(`Mismatch in parseAndSaveRubyText: Expected '${surface}' but found '${remainingText.substring(0, 10)}...'`);
            // 只要有一个匹配不上，后续的可能都会错位。
            // 这是一个简单的容错：如果匹配不上，尝试在 remainingText 中向后搜索 surface?
            // 或者直接跳过当前词？
            // 为了防止"混乱"，我们选择保守策略：跳过当前词，继续尝试匹配下一个词
            // 这样至少部分匹配是正确的
        }
    }
}

// 辅助函数：转义正则表达式中的特殊字符
function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // $&表示整个匹配的字符串
}

// 初始化卡片列表
// 初始化缓存的卡片列表
// 初始化卡片列表
// ============================================================
// DOMAIN: Lazy Loading / Card Management (懒加载 / 卡片管理)
// ============================================================
function initCards() {
    subtitlesContainer = document.getElementById('subtitles-container');
    if (!subtitlesContainer) {
        return;
    }

    let allCards = Array.from(subtitlesContainer.querySelectorAll(".subtitle-card"));

    // Store the original unfiltered cards for reference (only store once)
    if (!window.allOriginalCards) {
        window.allOriginalCards = allCards;
    } else {
        // Use the stored original cards for filtering
        allCards = window.allOriginalCards;
    }

    // Filter cards if in chapter filter mode
    if (filteredChapterIndex >= 0 && allCards.length > 0) {
        // Use the stored original allCards array for end time calculation
        const originalAllCards = window.allOriginalCards;

        allCards = originalAllCards.filter((card, originalIndex) => {
            // Get card start time (in seconds)
            const cardStartTime = parseInt(card.getAttribute('data-timestamp')) / 1000;

            // Calculate card end time (in seconds) using ORIGINAL index
            let cardEndTime;
            if (originalIndex < originalAllCards.length - 1) {
                cardEndTime = parseInt(originalAllCards[originalIndex + 1].getAttribute('data-timestamp')) / 1000;
            } else {
                // Last card: use chapter end time or total duration
                const duration = mediaEngine ? mediaEngine.getDuration() : 0;
                cardEndTime = chapterEndTime > 0 ? chapterEndTime : duration;
            }

            // Check if card overlaps with filtered chapter
            return isInFilteredChapter(cardStartTime, cardEndTime);
        });
    }

    allCardElements = allCards;

    // cachedCards must reference the filtered dataset for display
    cachedCards = allCardElements;

    // 2. Optimization: Populate vocabPrototypeMap from existing elements
    // (Must do this BEFORE detaching, or iterate the array, because querySelectorAll won't find detached nodes)
    vocabPrototypeMap.clear();
    allCardElements.forEach(card => {
        const vocabs = card.querySelectorAll('.word.ai-vocab');
        vocabs.forEach(el => {
            const proto = el.getAttribute('data-prototype');
            if (proto) {
                if (!vocabPrototypeMap.has(proto)) vocabPrototypeMap.set(proto, []);
                vocabPrototypeMap.get(proto).push(el);
            }
        });
    });

    // 3. Clear Container for Progressive Rendering
    if (allCardElements.length > 0) {
        // Keep the container height for a moment? No, we want to rebuild.
        subtitlesContainer.innerHTML = '';
        renderedEndIndex = 0;

        // 4. Initial Render
        renderNextBatch();

        // 5. Setup Intersection Observer
        setupIntersectionObserver();
    }
}

// --- Lazy Loading Helper Functions ---

function renderNextBatch() {
    if (renderedEndIndex >= allCardElements.length) return;

    const fragment = document.createDocumentFragment();
    const endIndex = Math.min(renderedEndIndex + BATCH_SIZE, allCardElements.length);

    for (let i = renderedEndIndex; i < endIndex; i++) {
        fragment.appendChild(allCardElements[i]);
    }
    renderedEndIndex = endIndex;

    // Remove old sentinel if it exists inside container (though we usually append it at end)
    if (scrollSentinel) scrollSentinel.remove();

    // Append new items
    subtitlesContainer.appendChild(fragment);

    // DOM回收：只在元素数量远超过MAX_CARDS时才回收
    // 并且确保不会删除当前播放的卡片
    const currentCards = subtitlesContainer.querySelectorAll('.subtitle-card');
    if (currentCards.length > MAX_CARDS + 50) {
        const toRemove = currentCards.length - MAX_CARDS;
        let removedCount = 0;

        // 只删除最旧的元素，保留最近的200张
        for (let i = 0; i < currentCards.length && removedCount < toRemove; i++) {
            const card = currentCards[i];
            // 不要删除当前播放的卡片
            if (card && !card.classList.contains('scroll-sentinel') && !card.classList.contains('active')) {
                card.remove();
                removedCount++;
            }
        }
    }

    // Add sentinel if more items exist
    if (renderedEndIndex < allCardElements.length) {
        scrollSentinel = document.createElement('div');
        scrollSentinel.className = 'scroll-sentinel';
        scrollSentinel.style.height = '20px'; // Give it some height to hit intersection
        scrollSentinel.style.width = '100%';
        subtitlesContainer.appendChild(scrollSentinel);

        if (observer) observer.observe(scrollSentinel);
    }
}

function setupIntersectionObserver() {
    if (observer) {
        observer.disconnect();
    }

    observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                renderNextBatch();
            }
        });
    }, {
        root: subtitlesContainer,
        rootMargin: '400px' // Preload well in advance
    });

    if (scrollSentinel) observer.observe(scrollSentinel);
}

function renderUntilIndex(index) {
    // Synchronously render until the index is covered
    while (renderedEndIndex <= index && renderedEndIndex < allCardElements.length) {
        renderNextBatch();
    }
}

// 生成字幕卡片
// --- Tooltip & Synced Hover Logic ---
// showTooltip/hideTooltip 定义在 StudyList 区域（增强版，含读音+等级/含义）


// Initialize Subtitles (Event Delegation)
function initSubtitles() {
    initCards(); // Cache cards array

    const container = document.getElementById('subtitles-container');
    if (!container) return;

    // Remove existing listeners if any (to be safe, though usually init runs once)
    // Clone and replace to strip old listeners? No, that might break other things.
    // Just add new ones constants.

    // 1. Click Handling (Delegation)
    container.addEventListener('click', function (e) {
        // Editor protection
        if (e.target.closest('.line-editor') || e.target.classList.contains('line-editor')) return;

        // A. Word Click
        const wordEl = e.target.closest('.word');
        if (wordEl) {
            const sel = window.getSelection();
            if (sel && sel.toString().trim().length > 0) return;

            e.stopPropagation();
            const timestamp = parseInt(wordEl.dataset.timestamp);
            const lineIndex = parseInt(wordEl.dataset.lineIndex);

            if (isRepeatMode) {
                const endTime = (lineIndex < subtitlesData.length - 1) ?
                    subtitlesData[lineIndex + 1].timestamp :
                    (mediaEngine.getDuration() || 0) * 1000;
                setRepeatInterval(timestamp, endTime, lineIndex);
            } else {
                autoScrollEnabled = true;
                userScrolling = false;
                if (mediaEngine && mediaEngine.hasMedia()) {
                    mediaEngine.setCurrentTime(timestamp / 1000);
                    mediaEngine.play();
                }
            }
            return;
        }

        // B. Card Click
        const cardEl = e.target.closest('.subtitle-card');
        if (cardEl) {
            const sel2 = window.getSelection();
            if (sel2 && sel2.toString().trim().length > 0) return;
            const lineIndex = parseInt(cardEl.dataset.lineIndex);
            const timestamp = parseInt(cardEl.dataset.timestamp);
            const line = subtitlesData[lineIndex];
            const speaker = line.speaker || '-';

            if (isRepeatMode) {
                const endTime = (lineIndex < subtitlesData.length - 1) ?
                    subtitlesData[lineIndex + 1].timestamp :
                    (mediaEngine.getDuration() || 0) * 1000;
                setRepeatInterval(timestamp, endTime, lineIndex);
            } else {
                // Check if this card's speaker is filtered out
                if (filterState.selectedSpeakers && !filterState.selectedSpeakers.has(speaker) && !isSpeakerMaskMode) {
                    // Find next visible card in cachedCards (important for chapter filter mode)
                    let foundInCached = false;
                    let currentCardIndex = -1;

                    // First, find the current card's index in cachedCards
                    for (let i = 0; i < cachedCards.length; i++) {
                        if (parseInt(cachedCards[i].getAttribute('data-timestamp')) === timestamp) {
                            currentCardIndex = i;
                            foundInCached = true;
                            break;
                        }
                    }

                    // If current card is not in cachedCards (e.g., outside chapter range), warn and return
                    if (!foundInCached) {
                        console.warn('[说话人筛选] 当前卡片不在筛选范围内，无法跳转:', {
                            cardTimestamp: timestamp,
                            cardTime: (timestamp / 1000).toFixed(2),
                            chapterRange: `${chapterStartTime.toFixed(2)}s - ${chapterEndTime.toFixed(2)}s`,
                            cachedCardsTimestamps: Array.from(cachedCards).map(c => {
                                return {
                                    timestamp: parseInt(c.getAttribute('data-timestamp')),
                                    timeSec: (parseInt(c.getAttribute('data-timestamp')) / 1000).toFixed(2)
                                };
                            })
                        });
                        return;
                    }

                    // Find next visible card in cachedCards
                    let nextCardIndex = currentCardIndex + 1;
                    while (nextCardIndex < cachedCards.length) {
                        const nextCard = cachedCards[nextCardIndex];
                        const nextCardTime = parseInt(nextCard.getAttribute('data-timestamp'));

                        // Find the corresponding line in subtitlesData to get speaker info
                        const nextLine = subtitlesData.find(line => line.timestamp === nextCardTime);
                        if (nextLine) {
                            const nextSpk = nextLine.speaker || '-';
                            if (filterState.selectedSpeakers.has(nextSpk)) {
                                // Found visible card in cachedCards
                                _log(`[说话人筛选] 跳过被筛选的卡片，跳转到cachedCards索引 ${nextCardIndex}`);
                                mediaEngine.setCurrentTime(nextCardTime / 1000);
                                mediaEngine.play();
                                return;
                            }
                        }
                        nextCardIndex++;
                    }

                    // No visible card found in cachedCards
                    _log('[说话人筛选] 没有找到可见的卡片', {
                        currentCardIndex: currentCardIndex,
                        foundInCached: foundInCached,
                        cachedCardsLength: cachedCards.length,
                        allCachedCards: Array.from(cachedCards).map(c => {
                            const cardTime = parseInt(c.getAttribute('data-timestamp'));
                            const cardLine = subtitlesData.find(line => line.timestamp === cardTime);
                            return {
                                timestamp: cardTime,
                                timeSec: (cardTime / 1000).toFixed(2),
                                speaker: cardLine ? cardLine.speaker : 'N/A',
                                isVisible: cardLine && filterState.selectedSpeakers ? filterState.selectedSpeakers.has(cardLine.speaker) : 'N/A'
                            };
                        })
                    });
                    return;
                }

                // Ordinary mode: scroll and play
                autoScrollEnabled = true;
                userScrolling = false;

                // In filter mode, find the correct index in filtered cards
                let scrollIndex = lineIndex;
                if (filteredChapterIndex >= 0) {
                    // Find the card in cachedCards that matches the timestamp
                    for (let i = 0; i < cachedCards.length; i++) {
                        const cardTime = parseInt(cachedCards[i].getAttribute('data-timestamp'));
                        if (cardTime === timestamp) {
                            scrollIndex = i;
                            break;
                        }
                    }
                }

                scrollToCard(scrollIndex, true);
                if (mediaEngine && mediaEngine.hasMedia()) {
                    mediaEngine.setCurrentTime(timestamp / 1000);
                    mediaEngine.play();
                }
            }
        }
    });

    // 2. Hover Handling (Tooltip & Highlight)
    container.addEventListener('mouseover', function (e) {
        const vocabEl = e.target.closest('.ai-vocab');
        if (vocabEl) {
            showTooltip(vocabEl);
            highlightSameWords(vocabEl, true);
        }
    });

    container.addEventListener('mouseout', function (e) {
        const vocabEl = e.target.closest('.ai-vocab');
        if (vocabEl) {
            hideTooltip();
            highlightSameWords(vocabEl, false);
        }
    });

    // 3. Double Click (Edit)
    container.addEventListener('dblclick', function (e) {
        const cardEl = e.target.closest('.subtitle-card');
        if (cardEl) {
            toggleEditMode(cardEl);
        }
    });

    // 4. Context Menu
    container.addEventListener('contextmenu', function (e) {
        const wordEl = e.target.closest('.word');
        if (wordEl) {
            // Allow default context menu but maybe select text?
            // The original code selected text range.
            // Let's replicate that.
            // e.preventDefault(); // Don't prevent default, just select.
            const range = document.createRange();
            const selection = window.getSelection();
            range.selectNode(wordEl);
            selection.removeAllRanges();
            selection.addRange(range);
        }
    });
}

// Update a single card DOM (Client-side render for edits)
function updateCardDOM(lineIndex) {
    const card = document.querySelector(`.subtitle-card[data-line-index="${lineIndex}"]`);
    if (!card) return;

    const line = subtitlesData[lineIndex];

    // 1. Update Subtitle Words (Re-render words)
    let wordsEl = card.querySelector('.subtitle-words');
    if (!wordsEl) {
        wordsEl = document.createElement('div');
        wordsEl.className = 'subtitle-words';
        card.prepend(wordsEl); // Should be before translation
    }
    wordsEl.innerHTML = ''; // Clear old

    if (!line.words || line.words.length === 0) {
        const textEl = document.createElement("span");
        textEl.className = "word";
        textEl.textContent = line.text;
        textEl.style.padding = "2px 4px";
        wordsEl.appendChild(textEl);
    } else {
        const posColors = {
            "名詞": "#D1F2EB", "動詞": "#D6EAF8", "形容詞": "#FCF3CF",
            "形容動詞": "#EBDEF0", "助詞": "#FAE5D3", "助動詞": "#D6EAF8",
            "副詞": "#E6D6D0", "連体詞": "#EBEDEF", "接続詞": "#FFF0D0",
            "感動詞": "#E8F8F5", "補助記号": "#F2F3F4", "記号": "#F2F3F4",
            "接頭詞": "#E8DAEF", "接尾詞": "#D2B4DE", "その他": "#FAFAFA"
        };

        line.words.forEach((word, wordIndex) => {
            const wordEl = document.createElement("span");
            wordEl.className = "word";
            if (word.surface && word.surface.length === 1) wordEl.classList.add("single-char");

            const timestamp = word.timestamp || line.timestamp;
            wordEl.dataset.timestamp = timestamp;
            wordEl.dataset.lineIndex = lineIndex;
            wordEl.dataset.wordIndex = wordIndex;

            if (word.is_vocab) {
                wordEl.classList.add('ai-vocab');
                if (word.vocab_meaning) wordEl.setAttribute('data-meaning', word.vocab_meaning);
                if (word.vocab_prototype) wordEl.setAttribute('data-prototype', word.vocab_prototype);
                if (word.vocab_level) wordEl.setAttribute('data-level', word.vocab_level);
            }
            if (word.jlpt && word.jlpt !== '0' && word.jlpt !== 'Unknown') wordEl.classList.add('jlpt-' + word.jlpt.toLowerCase());
            if (word.is_grammar) wordEl.classList.add('grammar-tag');

            // 注音显示：日语显示，英文不显示
            // 英文的音标存储在 vocab_reading 中，作为知识点显示，不作为注音
            if (word.reading && (window.currentLanguage === 'ja' || window.currentLanguage === undefined)) {
                const readingEl = document.createElement("span");
                readingEl.className = "reading";
                readingEl.textContent = word.reading;
                wordEl.appendChild(readingEl);
            }

            const posBgEl = document.createElement("span");
            posBgEl.className = "pos-bg";
            // 英文的词性底色透明
            if (window.currentLanguage === 'en' || word.pos === 'EN' || word.pos === 'Punctuation') {
                posBgEl.style.backgroundColor = 'transparent';
            } else {
                posBgEl.style.backgroundColor = posColors[word.pos] || posColors["その他"];
            }

            const surfaceEl = document.createElement("span");
            surfaceEl.className = "surface";
            surfaceEl.textContent = word.surface;
            posBgEl.appendChild(surfaceEl);

            wordEl.appendChild(posBgEl);
            wordsEl.appendChild(wordEl);
        });
    }

    // 2. Update Translation and Notes (Match Python structure)

        // Simple markdown parser for JS side (client-side matching Python)

        function simpleMarkdown(text) {
            if (!text) return "";
            let html = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
            // 先处理代码和标记，避免符号冲突
            html = html.replace(/`(.*?)`/g, '<span class="md-code">$1</span>');
            html = html.replace(/==(.*?)==/g, '<span class="md-highlight">$1</span>');
            html = html.replace(/\*\*(.*?)\*\*/g, '<span class="md-bold">$1</span>');
            html = html.replace(/\*(.*?)\*/g, '<span class="md-italic">$1</span>');
            html = html.replace(/__(.*?)__/g, '<u>$1</u>');
            return html;
        }

    

        // 查找或创建翻译笔记容器

        let translationBox = card.querySelector('.subtitle-translation-box');

    

        // 移除旧的单独translation元素（如果存在）

        const oldTranslationEl = card.querySelector('.subtitle-translation:not(.subtitle-translation-box .subtitle-translation)');

        if (oldTranslationEl && !translationBox) {

            oldTranslationEl.remove();

        }

    

        // 如果没有容器，创建它

        if (!translationBox) {

            translationBox = document.createElement('div');

            translationBox.className = 'subtitle-translation-box';

            card.appendChild(translationBox);

        }

    

        // 更新翻译

        let translationEl = translationBox.querySelector('.subtitle-translation');

        if (!translationEl) {

            translationEl = document.createElement('div');

            translationEl.className = 'subtitle-translation';

            translationBox.appendChild(translationEl);

        }

        if (line.translation) {

            translationEl.innerHTML = simpleMarkdown(line.translation);

        } else {

            translationEl.innerHTML = '';

        }

    

        // 更新笔记

        let notesEl = translationBox.querySelector('.subtitle-notes');

        if (line.notes) {

            if (!notesEl) {

                notesEl = document.createElement('div');

                notesEl.className = 'subtitle-notes';

                translationBox.appendChild(notesEl);

            }

            // 清空并重新生成笔记行

            notesEl.innerHTML = '';

            const noteLines = line.notes.split('\n');

            noteLines.forEach(noteLine => {

                if (noteLine.trim()) {

                    const noteLineEl = document.createElement('div');

                    noteLineEl.className = 'note-line';

                    noteLineEl.innerHTML = simpleMarkdown(noteLine);

                    notesEl.appendChild(noteLineEl);

                }

            });

        } else {

            // 如果没有笔记，移除notes元素

            if (notesEl) {

                notesEl.remove();

            }

        }

    

        // 如果翻译和笔记都没有，移除整个容器

        if (!line.translation && !line.notes) {

            if (translationBox) {

                translationBox.remove();

            }

        }
}

// 格式化时间
function formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return mins.toString().padStart(2, "0") + ":" + secs.toString().padStart(2, "0");
}

// 检测用户滚动
const handleUserScroll = () => {
    if (ignoreNextScroll) return; // 如果是程序触发的滚动，忽略

    if (autoScrollEnabled) {
        autoScrollEnabled = false;
        userScrolling = true;

        // 清除之前的超时
        clearTimeout(scrollTimeout);

        // 1秒后恢复自动滚动
        scrollTimeout = setTimeout(() => {
            autoScrollEnabled = true;
            userScrolling = false;
        }, SCROLL_LOCK_TIME);
    }
};

// 各种滚动事件监听
function initGlobalScrollListeners() {
    if (!subtitlesContainer) return;

    subtitlesContainer.addEventListener("scroll", () => {
        handleUserScroll();
    }, { passive: true });

    subtitlesContainer.addEventListener("wheel", () => {
        handleUserScroll();
    }, { passive: true });

    subtitlesContainer.addEventListener("touchmove", () => {
        handleUserScroll();
    }, { passive: true });

    subtitlesContainer.addEventListener("touchend", () => {
        handleUserScroll();
    }, { passive: true });
}

// Sidebar Scroll Listener - Manual Resume Logic
if (drawerPanel) {
    drawerPanel.addEventListener('scroll', () => {
        if (activeOutline) {
            userScrollingSidebar = true;
        }
    }, { passive: true });
}

// Toggle Focus Mode (Resume Auto-scroll)
function updateCachedCards() {
    cachedCards = Array.from(document.querySelectorAll(".subtitle-card"));
}

// 切换复读模式
function toggleRepeatMode() {
    isRepeatMode = !isRepeatMode;
    repeatBtn.classList.toggle('active', isRepeatMode);

    const repeatBadge = document.getElementById('repeat-timer-badge');

    if (isRepeatMode) {
        // 开启复读模式
        if (repeatBadge) repeatBadge.style.display = 'block';

        // 默认将当前播放时间设置为开始点
        const hasMedia = mediaEngine.hasMedia();
        repeatStart = hasMedia ? mediaEngine.getCurrentTime() * 1000 : 0;
        repeatEnd = hasMedia ? mediaEngine.getDuration() * 1000 : 0;
        updateRepeatInfo();
    } else {
        // 关闭复读模式
        if (repeatBadge) repeatBadge.style.display = 'none';

        // 清除所有卡片的repeat-mode类
        cachedCards.forEach(card => card.classList.remove('repeat-mode'));
    }
}

// 更新复读信息
function updateRepeatInfo() {
    // 使用新版 Footer 中的 Badge 元素
    const repeatBadge = document.getElementById('repeat-timer-badge');
    // 因为HTML结构变化，直接在Badge内查找span
    const repeatStartEl = repeatBadge ? repeatBadge.querySelector('#repeat-start') : null;
    const repeatEndEl = repeatBadge ? repeatBadge.querySelector('#repeat-end') : null;

    if (repeatBadge && repeatStartEl && repeatEndEl) {
        // 格式化时间
        const formatTime = (seconds) => {
            const mins = Math.floor(seconds / 60);
            const secs = Math.floor(seconds % 60);
            return mins.toString().padStart(2, "0") + ":" + secs.toString().padStart(2, "0");
        };

        repeatStartEl.textContent = formatTime(repeatStart / 1000);
        repeatEndEl.textContent = formatTime(repeatEnd / 1000);
    }
}

// 设置复读区间
function setRepeatInterval(start, end, cardIndex) {
    // 1. 设定区间
    repeatStart = start;
    repeatEnd = end;
    repeatCardIndex = cardIndex;

    _log(`[复读模式] 设置AB点: A=${(start/1000).toFixed(2)}s, B=${(end/1000).toFixed(2)}s, 卡片索引=${cardIndex}`);
    _log(`[复读模式] 时长: ${((end-start)/1000).toFixed(2)}s`);

    updateRepeatInfo();

    // 2.【关键】立即改变当前媒体的进度 (不要等待！)
    if (mediaEngine.hasMedia()) {
        // 转换为秒
        mediaEngine.setCurrentTime(start / 1000);

        // 3.【关键】立即强制开始播放 (接管播放状态)
        mediaEngine.play();

        // 4.【关键】清除之前的高亮状态
        if (lastActiveLineIndex !== -1 && cachedCards[lastActiveLineIndex]) {
            cachedCards[lastActiveLineIndex].classList.remove("active");
            const activeWords = cachedCards[lastActiveLineIndex].querySelectorAll(".word.active");
            activeWords.forEach(w => w.classList.remove("active"));
        }

        // 5.【优化】不立即调用updateSubtitleHighlight，避免重复滚动
        // 让自然的媒体更新流程来处理高亮和滚动，这样更平滑
        // 媒体引擎会在时间更新时自动触发高亮更新
    }

    // 6. 添加repeat-mode类到对应卡片
    cachedCards.forEach((card, index) => {
        if (index === cardIndex) {
            card.classList.add('repeat-mode');
        } else {
            card.classList.remove('repeat-mode');
        }
    });
}

// 智能滚动逻辑封装
// ============================================================
// DOMAIN: Scroll / Highlight (滚动 / 高亮)
// ============================================================
function _scrollToCardElement(cardEl) {
    if (!cardEl || !subtitlesContainer) return;
    if (!autoScrollEnabled || userScrolling) return;

    const now = Date.now();
    if (now - lastScrollTime < SCROLL_THROTTLE) return;
    lastScrollTime = now;

    const containerRect = subtitlesContainer.getBoundingClientRect();
    const cardRect = cardEl.getBoundingClientRect();
    const relativeTop = cardRect.top - containerRect.top;

    const containerStyle = window.getComputedStyle(subtitlesContainer);
    const paddingTop = parseFloat(containerStyle.paddingTop) || 0;
    const visibleHeight = containerRect.height - paddingTop - (parseFloat(containerStyle.paddingBottom) || 0);

    const targetScrollTop = cardEl.offsetTop - (visibleHeight / 3);

    subtitlesContainer.scrollTo({
        top: targetScrollTop,
        behavior: 'smooth'
    });
}

function scrollToCard(index, force = false) {
    if (index < 0 || index >= cachedCards.length) return;

    // 智能重新渲染：如果目标卡片不在DOM中（可能被回收了），或者是尚未渲染的区域
    const targetCard = cachedCards[index];

    // 检查卡片是否在DOM中
    // 注意：检查 targetCard.parentNode 是否为 subtitlesContainer 可能不够准确，如果它被包裹在 intermediate container 中
    // 但在这个项目中，cards 是 subtitlesContainer 的直接子元素
    
    // 在筛选模式下，跳过智能重新渲染以避免滚动问题
    const shouldSkipReRender = filteredChapterIndex >= 0;
    
    // 检查冷却时间，避免频繁重新渲染
    const reRenderNow = Date.now();
    if (reRenderNow - lastReRenderTime < RERENDER_COOLDOWN) {
        // 在冷却期内，跳过重新渲染
    } else if (!shouldSkipReRender && !subtitlesContainer.contains(targetCard)) {
        // 重新渲染该卡片及其周围的卡片
        lastReRenderTime = reRenderNow;
        const startIndex = Math.max(0, index - 20);
        const endIndex = Math.min(allCardElements.length, index + 30);

        // 清空容器并重新渲染这个范围内的卡片
        subtitlesContainer.innerHTML = '';

        const fragment = document.createDocumentFragment();
        for (let i = startIndex; i < endIndex; i++) {
            fragment.appendChild(allCardElements[i]);
        }
        subtitlesContainer.appendChild(fragment);
        renderedEndIndex = endIndex;

        // 重新设置scrollSentinel
        if (renderedEndIndex < allCardElements.length) {
            if (scrollSentinel) scrollSentinel.remove();
            scrollSentinel = document.createElement('div');
            scrollSentinel.className = 'scroll-sentinel';
            scrollSentinel.style.height = '20px';
            scrollSentinel.style.width = '100%';
            subtitlesContainer.appendChild(scrollSentinel);
            if (observer) observer.observe(scrollSentinel);
        }

        _log(`重新渲染卡片 ${index} 及其周围卡片 [${startIndex}, ${endIndex})`);
    }

    // Point 4 & 8: 检测跳转并修复重复调用
    const isJump = Math.abs(index - lastActiveLineIndex) > 5;
    if (isJump) {
        force = true;
    }

    // 如果强制滚动（用户点击），重置滚动状态
    if (force) {
        autoScrollEnabled = true;
        userScrolling = false;
    }

    // 非强制模式下，检查自动滚动状态
    if (!force && (!autoScrollEnabled || userScrolling)) return;

    const now = Date.now();
    // 节流 (非强制模式)
    if (!force && now - lastScrollTime < SCROLL_THROTTLE) return;

    lastScrollTime = now;

    // 【优化】在复读模式下，如果目标卡片已经在可视区域内，不进行滚动
    // 避免复读循环时的重复滚动
    if (isRepeatMode) {
        const containerRect = subtitlesContainer.getBoundingClientRect();
        const cardRect = targetCard.getBoundingClientRect();
        const relativeTop = cardRect.top - containerRect.top;
        const relativeBottom = cardRect.bottom - containerRect.top;
        
        // 如果卡片已经在可视区域内（留出一些边距），不滚动
        const paddingTop = parseFloat(window.getComputedStyle(subtitlesContainer).paddingTop) || 0;
        const paddingBottom = parseFloat(window.getComputedStyle(subtitlesContainer).paddingBottom) || 0;
        const visibleHeight = containerRect.height - paddingTop - paddingBottom;
        
        if (relativeTop >= 0 && relativeBottom <= visibleHeight) {
            // 卡片已经在可视区域内，跳过滚动
            return;
        }
    }

    const containerRect = subtitlesContainer.getBoundingClientRect();
    const cardRect = targetCard.getBoundingClientRect();
    const relativeTop = cardRect.top - containerRect.top;
    const relativeBottom = cardRect.bottom - containerRect.top;

    // 检查所有卡片是否能完整显示
    let totalHeight = 0;
    for (const card of cachedCards) {
        totalHeight += card.offsetHeight + 10;
    }
    const allCardsFit = totalHeight <= containerRect.height;

    // 获取容器的 padding 值
    const containerStyle = window.getComputedStyle(subtitlesContainer);
    const paddingTop = parseFloat(containerStyle.paddingTop) || 0;
    const paddingBottom = parseFloat(containerStyle.paddingBottom) || 0;

    // 可视高度（不包括 padding）
    const visibleHeight = containerRect.height - paddingTop - paddingBottom;

    let targetScrollTop;

    // 检查所有卡片是否能完整显示
    if (allCardsFit) {
        // 所有卡片都能显示时，居中显示当前卡片
        targetScrollTop = targetCard.offsetTop - (visibleHeight / 3) + (targetCard.offsetHeight / 2) - paddingTop;
    } else {
        // Force "Top 1/3" Strategy
        // If it's the first card, stick to top
        if (index === 0) {
            targetScrollTop = 0;
        }
        // If it's the last few cards, check if already visible before forcing to bottom
        else if (index >= cachedCards.length - 2) {
            // 检查卡片是否已经在可视区域内
            if (relativeTop >= 0 && relativeBottom <= visibleHeight) {
                // 卡片已经在可视区域内，保持当前滚动位置，不强制贴底
                return;
            }
            // 只有当卡片不完全可见时，才让卡片贴底显示
            targetScrollTop = targetCard.offsetTop + targetCard.offsetHeight - visibleHeight - paddingTop;
        }
        // Otherwise, always put it at 1/3 from top
        else {
            targetScrollTop = targetCard.offsetTop - (visibleHeight / 3);
        }
    }

    // 在筛选模式下，避免多次滚动导致的抖动
    if (filteredChapterIndex >= 0) {
        // 筛选模式下，只滚动如果目标位置显著不同于当前位置
        const currentScrollTop = subtitlesContainer.scrollTop;
        if (Math.abs(targetScrollTop - currentScrollTop) < 10) {
            // 位置变化很小，不需要滚动
            return;
        }
    }

    ignoreNextScroll = true; // 标记防止触发用户滚动检测
    subtitlesContainer.scrollTo({
        top: Math.max(0, targetScrollTop),
        behavior: "smooth"
    });

    // 恢复标志位 (延时确保 smooth scroll 事件已触发)
    setTimeout(() => {
        ignoreNextScroll = false;
    }, 500);
}

// 清除所有高亮状态
function clearAllHighlights() {
    // Clear all card highlights
    const allCards = document.querySelectorAll('.subtitle-card.active');
    allCards.forEach(card => card.classList.remove('active'));

    // Clear all word highlights
    const allWords = document.querySelectorAll('.word.active');
    allWords.forEach(word => word.classList.remove('active'));

    // Clear PiP window highlights
    if (window.pipWindowLocal && window.pipWindowLocal.document) {
        const pipCards = window.pipWindowLocal.document.querySelectorAll('.subtitle-card.active');
        pipCards.forEach(card => card.classList.remove('active'));
        const pipWords = window.pipWindowLocal.document.querySelectorAll('.word.active');
        pipWords.forEach(word => word.classList.remove('active'));
    }

    // Reset active line indices
    lastActiveLineIndex = -1;
    filteredActiveLineIndex = -1;
}

// 更新字幕高亮
function updateSubtitleHighlight() {
    if (!mediaEngine.hasMedia()) return;

    const currentTime = mediaEngine.getCurrentTime() * 1000;

    if (!window._highlightDebugLogged) {
        _log(`[Highlight] first call: currentTime=${currentTime.toFixed(0)}ms, cachedCards=${cachedCards.length}, subtitlesData=${subtitlesData.length}`);
        window._highlightDebugLogged = true;
    }

    let activeLineIndex = -1;
    let activeWordIndex = -1;

    // if (cachedCards.length !== subtitlesData.length) {
    //    updateCachedCards();
    // }

    // --- Speaker Filter & Playback Skipping ---
    // Calculate current theoretical active line
    let foundActive = -1;
    for (let i = 0; i < subtitlesData.length; i++) {
        if (currentTime >= subtitlesData[i].timestamp) foundActive = i;
        else break;
    }

    // If active line is hidden by filter, find next visible and skip
    if (foundActive !== -1 && filterState.selectedSpeakers) {
        const line = subtitlesData[foundActive];
        const spk = line.speaker || '-';

        // Check if this line is filtered out (not in selected speakers and not in mask mode)
        if (!filterState.selectedSpeakers.has(spk) && !isSpeakerMaskMode) {
            // Only skip if playing
            if (!mediaEngine.isPaused()) {
                // Add cooldown: only skip if we haven't skipped recently
                if (!window.speakerFilterSkipTime || (currentTime - window.speakerFilterSkipTime) > 500) {
                    // Find the current card in cachedCards
                    let currentCardIndex = -1;
                    for (let i = 0; i < cachedCards.length; i++) {
                        if (parseInt(cachedCards[i].getAttribute('data-timestamp')) === line.timestamp) {
                            currentCardIndex = i;
                            break;
                        }
                    }

                    // If current card is not in cachedCards, we need to check the first few cards
                    if (currentCardIndex === -1) {
                        // Try to find a starting point in cachedCards
                        let foundStart = false;
                        for (let i = 0; i < cachedCards.length; i++) {
                            const cardTime = parseInt(cachedCards[i].getAttribute('data-timestamp')) / 1000;
                            if (cardTime > currentTime) {
                                currentCardIndex = i;
                                foundStart = true;
                                break;
                            }
                        }
                        if (!foundStart) {
                            currentCardIndex = 0;
                        }
                    }

                    // Find next visible card in cachedCards
                    let nextCardIndex = currentCardIndex + 1;
                    while (nextCardIndex < cachedCards.length) {
                        const nextCard = cachedCards[nextCardIndex];
                        const nextCardTime = parseInt(nextCard.getAttribute('data-timestamp'));

                        // Find the corresponding line in subtitlesData to get speaker info
                        const nextLine = subtitlesData.find(line => line.timestamp === nextCardTime);
                        if (nextLine) {
                            const nextSpk = nextLine.speaker || '-';
                            if (filterState.selectedSpeakers.has(nextSpk)) {
                                // Found visible card in cachedCards
                                _log(`[说话人筛选] 跳转: cachedCards索引 ${currentCardIndex} -> ${nextCardIndex} (${nextSpk})`);
                                window.speakerFilterSkipTime = currentTime; // Set cooldown
                                mediaEngine.setCurrentTime(nextCardTime / 1000);
                                mediaEngine.play();
                                return; // Exit update for this frame
                            }
                        }
                        nextCardIndex++;
                    }

                    // If no next visible line found, pause
                    _log('[说话人筛选] 没有找到可见的卡片，暂停播放');
                    mediaEngine.pause();
                }
            }
            // Don't highlight hidden card
            return;
        }
    }

    // Optimization: Clear all active highlights to ensure only current card is active
    const allActiveCards = document.querySelectorAll('.subtitle-card.active');
    allActiveCards.forEach(card => card.classList.remove('active'));
    const allActiveWords = document.querySelectorAll('.word.active');
    allActiveWords.forEach(word => word.classList.remove('active'));

    // Clear PiP window highlights
    if (window.pipWindowLocal && window.pipWindowLocal.document) {
        const pipActiveCards = window.pipWindowLocal.document.querySelectorAll('.subtitle-card.active');
        pipActiveCards.forEach(card => card.classList.remove('active'));
        const pipActiveWords = window.pipWindowLocal.document.querySelectorAll('.word.active');
        pipActiveWords.forEach(word => word.classList.remove('active'));
    }

    // 查找当前活动行和词语
    // In filter mode, we need to find the index in the filtered (cachedCards) array
    let filteredActiveLineIndex = -1;
    for (let i = 0; i < subtitlesData.length; i++) {
        const line = subtitlesData[i];

        // Skip lines outside filtered chapter range
        if (filteredChapterIndex >= 0) {
            const lineTime = line.timestamp / 1000;
            const lineEndTime = i < subtitlesData.length - 1 ?
                subtitlesData[i + 1].timestamp / 1000 :
                chapterEndTime;

            if (!isInFilteredChapter(lineTime, lineEndTime)) {
                continue; // Skip lines outside chapter range
            }
        }

        if (currentTime >= line.timestamp) {
            activeLineIndex = i;

            // Find the corresponding index in cachedCards (filtered array)
            for (let j = 0; j < cachedCards.length; j++) {
                const cardTime = parseInt(cachedCards[j].getAttribute('data-timestamp'));
                if (cardTime === line.timestamp) {
                    filteredActiveLineIndex = j;
                    break;
                }
            }

            for (let j = 0; j < line.words.length; j++) {
                const word = line.words[j];
                if (currentTime >= word.timestamp) {
                    activeWordIndex = j;
                } else {
                    break;
                }
            }
        } else {
            break;
        }
    }

    // Save for next frame
    // Save for next frame (Moved to end of function)
    // lastActiveLineIndex = activeLineIndex; 

    // 应用高亮效果
    // Use filteredActiveLineIndex in filter mode, otherwise use activeLineIndex
    const cardIndexToUse = filteredChapterIndex >= 0 ? filteredActiveLineIndex : activeLineIndex;

    // 先移除所有卡片的active类，确保只有一张卡片有active类
    cachedCards.forEach(card => {
        card.classList.remove('active');
        const activeWords = card.querySelectorAll('.word.active');
        activeWords.forEach(word => word.classList.remove('active'));
    });

    // 使用 data-line-index 查找对应卡片，而非直接用索引访问 cachedCards
    let activeCard = null;
    if (activeLineIndex >= 0) {
        activeCard = subtitlesContainer.querySelector(`.subtitle-card[data-line-index="${activeLineIndex}"]`);
        if (!activeCard) {
            activeCard = cachedCards.find(c => parseInt(c.getAttribute('data-line-index')) === activeLineIndex);
        }
    }

    if (activeCard) {
        if (!window._highlightCardFound) {
            _log(`[Highlight] card found: lineIndex=${activeLineIndex}, wordIndex=${activeWordIndex}, autoScroll=${autoScrollEnabled}, userScrolling=${userScrolling}`);
            window._highlightCardFound = true;
        }
        activeCard.classList.add("active");

        // --- Auto-Mute Logic (New) ---
        // Trigger only when card changes (to avoid repetitive mute/unmute)
        // or if we just entered a masked card from outside
        if (cardIndexToUse !== lastActiveLineIndex) {
            try {
                // 遮罩时静音：说话人遮罩 或 背诵遮罩 时都静音
                const isSpeakerMasked = activeCard.classList.contains('speaker-masked');
                const isRecitationMode = document.body.classList.contains('recitation-mode');
                const hasVocabWords = activeCard.querySelector('.ai-vocab') !== null;
                const shouldMute = isMuteOnSpeakerMask && (isSpeakerMasked || (isRecitationMode && hasVocabWords));

                if (shouldMute) {
                    // Entering a masked card, and auto-mute is enabled
                    // Only mute if currently UNMUTED (Sound is ON)
                    // If already muted, assume user wants it muted or we muted it previously?
                    // Wait, if we are moving from Masked -> Masked, we should maintain mute.
                    // But the simplified logic "If Unmuted -> Mute" is safe for "Entered Masked".

                    if (!mediaEngine.isMuted()) {
                        mediaEngine.setMuted(true);
                        isMutedByMask = true;
                        // Update Volume Slider UI if needed?
                        // The 'input' listener isn't triggered by setMuted, but icon update is handled?
                        // mediaEngine.setMuted handles UI update usually? 
                        // Let's check mediaEngine.setMuted implementation or listeners.
                        // Usually we need to sync slider if volume changes, but mute is separate.
                        if (muteBtn) {
                            // muteBtn listener toggles, but we are setting state directly.
                            // We should probably rely on mediaEngine internal state or update UI manually?
                            // Let's check updateVolumeIcon call.
                            updateVolumeIcon(mediaEngine.getVolume(), true);
                            if (volumeSlider) volumeSlider.value = 0; // Visual feedback? Or keep value?
                            // If we set value to 0, we lose the previous volume level for restoration!
                            // Better to keep slider at volume level, just show mute icon.
                            // But native mute often sets slider to 0? 
                            // Existing muteBtn logic:
                            // if (isMuted) mediaEngine.setMuted(false); setVolume(lastVolume);
                            // else mediaEngine.setMuted(true); setVolume(0); 
                            // It seems existing logic zeroes the slider. 
                            // If we want to restore, we need 'lastVolume'.
                            // 'lastVolume' is global. safely accessible.
                            if (volumeSlider) volumeSlider.value = 0;
                        }
                    }
                } else {
                    // Entering a Normal (Unmasked) Card OR Auto-Mute Disabled
                    // If we were muted BY MASK, we should unmute.
                    if (isMutedByMask) {
                        mediaEngine.setMuted(false);
                        isMutedByMask = false;

                        // Restore UI
                        if (lastVolume > 0) {
                            mediaEngine.setVolume(lastVolume);
                            if (volumeSlider) volumeSlider.value = lastVolume;
                            updateVolumeIcon(lastVolume, false);
                        } else {
                            // Fallback
                            mediaEngine.setVolume(0.5);
                            if (volumeSlider) volumeSlider.value = 0.5;
                            updateVolumeIcon(0.5, false);
                        }
                    }
                }
            } catch (e) {
                console.warn("Auto-mute error:", e);
            }
        }

        // Sync Minimap Outline
        const activeOutline = document.getElementById(`outline-line-${activeLineIndex}`);
        if (activeOutline && !activeOutline.classList.contains('active')) {
            // This is still global, but usually few items. 
            // Can optimization later if needed.
            document.querySelectorAll('.outline-item.active').forEach(el => el.classList.remove('active'));
            activeOutline.classList.add('active');
        }

        // Sync Study List Items
        document.querySelectorAll('.study-item.active').forEach(el => el.classList.remove('active'));
        const studyItems = document.querySelectorAll(`.study-item[data-line-idx="${activeLineIndex}"]`);
        studyItems.forEach(el => el.classList.add('active'));

        // Auto-scroll subtitle card
        if (activeCard) {
            const cardIdx = cachedCards.indexOf(activeCard);
            if (cardIdx >= 0) {
                scrollToCard(cardIdx);
            } else {
                _scrollToCardElement(activeCard);
            }
        }

        // Auto-scroll sidebar if enabled
        const isDrawerOpen = drawerPanel && drawerPanel.classList.contains('open');
        const activeTab = document.querySelector('.tab-btn.active');
        const isSettingsTab = activeTab && activeTab.id === 'tab-btn-settings'; // Assuming settings tab has this ID or we check content

        if (isDrawerOpen && !isSettingsTab && !userScrollingSidebar) {
            if (activeOutline) {
                activeOutline.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }

            // Auto-scroll study list item if active
            const activeStudyItem = document.querySelector(`.study-item.active`);
            if (activeStudyItem) {
                activeStudyItem.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }

        // Update state for next frame
        lastActiveLineIndex = activeLineIndex;

        if (activeWordIndex >= 0) {
            const words = activeCard.querySelectorAll(".word");
            const activeWord = words[activeWordIndex];
            if (activeWord) {
                activeWord.classList.add("active");

                // Check if PiP mode (optional restoration if needed, keeping simple for now)
                if (document.body.classList.contains('pip-mode')) {
                    activeWord.scrollIntoView({
                        behavior: 'smooth',
                        block: 'center',
                        inline: 'nearest'
                    });
                }
            }
        }
    }


    // 复读模式逻辑：如果到达复读结束时间，跳回复读开始时间
    if (isRepeatMode && currentTime >= repeatEnd) {
        let lastCard = subtitlesContainer.querySelector(`.subtitle-card[data-line-index="${lastActiveLineIndex}"]`);
        if (!lastCard && lastActiveLineIndex >= 0 && lastActiveLineIndex < cachedCards.length) {
            lastCard = cachedCards[lastActiveLineIndex];
        }
        if (lastCard) {
            lastCard.classList.remove("active");
            const activeWords = lastCard.querySelectorAll(".word.active");
            activeWords.forEach(w => w.classList.remove("active"));
        }

        _log(`[复读模式] 跳转: ${(currentTime/1000).toFixed(2)}s -> ${(repeatStart/1000).toFixed(2)}s (结束点: ${(repeatEnd/1000).toFixed(2)}s)`);

        mediaEngine.setCurrentTime(repeatStart / 1000);

        // 确保跳转后继续播放
        if (mediaEngine.isPaused()) {
            mediaEngine.play();
        }

        // 延迟更新高亮状态到A点，确保媒体时间已更新
        setTimeout(() => updateSubtitleHighlight(), 150);
    }
}

// 更新媒体信息
function updateMediaInfo() {
    // 媒体加载完成后，更新相关信息
    if (!mediaEngine.hasMedia()) return;
    const duration = mediaEngine.getDuration();

    // 更新总时间显示 - 支持筛选模式
    if (filteredChapterIndex >= 0 && chapterEndTime > 0) {
        document.getElementById('total-time').textContent = formatTime(chapterEndTime);
    } else if (duration) {
        document.getElementById('total-time').textContent = formatTime(duration);
    }

    // 移除这里的逻辑，避免覆盖用户设置的repeatEnd
    // 用户通过setRepeatInterval设置的AB区间不应该被覆盖
}

// 处理媒体结束
function handleMediaEnded() {
    // 媒体播放结束时的处理
}

// 更多按钮点击事件
// 更多按钮点击事件 - Toggle Drawer
if (moreBtn) {
    moreBtn.addEventListener("click", function () {
        toggleDrawer(true);
    });
}

// Drawer Functions
// ============================================================
// DOMAIN: PiP / CC / Layout (画中画 / CC字幕 / 布局)
// ============================================================
window.toggleDrawer = function (show) {
    // Point 6: 重置用户滚动状态
    if (show) {
        userScrollingSidebar = false;
    }

    if (show) {
        drawerPanel.classList.add("open");
        drawerOverlay.classList.add("open");

        // Scroll to current active item in outline
        setTimeout(() => {
            const activeItem = document.querySelector('#outline-container .outline-item.active');
            if (activeItem) {
                activeItem.scrollIntoView({ block: 'center', behavior: 'instant' });
            }
        }, 320); // Wait for transition (0.3s) to finish
    } else {
        drawerPanel.classList.remove("open");
        drawerOverlay.classList.remove("open");
    }
}
// Init Point 6 listeners
setupSidebarScrollListeners();

// Tab Switching Logic
window.switchTab = function (tabName, btnElement) {
    // Remove active from all tabs
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    // Add active to clicked button
    btnElement.classList.add('active');

    // Hide all content
    document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));
    // Show target content
    document.getElementById('tab-' + tabName).classList.add('active');
}

// Generate Outline List
function generateOutline() {
    const container = document.getElementById('outline-container');
    if (!container) return;
    container.innerHTML = '';

    subtitlesData.forEach((line, index) => {
        const item = document.createElement('div');
        item.className = 'outline-item';
        item.id = `outline-line-${index}`;

        item.onclick = (e) => {
            // Prevent bubbling if needed, though not strictly necessary here
            e.stopPropagation();

            // In filter mode, find the correct index in filtered cards
            let scrollIndex = index;
            if (filteredChapterIndex >= 0) {
                // Find the card in cachedCards that matches the line's timestamp
                const line = subtitlesData[index];
                if (line) {
                    for (let i = 0; i < cachedCards.length; i++) {
                        const cardTime = parseInt(cachedCards[i].getAttribute('data-timestamp'));
                        if (cardTime === line.timestamp) {
                            scrollIndex = i;
                            break;
                        }
                    }
                }
            }

            // 1. Always scroll to card (Feedback)
            scrollToCard(scrollIndex, true);

            // Flash Highlight Effect
            if (cachedCards[scrollIndex]) {
                const card = cachedCards[scrollIndex];
                // Remove class if it exists to restart animation
                card.classList.remove('highlight-flash');
                void card.offsetWidth; // Trigger reflow
                card.classList.add('highlight-flash');
                // Remove after animation
                setTimeout(() => {
                    card.classList.remove('highlight-flash');
                }, 1500);
            }

            // 2. Play media if available
            if (mediaEngine.hasMedia()) {
                const duration = mediaEngine.getDuration();
                // Check valid duration
                if (duration > 0) {
                    mediaEngine.setCurrentTime(line.timestamp / 1000);
                    mediaEngine.play();
                }
            }
        };

        // Change index: Line Number (1-based)
        const lineNumber = (index + 1).toString();

        // safe text
        const safeText = line.text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
        item.innerHTML = `<span class="outline-time">${lineNumber}</span>${safeText}`;
        container.appendChild(item);
    });
}

// Initialize Outline on Load
// Initialize Outline on Load
// generateOutline(); // Moved to initApp


// 导入媒体文件按钮点击事件
if (importFileBtn) {
    importFileBtn.addEventListener("click", function () {
        mediaFileInput.click();
    });
}

// 媒体文件选择事件
if (mediaFileInput) {
    mediaFileInput.addEventListener("change", function (e) {
        const file = e.target.files[0];
        if (file) {
            // 释放旧的 Blob URL（避免内存泄漏）
            if (mediaEngine.currentBlobUrl) {
                URL.revokeObjectURL(mediaEngine.currentBlobUrl);
                mediaEngine.currentBlobUrl = null;
                _log("已释放旧的 Blob URL，内存已回收");
            }
            
            // 使用 Blob URL 替代 Base64（性能更好）
            const blobUrl = URL.createObjectURL(file);
            mediaEngine.currentBlobUrl = blobUrl;
            mediaEngine.loadMedia(blobUrl, file.name, file);
        }
    });
}

// URL输入框回车键事件
if (mediaUrlInput) {
    mediaUrlInput.addEventListener("keypress", function (e) {
        if (e.key === "Enter") {
            let url = mediaUrlInput.value.trim();
            if (url) {
                // 检测是否是YouTube链接
                const isYouTube = /youtu\.be|youtube\.com/i.test(url);

                if (!isYouTube) {
                    // 如果不是YouTube链接，去掉路径两端的引号
                    url = url.replace(/^["']|["']$/g, '');
                }

                // URL导入时，没有file对象，第三个参数传递null
                mediaEngine.loadMedia(url, url, null);
            }
        }
    });
}

// 刷新按钮点击事件 - 重置为默认媒体（不自动播放）
if (resetMediaBtn) {
    resetMediaBtn.addEventListener("click", function () {
        const mediaInfoElement = document.getElementById("media-info");
        if (mediaInfoElement) {
            try {
                const mediaInfo = JSON.parse(mediaInfoElement.textContent);
                
                // 检查默认媒体类型
                const defaultType = localStorage.getItem('default_media_type') || 'original';
                
                if (defaultType === 'imported') {
                    // 默认是导入的文件，需要用户重新导入
                    const fileName = localStorage.getItem('default_file_name') || '未知文件';
                    alert(`默认媒体已设置为 "${fileName}"。\n请重新导入该文件。`);
                    mediaFileInput.click();
                } else {
                    // 默认是原始文件
                    if (mediaInfo && mediaInfo.default_media_src) {
                        // 释放当前的 Blob URL
                        if (mediaEngine.currentBlobUrl) {
                            URL.revokeObjectURL(mediaEngine.currentBlobUrl);
                            mediaEngine.currentBlobUrl = null;
                            _log("刷新时释放 Blob URL");
                        }
                        
                        let titleNoExt = "媒体";
                        if (mediaInfo.subtitle_filename) {
                            titleNoExt = mediaInfo.subtitle_filename.replace(/\.[^/.]+$/, "");
                        }
                        _log('Resetting to default media:', mediaInfo.default_media_src);
                        mediaEngine.loadMedia(mediaInfo.default_media_src, titleNoExt, null, false);
                        mediaUrlInput.value = "";
                        mediaFileInput.value = "";
                    }
                }
            } catch (e) {
                console.error('Error resetting media:', e);
            }
        }
    });
}

// 覆盖按钮点击事件 - 将当前媒体保存为默认媒体
if (saveDefaultMediaBtn) {
    saveDefaultMediaBtn.addEventListener("click", function () {
        if (!mediaEngine.currentUrl) {
            alert("没有加载任何媒体！");
            return;
        }

        // 获取当前媒体文件名
        let filename = "媒体";
        if (mediaEngine.currentFile && mediaEngine.currentFile.name) {
            filename = mediaEngine.currentFile.name;
        } else {
            // 从URL中提取文件名
            const urlParts = mediaEngine.currentUrl.split('/');
            const lastPart = urlParts[urlParts.length - 1];
            if (lastPart && lastPart.includes('.')) {
                filename = lastPart;
            } else {
                filename = mediaEngine.mediaTitle;
            }
        }

        // 保存文件名到 localStorage（避免 Blob URL 刷新页面失效）
        localStorage.setItem('default_media_type', 'imported');
        localStorage.setItem('default_file_name', filename);
        
        // 释放当前的 Blob URL（避免内存泄漏）
        if (mediaEngine.currentBlobUrl) {
            URL.revokeObjectURL(mediaEngine.currentBlobUrl);
            mediaEngine.currentBlobUrl = null;
            _log("覆盖时释放 Blob URL");
        }
        
        // 更新media-info
        const mediaInfoElement = document.getElementById("media-info");
        if (mediaInfoElement) {
            try {
                let mediaInfo = {};
                try {
                    mediaInfo = JSON.parse(mediaInfoElement.textContent);
                } catch (e) {
                    // 如果解析失败，创建新对象
                }

                // 更新default_media_src为相对路径（文件名）
                mediaInfo.default_media_src = filename;

                // 保存回DOM
                mediaInfoElement.textContent = JSON.stringify(mediaInfo);

                _log('已保存默认媒体:', filename);
                alert(`已将 "${filename}" 设为默认媒体。\n刷新页面后，点击刷新按钮会提示你重新导入。`);

                // Update display immediately
                updateMediaUrlDisplay();

            } catch (e) {
                console.error('Error saving default media:', e);
                alert("保存失败！");
            }
        }
    });
}

// 更新URL输入框显示
function updateMediaUrlDisplay() {
    if (!mediaUrlInput) return; // Guard clause

    if (!mediaEngine.currentUrl) {
        mediaUrlInput.value = "";
        mediaUrlInput.placeholder = "输入媒体URL（按回车导入）";
        return;
    }

    // 检查是否是相对路径（src）
    const mediaInfoElement = document.getElementById("media-info");
    if (mediaInfoElement) {
        try {
            const mediaInfo = JSON.parse(mediaInfoElement.textContent);
            if (mediaInfo.default_media_src && mediaEngine.currentUrl === mediaInfo.default_media_src) {
                // 是相对路径，只显示文件名
                mediaUrlInput.value = mediaInfo.default_media_src;
                mediaUrlInput.placeholder = "当前使用相对路径";
                return;
            }
        } catch (e) {
            // 忽略错误
        }
    }

    // 是完整URL或路径，显示完整内容
    // Only show if it matches (for manually imported URLs)
    // For blob URLs (local files), we might not want to show the blob string?
    // The demo guide suggests showing the path.
    // For local files, currentUrl is blob:..., which isn't useful to show.
    // Let's check logic:

    if (mediaEngine.currentUrl.startsWith('blob:')) {
        if (mediaEngine.currentFile) {
            mediaUrlInput.value = ""; // Don't show blob URL
            mediaUrlInput.placeholder = "已加载本地文件: " + mediaEngine.currentFile.name;
        }
    } else {
        mediaUrlInput.value = mediaEngine.currentUrl;
    }
}

// --- 导出功能重构版 → 已迁移到 export.js ---

// --- Speed Control Logic ---
const speedSlider = document.getElementById('speed-slider');
const speedVal = document.getElementById('speed-val');

if (speedSlider) {
    speedSlider.addEventListener('input', function () {
        const val = parseFloat(this.value);
        setPlaybackRate(val);
        // Update value display
        if (speedVal) {
            speedVal.textContent = val.toFixed(1) + 'x';
        }
    });
}

// Individual reset button for speed
const resetSpeedBtn = document.getElementById('reset-speed-btn');
if (resetSpeedBtn) {
    resetSpeedBtn.addEventListener('click', function (e) {
        e.stopPropagation(); // Prevent popup from closing
        if (speedSlider) {
            speedSlider.value = 1.0;
            setPlaybackRate(1.0);
            if (speedVal) {
                speedVal.textContent = '1.0x';
            }
        }
    });
}

// --- Text Size Slider Logic ---
// 1. 字体大小切换 (Continuous Scaling)
const fontSizeSlider = document.getElementById('font-size-slider-display');
// Initialize scale
document.documentElement.style.setProperty('--card-scale', fontSizeSlider ? fontSizeSlider.value : 1.0);

if (fontSizeSlider) {
    const fontSizeValue = document.getElementById('font-size-value-display');

    fontSizeSlider.addEventListener('input', function () {
        const val = this.value;
        document.documentElement.style.setProperty('--card-scale', val);
        // Update value display
        if (fontSizeValue) {
            fontSizeValue.textContent = parseFloat(val).toFixed(1);
        }
    });

    // Initialize value display
    if (fontSizeValue) {
        fontSizeValue.textContent = parseFloat(fontSizeSlider.value).toFixed(1);
    }
}

// Individual reset button for font size
const resetFontSizeBtn = document.getElementById('reset-font-size-btn-display');
if (resetFontSizeBtn) {
    resetFontSizeBtn.addEventListener('click', function (e) {
        e.stopPropagation(); // Prevent popup from closing
        if (fontSizeSlider) {
            fontSizeSlider.value = 1.0;
            document.documentElement.style.setProperty('--card-scale', '1.0');
            const fontSizeValue = document.getElementById('font-size-value-display');
            if (fontSizeValue) {
                fontSizeValue.textContent = '1.0';
            }
        }
    });
}




// Initial update



// --- Display Settings Logic (Checkboxes) ---

// Helper to sync classes to PiP window
const syncPiPBodyClasses = () => {
    if (window.pipWindowLocal && window.pipWindowLocal.document) {
        const classes = [
            'hide-ruby', 'hide-translation', 'hide-notes',
            'hide-pos-color', 'hide-underline', 'hide-highlight',
            'recitation-mode', 'mask-show-reading'
        ];
        classes.forEach(cls => {
            if (document.body.classList.contains(cls)) {
                window.pipWindowLocal.document.body.classList.add(cls);
            } else {
                window.pipWindowLocal.document.body.classList.remove(cls);
            }
        });
    }
};

const showRubyCheckbox = document.getElementById('show-ruby-checkbox');
const showTranslationCheckbox = document.getElementById('show-translation-checkbox');

if (showRubyCheckbox) {
    showRubyCheckbox.addEventListener('change', function () {
        document.body.classList.toggle('hide-ruby', !this.checked);
        syncPiPBodyClasses();
    });
}

if (showTranslationCheckbox) {
    showTranslationCheckbox.addEventListener('change', function () {
        document.body.classList.toggle('hide-translation', !this.checked);
        syncPiPBodyClasses();
    });
}

const showNotesCheckbox = document.getElementById('show-notes-checkbox');
if (showNotesCheckbox) {
    showNotesCheckbox.addEventListener('change', function () {
        document.body.classList.toggle('hide-notes', !this.checked);
        syncPiPBodyClasses();
    });
}

const showPosColorCheckbox = document.getElementById('show-pos-color-checkbox');
if (showPosColorCheckbox) {
    showPosColorCheckbox.addEventListener('change', function () {
        document.body.classList.toggle('hide-pos-color', !this.checked);
        syncPiPBodyClasses();
    });
}

const showUnderlineCheckbox = document.getElementById('show-underline-checkbox');
if (showUnderlineCheckbox) {
    showUnderlineCheckbox.addEventListener('change', function () {
        document.body.classList.toggle('hide-underline', !this.checked);
        syncPiPBodyClasses();
    });
}

const showHighlightCheckbox = document.getElementById('show-highlight-checkbox');
if (showHighlightCheckbox) {
    showHighlightCheckbox.addEventListener('change', function () {
        document.body.classList.toggle('hide-highlight', !this.checked);
        syncPiPBodyClasses();
    });
}

const recitationMaskCheckbox = document.getElementById('recitation-mask-checkbox');
if (recitationMaskCheckbox) {
    recitationMaskCheckbox.addEventListener('change', function () {
        document.body.classList.toggle('recitation-mode', this.checked);
    });
}

const maskShowReadingCheckbox = document.getElementById('mask-show-reading-checkbox');
if (maskShowReadingCheckbox) {
    maskShowReadingCheckbox.addEventListener('change', function () {
        document.body.classList.toggle('mask-show-reading', this.checked);
    });
}

// --- Width Control Logic ---
const widthSlider = document.getElementById('width-slider-display');
const subtitlesContainerDiv = document.querySelector('.subtitles-container'); // Need explicit selection for width control if variable not robust
const widthValue = document.getElementById('width-value-display');

if (widthSlider) {
    function updateWidth(val) {
        // Update max-width of subtitle cards
        // We need to inject a style or update cards directly. 
        // Using CSS variable on container is cleanest if styles support it, 
        // otherwise direct iteration. Let's use CSS var on container for cards.
        document.documentElement.style.setProperty('--card-max-width', val + 'px');
        // Update value display
        if (widthValue) {
            widthValue.textContent = val + 'px';
        }
    }

    widthSlider.addEventListener('input', function () {
        updateWidth(this.value);
    });

    // Set initial
    updateWidth(widthSlider.value);
}

// Individual reset button for width
const resetWidthBtn = document.getElementById('reset-width-btn-display');
if (resetWidthBtn) {
    resetWidthBtn.addEventListener('click', function (e) {
        e.stopPropagation(); // Prevent popup from closing
        if (widthSlider) {
            widthSlider.value = 800;
            document.documentElement.style.setProperty('--card-max-width', '800px');
            if (widthValue) {
                widthValue.textContent = '800px';
            }
        }
    });
}

// --- Reset Button Logic (old unified button - update for new structure) ---
const resetStyleBtn = document.getElementById('reset-style-btn');
if (resetStyleBtn) {
    // This button no longer exists in our new UI, but keeping for compatibility
    resetStyleBtn.addEventListener('click', function () {
        // Reset Font Size
        const fontSizeSlider = document.getElementById('font-size-slider-display');
        if (fontSizeSlider) {
            fontSizeSlider.value = 1.0;
            // Trigger change event manually or call update function
            // Assuming fontSizeSlider has listener that updates --text-scale
            document.documentElement.style.setProperty('--text-scale', '1');
        }

        // Reset Width
        if (widthSlider) {
            widthSlider.value = 800;
            document.documentElement.style.setProperty('--card-max-width', '800px');
            if (widthValue) {
                widthValue.textContent = '800px';
            }
        }
    });
}

// 开启/关闭复读模式按钮点击事件
repeatBtn.addEventListener("click", function () {
    toggleRepeatMode();
});

window.setRepeatFromToolbar = function(startTimestampMs, endTimestampMs, lineIndex) {
    if (!isRepeatMode) {
        isRepeatMode = true;
        if (repeatBtn) repeatBtn.classList.add('active');
        const repeatBadge = document.getElementById('repeat-timer-badge');
        if (repeatBadge) repeatBadge.style.display = 'block';
    }

    let endTime;
    if (endTimestampMs != null) {
        endTime = endTimestampMs;
    } else {
        const li = lineIndex || 0;
        endTime = (li < subtitlesData.length - 1) ?
            subtitlesData[li + 1].timestamp :
            (mediaEngine.getDuration() || 0) * 1000;
    }

    setRepeatInterval(startTimestampMs, endTime, lineIndex || 0);
};



// --- 自定义播放器控制逻辑 ---



// 辅助函数：根据时间跳转句子
function jumpToSentence(direction) {
    if (!mediaEngine.hasMedia()) return;
    const duration = mediaEngine.getDuration();
    if (!duration || !subtitlesData) return;

    const currentTime = mediaEngine.getCurrentTime() * 1000; // ms
    let currentIndex = -1;

    // 查找当前所在的句子索引
    for (let i = 0; i < subtitlesData.length; i++) {
        if (currentTime >= subtitlesData[i].timestamp) {
            if (i === subtitlesData.length - 1 || currentTime < subtitlesData[i + 1].timestamp) {
                currentIndex = i;
                break;
            }
        }
    }

    // 在筛选模式下，只跳转到可见的卡片
    if (filteredChapterIndex >= 0 || (filterState.selectedSpeakers && !isSpeakerMaskMode)) {
        // 获取所有可见的卡片索引
        const visibleIndices = [];
        for (let i = 0; i < subtitlesData.length; i++) {
            const line = subtitlesData[i];

            // 检查是否在筛选的章节范围内
            if (filteredChapterIndex >= 0) {
                const lineTime = line.timestamp / 1000;
                const lineEndTime = i < subtitlesData.length - 1 ?
                    subtitlesData[i + 1].timestamp / 1000 :
                    chapterEndTime;

                if (!isInFilteredChapter(lineTime, lineEndTime)) {
                    continue;
                }
            }

            // 检查说话人筛选
            if (filterState.selectedSpeakers) {
                const spk = line.speaker || '-';
                if (!filterState.selectedSpeakers.has(spk) && !isSpeakerMaskMode) {
                    continue;
                }
            }

            visibleIndices.push(i);
        }

        // 找到当前索引在可见索引中的位置
        let visiblePosition = -1;
        for (let i = 0; i < visibleIndices.length; i++) {
            if (visibleIndices[i] === currentIndex) {
                visiblePosition = i;
                break;
            }
        }

        // 如果当前卡片不在可见列表中，找到最近的可见卡片
        if (visiblePosition === -1) {
            if (direction === -1) {
                // 向前查找
                for (let i = currentIndex - 1; i >= 0; i--) {
                    if (visibleIndices.includes(i)) {
                        visiblePosition = visibleIndices.indexOf(i);
                        break;
                    }
                }
            } else {
                // 向后查找
                for (let i = currentIndex + 1; i < subtitlesData.length; i++) {
                    if (visibleIndices.includes(i)) {
                        visiblePosition = visibleIndices.indexOf(i);
                        break;
                    }
                }
            }
        }

        // 计算目标位置
        let targetPosition = visiblePosition + direction;

        // 边界处理
        if (targetPosition < 0) targetPosition = 0;
        if (targetPosition >= visibleIndices.length) targetPosition = visibleIndices.length - 1;

        // 跳转
        const targetIndex = visibleIndices[targetPosition];
        const targetTime = subtitlesData[targetIndex].timestamp / 1000;
        mediaEngine.setCurrentTime(targetTime);

        // 在筛选模式下，使用cachedCards的索引来更新选中状态
        const cardIndexToUse = filteredChapterIndex >= 0 ? targetPosition : targetIndex;
        updateSelectedCard(cardIndexToUse);

        _log(`[跳转] ${direction === 1 ? '下一句' : '上一句'}: ${currentIndex} -> ${targetIndex} (可见位置: ${visiblePosition} -> ${targetPosition})`);
    } else {
        // 非筛选模式，原有逻辑
        let targetIndex = currentIndex + direction;

        // 边界处理
        if (targetIndex < 0) targetIndex = 0;
        if (targetIndex >= subtitlesData.length) targetIndex = subtitlesData.length - 1;

        // 跳转
        const targetTime = subtitlesData[targetIndex].timestamp / 1000;
        mediaEngine.setCurrentTime(targetTime);

        // 更新高亮
        updateSelectedCard(targetIndex);
    }
}

// 2. 上一句/下一句
const prevSentenceBtn = document.getElementById('prev-sentence-btn');
if (prevSentenceBtn) {
    prevSentenceBtn.addEventListener('click', function () {
        jumpToSentence(-1);
    });
}

const nextSentenceBtn = document.getElementById('next-sentence-btn');
if (nextSentenceBtn) {
    nextSentenceBtn.addEventListener('click', function () {
        jumpToSentence(1);
    });
}

// 3. 麦克风/跟读
const micBtn = document.getElementById('mic-btn');
if (micBtn) {
    micBtn.addEventListener('click', function () {
        alert('跟读录音功能即将上线！');
    });
}

// 键盘控制功能
const keyboardIndicator = document.getElementById("keyboard-indicator");

// 显示键盘控制指示器
function showKeyboardIndicator() {
    keyboardControlActive = true;
    keyboardIndicator.classList.remove("hidden");

    // 清除之前的计时器
    if (keyboardIndicatorTimeout) {
        clearTimeout(keyboardIndicatorTimeout);
    }

    // 3秒后自动隐藏
    keyboardIndicatorTimeout = setTimeout(() => {
        keyboardIndicator.classList.add("hidden");
    }, 3000);
}

// 更新当前选中的卡片
function updateSelectedCard(index) {
    if (index < 0) index = 0;
    // 使用cachedCards以支持筛选模式
    const targetCards = cachedCards && cachedCards.length > 0 ? cachedCards : cards;
    if (index >= targetCards.length) index = targetCards.length - 1;

    currentCardIndex = index;
    const currentCard = targetCards[currentCardIndex];
    if (currentCard) {
        // 滚动字幕容器内部到当前选中的卡片，而不是整个页面
        const containerRect = subtitlesContainer.getBoundingClientRect();
        const targetScrollTop = currentCard.offsetTop - (containerRect.height / 2) + (currentCard.offsetHeight / 2);
        subtitlesContainer.scrollTo({
            top: Math.max(0, targetScrollTop),
            behavior: "smooth"
        });
    }
}

// 键盘事件监听
document.addEventListener("keydown", function (e) {
    // 检查当前焦点是否在输入框内
    const isInputFocused = e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA';

    // Ctrl+E: 切换编辑模式
    if (e.ctrlKey && e.key === 'e') {
        e.preventDefault();
        toggleEditMode();
        return;
    }

    // 空格键：如果焦点在输入框内，允许输入空格；否则播放/暂停
    if (e.key === ' ') {
        if (isInputFocused) {
            // 焦点在输入框内，允许输入空格，不阻止默认行为
            return;
        } else {
            // 焦点不在输入框内，播放/暂停
            e.preventDefault();
            mediaEngine.togglePlay();
            return;
        }
    }

    // 确保卡片列表已初始化
    if (cards.length === 0) {
        initCards();
        if (cards.length === 0) return;
    }

    // 显示键盘控制指示器
    if (!isInputFocused) showKeyboardIndicator();

    // 如果焦点在输入框内，这之后的快捷键（方向键等）全部交给输入框默认处理
    if (isInputFocused) return;

    switch (e.key) {
        // 方向键导航
        case "ArrowUp":
            if (e.ctrlKey) {
                // Ctrl+Up: 跳转到上一行
                e.preventDefault();
                // 恢复自动滚动
                autoScrollEnabled = true;
                userScrolling = false;
                if (mediaEngine.hasMedia()) {
                    const currentTime = mediaEngine.getCurrentTime() * 1000;
                    for (let i = subtitlesData.length - 1; i >= 0; i--) {
                        if (subtitlesData[i].timestamp < currentTime - 1000) {
                            mediaEngine.setCurrentTime(subtitlesData[i].timestamp / 1000);
                            break;
                        }
                    }
                }
            } else {
                // Up: 选择上一张卡片
                e.preventDefault();
                updateSelectedCard(currentCardIndex - 1);
            }
            break;
        case "ArrowDown":
            if (e.ctrlKey) {
                // Ctrl+Down: 跳转到下一行
                e.preventDefault();
                // 恢复自动滚动
                autoScrollEnabled = true;
                userScrolling = false;
                if (mediaEngine.hasMedia()) {
                    const currentTime = mediaEngine.getCurrentTime() * 1000;
                    for (let i = 0; i < subtitlesData.length; i++) {
                        if (subtitlesData[i].timestamp > currentTime + 1000) {
                            mediaEngine.setCurrentTime(subtitlesData[i].timestamp / 1000);
                            break;
                        }
                    }
                }
            } else {
                // Down: 选择下一张卡片
                e.preventDefault();
                updateSelectedCard(currentCardIndex + 1);
            }
            break;
        case "ArrowLeft":
            // Left: 快退5秒
            e.preventDefault();
            // 恢复自动滚动
            autoScrollEnabled = true;
            userScrolling = false;
            if (mediaEngine.hasMedia()) {
                const currentTime = mediaEngine.getCurrentTime();
                mediaEngine.setCurrentTime(Math.max(0, currentTime - 5));
            }
            break;
        case "ArrowRight":
            // Right: 快进5秒
            e.preventDefault();
            // 恢复自动滚动
            autoScrollEnabled = true;
            userScrolling = false;
            if (mediaEngine.hasMedia()) {
                const currentTime = mediaEngine.getCurrentTime();
                const duration = mediaEngine.getDuration();
                mediaEngine.setCurrentTime(Math.min(duration, currentTime + 5));
            }
            break;
    }
});


// --- Search & Drawer Logic ---

const searchToggleBtn = document.getElementById('outline-search-toggle');
const outlineSearchBox = document.getElementById('outline-search-box');
const outlineSearchInput = document.getElementById('outline-search-input');

const studySearchBox = document.getElementById('study-search-box');
const studySearchInput = document.getElementById('study-search-input');

if (searchToggleBtn) {
    searchToggleBtn.addEventListener('click', () => {
        window.toggleSearchBox('outline');
    });
}

// Outline Search Filtering
if (outlineSearchInput) {
    outlineSearchInput.addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        // Only target items in outline container
        const container = document.getElementById('outline-container');
        if (!container) return;
        const items = container.querySelectorAll('.outline-item');

        items.forEach(item => {
            const text = item.textContent.toLowerCase();
            if (text.includes(query)) {
                item.style.display = '';
                item.classList.remove('hidden');
            } else {
                item.style.display = 'none';
                item.classList.add('hidden');
            }
        });
    });
}

// Study Search Filtering
if (studySearchInput) {
    studySearchInput.addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        currentSearchQuery = query;
        const container = document.getElementById('study-list');
        if (!container) return;

        const items = container.querySelectorAll('.outline-item');

        if (!query) {
            // 搜索框为空时，显示所有已渲染的元素，恢复DOM回收
            isSearching = false;
            items.forEach(item => {
                item.style.display = '';
                item.classList.remove('hidden');
            });
            return;
        }

        // 标记为搜索模式，禁用DOM回收
        isSearching = true;

        // 在完整数据中查找所有匹配项的位置
        // 分为两组：精确匹配和包含匹配
        const exactMatches = [];
        const partialMatches = [];
        
        for (let i = 0; i < studylistFilteredItems.length; i++) {
            const item = studylistFilteredItems[i];
            const vocabText = (item.vocab_prototype || item.surface || '').toLowerCase();
            
            if (vocabText === query) {
                exactMatches.push(i);
            } else if (vocabText.includes(query)) {
                partialMatches.push(i);
            }
        }

        // 合并匹配项：精确匹配在前，包含匹配在后
        const matchIndices = [...exactMatches, ...partialMatches];

        if (matchIndices.length === 0) {
            // 没有匹配项，隐藏所有元素，恢复DOM回收
            isSearching = false;
            items.forEach(item => {
                item.style.display = 'none';
                item.classList.add('hidden');
            });
            return;
        }

        // 计算需要渲染的范围（从第一个匹配到最后一个匹配）
        const firstMatchIndex = matchIndices[0];
        const lastMatchIndex = matchIndices[matchIndices.length - 1];

        // 持续渲染直到覆盖所有匹配项
        function renderUntilAllMatched() {
            if (studylistRenderedCount <= lastMatchIndex && studylistRenderedCount < studylistFilteredItems.length) {
                renderStudyListBatch(container);
                // 等待DOM更新后继续
                setTimeout(renderUntilAllMatched, 10);
            } else {
                // 渲染完成后应用过滤
                applySearchFilter(container, query, matchIndices);
            }
        }

        renderUntilAllMatched();
    });
}

// 应用搜索过滤
function applySearchFilter(container, query, matchIndices = null) {
    const items = container.querySelectorAll('.outline-item');
    
    // 记录已经显示过的行号（避免同一行显示多个不同的词汇）
    const shownLines = new Set();
    
    // 如果没有提供matchIndices，计算匹配的行号
    const matchedLineIndices = matchIndices ? new Set() : null;
    if (matchIndices) {
        matchIndices.forEach(idx => {
            const item = studylistFilteredItems[idx];
            if (item && item.lineIdx !== undefined) {
                matchedLineIndices.add(item.lineIdx);
            }
        });
    }
    
    let visibleCount = 0;
    items.forEach(item => {
        const lineIdx = parseInt(item.getAttribute('data-line-idx'));
        
        // 检查是否匹配
        let isMatch = false;
        if (matchedLineIndices) {
            // 使用提供的匹配索引
            isMatch = matchedLineIndices.has(lineIdx);
        } else {
            // 降级到文本匹配
            const text = item.textContent.toLowerCase();
            isMatch = text.includes(query);
        }
        
        // 检查该行是否已经显示过（避免同一行显示多个不同的词汇）
        // 只在包含匹配时应用这个规则，精确匹配不受影响
        const vocabText = (item.textContent.split('\n')[0] || '').toLowerCase().trim();
        const isPartialMatch = isMatch && vocabText !== query;
        
        if (isMatch && isPartialMatch && shownLines.has(lineIdx)) {
            // 该行已经显示过，跳过这个不同的词汇
            item.style.display = 'none';
            item.classList.add('hidden');
        } else if (isMatch) {
            item.style.display = '';
            item.classList.remove('hidden');
            if (isPartialMatch) {
                shownLines.add(lineIdx);
            }
            visibleCount++;
        } else {
            item.style.display = 'none';
            item.classList.add('hidden');
        }
    });
    
    // 调试信息
    _log(`搜索 "${query}": 匹配${matchedLineIndices ? matchedLineIndices.size : 0}行，显示${visibleCount}个词汇`);
    
    // 搜索完成，恢复DOM回收
    isSearching = false;
}

// Ctrl+F / Cmd+F Interception
document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();

        // 1. Open Drawer if closed
        toggleDrawer(true);

        // 2. Check active tab
        const studyTabBtn = document.querySelector('.tab-btn[onclick*="study"]');
        const isStudyActive = studyTabBtn && studyTabBtn.classList.contains('active');

        if (isStudyActive) {
            window.toggleSearchBox('study');
        } else {
            // Switch to Outline Tab if not active (default behavior)
            const outlineTabBtn = document.querySelector('.tab-btn[onclick*="outline"]');
            if (outlineTabBtn && !outlineTabBtn.classList.contains('active')) {
                switchTab('outline', outlineTabBtn);
            }
            window.toggleSearchBox('outline');
        }
    }
});
// 生成字幕卡片
// Initial render handled by SSR. Listeners init in initApp()
// generateSubtitleCards();

// --- JLPT / Study Tab Logic ---

// Tooltip Logic
const tooltip = document.createElement('div');
tooltip.className = 'vocab-tooltip';
document.body.appendChild(tooltip);

// Tooltip 交互状态
let _tooltipVocabData = null; // 当前 tooltip 对应的词汇数据
let _tooltipHideTimer = null; // 延迟隐藏定时器

// ============================================================
// DOMAIN: Tooltip / Vocab Highlight (提示框 / 词汇高亮)
// ============================================================
function showTooltip(el) {
    const meaning = el.getAttribute('data-meaning');
    const level = el.getAttribute('data-level');
    const reading = el.getAttribute('data-reading');
    const prototype = el.getAttribute('data-prototype');
    const origText = el.getAttribute('data-orig-text');
    const pos = el.getAttribute('data-pos');

    if (!meaning) return;

    // 保存当前词汇数据，供收藏按钮使用
    _tooltipVocabData = { meaning, level, reading, prototype, origText, pos, el };

    // 清除延迟隐藏
    if (_tooltipHideTimer) {
        clearTimeout(_tooltipHideTimer);
        _tooltipHideTimer = null;
    }

    const displayWord = prototype || origText || '';
    const isBookmarked = window.Wordbook && displayWord && Wordbook.isBookmarked(displayWord);
    const bookmarkFill = isBookmarked ? 'currentColor' : 'none';
    const bookmarkTitle = isBookmarked ? '取消收藏' : '收藏到单词本';

    // 两行显示 + 收藏按钮
    let content = `<div style="display: flex; align-items: flex-start; gap: 8px;">`;
    content += `<div style="flex: 1; line-height: 1.4;">`;

    // 第一行：原型/音标
    let showReading = false;
    if (reading) {
        // 英文：始终显示音标
        if (pos === 'EN') {
            showReading = true;
        } else {
            // 日文：只在原型和原文不一样时显示原型
            if (prototype && origText) {
                // 去掉原型和原文中的标点符号后比较
                const cleanPrototype = prototype.replace(/[。.、，,？！?!]/g, '');
                const cleanOrigText = origText.replace(/[。.、，,？！?!]/g, '');
                if (cleanPrototype !== cleanOrigText) {
                    showReading = true;
                }
            }
        }
    }

    if (showReading) {
        if (pos === 'EN') {
            // 英文：显示音标
            content += `<div style="font-size: 1.1em; color: #FFD700;">${reading}</div>`;
        } else {
            // 日文：显示原型
            content += `<div style="font-size: 1.1em; color: #FFD700;">${prototype}</div>`;
        }
    }

    // 第二行：等级・含义
    // 将换行符转换为<br>标签（同时处理 \n 和 \r\n）
    const formattedMeaning = (meaning || '').replace(/\r?\n/g, '<br>');
    content += `<div style="font-size: 1em; color: white;">${level ? `【${level}・${formattedMeaning}】` : `【${formattedMeaning}】`}</div>`;

    content += `</div>`;

    // 收藏按钮（仅当有原型词时显示）
    if (displayWord) {
        content += `<button class="tooltip-bookmark-btn ${isBookmarked ? 'bookmarked' : ''}" data-tooltip-bookmark title="${bookmarkTitle}" style="background: none; border: none; cursor: pointer; padding: 2px; flex-shrink: 0; pointer-events: auto;">
            <svg viewBox="0 0 24 24" width="16" height="16" stroke="#f59e0b" stroke-width="2" fill="${bookmarkFill}" stroke-linecap="round" stroke-linejoin="round">
                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
            </svg>
        </button>`;
    }

    content += `</div>`;
    tooltip.innerHTML = content;
    tooltip.classList.add('visible');

    // CSP 兼容：addEventListener 替代 onclick
    const tooltipBookmarkBtn = tooltip.querySelector('[data-tooltip-bookmark]');
    if (tooltipBookmarkBtn) {
        tooltipBookmarkBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleTooltipBookmark();
        });
    }

    // Position
    const rect = el.getBoundingClientRect();
    tooltip.style.left = (rect.left + rect.width / 2) + 'px';
    tooltip.style.top = rect.top + 'px';
}

function hideTooltip() {
    // 延迟隐藏，给用户时间点击收藏按钮
    _tooltipHideTimer = setTimeout(() => {
        tooltip.classList.remove('visible');
        _tooltipVocabData = null;
    }, 200);
}

// 鼠标进入 tooltip 时取消隐藏
tooltip.addEventListener('mouseenter', () => {
    if (_tooltipHideTimer) {
        clearTimeout(_tooltipHideTimer);
        _tooltipHideTimer = null;
    }
});

tooltip.addEventListener('mouseleave', () => {
    hideTooltip();
});

/**
 * 切换 tooltip 中的收藏状态
 */
window.toggleTooltipBookmark = async function() {
    if (!window.Wordbook || !_tooltipVocabData) return;

    const { prototype, origText, reading, meaning, level, pos, el } = _tooltipVocabData;
    const displayWord = prototype || origText || '';
    if (!displayWord) return;

    const isBookmarked = Wordbook.isBookmarked(displayWord);
    const btn = tooltip.querySelector('.tooltip-bookmark-btn');
    const svg = btn?.querySelector('svg');

    if (isBookmarked) {
        await Wordbook.removeBookmark(displayWord);
        if (btn) {
            btn.classList.remove('bookmarked');
            btn.title = '收藏到单词本';
        }
        if (svg) svg.setAttribute('fill', 'none');
    } else {
        // 获取来源信息
        const mediaTitle = document.getElementById('media-title')?.textContent || '';
        const mediaType = _detectMediaTypeForTooltip();

        // 从 vocab 元素获取上下文
        const card = el.closest('.subtitle-card');
        let contextSentence = '';
        let timestamp = null;
        let subtitleIndex = null;
        if (card) {
            timestamp = parseInt(card.getAttribute('data-timestamp')) || null;
            subtitleIndex = parseInt(card.getAttribute('data-line-index')) ?? null;
            // 从 subtitlesData 取真实字幕文本（card 内没有 .text 元素）
            if (subtitleIndex != null && window.subtitlesData && subtitlesData[subtitleIndex]) {
                contextSentence = subtitlesData[subtitleIndex].text || '';
            }
        }

        await Wordbook.addBookmark(
            {
                word: displayWord,
                surface: origText || displayWord,
                reading: reading || '',
                meaning: meaning || '',
                level: level || '',
                type: pos === 'EN' ? 'word' : 'word',
            },
            {
                mediaTitle,
                mediaType,
                timestamp,
                contextSentence,
                subtitleIndex,
                screenshot: null,
            }
        );
        if (btn) {
            btn.classList.add('bookmarked');
            btn.title = '取消收藏';
        }
        if (svg) svg.setAttribute('fill', 'currentColor');
    }

    // 同步更新知识点列表中的书签状态
    _syncStudylistBookmarkState(displayWord);
};

/**
 * 检测当前媒体类型（tooltip 用）
 */
function _detectMediaTypeForTooltip() {
    // YouTube 模式（iframe 嵌入，#stage 内没有 video/audio 元素）
    if (document.body.classList.contains('youtube-mode')) return 'video';
    const stage = document.getElementById('stage');
    if (!stage) return 'text';
    const video = stage.querySelector('video');
    if (video) return 'video';
    const audio = stage.querySelector('audio');
    if (audio) return 'audio';
    return 'text';
}

/**
 * 同步知识点列表中某个词的书签状态
 */
function _syncStudylistBookmarkState(word) {
    const btns = document.querySelectorAll(`.study-bookmark-btn[data-word="${word}"]`);
    const isNowBookmarked = window.Wordbook && Wordbook.isBookmarked(word);
    btns.forEach(btn => {
        const svg = btn.querySelector('svg');
        if (isNowBookmarked) {
            btn.classList.add('bookmarked');
            btn.title = '取消收藏';
            if (svg) svg.setAttribute('fill', 'currentColor');
        } else {
            btn.classList.remove('bookmarked');
            btn.title = '收藏';
            if (svg) svg.setAttribute('fill', 'none');
        }
    });
}
window._syncStudylistBookmarkState = _syncStudylistBookmarkState;

// Shared Hover Logic (Optimized O(1))
function highlightSameWords(sourceEl, isActive) {
    const prototype = sourceEl.getAttribute('data-prototype');
    if (!prototype) return;

    // Optimization: Use cached map instead of querySelectorAll
    const elements = vocabPrototypeMap.get(prototype);
    if (elements) {
        if (isActive) {
            elements.forEach(el => el.classList.add('active-hover'));
        } else {
            elements.forEach(el => el.classList.remove('active-hover'));
        }
    }
}

// ============================================================
// DOMAIN: Study List / Filter (生词列表 / 筛选) → 已迁移到 study-list.js
// ============================================================

// --- Document Picture-in-Picture Logic ---
window.pipWindowLocal = null; // Use global accessible name for settings sync

window.toggleDocumentPiP = async function () {
    // Check API support
    if (!('documentPictureInPicture' in window)) {
        alert("你的浏览器不支持文档画中画 (Document Picture-in-Picture API)。请使用最新版 Chrome 或 Edge (111+)。");
        return;
    }

    // If open, close it
    if (window.pipWindowLocal) {
        window.pipWindowLocal.close();
        return;
    }

    try {
        // Request PiP Window
        const pipWindow = await documentPictureInPicture.requestWindow({
            width: 600,  // 增加宽度以容纳更多内容
            height: 300, // 增加高度以改善显示
        });
        window.pipWindowLocal = pipWindow;

        // Copy Styles
        [...document.styleSheets].forEach((styleSheet) => {
            try {
                if (styleSheet.href) {
                    const link = document.createElement('link');
                    link.rel = 'stylesheet';
                    link.type = styleSheet.type;
                    link.media = styleSheet.media;
                    link.href = styleSheet.href;
                    pipWindow.document.head.appendChild(link);
                } else {
                    const cssRules = [...styleSheet.cssRules].map((rule) => rule.cssText).join('');
                    const style = document.createElement('style');
                    style.textContent = cssRules;
                    pipWindow.document.head.appendChild(style);
                }
            } catch (e) {
                console.warn("Could not copy stylesheet:", e);
            }
        });

        // Add PiP-specific styles (Injected from main template logic)
        // We already added CSS for body.pip-mode in the main style block.
        // We just need to make sure the PiP body has that class.

        pipWindow.document.body.classList.add('pip-mode');

        // Sync Settings immediately
        const pipBgColor = document.getElementById('pip-bg-color')?.value || '#ffffff';
        // Background image feature removed
        // const pipBgImage = document.getElementById('pip-bg-image')?.value || '';
        pipWindow.document.body.style.setProperty('--pip-bg-color', pipBgColor);
        // if (pipBgImage) {
        //     pipWindow.document.body.style.setProperty('--pip-bg-image', `url('${pipBgImage}')`);
        // }

        // Sync Initial Display Classes
        if (typeof syncPiPBodyClasses === 'function') syncPiPBodyClasses();

        // Move Elements
        const subtitlesContainer = document.getElementById('subtitles-container');
        const playerFooter = document.querySelector('.player-footer');
        const pipBtn = document.getElementById('pip-btn');

        // We move them to the PiP body
        pipWindow.document.body.appendChild(subtitlesContainer);
        pipWindow.document.body.appendChild(playerFooter);

        // Update Button State 
        if (pipBtn) pipBtn.classList.add('active');

        // --- Event Forwarding (Keyboard) ---
        // Forward keydown events from PiP to Main Window to support shortcuts (Space, Arrows)
        pipWindow.addEventListener('keydown', (event) => {
            // Dispatch event to main window
            // Recreating the event is complex, so we manually trigger logic or dispatch a new event
            // Simple approach: clone the custom event or just checks
            // But our existing logic listens to 'document' on main.

            const newEvent = new KeyboardEvent('keydown', {
                key: event.key,
                code: event.code,
                keyCode: event.keyCode,
                shiftKey: event.shiftKey,
                ctrlKey: event.ctrlKey,
                altKey: event.altKey,
                metaKey: event.metaKey,
                bubbles: true
            });
            document.dispatchEvent(newEvent);
        });

        // --- 监听窗口尺寸变化 ---
        pipWindow.addEventListener('resize', () => {
            // 确保字幕容器响应窗口尺寸变化
            const subtitlesContainer = pipWindow.document.getElementById('subtitles-container');
            if (subtitlesContainer) {
                // 触发重新布局（浏览器会自动处理，这里确保引用正确）
                subtitlesContainer.style.width = '100%';
                subtitlesContainer.style.height = '100%';
            }
        });

        // --- Restore on Close ---
        pipWindow.addEventListener('pagehide', (event) => {
            const container = document.querySelector('.container');
            const header = document.querySelector('.header');

            // Put Subtitles back
            container.appendChild(subtitlesContainer);

            // Put Footer back (at the end of body or container, depending on fixed positioning)
            // Footer is usually fixed, so order in DOM matters less for visual, 
            // but let's put it back in .container implies relative flow issues?
            // Original template had footer as direct child of BODY, not container?
            // Let's check: Yes, player-footer is NOT inside .container in <body>, it is sibling.
            document.body.appendChild(playerFooter);

            if (pipBtn) pipBtn.classList.remove('active');
            window.pipWindowLocal = null;
        });

    } catch (err) {
        console.error("PiP Error:", err);
    }
};


// === 布局切换逻辑 ===
function setLayout(mode) {
    const body = document.body;
    const stage = document.getElementById('stage');

    // 1. 清除所有布局类
    body.classList.remove('layout-left-right');

    // 2. 根据模式应用
    if (mode === 'left-right') {
        body.classList.add('layout-left-right');
        // 强制重置一下 stage 高度，防止之前手动拖拽残留的高度影响布局
        stage.style.height = '';
    } else {
        // 默认为上下布局，什么都不用加 (CSS里默认就是上下)
        // 也可以在这里恢复 stage 的默认高度
        stage.style.height = '';
    }

    // 3. 触发 Resize 事件，通知一些计算宽度的逻辑重绘
    window.dispatchEvent(new Event('resize'));


    _log(`布局已切换为: ${mode}`);
}

// Custom CC Feature Logic
// Custom CC Feature Logic - Moved to Global Scope
(function () {
    const ccBtn = document.getElementById('cc-btn');
    let ccOverlay = null;
    let ccMenu = null;
    let isCCActive = false;
    let ccFontSize = 18; // Default 18px
    let ccFullscreenSize = 36; // Default 36px
    let showTranslation = true;
    let showRuby = window.currentLanguage === 'en' ? false : true; // 英文默认关闭注音
    let showHighlight = true;
    let showMarker = true;

    // --- Render/Init CC ---
    window.renderCCOverlay = function () {
        const stage = document.getElementById('stage');
        if (!stage) return;

        // Remove existing
        const existing = document.getElementById('cc-overlay');
        if (existing) existing.remove();

        // Create Structure
        ccOverlay = document.createElement('div');
        ccOverlay.id = 'cc-overlay';
        ccOverlay.style.display = isCCActive ? 'block' : 'none';

        // Smart Position based on mode
        setCCOverlayPosition();

        // Icons: Translation (文), Annotation/Ruby (注), Highlight ([ ])
                // Using simple text icons for now as requested/appropriate without external lib
                ccOverlay.innerHTML = `
                            <div class="cc-container ${!showRuby ? 'hide-ruby' : ''}">
                                <div class="cc-toolbar" id="cc-toolbar">
                                    <button class="cc-icon-btn ${showTranslation ? 'active' : ''}" id="btn-toggle-trans" title="Toggle Translation">文</button>
                                    <button class="cc-icon-btn ${showRuby ? 'active' : ''}" id="btn-toggle-ruby" title="Toggle Furigana">注</button>
                                    <button class="cc-icon-btn ${showMarker ? 'active' : ''}" id="btn-toggle-marker" title="Toggle Underline">_</button>
                                    <button class="cc-icon-btn ${showHighlight ? 'active' : ''}" id="btn-toggle-high" title="Toggle Playback Highlight">[ ]</button>
                                    <button class="cc-icon-btn" id="btn-center" title="Center Horizontal">⟲</button>
                                    <button class="cc-icon-btn cc-drag-btn" id="btn-drag" title="Drag to Move">✥</button>
                                </div>
                                <div class="cc-content" id="cc-text-area" style="font-size: ${ccFontSize}px;">
                                    Waiting for text...
                                </div>
                            </div>
                        `;
        stage.appendChild(ccOverlay);

        // Apply initial state classes
        const container = ccOverlay.querySelector('.cc-container');
        if (!showTranslation) container.classList.add('hide-translation');
        if (!showRuby) container.classList.add('hide-ruby');
        if (!showMarker) container.classList.add('hide-marker');
        if (!showHighlight) container.classList.add('hide-highlight');

        bindCCEvents();
    };

    function bindCCEvents() {
        if (!ccOverlay) return;

        const dragHandle = ccOverlay.querySelector('#btn-drag');
        const toolbar = ccOverlay.querySelector('#cc-toolbar');
        const container = ccOverlay.querySelector('.cc-container');
        const textArea = ccOverlay.querySelector('#cc-text-area');

        // Buttons
        const btnTrans = ccOverlay.querySelector('#btn-toggle-trans');
        const btnRuby = ccOverlay.querySelector('#btn-toggle-ruby');
        const btnMarker = ccOverlay.querySelector('#btn-toggle-marker');
        const btnHigh = ccOverlay.querySelector('#btn-toggle-high');
        const btnCenter = ccOverlay.querySelector('#btn-center');

        // Sidebar Font Controls are globally bound via bindGlobalCCSettings()

        // Toolbar show/hide logic with delay
        let toolbarHideTimeout = null;

        ccOverlay.addEventListener('mouseenter', () => {
            if (toolbarHideTimeout) {
                clearTimeout(toolbarHideTimeout);
                toolbarHideTimeout = null;
            }
            toolbar.classList.add('show');
        });

        ccOverlay.addEventListener('mouseleave', () => {
            toolbarHideTimeout = setTimeout(() => {
                toolbar.classList.remove('show');
                toolbarHideTimeout = null;
            }, 500);
        });


        // 1. Dragging logic (supports fixed and absolute positioning)
        let isDragging = false;
        let startX, startY, initialLeft, initialTop;

        if (dragHandle) {
            dragHandle.addEventListener('mousedown', (e) => {
                isDragging = false;
                startX = e.clientX;
                startY = e.clientY;

                // When starting drag, lock to pixels and remove transform to prevent jumping
                const rect = ccOverlay.getBoundingClientRect();
                const isFullscreen = document.body.classList.contains('fullscreen-mode');

                if (isFullscreen) {
                    // Fullscreen mode: use viewport coordinates (fixed positioning)
                    initialLeft = rect.left;
                    initialTop = rect.top;
                } else {
                    // Normal mode: use offsetParent coordinates (absolute positioning)
                    const parentRect = ccOverlay.offsetParent.getBoundingClientRect();
                    initialLeft = rect.left - parentRect.left;
                    initialTop = rect.top - parentRect.top;
                }

                // Set explicit pixel position and remove transform
                ccOverlay.style.left = initialLeft + 'px';
                ccOverlay.style.top = initialTop + 'px';
                ccOverlay.style.transform = 'none';

                document.addEventListener('mousemove', onMouseMove);
                document.addEventListener('mouseup', onMouseUp);
            });
        }

        function onMouseMove(e) {
            const dx = e.clientX - startX;
            const dy = e.clientY - startY;

            if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
                if (!isDragging) {
                    isDragging = true;
                    toolbar.classList.remove('show');
                }
            }

            if (isDragging) {
                e.preventDefault();
                ccOverlay.style.left = (initialLeft + dx) + 'px';
                ccOverlay.style.top = (initialTop + dy) + 'px';
            }
        }

        function onMouseUp(e) {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);

            if (isDragging) {
                // Persist Position as %
                const isFullscreen = document.body.classList.contains('fullscreen-mode');

                if (isFullscreen) {
                    // Fullscreen mode: use viewport dimensions
                    const vWidth = window.innerWidth;
                    const vHeight = window.innerHeight;
                    const rect = ccOverlay.getBoundingClientRect();
                    const leftPct = (rect.left / vWidth) * 100;
                    const topPct = (rect.top / vHeight) * 100;

                    ccOverlay.style.left = leftPct + '%';
                    ccOverlay.style.top = topPct + '%';
                } else {
                    // Normal mode: use offsetParent dimensions
                    const parent = ccOverlay.offsetParent;
                    if (parent) {
                        const pWidth = parent.clientWidth;
                        const pHeight = parent.clientHeight;
                        const currentLeft = ccOverlay.offsetLeft;
                        const currentTop = ccOverlay.offsetTop;
                        const leftPct = (currentLeft / pWidth) * 100;
                        const topPct = (currentTop / pHeight) * 100;

                        ccOverlay.style.left = leftPct + '%';
                        ccOverlay.style.top = topPct + '%';
                    }
                }
            } else {
                // Clicked -> Toggle Toolbar
                toolbar.classList.toggle('show');
            }
            isDragging = false;
        }

        // 2. Toolbar Actions
        btnTrans.addEventListener('click', (e) => {
            e.stopPropagation();
            showTranslation = !showTranslation;
            btnTrans.classList.toggle('active', showTranslation);
            container.classList.toggle('hide-translation', !showTranslation);
        });

        btnRuby.addEventListener('click', (e) => {
            e.stopPropagation();
            showRuby = !showRuby;
            btnRuby.classList.toggle('active', showRuby);
            container.classList.toggle('hide-ruby', !showRuby);
        });

        btnMarker.addEventListener('click', (e) => {
            e.stopPropagation();
            showMarker = !showMarker;
            btnMarker.classList.toggle('active', showMarker);
            container.classList.toggle('hide-marker', !showMarker);
        });

        btnHigh.addEventListener('click', (e) => {
            e.stopPropagation();
            showHighlight = !showHighlight;
            btnHigh.classList.toggle('active', showHighlight);
            container.classList.toggle('hide-highlight', !showHighlight);
        });

        if (btnCenter) btnCenter.addEventListener('click', (e) => {
            e.stopPropagation();
            // Reset to Horizontal Center ONLY
            ccOverlay.style.left = '50%';
            // Keep current vertical, only center X
            ccOverlay.style.transform = 'translateX(-50%)';
        });

        function updateCCStyles() {
            if (textArea) textArea.style.fontSize = ccFontSize + 'px';
            const sVal = document.getElementById('cc-size-display');
            if (sVal) sVal.textContent = ccFontSize;

            const transLine = ccOverlay.querySelector('.cc-translation-line');
            if (transLine) {
                transLine.classList.toggle('hidden', !showTranslation);
            }
        }
    }

    function setCCOverlayPosition() {
        if (!ccOverlay) return;

        const stage = document.getElementById('stage');
        const body = document.body;
        const stageHeight = stage ? stage.offsetHeight : 0;
        const isFullscreen = body.classList.contains('fullscreen-mode');
        const showControls = body.classList.contains('show-controls');

        // Audio+CC mode: stage height is about 150px
        if (stageHeight <= 200) {
            // Center position for audio mode
            ccOverlay.style.top = '50%';
            ccOverlay.style.left = '50%';
            ccOverlay.style.bottom = 'auto';
            ccOverlay.style.transform = 'translate(-50%, -50%)';
        } else {
            // Video mode: position at bottom
            const bottomOffset = showControls ? 120 : 40; // Offset from bottom
            ccOverlay.style.top = 'auto';
            ccOverlay.style.left = '50%';
            ccOverlay.style.bottom = bottomOffset + 'px';
            ccOverlay.style.transform = 'translateX(-50%)';
        }
    }

    function updateCCPositionForControls() {
        const ccOverlay = document.getElementById('cc-overlay');
        if (!ccOverlay) return;

        const stage = document.getElementById('stage');
        const body = document.body;
        const stageHeight = stage ? stage.offsetHeight : 0;
        const isFullscreen = body.classList.contains('fullscreen-mode');
        const showControls = body.classList.contains('show-controls');

        // Only update position in video mode (stage height > 200px)
        if (stageHeight > 200) {
            const bottomOffset = showControls ? 120 : 40;
            ccOverlay.style.top = 'auto';
            ccOverlay.style.bottom = bottomOffset + 'px';
            ccOverlay.style.transform = 'translateX(-50%)';
        }
    }

    // --- Toggle Button ---
    if (ccBtn) {
        ccBtn.addEventListener('click', () => {
            isCCActive = !isCCActive;
            ccBtn.classList.toggle('active', isCCActive);

            if (isCCActive) {
                // Reset settings on fresh open
                ccFontSize = 18;
                showTranslation = true;

                // Audio Mode Check
                const stage = document.getElementById('stage');
                if (stage) stage.classList.add('cc-active');

                // Render
                renderCCOverlay();
                // Initial Content Update
                if (mediaEngine) updateCCOverlayContent(mediaEngine.getCurrentTime());
                updateResizeHandleVisibility();
            } else {
                const el = document.getElementById('cc-overlay');
                if (el) el.style.display = 'none';
                const stage = document.getElementById('stage');
                if (stage) stage.classList.remove('cc-active');
                updateResizeHandleVisibility();
            }
        });
    }

    // --- Content Sync ---
    window.bindGlobalCCSettings = function () {
        // CC字体大小控件
        const ccSizeValue = document.getElementById('cc-font-size-value');
        if (ccSizeValue) {
            const min = parseInt(ccSizeValue.dataset.min) || 12;
            const max = parseInt(ccSizeValue.dataset.max) || 36;
            const step = parseInt(ccSizeValue.dataset.step) || 1;
            const unit = ccSizeValue.dataset.unit || 'px';

            // 更新显示值
            const updateValue = (value) => {
                ccSizeValue.textContent = `[${value}${unit}]`;
                const textArea = document.querySelector('#cc-text-area');
                if (textArea) textArea.style.fontSize = value + unit;
            };

            // 滚轮事件
            ccSizeValue.addEventListener('wheel', (e) => {
                // 如果菜单打开且事件目标在菜单内，不处理数值调整
                if (ccSizeValue.querySelector('.cc-value-menu')) {
                    return;
                }
                e.preventDefault();
                const delta = e.deltaY > 0 ? -step : step;
                let newValue = ccFontSize + delta;
                newValue = Math.max(min, Math.min(max, newValue));
                if (newValue !== ccFontSize) {
                    ccFontSize = newValue;
                    updateValue(ccFontSize);
                }
            });

            // 点击事件 - 显示数值列表
            ccSizeValue.addEventListener('click', (e) => {
                e.stopPropagation();
                const existingMenu = ccSizeValue.querySelector('.cc-value-menu');
                if (existingMenu) {
                    existingMenu.remove();
                    return;
                }

                // 创建数值列表
                const menu = document.createElement('div');
                menu.className = 'cc-value-menu';
                menu.style.cssText = `
                    position: absolute;
                    right: 0;
                    top: 100%;
                    margin-top: 4px;
                    background: white;
                    border: 1px solid #ddd;
                    border-radius: 6px;
                    box-shadow: 0 4px 12px rgba(0,0,0,0.15);
                    max-height: 200px;
                    overflow-y: auto;
                    z-index: 1000;
                `;

                // 菜单内的滚轮事件 - 阻止冒泡，让菜单滚动而不是调整数值
                menu.addEventListener('wheel', (e) => {
                    e.stopPropagation();
                }, { passive: true });

                for (let i = min; i <= max; i += step) {
                    const item = document.createElement('div');
                    item.textContent = `${i}${unit}`;
                    item.style.cssText = `
                        padding: 8px 16px;
                        cursor: pointer;
                        font-family: monospace;
                        font-size: 14px;
                        ${i === ccFontSize ? 'background: #F5F2EB; color: #5E5A56;' : ''}
                        ${i !== max ? 'border-bottom: 1px solid #f0f0f0;' : ''}
                    `;
                    item.addEventListener('click', (e) => {
                        e.stopPropagation();
                        ccFontSize = i;
                        updateValue(ccFontSize);
                        menu.remove();
                    });
                    item.addEventListener('mouseenter', () => {
                        item.style.background = '#F5F2EB';
                        item.style.color = '#5E5A56';
                    });
                    item.addEventListener('mouseleave', () => {
                        if (i !== ccFontSize) {
                            item.style.background = '';
                            item.style.color = '';
                        }
                    });
                    menu.appendChild(item);
                }

                ccSizeValue.style.position = 'relative';
                ccSizeValue.appendChild(menu);
                
                // 滚动到当前值的位置
                setTimeout(() => {
                    const currentItem = Array.from(menu.children).find(item => 
                        item.textContent === `${ccFontSize}${unit}`
                    );
                    if (currentItem) {
                        currentItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }
                }, 0);
                
                // 点击外部关闭菜单
                const closeMenu = (e) => {
                    if (!ccSizeValue.contains(e.target)) {
                        menu.remove();
                        document.removeEventListener('click', closeMenu);
                    }
                };
                setTimeout(() => document.addEventListener('click', closeMenu), 0);
            });

            // 初始化显示
            updateValue(ccFontSize);
        }

        // 全屏字号控件
        const ccFsSizeValue = document.getElementById('cc-fs-font-size-value');
        if (ccFsSizeValue) {
            const min = parseInt(ccFsSizeValue.dataset.min) || 24;
            const max = parseInt(ccFsSizeValue.dataset.max) || 72;
            const step = parseInt(ccFsSizeValue.dataset.step) || 2;
            const unit = ccFsSizeValue.dataset.unit || 'px';

            // 更新显示值
            const updateValue = (value) => {
                ccFsSizeValue.textContent = `[${value}${unit}]`;
                document.documentElement.style.setProperty('--cc-fullscreen-size', value + unit);
            };

            // 滚轮事件
            ccFsSizeValue.addEventListener('wheel', (e) => {
                // 如果菜单打开且事件目标在菜单内，不处理数值调整
                if (ccFsSizeValue.querySelector('.cc-value-menu')) {
                    return;
                }
                e.preventDefault();
                const delta = e.deltaY > 0 ? -step : step;
                let newValue = ccFullscreenSize + delta;
                newValue = Math.max(min, Math.min(max, newValue));
                if (newValue !== ccFullscreenSize) {
                    ccFullscreenSize = newValue;
                    updateValue(ccFullscreenSize);
                }
            });

            // 点击事件 - 显示数值列表
            ccFsSizeValue.addEventListener('click', (e) => {
                e.stopPropagation();
                const existingMenu = ccFsSizeValue.querySelector('.cc-value-menu');
                if (existingMenu) {
                    existingMenu.remove();
                    return;
                }

                // 创建数值列表
                const menu = document.createElement('div');
                menu.className = 'cc-value-menu';
                menu.style.cssText = `
                    position: absolute;
                    right: 0;
                    top: 100%;
                    margin-top: 4px;
                    background: white;
                    border: 1px solid #ddd;
                    border-radius: 6px;
                    box-shadow: 0 4px 12px rgba(0,0,0,0.15);
                    max-height: 200px;
                    overflow-y: auto;
                    z-index: 1000;
                `;

                // 菜单内的滚轮事件 - 阻止冒泡，让菜单滚动而不是调整数值
                menu.addEventListener('wheel', (e) => {
                    e.stopPropagation();
                }, { passive: true });

                for (let i = min; i <= max; i += step) {
                    const item = document.createElement('div');
                    item.textContent = `${i}${unit}`;
                    item.style.cssText = `
                        padding: 8px 16px;
                        cursor: pointer;
                        font-family: monospace;
                        font-size: 14px;
                        ${i === ccFullscreenSize ? 'background: #F5F2EB; color: #5E5A56;' : ''}
                        ${i !== max ? 'border-bottom: 1px solid #f0f0f0;' : ''}
                    `;
                    item.addEventListener('click', (e) => {
                        e.stopPropagation();
                        ccFullscreenSize = i;
                        updateValue(ccFullscreenSize);
                        menu.remove();
                    });
                    item.addEventListener('mouseenter', () => {
                        item.style.background = '#F5F2EB';
                        item.style.color = '#5E5A56';
                    });
                    item.addEventListener('mouseleave', () => {
                        if (i !== ccFullscreenSize) {
                            item.style.background = '';
                            item.style.color = '';
                        }
                    });
                    menu.appendChild(item);
                }

                ccFsSizeValue.style.position = 'relative';
                ccFsSizeValue.appendChild(menu);

                // 滚动到当前值的位置
                setTimeout(() => {
                    const currentItem = Array.from(menu.children).find(item => 
                        item.textContent === `${ccFullscreenSize}${unit}`
                    );
                    if (currentItem) {
                        currentItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }
                }, 0);
                
                // 点击外部关闭菜单
                const closeMenu = (e) => {
                    if (!ccFsSizeValue.contains(e.target)) {
                        menu.remove();
                        document.removeEventListener('click', closeMenu);
                    }
                };
                setTimeout(() => document.addEventListener('click', closeMenu), 0);
            });

            // 初始化显示
            updateValue(ccFullscreenSize);
        }
    };

    window.updateCCOverlayContent = function (time) {
        if (!isCCActive) return;
        const textArea = document.querySelector('#cc-text-area');
        if (!textArea) return;

        if (!subtitlesData) return;

        // Data is in ms, time is in seconds.
        // But we likely navigate by index or timestamps.
        // subtitlesData usually has line objects. We need to find the active line.
        // Lines often have 'timestamp' (start time in ms) and duration or next line start.
        // Let's assume standard behavior: find the line where current time fits.

        // We need to convert player time (seconds) to ms for comparison with data
        const timeMs = time * 1000;

        const idx = subtitlesData.findIndex((line, i) => {
            const nextLine = subtitlesData[i + 1];
            const start = line.timestamp || 0; // ms
            const end = nextLine ? nextLine.timestamp : (start + 5000); // ms, fallback duration
            return timeMs >= start && timeMs < end;
        });

        if (idx === -1) {
            // Optionally clear text if long gap?
            // textArea.innerHTML = '';
            return;
        }

        const line = subtitlesData[idx];
        const currentLineIdx = textArea.dataset.lineIndex;

        if (currentLineIdx != idx) {
            // Build New HTML
            let html = '';

            // Japanese Line
            html += '<div class="cc-jp-line">';
            if (line.words && Array.isArray(line.words)) {
                line.words.forEach(word => {
                    // Check if active (highlight)
                    // Word timestamp is in ms
                    const wStart = word.timestamp || 0;
                    // We don't strictly have word End Time in this structure usually, 
                    // but we might approximate or it might be in data? 
                    // USER did not specify word duration data availability.
                    // Common approach: highlight if timeMs >= wStart && timeMs < nextWordStart
                    // For now, simple "current word" logic might be complex without duration.
                    // Let's try simple exact match or just highlight the line?
                    // USER REQUESTED: "playback highlighting for the active word"
                    // We will assume words are ordered and we can simple-highlight based on start time.

                    // Knowledge Point & Data Injection
                    // Fix: Use correct fields matching JSON data (is_vocab, vocab_meaning, vocab_level)
                    const isKP = (word.is_vocab || word.knowledgeId) ? 'knowledge-point' : '';
                    const meaning = word.vocab_meaning || word.meaning || word.gloss || '';
                    const level = word.vocab_level || word.level || word.jlpt || '';
                    const dataAttr = `data-kid="${word.knowledgeId || ''}" data-meaning="${meaning}" data-level="${level}" data-prototype="${word.prototype || word.surface}"`;
                    const wTimeAttr = `data-start="${wStart}"`;

                    // Start Token (Flex Container)
                    html += `<span class="cc-word ${isKP}" ${dataAttr} ${wTimeAttr}>`;

                    // Flexbox Ruby Logic
                    // Use divs/spans instead of <ruby>
                    // 只要reading字段有值就显示注音（日文）
                    const rubyContent = (showRuby && word.reading) ? word.reading : '';
                    html += `<span class="cc-ruby">${rubyContent}</span>`;
                    html += `<span class="cc-surface">${word.surface}</span>`;

                    html += '</span>';
                });
            } else {
                // Fallback
                html += `<span class="cc-word"><span class="cc-surface">${line.text || ''}</span></span>`;
            }

            html += '</div>';

            // Translation Line (只显示第一行，不显示notes)
            if (line.translation) {
                // 只显示翻译的第一行
                const firstLine = line.translation.split('\n')[0];
                html += `<div class="cc-translation-line">${firstLine}</div>`;
            }

            textArea.innerHTML = html;
            textArea.dataset.lineIndex = idx;

            // Bind Interactivity
            const newWords = textArea.querySelectorAll('.cc-word');
            newWords.forEach(el => {
                el.style.cursor = 'pointer';

                // Click to Play
                el.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const start = parseFloat(el.getAttribute('data-start'));
                    if (!isNaN(start)) {
                        if (window.mediaEngine) {
                            window.mediaEngine.seekTo(start / 1000);
                            window.mediaEngine.play();
                        }
                    }
                });

                // Tooltip & Hover
                // Only for knowledge points or words with meaning
                if (el.classList.contains('knowledge-point') || el.getAttribute('data-meaning')) {
                    el.addEventListener('mouseenter', () => {
                        showTooltip(el);
                        highlightSameWords(el, true);
                    });
                    el.addEventListener('mouseleave', () => {
                        hideTooltip();
                        highlightSameWords(el, false);
                    });
                }
            });
        }

        // Update Highlight (run every frame)
        // We do this by checking all words in the current line
        const words = textArea.querySelectorAll('.cc-word');
        const lineWords = line.words || [];

        words.forEach((span, wIdx) => {
            const word = lineWords[wIdx];
            if (!word) return;

            const wStart = word.timestamp || 0;
            const nextWord = lineWords[wIdx + 1];
            // If end time is not known, assume until next word or +1 sec
            const wEnd = nextWord ? (nextWord.timestamp) : (wStart + 1000); // 1s default duration

            if (timeMs >= wStart && timeMs < wEnd) {
                span.classList.add('active-word');
            } else {
                span.classList.remove('active-word');
            }
        });
    };
})();
// Horizontal Resize Logic
const horizontalHandle = document.getElementById('horizontal-resize-handle');
// Reuse global or query fresh if needed, but avoid redeclaration logic error
const stageEl = document.querySelector('.stage');

if (horizontalHandle && stageEl) {
    horizontalHandle.addEventListener('mousedown', (e) => {
        isResizingHorizontal = true;
        horizontalHandle.classList.add('active');
        document.body.style.cursor = 'col-resize';
        e.preventDefault(); // Prevent text selection
    });

    document.addEventListener('mousemove', (e) => {
        if (!isResizingHorizontal) return;

        if (horizontalResizeRAF) cancelAnimationFrame(horizontalResizeRAF);
        horizontalResizeRAF = requestAnimationFrame(() => {
            const containerWidth = document.body.clientWidth;
            let newWidthPercentage = (e.clientX / containerWidth) * 100;

            // Clamp between 20% and 80%
            newWidthPercentage = Math.max(20, Math.min(80, newWidthPercentage));

            stageEl.style.setProperty('--stage-width', `${newWidthPercentage}%`);
        });
    });

    document.addEventListener('mouseup', () => {
        if (isResizingHorizontal) {
            isResizingHorizontal = false;
            horizontalHandle.classList.remove('active');
            document.body.style.cursor = '';
        }
    });

    // Mobile/Touch Support
    horizontalHandle.addEventListener('touchstart', (e) => {
        isResizingHorizontal = true;
        horizontalHandle.classList.add('active');
        e.preventDefault();
    }, { passive: false });

    document.addEventListener('touchmove', (e) => {
        if (!isResizingHorizontal) return;

        // Prevent default scroll
        e.preventDefault();

        if (horizontalResizeRAF) cancelAnimationFrame(horizontalResizeRAF);
        horizontalResizeRAF = requestAnimationFrame(() => {
            const touch = e.touches[0];
            const containerWidth = document.body.clientWidth;
            let newWidthPercentage = (touch.clientX / containerWidth) * 100;

            newWidthPercentage = Math.max(20, Math.min(80, newWidthPercentage));
            stageElement.style.setProperty('--stage-width', `${newWidthPercentage}%`);
        });
    }, { passive: false });

    document.addEventListener('touchend', () => {
        if (isResizingHorizontal) {
            isResizingHorizontal = false;
            horizontalHandle.classList.remove('active');
        }
    });
}





// 切换说话人筛选
// ============================================================
// DOMAIN: Speaker Filter (说话人筛选)
// ============================================================
function toggleSpeakerFilter(speaker) {
    const container = document.getElementById('speaker-filter-dropdown');
    if (!container) return;

    if (speaker === '__ALL__') {
        const allCheckbox = container.querySelector('.speaker-filter-item[data-speaker="__ALL__"] input');
        // Check current state of "All"
        // If "All" was effectively checked (meaning everything is selected), we clear.
        // If not, we select all.

        // Simplified logic: If we click All, we just toggle everything on or off based on All's current visual state?
        // Or strictly: If all are selected -> deselect all. Otherwise -> select all.

        // Let's look at how initSpeakerFilter sets it up.
        // It initializes `filterState.selectedSpeakers` with everything.

        const allSpeakers = new Set();
        subtitlesData.forEach(line => {
            if (line.speaker && line.speaker !== '-') allSpeakers.add(line.speaker);
        });
        allSpeakers.add('-');

        // Check if currently full
        let isFull = true;
        allSpeakers.forEach(s => {
            if (!filterState.selectedSpeakers.has(s)) isFull = false;
        });

        if (isFull) {
            // Deselect All
            filterState.selectedSpeakers.clear();
        } else {
            // Select All
            allSpeakers.forEach(s => filterState.selectedSpeakers.add(s));
        }

    } else {
        // Toggle individual
        if (filterState.selectedSpeakers.has(speaker)) {
            filterState.selectedSpeakers.delete(speaker);
        } else {
            filterState.selectedSpeakers.add(speaker);
        }
    }

    // Update UI Checkboxes
    const items = container.querySelectorAll('.speaker-filter-item');
    let allSelected = true;

    // We need to re-verify "All" status based on individual items
    // But first update individuals
    const allSpeakersCheck = new Set();
    subtitlesData.forEach(line => {
        if (line.speaker && line.speaker !== '-') allSpeakersCheck.add(line.speaker);
    });
    allSpeakersCheck.add('-');

    let countSelected = 0;

    items.forEach(item => {
        const spk = item.dataset.speaker;
        const cb = item.querySelector('input');

        if (spk === '__ALL__') return; // Skip for now

        if (filterState.selectedSpeakers.has(spk)) {
            item.classList.add('active');
            cb.checked = true;
            countSelected++;
        } else {
            item.classList.remove('active');
            cb.checked = false;
        }
    });

    // Update All Checkbox
    const allItem = container.querySelector('.speaker-filter-item[data-speaker="__ALL__"]');
    const allCb = allItem.querySelector('input');

    if (countSelected === allSpeakersCheck.size) {
        allItem.classList.add('active');
        allCb.checked = true;
        allCb.indeterminate = false;
    } else if (countSelected === 0) {
        allItem.classList.remove('active');
        allCb.checked = false;
        allCb.indeterminate = false;
    } else {
        // Partial
        allItem.classList.remove('active'); // Start with inactive style? Or maybe partial style?
        allCb.checked = false;
        allCb.indeterminate = true;
    }

    // Apply Filter
    updateSpeakerVisibility();
}

function initSpeakerFilter() {
    // 1. Extract speakers
    const speakers = new Set();
    subtitlesData.forEach(line => {
        if (line.speaker) speakers.add(line.speaker);
    });

    const container = document.getElementById('speaker-filter-dropdown');
    if (!container) return;
    container.innerHTML = '';

    filterState.selectedSpeakers = new Set();
    // Default: Add all speakers + '-'
    filterState.selectedSpeakers.add('-');
    speakers.forEach(s => filterState.selectedSpeakers.add(s));

    // Bind Dropdown Toggle
    const toggleBtn = document.getElementById('speaker-filter-toggle');
    if (toggleBtn) {
        toggleBtn.onclick = () => {
            const isHidden = container.style.display === 'none';
            container.style.display = isHidden ? 'flex' : 'none';
            // Rotate Icon
            const icon = toggleBtn.querySelector('svg');
            if (icon) {
                icon.style.transform = isHidden ? 'rotate(180deg)' : 'rotate(0deg)';
            }
        };
    }

    if (speakers.size === 0) {
        container.innerHTML = '<div style="font-size: 13px; color: #666; text-align: center; padding: 10px;">暂无说话人数据</div>';
        // Ensure visibility is correct even if no speakers
        updateSpeakerVisibility();
        return;
    }

    // 2. Add "All" option
    const allRow = document.createElement('div');
    allRow.className = 'speaker-filter-item active'; // Default active
    allRow.dataset.speaker = '__ALL__';
    allRow.innerHTML = `<span class="speaker-name-label">全部 (All)</span>
                        <input type="checkbox" checked class="speaker-filter-checkbox">`;
    allRow.onclick = () => toggleSpeakerFilter('__ALL__');
    container.appendChild(allRow);

    // 3. Add individual speakers
    const sortedSpeakers = Array.from(speakers).sort();

    // Create Speaker Filter Items (No Colors)
    sortedSpeakers.forEach((spk) => {
        const row = document.createElement('div');
        row.className = 'speaker-filter-item active';
        row.dataset.speaker = spk;
        row.innerHTML = `<span class="speaker-name-label">${spk}</span>
                         <input type="checkbox" checked class="speaker-filter-checkbox">`;
        row.onclick = () => toggleSpeakerFilter(spk);
        container.appendChild(row);
    });

    // 4. Bind Toggle Speaker Checkbox (Display Settings)
    const showSpeakerCheckbox = document.getElementById('show-speaker-checkbox');
    if (showSpeakerCheckbox) {
        // Initialize state from checkbox
        showSpeakerTags = showSpeakerCheckbox.checked;

        showSpeakerCheckbox.addEventListener('change', (e) => {
            showSpeakerTags = e.target.checked;
            updateSpeakerVisibility();
        });
    }

    // 5. Bind Speaker Mask Toggles
    const maskModeCheckbox = document.getElementById('speaker-mask-mode-checkbox');
    const maskMuteCheckbox = document.getElementById('speaker-mask-mute-checkbox');

    if (maskModeCheckbox) {
        maskModeCheckbox.addEventListener('change', (e) => {
            isSpeakerMaskMode = e.target.checked;
            updateSpeakerVisibility(); // Re-render visibility/masking
        });
    }

    if (maskMuteCheckbox) {
        maskMuteCheckbox.addEventListener('change', (e) => {
            isMuteOnSpeakerMask = e.target.checked;
        });
    }

    // 6. Bind Reading Visibility Toggle (Shared)
    const maskReadingCheckbox = document.getElementById('mask-show-reading-checkbox');
    if (maskReadingCheckbox) {
        // Init
        if (maskReadingCheckbox.checked) document.body.classList.add('mask-show-reading');
        else document.body.classList.remove('mask-show-reading');

        maskReadingCheckbox.addEventListener('change', (e) => {
            if (e.target.checked) document.body.classList.add('mask-show-reading');
            else document.body.classList.remove('mask-show-reading');
        });
    }

    // Apply initial visibility
    updateSpeakerVisibility();
}

function updateSpeakerVisibility() {
    if (!subtitlesData || !cachedCards.length) return;

    let lastSpeaker = null;

    cachedCards.forEach((card, index) => {
        // 使用时间戳来查找对应的字幕行，而不是直接使用索引
        // 这样可以避免在章节筛选模式下的索引不匹配问题
        const cardTimestamp = parseInt(card.getAttribute('data-timestamp'));
        const line = subtitlesData.find(line => line.timestamp === cardTimestamp);
        if (!line) {
            console.warn(`[updateSpeakerVisibility] 找不到时间戳为 ${cardTimestamp} 的字幕行`);
            return;
        }
        const spk = line.speaker || '-';

        // 1. Visibility Check
        const isSelected = filterState.selectedSpeakers.has(spk);

        // Logic: 
        // If Selected -> Show Normal
        // If Not Selected -> 
        //      If Mask Mode -> Show Masked
        //      If Normal Mode -> Hide

        if (isSelected) {
            // Selected: Always Visible
            card.classList.remove('hidden-by-filter');
            card.classList.remove('speaker-masked');
            card.style.display = '';

            // Tag Logic
            const existingTag = card.querySelector('.speaker-tag');
            if (existingTag) existingTag.remove();
            card.classList.remove('has-tag');

            if (showSpeakerTags && spk !== '-' && spk !== lastSpeaker) {
                const tag = document.createElement('div');
                tag.className = 'speaker-tag';
                tag.textContent = spk;
                card.appendChild(tag);
                card.classList.add('has-tag');
                lastSpeaker = spk;
            } else if (spk === '-') {
                lastSpeaker = '-';
            } else {
                lastSpeaker = spk;
            }

        } else {
            // Not Selected
            if (isSpeakerMaskMode) {
                // Mask Mode: Show but Mask
                card.classList.remove('hidden-by-filter');
                card.style.display = '';

                // Add Mask Class
                card.classList.add('speaker-masked');

                // Tag Logic (Should masked speakers have tags? Yes, to identify who they are)
                const existingTag = card.querySelector('.speaker-tag');
                if (existingTag) existingTag.remove();
                card.classList.remove('has-tag');

                if (showSpeakerTags && spk !== '-' && spk !== lastSpeaker) {
                    const tag = document.createElement('div');
                    tag.className = 'speaker-tag';
                    tag.textContent = spk;
                    card.appendChild(tag);
                    card.classList.add('has-tag');
                    lastSpeaker = spk;
                } else if (spk === '-') {
                    lastSpeaker = '-';
                } else {
                    lastSpeaker = spk;
                }

            } else {
                // Normal Mode: Hide
                card.classList.add('hidden-by-filter');
                card.style.display = 'none';
                card.classList.remove('speaker-masked');
                card.classList.remove('has-tag');
            }
        }
    });
}

// --- Chapter Functionality (Global Init) ---
// --- Chapter Functionality (Global Init) ---
(function () {
    // Parse Data
    try {
        const chaptersScript = document.getElementById('chapters-data');
        if (chaptersScript) {
            const rawData = chaptersScript.textContent.trim();
            if (rawData) {
                chaptersData = JSON.parse(rawData);
            }
        }
    } catch (e) {
        console.error("Failed to parse chapters data:", e);
        chaptersData = [];
    }

    const chapterBtn = document.getElementById('chapter-btn');
    const chapterPopup = document.getElementById('chapter-popup');
    const chapterList = document.getElementById('chapter-list-container');
    const chapterStatusText = document.getElementById('chapter-status-text');

    // Populate List
    if (chaptersData && chaptersData.length > 0 && chapterList) {
        chapterList.innerHTML = '';
        chaptersData.forEach((chapter, index) => {
            const title = chapter.title || "Chapter";
            let timeSec = 0;
            if (typeof chapter.time === 'number') {
                timeSec = chapter.time;
            } else if (typeof chapter.time === 'string') {
                const parts = chapter.time.split(':');
                if (parts.length === 2) {
                    timeSec = parseInt(parts[0]) * 60 + parseFloat(parts[1]);
                } else if (parts.length === 3) {
                    timeSec = parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseFloat(parts[2]);
                } else {
                    timeSec = parseFloat(chapter.time);
                }
            }
            // Store parsed time back to object for faster lookup
            chapter._parsedTime = timeSec;

            const item = document.createElement('div');
            item.className = 'popup-item chapter-item';
            item.setAttribute('data-index', index);
            item.style.cursor = 'pointer';
            item.style.justifyContent = 'flex-start';
            item.style.padding = '8px 10px';
            item.innerHTML = `
                <span class="chapter-title" style="font-size: 13px; color: #333; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${title}</span>
            `;

            item.addEventListener('click', (e) => {
                e.stopPropagation();

                // If in filter mode, toggle filter for this chapter
                if (isChapterFilterMode) {
                    toggleChapterFilter(index);
                } else {
                    // Normal mode: seek to chapter
                    if (window.mediaEngine) {
                        window.mediaEngine.seekTo(timeSec);
                        window.mediaEngine.play();
                    }
                }
                chapterPopup.classList.remove('show');
            });

            item.addEventListener('mouseenter', () => {
                if (!item.classList.contains('active-chapter')) {
                    item.style.backgroundColor = '#f5f5f5';
                }
            });
            item.addEventListener('mouseleave', () => {
                if (!item.classList.contains('active-chapter')) {
                    item.style.backgroundColor = 'transparent';
                }
            });

            chapterList.appendChild(item);
        });

        // Init status
        if (chapterStatusText) {
            chapterStatusText.textContent = `1/${chaptersData.length}`;
        }
    }

    // Bind Button Click & Close
    if (chapterBtn && chapterPopup) {
        chapterBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const wasVisible = chapterPopup.classList.contains('show');

            // Hide other popups (using class remove, NOT display:none)
            document.querySelectorAll('.popup-menu').forEach(p => {
                p.classList.remove('show');
                // Ensure we clean up any potential inline styles added previously if we messed up
                p.style.display = '';
            });

            if (!wasVisible) {
                chapterPopup.classList.add('show');
                // Scroll to active chapter?
                const activeItem = chapterList.querySelector('.active-chapter');
                if (activeItem) {
                    setTimeout(() => {
                        activeItem.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }, 100);
                }
            }
        });

        // Use same logic for clicking outside
        document.addEventListener('click', (e) => {
            if (chapterPopup.classList.contains('show') &&
                !chapterPopup.contains(e.target) &&
                !chapterBtn.contains(e.target)) {
                chapterPopup.classList.remove('show');
            }
        });

        // Prevent closing when clicking inside popup
        chapterPopup.addEventListener('click', (e) => {
            e.stopPropagation();
        });
    }
})();

// Global Chapter Update Function
// ============================================================
// DOMAIN: Chapter (章节)
// ============================================================
window.updateChapterStatus = function (currentTime) {
    if (!chaptersData || chaptersData.length === 0) return;

    // Find current chapter
    // We assume chapters are sorted by time.
    // Find the last chapter where chapter.time <= currentTime
    let currentIndex = -1;
    for (let i = 0; i < chaptersData.length; i++) {
        const time = chaptersData[i]._parsedTime;
        if (currentTime >= time) {
            currentIndex = i;
        } else {
            break;
        }
    }

    // If before first chapter, maybe show 1? Or 0? 
    // Usually "1" if we consider pre-roll as part of ch1 or just waiting. 
    // Let's index 1-based.
    // If currentIndex is -1 (before first chapter), we can say 1 (waiting for it) or -
    // Request says "1/3".

    const displayIndex = (currentIndex === -1) ? 1 : currentIndex + 1;
    const total = chaptersData.length;

    const statusText = document.getElementById('chapter-status-text');
    if (statusText) {
        statusText.textContent = `${displayIndex}/${total}`;
    }

    // Highlight Code
    const chapterList = document.getElementById('chapter-list-container');
    if (chapterList) {
        const items = chapterList.querySelectorAll('.chapter-item');
        items.forEach((item, idx) => {
            if (idx === (currentIndex === -1 ? 0 : currentIndex)) { // Highlight first one if before start?
                if (!item.classList.contains('active-chapter')) {
                    item.classList.add('active-chapter');
                    item.style.backgroundColor = '#e0f2fe'; // Light blue
                    item.style.fontWeight = 'bold';
                }
            } else {
                if (item.classList.contains('active-chapter')) {
                    item.classList.remove('active-chapter');
                    item.style.backgroundColor = 'transparent';
                    item.style.fontWeight = 'normal';
                }
            }
        });
    }
};

// --- Chapter Filter Functions ---

// Toggle chapter filter mode
window.toggleChapterFilterMode = function() {
    isChapterFilterMode = !isChapterFilterMode;

    const filterModeBtn = document.getElementById('chapter-filter-mode-btn');
    if (filterModeBtn) {
        if (isChapterFilterMode) {
            filterModeBtn.classList.add('active');
        } else {
            filterModeBtn.classList.remove('active');
        }
    }

    // If canceling filter mode, also cancel current filter
    if (!isChapterFilterMode && filteredChapterIndex >= 0) {
        filteredChapterIndex = -1;
        chapterStartTime = 0;
        chapterEndTime = 0;
        
        // Clear all highlights before re-rendering
        clearAllHighlights();
        
        if (typeof initCards === 'function') initCards();
        updateUI();
        updateMediaInfo();

        // Optionally: Seek back to chapter start or keep current position
        // Keeping current position is usually better for UX
    }
};

// Toggle filter for a specific chapter
window.toggleChapterFilter = function(chapterIndex) {
    // If clicking the already filtered chapter, cancel filter
    if (filteredChapterIndex === chapterIndex) {
        filteredChapterIndex = -1;
        chapterStartTime = 0;
        chapterEndTime = 0;
        
        // Clear all highlights before re-rendering
        clearAllHighlights();
        
        if (typeof initCards === 'function') initCards();
        updateUI();
        updateMediaInfo();
        return;
    }

    // Set filter
    filteredChapterIndex = chapterIndex;
    chapterStartTime = chaptersData[chapterIndex]._parsedTime;
    chapterEndTime = chaptersData[chapterIndex].endTime;

    // Seek to chapter start when entering filter mode
    if (mediaEngine && mediaEngine.hasMedia()) {
        mediaEngine.seekTo(chapterStartTime);
    }

    // Clear all highlights before re-rendering
    clearAllHighlights();

    // Re-render cards and UI
    if (typeof initCards === 'function') initCards();
    updateUI();
    updateMediaInfo();

    // Reset scroll position to top after filtering
    if (subtitlesContainer) {
        ignoreNextScroll = true;
        subtitlesContainer.scrollTo({
            top: 0,
            behavior: 'auto'  // Use auto instead of smooth for instant feedback
        });
        setTimeout(() => {
            ignoreNextScroll = false;
        }, 100);
    }
};

// Map global time to filtered progress percentage
window.mapGlobalToFilteredProgress = function(globalTime) {
    if (filteredChapterIndex === -1) {
        const duration = mediaEngine ? mediaEngine.getDuration() : 1;
        return (globalTime / duration) * 100;
    } else {
        // Add safety checks
        if (!chapterEndTime || chapterEndTime <= chapterStartTime) {
            const duration = mediaEngine ? mediaEngine.getDuration() : 1;
            return (globalTime / duration) * 100;
        }

        const chapterDuration = chapterEndTime - chapterStartTime;
        const offsetTime = globalTime - chapterStartTime;

        // Clamp to valid range
        let percent = (offsetTime / chapterDuration) * 100;
        percent = Math.max(0, Math.min(100, percent));
        return percent;
    }
};

// Map filtered progress percentage to global time
window.mapFilteredToGlobalTime = function(percent) {
    percent = parseFloat(percent);
    if (isNaN(percent)) return 0;

    if (filteredChapterIndex === -1) {
        const duration = mediaEngine ? mediaEngine.getDuration() : 0;
        return (percent / 100) * duration;
    } else {
        // Add safety checks
        if (!chapterEndTime || chapterEndTime <= chapterStartTime) {
            const duration = mediaEngine ? mediaEngine.getDuration() : 0;
            return (percent / 100) * duration;
        }

        const chapterDuration = chapterEndTime - chapterStartTime;
        // Clamp percent to 0-100
        percent = Math.max(0, Math.min(100, percent));
        return chapterStartTime + (percent / 100) * chapterDuration;
    }
};

// Check if a card is in the filtered chapter
window.isInFilteredChapter = function(cardStartTime, cardEndTime) {
    if (filteredChapterIndex === -1) return true;
    // Check if card time segment overlaps with chapter time segment
    return cardStartTime < chapterEndTime && cardEndTime > chapterStartTime;
};

initApp();

// 页面关闭时清理 Blob URL（避免内存泄漏）
window.addEventListener('beforeunload', function() {
    if (mediaEngine && mediaEngine.currentBlobUrl) {
        URL.revokeObjectURL(mediaEngine.currentBlobUrl);
        mediaEngine.currentBlobUrl = null;
        _log('页面关闭时释放 Blob URL');
    }
});

window.scrollToCard = scrollToCard;
window.escapeRegExp = escapeRegExp;
window.applySearchFilter = applySearchFilter;
