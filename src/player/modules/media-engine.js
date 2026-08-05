import { AppState, _log } from '../../shared/state.js';
// ============================================================
// media-engine.js — 播放引擎核心
// ============================================================
// 源自: src/shared/player-app.js
// DOMAIN: Player/Media(278-281) + YouTube API(282-346) + MediaEngine(347-711) + Player Controls(712-862) + 音量UI(866-896) + PiP设置(900-1271)
// 拆分策略: var + window 挂载过渡（Phase 5 保留，Phase 7 删除 shared/ 后改为 ES module export）
// 依赖: shared/state.js (_log), wordbook.js (window.Wordbook)
// ============================================================



var youtubeApiLoaded = false;
var youtubeApiCallbacks = [];
var ignoreSidebarScroll = false;
var userScrollingSidebar = false;
var isMutedByMask = false;
var lastVolume = 1.0;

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
        if (typeof window.renderCCOverlay === 'function') window.renderCCOverlay(); // Re-render CC Overlay logic structure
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
                            window.updateMediaInfo();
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
                                window.handleMediaEnded();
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
                typeof window.updateResizeHandleVisibility === 'function' && window.updateResizeHandleVisibility();
            } else {
                mediaEl = document.createElement('video');
                mediaEl.style.width = '100%';
                mediaEl.style.height = '100%';
                mediaEl.style.objectFit = 'contain'; // 保持样式
                mediaEl.controls = true; // 使用自定义控件
                stage.classList.add('has-video');
                stage.style.display = '';
                typeof window.updateResizeHandleVisibility === 'function' && window.updateResizeHandleVisibility();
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
        if (typeof window.updateMediaUrlDisplay === 'function') window.updateMediaUrlDisplay();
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
                window.updateMediaInfo();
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
            window.updateMediaInfo();
            _log('Duration changed:', this._duration);
        });

        el.addEventListener('timeupdate', () => {
            this._paused = el.paused;
            updateUI();
            window.updateSubtitleHighlight();
            if (typeof window.updateCCOverlayContent === 'function') window.updateCCOverlayContent(el.currentTime);
            if (typeof window.updateChapterStatus === 'function') window.updateChapterStatus(el.currentTime);
        });

        el.addEventListener('play', () => {
            this._paused = false;
            updatePlayState();
        });

        el.addEventListener('pause', () => {
            this._paused = true;
            updatePlayState();
        });

        el.addEventListener('ended', window.handleMediaEnded);
    },

    startYTPolling: function () {
        if (this.ytTimer) clearInterval(this.ytTimer);
        this.ytTimer = setInterval(() => {
            if (this.ytPlayer && this.ytPlayer.getCurrentTime) {
                updateUI();
                window.updateSubtitleHighlight();
                if (typeof window.updateCCOverlayContent === 'function') window.updateCCOverlayContent(this.ytPlayer.getCurrentTime());
                if (typeof window.updateChapterStatus === 'function') window.updateChapterStatus(this.ytPlayer.getCurrentTime());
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
        typeof window.updateResizeHandleVisibility === 'function' && window.updateResizeHandleVisibility();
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
                const time = window.mapFilteredToGlobalTime(this.value);
                mediaEngine.setCurrentTime(time);
                if (currentTimeEl) currentTimeEl.textContent = window.formatTime(time);
                updateSliderBackground(this.value);
    
                // 进度条跳转时，重置自动滚动状态
                AppState.autoScrollEnabled = true;
                AppState.userScrolling = false;
                if (AppState.scrollTimeout) clearTimeout(AppState.scrollTimeout);
    
                // Point 4: 立即更新 lastActiveLineIndex，以便聚焦按钮能找到正确的词汇
                window.updateSubtitleHighlight();
            }
        }
    });}

function updateUI() {
    if (!mediaEngine.hasMedia()) return;
    const duration = mediaEngine.getDuration();
    if (!duration) return;

    const currentTime = mediaEngine.getCurrentTime();

    // Check if we should stop at chapter end in filter mode
    if (AppState.filteredChapterIndex >= 0 && AppState.chapterEndTime > 0) {
        if (currentTime >= AppState.chapterEndTime) {
            mediaEngine.pause();
            // Seek to chapter end to show complete progress
            mediaEngine.setCurrentTime(AppState.chapterEndTime);
            return;
        }
    }

    // Use mapped progress if in filter mode
    const percent = window.mapGlobalToFilteredProgress(currentTime);

    if (seekBar) {
        // Check if user is dragging? (implied safe based on prev code)
        seekBar.value = percent;
        updateSliderBackground(percent);
    }
    if (currentTimeEl) currentTimeEl.textContent = window.formatTime(currentTime);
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

// === 过渡期 window 挂载（Phase 5 保留，Phase 7 删除 shared/ 后移除）===
// window.mediaEngine / window.setPlaybackRate 已在上方声明处挂载（对应原行 708/714）
window.updateUI = updateUI;
window.updateVolumeIcon = updateVolumeIcon;
window.setupSidebarScrollListeners = setupSidebarScrollListeners;
window.initPiPSettings = initPiPSettings;
window.volumeSlider = volumeSlider;
window.muteBtn = muteBtn;
Object.defineProperty(window, 'ignoreSidebarScroll', { get: () => ignoreSidebarScroll, set: v => { ignoreSidebarScroll = v; }, configurable: true });
Object.defineProperty(window, 'userScrollingSidebar', { get: () => userScrollingSidebar, set: v => { userScrollingSidebar = v; }, configurable: true });
Object.defineProperty(window, 'isMutedByMask', { get: () => isMutedByMask, set: v => { isMutedByMask = v; }, configurable: true });
Object.defineProperty(window, 'lastVolume', { get: () => lastVolume, set: v => { lastVolume = v; }, configurable: true });
