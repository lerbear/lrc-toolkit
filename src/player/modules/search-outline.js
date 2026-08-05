import { AppState, _log } from '../../shared/state.js';
// ============================================================
// search-outline.js — 大纲 / 搜索 / 媒体URL / 章节
// ============================================================
// 源自: src/shared/player-app.js
// DOMAIN: generateOutline(3416-3644) + updateMediaUrlDisplay(3645-3919) + Search Logic(4232-4442) + Chapter(6036-6235)
// 拆分策略: var + window 挂载过渡（Phase 5 保留，Phase 7 删除 shared/ 后改为 ES module export）
// 依赖: shared/state.js (_log), media-engine.js (window.mediaEngine), subtitle-render.js (window._renderSubtitleCards)
// ============================================================



function generateOutline() {
    const container = document.getElementById('outline-container');
    if (!container) return;
    container.innerHTML = '';

    AppState.subtitlesData.forEach((line, index) => {
        const item = document.createElement('div');
        item.className = 'outline-item';
        item.id = `outline-line-${index}`;

        item.onclick = (e) => {
            // Prevent bubbling if needed, though not strictly necessary here
            e.stopPropagation();

            // In filter mode, find the correct index in filtered cards
            let scrollIndex = index;
            if (AppState.filteredChapterIndex >= 0) {
                // Find the card in cachedCards that matches the line's timestamp
                const line = AppState.subtitlesData[index];
                if (line) {
                    for (let i = 0; i < AppState.cachedCards.length; i++) {
                        const cardTime = parseInt(AppState.cachedCards[i].getAttribute('data-timestamp'));
                        if (cardTime === line.timestamp) {
                            scrollIndex = i;
                            break;
                        }
                    }
                }
            }

            // 1. Always scroll to card (Feedback)
            window.scrollToCard(scrollIndex, true);

            // Flash Highlight Effect
            if (AppState.cachedCards[scrollIndex]) {
                const card = AppState.cachedCards[scrollIndex];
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
            if (window.mediaEngine.hasMedia()) {
                const duration = window.mediaEngine.getDuration();
                // Check valid duration
                if (duration > 0) {
                    window.mediaEngine.setCurrentTime(line.timestamp / 1000);
                    window.mediaEngine.play();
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
if (window.importFileBtn) {
    window.importFileBtn.addEventListener("click", function () {
        window.mediaFileInput.click();
    });
}

// 媒体文件选择事件
if (window.mediaFileInput) {
    window.mediaFileInput.addEventListener("change", function (e) {
        const file = e.target.files[0];
        if (file) {
            // 释放旧的 Blob URL（避免内存泄漏）
            if (window.mediaEngine.currentBlobUrl) {
                URL.revokeObjectURL(window.mediaEngine.currentBlobUrl);
                window.mediaEngine.currentBlobUrl = null;
                _log("已释放旧的 Blob URL，内存已回收");
            }
            
            // 使用 Blob URL 替代 Base64（性能更好）
            const blobUrl = URL.createObjectURL(file);
            window.mediaEngine.currentBlobUrl = blobUrl;
            window.mediaEngine.loadMedia(blobUrl, file.name, file);
        }
    });
}

// URL输入框回车键事件
if (window.mediaUrlInput) {
    window.mediaUrlInput.addEventListener("keypress", function (e) {
        if (e.key === "Enter") {
            let url = window.mediaUrlInput.value.trim();
            if (url) {
                // 检测是否是YouTube链接
                const isYouTube = /youtu\.be|youtube\.com/i.test(url);

                if (!isYouTube) {
                    // 如果不是YouTube链接，去掉路径两端的引号
                    url = url.replace(/^["']|["']$/g, '');
                }

                // URL导入时，没有file对象，第三个参数传递null
                window.mediaEngine.loadMedia(url, url, null);
            }
        }
    });
}

// 刷新按钮点击事件 - 重置为默认媒体（不自动播放）
if (window.resetMediaBtn) {
    window.resetMediaBtn.addEventListener("click", function () {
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
                    window.mediaFileInput.click();
                } else {
                    // 默认是原始文件
                    if (mediaInfo && mediaInfo.default_media_src) {
                        // 释放当前的 Blob URL
                        if (window.mediaEngine.currentBlobUrl) {
                            URL.revokeObjectURL(window.mediaEngine.currentBlobUrl);
                            window.mediaEngine.currentBlobUrl = null;
                            _log("刷新时释放 Blob URL");
                        }
                        
                        let titleNoExt = "媒体";
                        if (mediaInfo.subtitle_filename) {
                            titleNoExt = mediaInfo.subtitle_filename.replace(/\.[^/.]+$/, "");
                        }
                        _log('Resetting to default media:', mediaInfo.default_media_src);
                        window.mediaEngine.loadMedia(mediaInfo.default_media_src, titleNoExt, null, false);
                        window.mediaUrlInput.value = "";
                        window.mediaFileInput.value = "";
                    }
                }
            } catch (e) {
                console.error('Error resetting media:', e);
            }
        }
    });
}

// 覆盖按钮点击事件 - 将当前媒体保存为默认媒体
if (window.saveDefaultMediaBtn) {
    window.saveDefaultMediaBtn.addEventListener("click", function () {
        if (!window.mediaEngine.currentUrl) {
            alert("没有加载任何媒体！");
            return;
        }

        // 获取当前媒体文件名
        let filename = "媒体";
        if (window.mediaEngine.currentFile && window.mediaEngine.currentFile.name) {
            filename = window.mediaEngine.currentFile.name;
        } else {
            // 从URL中提取文件名
            const urlParts = window.mediaEngine.currentUrl.split('/');
            const lastPart = urlParts[urlParts.length - 1];
            if (lastPart && lastPart.includes('.')) {
                filename = lastPart;
            } else {
                filename = window.mediaEngine.mediaTitle;
            }
        }

        // 保存文件名到 localStorage（避免 Blob URL 刷新页面失效）
        localStorage.setItem('default_media_type', 'imported');
        localStorage.setItem('default_file_name', filename);
        
        // 释放当前的 Blob URL（避免内存泄漏）
        if (window.mediaEngine.currentBlobUrl) {
            URL.revokeObjectURL(window.mediaEngine.currentBlobUrl);
            window.mediaEngine.currentBlobUrl = null;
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
    if (!window.mediaUrlInput) return; // Guard clause

    if (!window.mediaEngine.currentUrl) {
        window.mediaUrlInput.value = "";
        window.mediaUrlInput.placeholder = "输入媒体URL（按回车导入）";
        return;
    }

    // 检查是否是相对路径（src）
    const mediaInfoElement = document.getElementById("media-info");
    if (mediaInfoElement) {
        try {
            const mediaInfo = JSON.parse(mediaInfoElement.textContent);
            if (mediaInfo.default_media_src && window.mediaEngine.currentUrl === mediaInfo.default_media_src) {
                // 是相对路径，只显示文件名
                window.mediaUrlInput.value = mediaInfo.default_media_src;
                window.mediaUrlInput.placeholder = "当前使用相对路径";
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

    if (window.mediaEngine.currentUrl.startsWith('blob:')) {
        if (window.mediaEngine.currentFile) {
            window.mediaUrlInput.value = ""; // Don't show blob URL
            window.mediaUrlInput.placeholder = "已加载本地文件: " + window.mediaEngine.currentFile.name;
        }
    } else {
        window.mediaUrlInput.value = window.mediaEngine.currentUrl;
    }
}

// --- 导出功能重构版 → 已迁移到 export.js ---

// --- Speed Control Logic ---
const speedSlider = document.getElementById('speed-slider');
const speedVal = document.getElementById('speed-val');

if (speedSlider) {
    speedSlider.addEventListener('input', function () {
        const val = parseFloat(this.value);
        typeof window.setPlaybackRate === 'function' && window.setPlaybackRate(val);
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
            typeof window.setPlaybackRate === 'function' && window.setPlaybackRate(1.0);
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
window.repeatBtn.addEventListener("click", function () {
    window.toggleRepeatMode();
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
        AppState.currentSearchQuery = query;
        const container = document.getElementById('study-list');
        if (!container) return;

        const items = container.querySelectorAll('.outline-item');

        if (!query) {
            // 搜索框为空时，显示所有已渲染的元素，恢复DOM回收
            AppState.isSearching = false;
            items.forEach(item => {
                item.style.display = '';
                item.classList.remove('hidden');
            });
            return;
        }

        // 标记为搜索模式，禁用DOM回收
        AppState.isSearching = true;

        // 在完整数据中查找所有匹配项的位置
        // 分为两组：精确匹配和包含匹配
        const exactMatches = [];
        const partialMatches = [];
        
        for (let i = 0; i < AppState.studylistFilteredItems.length; i++) {
            const item = AppState.studylistFilteredItems[i];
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
            AppState.isSearching = false;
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
            if (AppState.studylistRenderedCount <= lastMatchIndex && AppState.studylistRenderedCount < AppState.studylistFilteredItems.length) {
                window.renderStudyListBatch(container);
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
            const item = AppState.studylistFilteredItems[idx];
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
    AppState.isSearching = false;
}

// Ctrl+F / Cmd+F Interception
document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();

        // 1. Open Drawer if closed
        window.toggleDrawer(true);

        // 2. Check active tab
        const studyTabBtn = document.querySelector('.tab-btn[onclick*="study"]');
        const isStudyActive = studyTabBtn && studyTabBtn.classList.contains('active');

        if (isStudyActive) {
            window.toggleSearchBox('study');
        } else {
            // Switch to Outline Tab if not active (default behavior)
            const outlineTabBtn = document.querySelector('.tab-btn[onclick*="outline"]');
            if (outlineTabBtn && !outlineTabBtn.classList.contains('active')) {
                window.switchTab('outline', outlineTabBtn);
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

// DOMAIN: Chapter (章节)
// ============================================================
window.updateChapterStatus = function (currentTime) {
    if (!AppState.chaptersData || AppState.chaptersData.length === 0) return;

    // Find current chapter
    // We assume chapters are sorted by time.
    // Find the last chapter where chapter.time <= currentTime
    let currentIndex = -1;
    for (let i = 0; i < AppState.chaptersData.length; i++) {
        const time = AppState.chaptersData[i]._parsedTime;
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
    const total = AppState.chaptersData.length;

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
    AppState.isChapterFilterMode = !AppState.isChapterFilterMode;

    const filterModeBtn = document.getElementById('chapter-filter-mode-btn');
    if (filterModeBtn) {
        if (AppState.isChapterFilterMode) {
            filterModeBtn.classList.add('active');
        } else {
            filterModeBtn.classList.remove('active');
        }
    }

    // If canceling filter mode, also cancel current filter
    if (!AppState.isChapterFilterMode && AppState.filteredChapterIndex >= 0) {
        AppState.filteredChapterIndex = -1;
        AppState.chapterStartTime = 0;
        AppState.chapterEndTime = 0;
        
        // Clear all highlights before re-rendering
        window.clearAllHighlights();
        
        if (typeof window.initCards === 'function') window.initCards();
        typeof window.updateUI === 'function' && window.updateUI();
        window.updateMediaInfo();

        // Optionally: Seek back to chapter start or keep current position
        // Keeping current position is usually better for UX
    }
};

// Toggle filter for a specific chapter
window.toggleChapterFilter = function(chapterIndex) {
    // If clicking the already filtered chapter, cancel filter
    if (AppState.filteredChapterIndex === chapterIndex) {
        AppState.filteredChapterIndex = -1;
        AppState.chapterStartTime = 0;
        AppState.chapterEndTime = 0;
        
        // Clear all highlights before re-rendering
        window.clearAllHighlights();
        
        if (typeof window.initCards === 'function') window.initCards();
        typeof window.updateUI === 'function' && window.updateUI();
        window.updateMediaInfo();
        return;
    }

    // Set filter
    AppState.filteredChapterIndex = chapterIndex;
    AppState.chapterStartTime = AppState.chaptersData[chapterIndex]._parsedTime;
    AppState.chapterEndTime = AppState.chaptersData[chapterIndex].endTime;

    // Seek to chapter start when entering filter mode
    if (window.mediaEngine && window.mediaEngine.hasMedia()) {
        window.mediaEngine.seekTo(AppState.chapterStartTime);
    }

    // Clear all highlights before re-rendering
    window.clearAllHighlights();

    // Re-render cards and UI
    if (typeof window.initCards === 'function') window.initCards();
    typeof window.updateUI === 'function' && window.updateUI();
    window.updateMediaInfo();

    // Reset scroll position to top after filtering
    if (window.subtitlesContainer) {
        AppState.ignoreNextScroll = true;
        window.subtitlesContainer.scrollTo({
            top: 0,
            behavior: 'auto'  // Use auto instead of smooth for instant feedback
        });
        setTimeout(() => {
            AppState.ignoreNextScroll = false;
        }, 100);
    }
};

// Map global time to filtered progress percentage
window.mapGlobalToFilteredProgress = function(globalTime) {
    if (AppState.filteredChapterIndex === -1) {
        const duration = window.mediaEngine ? window.mediaEngine.getDuration() : 1;
        return (globalTime / duration) * 100;
    } else {
        // Add safety checks
        if (!AppState.chapterEndTime || AppState.chapterEndTime <= AppState.chapterStartTime) {
            const duration = window.mediaEngine ? window.mediaEngine.getDuration() : 1;
            return (globalTime / duration) * 100;
        }

        const chapterDuration = AppState.chapterEndTime - AppState.chapterStartTime;
        const offsetTime = globalTime - AppState.chapterStartTime;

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

    if (AppState.filteredChapterIndex === -1) {
        const duration = window.mediaEngine ? window.mediaEngine.getDuration() : 0;
        return (percent / 100) * duration;
    } else {
        // Add safety checks
        if (!AppState.chapterEndTime || AppState.chapterEndTime <= AppState.chapterStartTime) {
            const duration = window.mediaEngine ? window.mediaEngine.getDuration() : 0;
            return (percent / 100) * duration;
        }

        const chapterDuration = AppState.chapterEndTime - AppState.chapterStartTime;
        // Clamp percent to 0-100
        percent = Math.max(0, Math.min(100, percent));
        return AppState.chapterStartTime + (percent / 100) * chapterDuration;
    }
};

// Check if a card is in the filtered chapter
window.isInFilteredChapter = function(cardStartTime, cardEndTime) {
    if (AppState.filteredChapterIndex === -1) return true;
    // Check if card time segment overlaps with chapter time segment
    return cardStartTime < AppState.chapterEndTime && cardEndTime > AppState.chapterStartTime;
};

if (typeof window.initApp === 'function') window.initApp();

// 页面关闭时清理 Blob URL（避免内存泄漏）
window.addEventListener('beforeunload', function() {
    if (window.mediaEngine && window.mediaEngine.currentBlobUrl) {
        URL.revokeObjectURL(window.mediaEngine.currentBlobUrl);
        window.mediaEngine.currentBlobUrl = null;
        _log('页面关闭时释放 Blob URL');
    }
});


window.applySearchFilter = applySearchFilter;

// === 过渡期 window 挂载（Phase 5 保留，Phase 7 删除 shared/ 后移除）===
// window.applySearchFilter / window.escapeRegExp / window.updateChapterStatus / window.toggleChapterFilterMode / window.toggleChapterFilter / window.mapGlobalToFilteredProgress / window.mapFilteredToGlobalTime / window.isInFilteredChapter 已在上方声明处2
window.generateOutline = generateOutline;
window.updateMediaUrlDisplay = updateMediaUrlDisplay;
window.syncPiPBodyClasses = syncPiPBodyClasses;
window.tooltip = tooltip;
Object.defineProperty(window, '_tooltipVocabData', { get: () => _tooltipVocabData, set: v => { _tooltipVocabData = v; }, configurable: true });
Object.defineProperty(window, '_tooltipHideTimer', { get: () => _tooltipHideTimer, set: v => { _tooltipHideTimer = v; }, configurable: true });
