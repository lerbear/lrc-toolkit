// ============================================================
// subtitle-render.js — 字幕渲染 / 编辑模式
// ============================================================
// 源自: src/shared/player-app.js
// DOMAIN: Subtitle Rendering(1353-1721) + Edit Mode(1722-2073)
// 拆分策略: var + window 挂载过渡（Phase 5 保留，Phase 7 删除 shared/ 后改为 ES module export）
// 依赖: state.js (AppState/AppConstants 裸变量), media-engine.js (window.mediaEngine)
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

// === 过渡期 window 挂载（Phase 5 保留，Phase 7 删除 shared/ 后移除）===
// window._renderSubtitleCards / window._initAfterDataLoaded / window._setSubtitlesData / window.loadSubtitlesFromAPI 已在上方声明处挂载
window.toggleEditMode = toggleEditMode;
window.moreBtn = moreBtn;
window.drawerPanel = drawerPanel;
window.drawerOverlay = drawerOverlay;
window.mediaFileInput = mediaFileInput;
window.importFileBtn = importFileBtn;
window.mediaUrlInput = mediaUrlInput;
window.resetMediaBtn = resetMediaBtn;
window.saveDefaultMediaBtn = saveDefaultMediaBtn;
window.repeatBtn = repeatBtn;
window.escapeRegExp = escapeRegExp;
