// ============================================================
// selection-toolbar.js - 字幕选词弹窗（Shadow DOM 隔离）
// ============================================================
// 仅在 .subtitle-card 内 mouseup 触发
// 主按钮组：[翻译] [朗读] [复制] [查字典]
// 查字典展开面板含释义 + 加入单词本按钮 + AI 兜底解释
// ============================================================

import { DictManager } from './dict-manager.js';
import { subtitleSegmenter } from './subtitle-segmenter.js';

const MARGIN = 8;
const CURSOR_CLEARANCE = 20;

const SelectionDirection = {
    TOP_LEFT: 'TOP_LEFT',
    TOP_RIGHT: 'TOP_RIGHT',
    BOTTOM_LEFT: 'BOTTOM_LEFT',
    BOTTOM_RIGHT: 'BOTTOM_RIGHT',
};

let dictManager = null;
let toolbarState = {
    visible: false,
    selectedText: '',
    selectedLang: 'ja',
    prototype: null,
    sourceCard: null,
    lookupResult: null,
};
let audioElement = null;
let currentObjectUrl = null;
let speakButtonState = 'idle'; // idle / fetching / playing / error

// ---- Shadow DOM 样式 ----
const TOOLBAR_STYLES = `
:host {
    position: absolute;
    z-index: 2147483647;
    pointer-events: none;
    top: 0;
    left: 0;
}
.lrc-toolbar {
    position: absolute;
    pointer-events: auto;
    opacity: 0;
    transition: opacity 0.12s ease-out;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif;
    font-size: 12px;
    color: #1f2937;
    background: #ffffff;
    border: 1px solid rgba(0, 0, 0, 0.08);
    border-radius: 6px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1), 0 1px 2px rgba(0, 0, 0, 0.04);
    max-width: 280px;
}
.lrc-toolbar.visible {
    opacity: 1;
}
.lrc-toolbar-main {
    display: flex;
    align-items: center;
    padding: 2px;
    gap: 0;
}
.lrc-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 28px;
    height: 28px;
    padding: 0 6px;
    border: none;
    background: transparent;
    color: #4b5563;
    cursor: pointer;
    border-radius: 4px;
    font-size: 12px;
    font-family: inherit;
    transition: background 0.1s;
}
.lrc-btn:hover {
    background: #f3f4f6;
}
.lrc-btn:active {
    background: #e5e7eb;
}
.lrc-btn-icon {
    width: 16px;
    height: 16px;
    stroke: currentColor;
    stroke-width: 2;
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
}
.lrc-btn-spinner {
    width: 14px;
    height: 14px;
    border: 2px solid #d1d5db;
    border-top-color: #3b82f6;
    border-radius: 50%;
    animation: lrc-spin 0.8s linear infinite;
}
@keyframes lrc-spin { to { transform: rotate(360deg); } }
.lrc-divider {
    width: 1px;
    height: 20px;
    background: #e5e7eb;
    margin: 0 4px;
}
.lrc-dict-panel {
    border-top: 1px solid #e5e7eb;
    padding: 8px 10px;
    max-height: 0;
    overflow: hidden;
    transition: max-height 0.2s ease-out;
}
.lrc-dict-panel.open {
    max-height: 360px;
    overflow-y: auto;
}
.lrc-dict-row {
    display: flex;
    margin-bottom: 4px;
    font-size: 12px;
    line-height: 1.5;
}
.lrc-dict-label {
    color: #6b7280;
    min-width: 48px;
    margin-right: 8px;
}
.lrc-dict-value {
    color: #1f2937;
    flex: 1;
    word-break: break-word;
}
.lrc-dict-value.reading {
    color: #6366f1;
    font-style: italic;
}
.lrc-dict-value.level {
    display: inline-block;
    padding: 1px 6px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 500;
    color: white;
}
.lrc-dict-value.meaning {
    color: #1f2937;
    margin-top: 4px;
    white-space: pre-wrap;
}
.lrc-dict-actions {
    display: flex;
    gap: 8px;
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px dashed #e5e7eb;
}
.lrc-btn-primary {
    background: #3b82f6;
    color: white;
    padding: 4px 12px;
    border-radius: 4px;
    font-size: 12px;
}
.lrc-btn-primary:hover {
    background: #2563eb;
}
.lrc-btn-secondary {
    background: #f3f4f6;
    color: #374151;
    padding: 4px 12px;
    border-radius: 4px;
    font-size: 12px;
}
.lrc-btn-secondary:hover {
    background: #e5e7eb;
}
.lrc-translate-result {
    margin-top: 4px;
    padding: 6px 8px;
    background: #f9fafb;
    border-radius: 4px;
    font-size: 12px;
    color: #1f2937;
    line-height: 1.5;
    max-height: 120px;
    overflow-y: auto;
    white-space: pre-wrap;
    word-break: break-word;
}
.lrc-toast {
    position: absolute;
    top: -28px;
    left: 50%;
    transform: translateX(-50%);
    background: #1f2937;
    color: white;
    padding: 4px 10px;
    border-radius: 4px;
    font-size: 11px;
    white-space: nowrap;
    opacity: 0;
    transition: opacity 0.2s;
    pointer-events: none;
}
.lrc-toast.visible {
    opacity: 1;
}
`;

// ---- HTML 模板 ----
const TOOLBAR_HTML = `
<div class="lrc-toolbar" id="lrc-toolbar">
    <div class="lrc-toast" id="lrc-toast"></div>
    <div class="lrc-toolbar-main">
        <button class="lrc-btn" data-action="translate" title="翻译">
            <svg class="lrc-btn-icon" viewBox="0 0 24 24"><path d="M4 5h7M9 3v2c0 4.418-2.239 8-5 8M5 9c0 2.144 2.094 3.97 5 4.5M12 20l4-9 4 9M13.5 17h5"/></svg>
        </button>
        <button class="lrc-btn" data-action="speak" title="朗读">
            <svg class="lrc-btn-icon" viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
        </button>
        <button class="lrc-btn" data-action="copy" title="复制">
            <svg class="lrc-btn-icon" viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
        </button>
        <button class="lrc-btn" data-action="dict" title="查字典">
            <svg class="lrc-btn-icon" viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
        </button>
    </div>
    <div class="lrc-dict-panel" id="lrc-dict-panel"></div>
    <div class="lrc-translate-result" id="lrc-translate-result" style="display:none;"></div>
</div>
`;

// ============================================================
// 工具函数
// ============================================================

function normalizeSelectedText(text) {
    if (!text) return '';
    return text.replace(/[\u200B]/g, '').replace(/[\r\n\s]+/g, ' ').trim();
}

function getSelectionDirection(startX, startY, endX, endY) {
    const isRightward = startX <= endX;
    const isDownward = startY - 8 <= endY;
    if (isRightward && isDownward) return SelectionDirection.BOTTOM_RIGHT;
    if (isRightward && !isDownward) return SelectionDirection.TOP_RIGHT;
    if (!isRightward && isDownward) return SelectionDirection.BOTTOM_LEFT;
    return SelectionDirection.TOP_LEFT;
}

function applyDirectionOffset(direction, baseX, baseY, width, height) {
    switch (direction) {
        case SelectionDirection.BOTTOM_RIGHT:
            return { x: baseX, y: baseY + CURSOR_CLEARANCE };
        case SelectionDirection.BOTTOM_LEFT:
            return { x: baseX - width, y: baseY + CURSOR_CLEARANCE };
        case SelectionDirection.TOP_RIGHT:
            return { x: baseX, y: baseY - height - CURSOR_CLEARANCE };
        case SelectionDirection.TOP_LEFT:
            return { x: baseX - width, y: baseY - height - CURSOR_CLEARANCE };
        default:
            return { x: baseX, y: baseY + CURSOR_CLEARANCE };
    }
}

function showToast(shadowRoot, message, duration = 1500) {
    const toast = shadowRoot.getElementById('lrc-toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('visible');
    setTimeout(() => toast.classList.remove('visible'), duration);
}

function sendMessage(message) {
    return new Promise((resolve) => {
        chrome.runtime.sendMessage(message, (response) => {
            if (chrome.runtime.lastError) {
                resolve({ error: chrome.runtime.lastError.message });
            } else {
                resolve(response);
            }
        });
    });
}

async function getTranslateProvider() {
    const result = await chrome.storage.local.get('lrc_translation_settings');
    return result?.lrc_translation_settings?.translateProvider || 'google';
}

// ============================================================
// 弹窗核心
// ============================================================

export function initSelectionToolbar() {
    if (!dictManager) dictManager = new DictManager();

    // 创建 Shadow DOM host
    const host = document.createElement('div');
    host.id = 'lrc-selection-toolbar-host';
    host.style.cssText = 'position:absolute;top:0;left:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
    document.body.appendChild(host);
    const shadowRoot = host.attachShadow({ mode: 'open' });

    const styleEl = document.createElement('style');
    styleEl.textContent = TOOLBAR_STYLES;
    shadowRoot.appendChild(styleEl);

    const container = document.createElement('div');
    container.innerHTML = TOOLBAR_HTML;
    const toolbar = container.firstElementChild;
    shadowRoot.appendChild(toolbar);

    const dictPanel = shadowRoot.getElementById('lrc-dict-panel');
    const translateResult = shadowRoot.getElementById('lrc-translate-result');

    // 状态
    let selectionStart = null;
    let selectionDirection = SelectionDirection.BOTTOM_RIGHT;
    let isPointerDownInsideOverlay = false;
    let preserveSelectionState = false;
    let animationFrameId = null;

    function updatePosition() {
        if (!toolbarState.visible) return;
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;

        const range = sel.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;

        const scrollY = window.scrollY;
        const scrollX = window.scrollX;
        const tooltipWidth = toolbar.offsetWidth;
        const tooltipHeight = toolbar.offsetHeight;

        let baseX, baseY;
        if (selectionStart) {
            const endX = rect.right + scrollX;
            const endY = rect.bottom + scrollY;
            selectionDirection = getSelectionDirection(selectionStart.x, selectionStart.y, endX, endY);
            baseX = selectionDirection.endsWith('RIGHT') ? endX : rect.left + scrollX;
            baseY = selectionDirection.startsWith('BOTTOM') ? endY : rect.top + scrollY;
        } else {
            baseX = rect.left + scrollX;
            baseY = rect.bottom + scrollY;
            selectionDirection = SelectionDirection.BOTTOM_RIGHT;
        }

        const offset = applyDirectionOffset(selectionDirection, baseX, baseY, tooltipWidth, tooltipHeight);
        const topBoundary = scrollY + MARGIN;
        const bottomBoundary = scrollY + window.innerHeight - tooltipHeight - MARGIN;
        const leftBoundary = MARGIN;
        const rightBoundary = document.documentElement.clientWidth - tooltipWidth - MARGIN;

        const clampedX = Math.max(leftBoundary, Math.min(rightBoundary, offset.x));
        const clampedY = Math.max(topBoundary, Math.min(bottomBoundary, offset.y));

        toolbar.style.top = `${clampedY}px`;
        toolbar.style.left = `${clampedX}px`;
    }

    function show() {
        toolbarState.visible = true;
        toolbar.classList.add('visible');
        requestAnimationFrame(updatePosition);
    }

    function hide() {
        toolbarState.visible = false;
        toolbar.classList.remove('visible');
        dictPanel.classList.remove('open');
        dictPanel.innerHTML = '';
        translateResult.style.display = 'none';
        translateResult.textContent = '';
        stopSpeak();
    }

    function isInsideHost(node) {
        if (!node) return false;
        return host.contains(node) || (node.getRootNode() === shadowRoot);
    }

    function isEventInsideHost(event) {
        const path = event.composedPath ? event.composedPath() : [];
        for (const node of path) {
            if (node === host || (node.nodeType === Node.ELEMENT_NODE && node.getRootNode && node.getRootNode() === shadowRoot)) {
                return true;
            }
        }
        return event.target instanceof Node && isInsideHost(event.target);
    }

    // ---- 事件监听 ----
    document.addEventListener('mousedown', (e) => {
        if (e.button === 2) return;
        isPointerDownInsideOverlay = isEventInsideHost(e);
        if (isPointerDownInsideOverlay) {
            preserveSelectionState = true;
            return;
        }
        preserveSelectionState = false;
        selectionStart = { x: e.clientX + window.scrollX, y: e.clientY + window.scrollY };
        if (toolbarState.visible) hide();
    });

    document.addEventListener('mouseup', (e) => {
        if (isPointerDownInsideOverlay) {
            isPointerDownInsideOverlay = false;
            preserveSelectionState = true;
            return;
        }

        // 触发范围：仅 .subtitle-card 内
        const card = e.target.closest ? e.target.closest('.subtitle-card') : null;
        if (!card) return;

        requestAnimationFrame(() => {
            const selection = window.getSelection();
            if (!selection) return;

            let rawText = selection.toString();
            let text = normalizeSelectedText(rawText);

            // 无拖选时，尝试整词扩展
            if (!text) {
                const wordEl = e.target.closest ? e.target.closest('.word') : null;
                if (wordEl) {
                    text = wordEl.dataset.surface || wordEl.querySelector('.surface')?.textContent || '';
                    toolbarState.prototype = wordEl.dataset.prototype || null;
                } else {
                    // 用 caretRangeFromPoint 找点击位置，调 segmenter 扩展
                    const cardText = card.querySelector('.subtitle-words')?.textContent || '';
                    const lang = window.currentLanguage || 'ja';
                    const range = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
                    if (range && card.contains(range.startContainer)) {
                        // 找到点击在 cardText 中的偏移
                        const walker = document.createTreeWalker(card.querySelector('.subtitle-words'), NodeFilter.SHOW_TEXT);
                        let offset = 0;
                        let node = walker.nextNode();
                        while (node) {
                            if (node === range.startContainer) {
                                offset += range.startOffset;
                                break;
                            }
                            offset += node.textContent.length;
                            node = walker.nextNode();
                        }
                        const wordInfo = subtitleSegmenter.getWordAtPosition(cardText, lang, offset);
                        if (wordInfo && wordInfo.isWordLike) {
                            text = wordInfo.word;
                        }
                    }
                }
            } else {
                // 有拖选，从 .word 元素提取 prototype
                const wordEl = e.target.closest ? e.target.closest('.word') : null;
                if (wordEl && wordEl.dataset.prototype) {
                    toolbarState.prototype = wordEl.dataset.prototype;
                } else {
                    toolbarState.prototype = null;
                }
            }

            if (!text) return;

            toolbarState.selectedText = text;
            toolbarState.selectedLang = window.currentLanguage || 'ja';
            toolbarState.sourceCard = card;
            toolbarState.lookupResult = null;

            // 清空旧面板
            dictPanel.classList.remove('open');
            dictPanel.innerHTML = '';
            translateResult.style.display = 'none';

            show();
        });
    });

    document.addEventListener('selectionchange', () => {
        const selection = window.getSelection();
        if (isInsideHost(selection?.anchorNode) || isInsideHost(selection?.focusNode)) {
            preserveSelectionState = true;
            return;
        }
        if (!selection || selection.toString().trim().length === 0) {
            if (!preserveSelectionState && toolbarState.visible) {
                hide();
            }
        }
    });

    window.addEventListener('scroll', () => {
        if (!toolbarState.visible) return;
        if (animationFrameId) cancelAnimationFrame(animationFrameId);
        animationFrameId = requestAnimationFrame(updatePosition);
    }, { passive: true });

    // ---- 按钮事件 ----
    toolbar.addEventListener('click', async (e) => {
        const btn = e.target.closest('.lrc-btn');
        if (!btn) return;
        const action = btn.dataset.action;
        if (!action) return;

        switch (action) {
            case 'translate': await handleTranslate(); break;
            case 'speak': await handleSpeak(); break;
            case 'copy': await handleCopy(); break;
            case 'dict': await handleDict(); break;
            case 'add-wordbook': await handleAddWordbook(); break;
            case 'ai-explain': await handleAIExplain(); break;
        }
    });

    // ---- 翻译 ----
    async function handleTranslate() {
        const text = toolbarState.selectedText;
        if (!text) return;
        const provider = await getTranslateProvider();
        const lang = toolbarState.selectedLang;

        translateResult.style.display = 'block';
        translateResult.textContent = '翻译中...';

        const targetLang = (lang === 'zh-hans' || lang === 'zh-Hant' || lang === 'yue') ? 'en' : 'zh-CN';
        const response = await sendMessage({
            type: 'TRANSLATE',
            texts: [text],
            sourceLang: 'auto',
            targetLang,
            provider,
        });

        if (response?.error) {
            translateResult.textContent = `翻译失败：${response.error}`;
        } else if (response?.translations?.length > 0) {
            translateResult.textContent = response.translations[0] || '(无译文)';
        } else {
            translateResult.textContent = '(无译文)';
        }
    }

    // ---- 复制 ----
    async function handleCopy() {
        const text = toolbarState.selectedText;
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            showToast(shadowRoot, '已复制');
        } catch (err) {
            showToast(shadowRoot, '复制失败');
        }
    }

    // ---- 朗读 ----
    async function handleSpeak() {
        const speakBtn = toolbar.querySelector('[data-action="speak"]');
        if (!speakBtn) return;

        if (speakButtonState === 'playing' || speakButtonState === 'fetching') {
            stopSpeak();
            return;
        }

        const text = toolbarState.selectedText;
        if (!text) return;

        setSpeakButtonState('fetching', speakBtn);

        const lang = toolbarState.selectedLang;
        console.log('[SelectionToolbar] TTS request:', { text: text.slice(0, 50), lang });
        const response = await sendMessage({
            type: 'EDGE_TTS_SYNTHESIZE',
            text,
            lang,
        });
        console.log('[SelectionToolbar] TTS response:', response);

        if (response?.error) {
            setSpeakButtonState('error', speakBtn, response.error);
            setTimeout(() => setSpeakButtonState('idle', speakBtn), 2000);
            return;
        }

        if (!response?.audioBase64) {
            setSpeakButtonState('error', speakBtn, response?.error || '无音频返回');
            setTimeout(() => setSpeakButtonState('idle', speakBtn), 2000);
            return;
        }

        try {
            const binaryStr = atob(response.audioBase64);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) {
                bytes[i] = binaryStr.charCodeAt(i);
            }
            const blob = new Blob([bytes], { type: response.contentType || 'audio/mpeg' });
            if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
            currentObjectUrl = URL.createObjectURL(blob);

            if (!audioElement) {
                audioElement = new Audio();
                audioElement.addEventListener('ended', () => {
                    setSpeakButtonState('idle', speakBtn);
                    if (currentObjectUrl) {
                        URL.revokeObjectURL(currentObjectUrl);
                        currentObjectUrl = null;
                    }
                });
                audioElement.addEventListener('error', () => {
                    setSpeakButtonState('error', speakBtn, '播放失败');
                    setTimeout(() => setSpeakButtonState('idle', speakBtn), 2000);
                });
            }
            audioElement.src = currentObjectUrl;
            await audioElement.play();
            setSpeakButtonState('playing', speakBtn);
        } catch (err) {
            setSpeakButtonState('error', speakBtn, err.message);
            setTimeout(() => setSpeakButtonState('idle', speakBtn), 2000);
        }
    }

    function stopSpeak() {
        if (audioElement) {
            audioElement.pause();
            audioElement.currentTime = 0;
        }
        const speakBtn = toolbar.querySelector('[data-action="speak"]');
        if (speakBtn) setSpeakButtonState('idle', speakBtn);
    }

    function setSpeakButtonState(state, btn, errorMsg) {
        speakButtonState = state;
        if (!btn) return;
        // 清空内容
        btn.innerHTML = '';
        const iconWrap = document.createElement('span');
        iconWrap.style.display = 'inline-flex';
        iconWrap.style.alignItems = 'center';
        iconWrap.style.justifyContent = 'center';
        iconWrap.style.width = '16px';
        iconWrap.style.height = '16px';

        switch (state) {
            case 'fetching':
                const spinner = document.createElement('div');
                spinner.className = 'lrc-btn-spinner';
                iconWrap.appendChild(spinner);
                break;
            case 'playing':
                iconWrap.innerHTML = '<svg class="lrc-btn-icon" viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14"/><rect x="14" y="5" width="4" height="14"/></svg>';
                btn.title = '停止';
                break;
            case 'error':
                iconWrap.innerHTML = '<svg class="lrc-btn-icon" viewBox="0 0 24 24" style="stroke:#ef4444;"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
                btn.title = errorMsg || '错误';
                break;
            default:
                iconWrap.innerHTML = '<svg class="lrc-btn-icon" viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';
                btn.title = '朗读';
        }
        btn.appendChild(iconWrap);
    }

    // ---- 查字典 ----
    async function handleDict() {
        if (dictPanel.classList.contains('open')) {
            dictPanel.classList.remove('open');
            dictPanel.innerHTML = '';
            return;
        }

        const text = toolbarState.selectedText;
        if (!text) return;

        const lang = toolbarState.selectedLang;
        const prototype = toolbarState.prototype;

        // 短语取首词（英语等空格分隔语言）
        let lookupWord = text;
        if (text.includes(' ') && lang !== 'ja' && lang !== 'zh-hans' && lang !== 'yue') {
            lookupWord = text.split(/\s+/)[0];
        }

        dictPanel.innerHTML = '<div style="padding:8px;color:#6b7280;font-size:12px;">查询中...</div>';
        dictPanel.classList.add('open');

        try {
            const result = await dictManager.lookup(lookupWord, lang, prototype);
            toolbarState.lookupResult = result;

            if (result) {
                renderDictPanel(result, lookupWord);
            } else {
                renderDictPanelNotFound(lookupWord, lang);
            }
        } catch (err) {
            dictPanel.innerHTML = `<div style="padding:8px;color:#ef4444;font-size:12px;">查询失败：${err.message}</div>`;
        }
    }

    function renderDictPanel(result, lookupWord) {
        const levelColors = {
            N1: '#FF1744', N2: '#FF9100', N3: '#FFD600',
            N4: '#00C853', N5: '#00B0FF',
        };
        const levelColor = levelColors[result.level] || '#6b7280';

        let html = '';
        html += `<div class="lrc-dict-row"><div class="lrc-dict-label">词形</div><div class="lrc-dict-value">${escapeHtml(lookupWord)}</div></div>`;
        if (result.reading) {
            html += `<div class="lrc-dict-row"><div class="lrc-dict-label">读音</div><div class="lrc-dict-value reading">${escapeHtml(result.reading)}</div></div>`;
        }
        if (result.pos) {
            html += `<div class="lrc-dict-row"><div class="lrc-dict-label">词性</div><div class="lrc-dict-value">${escapeHtml(result.pos)}</div></div>`;
        }
        if (result.level) {
            html += `<div class="lrc-dict-row"><div class="lrc-dict-label">等级</div><div class="lrc-dict-value"><span class="level" style="background:${levelColor};">${escapeHtml(result.level)}</span></div></div>`;
        }
        if (result.meaning) {
            html += `<div class="lrc-dict-row"><div class="lrc-dict-label">释义</div><div class="lrc-dict-value meaning">${escapeHtml(result.meaning)}</div></div>`;
        }
        if (result.source) {
            html += `<div class="lrc-dict-row"><div class="lrc-dict-label">来源</div><div class="lrc-dict-value" style="color:#9ca3af;font-size:11px;">${escapeHtml(result.source)}</div></div>`;
        }
        html += `<div class="lrc-dict-actions">
            <button class="lrc-btn lrc-btn-primary" data-action="add-wordbook">加入单词本</button>
        </div>`;

        dictPanel.innerHTML = html;
    }

    function renderDictPanelNotFound(lookupWord, lang) {
        dictPanel.innerHTML = `
            <div style="padding:8px;color:#6b7280;font-size:12px;">
                未在本地字典找到 "<strong>${escapeHtml(lookupWord)}</strong>"
            </div>
            <div class="lrc-dict-actions">
                <button class="lrc-btn lrc-btn-secondary" data-action="ai-explain">用 AI 解释</button>
            </div>
        `;
    }

    function escapeHtml(text) {
        if (!text) return '';
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    // ---- AI 解释 ----
    async function handleAIExplain() {
        const text = toolbarState.selectedText;
        if (!text) return;
        const lang = toolbarState.selectedLang;

        dictPanel.innerHTML = '<div style="padding:8px;color:#6b7280;font-size:12px;">AI 解释中...</div>';

        const response = await sendMessage({
            type: 'GLM_EXPLAIN_WORD',
            word: text,
            lang,
        });

        if (response?.error) {
            dictPanel.innerHTML = `<div style="padding:8px;color:#ef4444;font-size:12px;">AI 解释失败：${escapeHtml(response.error)}</div>
            <div class="lrc-dict-actions"><button class="lrc-btn lrc-btn-secondary" data-action="ai-explain">重试</button></div>`;
            return;
        }

        const result = response?.result;
        if (!result) {
            dictPanel.innerHTML = '<div style="padding:8px;color:#6b7280;font-size:12px;">AI 返回为空</div>';
            return;
        }

        // 用 AI 结果填充面板（结构同字典结果）
        const fakeResult = {
            reading: result.reading || '',
            pos: result.pos || '',
            level: '',
            meaning: result.meaning + (result.example ? `\n\n例：${result.example}` : ''),
            source: 'GLM-4 AI',
        };
        toolbarState.lookupResult = fakeResult;
        renderDictPanel(fakeResult, text);
    }

    // ---- 加入单词本 ----
    async function handleAddWordbook() {
        const text = toolbarState.selectedText;
        if (!text) return;

        const lang = toolbarState.selectedLang;
        const result = toolbarState.lookupResult;
        const card = toolbarState.sourceCard;

        // 构造 wordData
        const wordData = {
            word: toolbarState.prototype || text,
            surface: text,
            reading: result?.reading || '',
            meaning: result?.meaning || '',
            level: result?.level || '',
            type: 'word',
        };

        // 构造 sourceData
        const sourceData = {
            source_id: (typeof window.getCurrentSourceId === 'function') ? window.getCurrentSourceId() : '',
            mediaTitle: document.getElementById('media-title')?.textContent || '',
            mediaType: 'video',
            timestamp: card?.dataset?.timestamp ? parseInt(card.dataset.timestamp) : null,
            contextSentence: card?.querySelector('.subtitle-words')?.textContent.trim() || '',
            subtitleIndex: card?.dataset?.lineIndex ? parseInt(card.dataset.lineIndex) : null,
        };

        try {
            if (typeof window.Wordbook === 'undefined' || !window.Wordbook.addBookmark) {
                showToast(shadowRoot, '单词本未加载');
                return;
            }
            await window.Wordbook._ready;
            await window.Wordbook.addBookmark(wordData, sourceData);
            showToast(shadowRoot, '已加入单词本');
        } catch (err) {
            showToast(shadowRoot, `加入失败：${err.message}`);
        }
    }

    return {
        hide,
        show,
    };
}
