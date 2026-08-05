import { AppState } from '../../shared/state.js';
// ============================================================
// cc-overlay.js — Document PiP / CC 覆盖
// ============================================================
// 源自: src/shared/player-app.js
// DOMAIN: Document PiP(4682-4811) + CC覆盖 IIFE(4842-5602)
// 拆分策略: var + window 挂载过渡（Phase 5 保留，Phase 7 删除 shared/ 后改为 ES module export）
// 依赖: state.js (subtitlesData 裸变量), media-engine.js (window.mediaEngine)
// ============================================================

var isResizingHorizontal = false;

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
        if (typeof window.syncPiPBodyClasses === 'function') window.syncPiPBodyClasses();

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

    // 挂载到 window 供 theme-fullscreen.js 跨模块调用（过渡期，Phase 7 移除）
    window.setCCOverlayPosition = setCCOverlayPosition;
    window.updateCCPositionForControls = updateCCPositionForControls;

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
                window.renderCCOverlay();
                // Initial Content Update
                if (window.mediaEngine) window.updateCCOverlayContent(window.mediaEngine.getCurrentTime());
                typeof window.updateResizeHandleVisibility === 'function' && window.updateResizeHandleVisibility();
            } else {
                const el = document.getElementById('cc-overlay');
                if (el) el.style.display = 'none';
                const stage = document.getElementById('stage');
                if (stage) stage.classList.remove('cc-active');
                typeof window.updateResizeHandleVisibility === 'function' && window.updateResizeHandleVisibility();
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

        if (!AppState.subtitlesData) return;

        // Data is in ms, time is in seconds.
        // But we likely navigate by index or timestamps.
        // subtitlesData usually has line objects. We need to find the active line.
        // Lines often have 'timestamp' (start time in ms) and duration or next line start.
        // Let's assume standard behavior: find the line where current time fits.

        // We need to convert player time (seconds) to ms for comparison with data
        const timeMs = time * 1000;

        const idx = AppState.subtitlesData.findIndex((line, i) => {
            const nextLine = AppState.subtitlesData[i + 1];
            const start = line.timestamp || 0; // ms
            const end = nextLine ? nextLine.timestamp : (start + 5000); // ms, fallback duration
            return timeMs >= start && timeMs < end;
        });

        if (idx === -1) {
            // Optionally clear text if long gap?
            // textArea.innerHTML = '';
            return;
        }

        const line = AppState.subtitlesData[idx];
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
                        window.showTooltip(el);
                        window.highlightSameWords(el, true);
                    });
                    el.addEventListener('mouseleave', () => {
                        window.hideTooltip();
                        window.highlightSameWords(el, false);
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

        if (AppState.horizontalResizeRAF) cancelAnimationFrame(AppState.horizontalResizeRAF);
        AppState.horizontalResizeRAF = requestAnimationFrame(() => {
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

        if (AppState.horizontalResizeRAF) cancelAnimationFrame(AppState.horizontalResizeRAF);
        AppState.horizontalResizeRAF = requestAnimationFrame(() => {
            const touch = e.touches[0];
            const containerWidth = document.body.clientWidth;
            let newWidthPercentage = (touch.clientX / containerWidth) * 100;

            newWidthPercentage = Math.max(20, Math.min(80, newWidthPercentage));
            window.stageElement.style.setProperty('--stage-width', `${newWidthPercentage}%`);
        });
    }, { passive: false });

    document.addEventListener('touchend', () => {
        if (isResizingHorizontal) {
            isResizingHorizontal = false;
            horizontalHandle.classList.remove('active');
        }
    });
}

// === 过渡期 window 挂载（Phase 5 保留，Phase 7 删除 shared/ 后移除）===
// window.pipWindowLocal / window.toggleDocumentPiP / window.renderCCOverlay / window.bindGlobalCCSettings / window.updateCCOverlayContent 已在上方声明处挂载
