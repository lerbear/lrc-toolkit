// ============================================================
// app-state.js — 应用状态 / 布局 / 初始化
// ============================================================
// 源自: src/shared/player-app.js
// DOMAIN: State/Data(178-183) + Display Settings(184-187) + Speaker Filter 声明(188-195) + Focus/Repeat(196-200) + Scroll(201-209) + Layout(210-277) + App Init(1299-1352) + setLayout(4815-4854)
// 拆分策略: var + window 挂载过渡（Phase 5 保留，Phase 7 删除 shared/ 后改为 ES module export）
// 依赖: state.js (AppState / AppConstants 裸变量)
// ============================================================

var isResizing; // 原隐式全局变量，此处显式声明（仅本模块使用）
window.subtitlesContainer = null; // 跨模块共享（原行 10 let subtitlesContainer），通过 window 挂载

// ============================================================
// DOMAIN: State / Data (状态 / 数据)
// ============================================================
const BATCH_SIZE = AppConstants.BATCH_SIZE;
const MAX_CARDS = AppConstants.MAX_CARDS;

// ============================================================
// DOMAIN: Display Settings (显示设置)
// ============================================================

// ============================================================
// DOMAIN: Speaker Filter (说话人筛选) — 常量声明部分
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
// DOMAIN: App Init (应用初始化)
// ============================================================
function initApp() {
    window.subtitlesContainer = document.getElementById("subtitles-container");

    if (typeof initExportBindings === 'function') initExportBindings();

    const subtitlesDataElement = document.getElementById("subtitles-data");
    if (subtitlesDataElement) {
        try {
            subtitlesData = JSON.parse(subtitlesDataElement.textContent);
        } catch (e) {
            window.subtitlesContainer.innerHTML = `<div style='color: red; padding: 20px;'>错误: 字幕数据解析失败: ${e.message}</div>`;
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

// === 过渡期 window 挂载（Phase 5 保留，Phase 7 删除 shared/ 后移除）===
// 跨模块共享的 const 变量挂载到 window，供其他子模块通过裸变量（浏览器全局变量）访问
window.BATCH_SIZE = BATCH_SIZE;
window.MAX_CARDS = MAX_CARDS;
window.filterState = filterState;
window.COLOR_PALETTE = COLOR_PALETTE;
window.focusState = focusState;
window.SCROLL_LOCK_TIME = SCROLL_LOCK_TIME;
window.SCROLL_THROTTLE = SCROLL_THROTTLE;
window.TIMING = TIMING;
window.RERENDER_COOLDOWN = RERENDER_COOLDOWN;
window.stageElement = stageElement;
window.resizeHandle = resizeHandle;
window.posColors = posColors;
window.updateResizeHandleVisibility = updateResizeHandleVisibility;
window.initApp = initApp;
window.setLayout = setLayout;