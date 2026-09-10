// ============================================================
// selection-toolbar.js - 字幕选词弹窗（Shadow DOM 隔离）
// ============================================================
// 仅在 .subtitle-card 内 mouseup 触发
// 主按钮组：[翻译] [朗读] [复制] [查字典]
// 查字典展开面板含释义 + 加入单词本按钮 + AI 兜底解释
// ============================================================

import { DictManager } from './dict-manager.js';
import { subtitleSegmenter } from './subtitle-segmenter.js';
import { unifyAIResult, unifyGLMResult, buildWordDataFromUnified } from './lookup-unifier.js';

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
    currentPlayingSource: null,
    selectionType: 'click_expand',
};
let audioElement = null;
let currentObjectUrl = null;
let speakButtonState = 'idle'; // idle / fetching / playing / error
let playbackChannel = null; // 'offscreen' | 'content_script' | null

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
    max-width: 360px;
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
    max-height: 400px;
    overflow-y: auto;
}
.lrc-dict-source {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 0;
}
.lrc-dict-source-text {
    font-size: 14px;
    font-weight: 600;
    color: #111827;
    overflow-wrap: anywhere;
    word-break: break-words;
    white-space: pre-wrap;
}
.lrc-dict-source-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
}
.lrc-dict-separator {
    height: 1px;
    background: #e5e7eb;
    opacity: 0.6;
    margin: 6px 0 10px;
}
.lrc-dict-fields {
    display: flex;
    flex-direction: column;
    gap: 10px;
}
.lrc-dict-field {
}
.lrc-dict-field-header {
    display: flex;
    align-items: center;
    height: 22px;
    gap: 4px;
}
.lrc-dict-field-label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    font-weight: 500;
    color: #6b7280;
    min-width: 0;
}
.lrc-dict-field-label svg {
    flex-shrink: 0;
    opacity: 0.7;
}
.lrc-dict-field-label span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.lrc-field-speak-btn {
    display: inline-flex;
    width: 22px;
    height: 22px;
    align-items: center;
    justify-content: center;
    border-radius: 4px;
    border: none;
    background: transparent;
    color: #6b7280;
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.15s;
    padding: 0;
}
.lrc-field-speak-btn:hover {
    background: #f3f4f6;
}
.lrc-dict-field-value {
    font-size: 13px;
    color: #1f2937;
    overflow-wrap: anywhere;
    word-break: break-words;
    white-space: pre-wrap;
    line-height: 1.5;
}
.lrc-dict-phonetic {
    font-style: italic;
    color: #6b7280;
}
.lrc-dict-difficulty {
}
.lrc-dict-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 18px;
    padding: 0 8px;
    border-radius: 9999px;
    font-size: 11px;
    font-weight: 600;
    color: #fff;
}
.lrc-dict-field-source {
    font-size: 11px;
    color: #9ca3af;
    margin-top: 8px;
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
            <svg class="lrc-btn-icon" viewBox="0 0 24 24"><path d="M4 5h7M9 3v2c0 4.418-2.239 8-5 8"/><path d="M5 9c.003 2.144 2.094 3.97 5 4.5"/><path d="M12 20l4-9 4 9"/><path d="M13.5 17h5"/></svg>
        </button>
        <button class="lrc-btn" data-action="speak" title="朗读">
            <svg class="lrc-btn-icon" viewBox="0 0 24 24"><path d="M15 8a5 5 0 0 1 0 8"/><path d="M17.7 5a9 9 0 0 1 0 14"/><path d="M6 15h-2a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h2l5-5v16z"/></svg>
        </button>
        <button class="lrc-btn" data-action="copy" title="复制">
            <svg class="lrc-btn-icon" viewBox="0 0 24 24"><path d="M7 9.667a2.667 2.667 0 0 1 2.667-2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1-2.667 2.667h-8.666a2.667 2.667 0 0 1-2.667-2.667z"/><path d="M5.333 14.667a2.667 2.667 0 0 1-2.667-2.667v-8.667a2.667 2.667 0 0 1 2.667-2.667h8.667a2.667 2.667 0 0 1 2.667 2.667"/></svg>
        </button>
        <button class="lrc-btn" data-action="dict" title="查字典">
            <svg class="lrc-btn-icon" viewBox="0 0 24 24"><path d="M19 4v16h-12a2 2 0 0 1-2-2v-12a2 2 0 0 1 2-2h12z"/><path d="M19 16h-12a2 2 0 0 0-2 2"/><path d="M9 8h6"/></svg>
        </button>
        <button class="lrc-btn" data-action="repeat" title="复读此段">
            <svg class="lrc-btn-icon" viewBox="0 0 24 24"><path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>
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
    return text.replace(/[\u200B]/g, '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ')
        .replace(/([\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF])\s+([\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF])/g, '$1$2')
        .trim();
}

function isPunctuationOnly(text) {
    if (!text) return true;
    return /^[\p{P}\s]+$/u.test(text);
}

function analyzeSelectionRange(selection, card) {
    if (!selection || selection.rangeCount === 0) {
        return { selectionType: 'whole_token', selectedText: '', primaryWord: null, involvedWords: [] };
    }

    const wordsContainer = card.querySelector('.subtitle-words');
    if (!wordsContainer) {
        return { selectionType: 'whole_token', selectedText: '', primaryWord: null, involvedWords: [] };
    }

    const allWords = Array.from(wordsContainer.querySelectorAll('.word'));
    const involvedWords = [];
    let primaryWord = null;

    for (let i = 0; i < selection.rangeCount; i++) {
        const range = selection.getRangeAt(i);
        for (const wordEl of allWords) {
            if (involvedWords.includes(wordEl)) continue;
            try {
                if (range.intersectsNode(wordEl)) {
                    involvedWords.push(wordEl);
                }
            } catch (_) {}
        }
    }

    if (involvedWords.length === 0) {
        const text = normalizeSelectedText(selection.toString());
        return { selectionType: 'whole_token', selectedText: text, primaryWord: null, involvedWords: [] };
    }

    const text = normalizeSelectedText(selection.toString());

    if (involvedWords.length >= 2) {
        return { selectionType: 'cross_token', selectedText: text, primaryWord: null, involvedWords };
    }

    const wordEl = involvedWords[0];
    primaryWord = wordEl;

    const surface = wordEl.dataset.surface || wordEl.querySelector('.surface')?.textContent || '';

    if (text === surface || text.length === surface.length) {
        return { selectionType: 'whole_token', selectedText: text, primaryWord: wordEl, involvedWords };
    }

    return { selectionType: 'sub_token', selectedText: text, primaryWord: wordEl, involvedWords };
}

async function derivePrototype(selectedText, wordEl, dictMgr, lang) {
    const surface = wordEl.dataset.surface || wordEl.querySelector('.surface')?.textContent || '';
    const dataPrototype = wordEl.dataset.prototype || surface || selectedText;

    if (selectedText === surface) {
        return dataPrototype;
    }

    if (dictMgr) {
        try {
            const dictResult = await dictMgr.lookup(selectedText, lang);
            if (dictResult && dictResult.meaning) {
                return selectedText;
            }
        } catch (_) {}
    }

    if (surface.length > 0 && selectedText.length < surface.length) {
        if (surface.startsWith(selectedText)) {
            const ratio = selectedText.length / surface.length;
            const prototypeLen = Math.max(1, Math.round(dataPrototype.length * ratio));
            const candidate = dataPrototype.substring(0, prototypeLen);
            if (candidate.length > 0) return candidate;
        }
        if (surface.endsWith(selectedText)) {
            const ratio = selectedText.length / surface.length;
            const prototypeLen = Math.max(1, Math.round(dataPrototype.length * ratio));
            const candidate = dataPrototype.substring(dataPrototype.length - prototypeLen);
            if (candidate.length > 0) return candidate;
        }
    }

    return dataPrototype || selectedText;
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

let _toolbarEnabled = true;
let _toolbarInstance = null;

export function initSelectionToolbar() {
    if (!dictManager) dictManager = new DictManager();

    chrome.storage.local.get('lrc_toolkit_settings').then(result => {
        const settings = result?.lrc_toolkit_settings;
        _toolbarEnabled = settings?.selectionToolbarEnabled !== false;
    }).catch(() => {});

    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.lrc_toolkit_settings) {
            const newSettings = changes.lrc_toolkit_settings.newValue;
            const wasEnabled = _toolbarEnabled;
            _toolbarEnabled = newSettings?.selectionToolbarEnabled !== false;
            if (wasEnabled && !_toolbarEnabled && _toolbarInstance) {
                _toolbarInstance.hide();
                _toolbarInstance.stopSpeak();
                _toolbarInstance.disable();
            } else if (!wasEnabled && _toolbarEnabled && _toolbarInstance) {
                _toolbarInstance.enable();
            }
        }
    });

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

    // ---- 悬停朗读 ----
    const hoverReadController = {
        _enabled: true,
        _delay: 800,

        init() {
        },

        cancelPending() {
        },

        setEnabled(enabled) {
            this._enabled = !!enabled;
        },

        setDelay(delayMs) {
            this._delay = Math.max(300, Math.min(2000, delayMs || 800));
        }
    };


    hoverReadController.init();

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
    document.addEventListener('copy', (e) => {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        const anchor = sel.anchorNode;
        if (!anchor) return;
        const card = anchor.nodeType === Node.ELEMENT_NODE
            ? anchor.closest('.subtitle-card')
            : anchor.parentElement?.closest('.subtitle-card');
        if (!card) return;
        const text = normalizeSelectedText(sel.toString());
        if (text) {
            e.preventDefault();
            e.clipboardData.setData('text/plain', text);
        }
    });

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
        if (!_toolbarEnabled) return;
        if (isPointerDownInsideOverlay) {
            isPointerDownInsideOverlay = false;
            preserveSelectionState = true;
            return;
        }

        const card = e.target.closest ? e.target.closest('.subtitle-card') : null;
        if (!card) return;

        requestAnimationFrame(async () => {
            const selection = window.getSelection();
            if (!selection) return;

            let rawText = selection.toString();
            let text = normalizeSelectedText(rawText);

            if (isPunctuationOnly(text)) return;

            if (!text) {
                return;
            }

            const analysis = analyzeSelectionRange(selection, card);
            toolbarState.selectionType = analysis.selectionType;

            if (analysis.selectionType === 'cross_token') {
                toolbarState.prototype = null;
            } else if (analysis.selectionType === 'sub_token' && analysis.primaryWord) {
                const lang = window.currentLanguage || 'ja';
                toolbarState.prototype = await derivePrototype(text, analysis.primaryWord, dictManager, lang);
            } else if (analysis.selectionType === 'whole_token' && analysis.primaryWord) {
                toolbarState.prototype = analysis.primaryWord.dataset.prototype || text;
            } else {
                const wordEl = e.target.closest ? e.target.closest('.word') : null;
                toolbarState.prototype = (wordEl && wordEl.dataset.prototype) ? wordEl.dataset.prototype : null;
            }

            toolbarState.selectedText = text;
            toolbarState.selectedLang = window.currentLanguage || 'ja';
            toolbarState.sourceCard = card;
            toolbarState.lookupResult = null;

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
        if (btn) {
            const action = btn.dataset.action;
            if (action) {
                switch (action) {
                    case 'translate': await handleTranslate(); break;
                    case 'speak': await handleSpeak(); break;
                    case 'copy': await handleCopy(); break;
                    case 'dict': await handleDict(); break;
                    case 'repeat': await handleRepeat(); break;
                    case 'add-wordbook': await handleAddWordbook(); break;
                }
                return;
            }
        }

        const speakBtn = e.target.closest('.lrc-field-speak-btn');
        if (speakBtn) {
            const text = speakBtn.dataset.text;
            const field = speakBtn.dataset.field;
            if (!text) return;
            await ttsPlaybackManager.speak(text, toolbarState.selectedLang, 'field');
        }
    });

    // ---- 翻译 ----
    const ERROR_TIP_MAP = {
        rate_limit: '翻译服务限流，请稍后重试',
        endpoint_auth: '翻译端点不可达，请检查网络或切换翻译源',
        no_api_key: '未配置 API Key，请在选项页设置',
        network: '网络错误，请检查网络连接',
        empty: '(无译文)',
        aborted: '翻译已取消',
        unknown: '翻译失败，请重试',
    };

    function classifyLegacyErrorString(msg) {
        if (/429|503|限流|rate.?limit/i.test(msg)) return 'rate_limit';
        if (/401|403|404|endpoint.?auth|不可达|unreachable/i.test(msg)) return 'endpoint_auth';
        if (/API Key|未配置|no.?api.?key/i.test(msg)) return 'no_api_key';
        if (/网络|network|fetch|abort/i.test(msg)) return 'network';
        return 'unknown';
    }

    function mapTranslateErrorToUserTip(error) {
        let type;
        if (typeof error === 'string') {
            type = classifyLegacyErrorString(error);
        } else if (error && typeof error === 'object') {
            type = error.type || classifyLegacyErrorString(error.message || '');
        } else {
            type = 'unknown';
        }
        return { tip: ERROR_TIP_MAP[type] || ERROR_TIP_MAP.unknown, type };
    }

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
            const { tip, type } = mapTranslateErrorToUserTip(response.error);
            translateResult.textContent = tip;
            console.warn('[LRC Toolkit] Toolbar translate failed', { type, provider, error: response.error });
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

        await ttsPlaybackManager.speak(text, toolbarState.selectedLang, 'click');
    }

    function stopSpeak() {
        ttsPlaybackManager.stop();
    }

    const ttsPlaybackManager = {
        async speak(text, lang, source) {
            const speakBtn = toolbar.querySelector('[data-action="speak"]');
            if (!speakBtn) return;

            if (speakButtonState === 'playing' || speakButtonState === 'fetching') {
                this.stop();
            }

            toolbarState.currentPlayingSource = source;
            setSpeakButtonState('fetching', speakBtn);

            console.log('[TTSPlaybackManager] speak request:', { text: text.slice(0, 50), lang, source });
            const response = await sendMessage({
                type: 'EDGE_TTS_SYNTHESIZE',
                text,
                lang,
            });

            if (response?.error) {
                if (source === 'click') {
                    setSpeakButtonState('error', speakBtn, response.error);
                    setTimeout(() => setSpeakButtonState('idle', speakBtn), 2000);
                } else {
                    setSpeakButtonState('idle', speakBtn);
                }
                toolbarState.currentPlayingSource = null;
                return;
            }

            if (!response?.audioBase64) {
                if (source === 'click') {
                    setSpeakButtonState('error', speakBtn, '无音频返回');
                    setTimeout(() => setSpeakButtonState('idle', speakBtn), 2000);
                } else {
                    setSpeakButtonState('idle', speakBtn);
                }
                toolbarState.currentPlayingSource = null;
                return;
            }

            try {
                const offscreenResult = await sendMessage({
                    type: 'TTS_OFFSCREEN_PLAY',
                    audioBase64: response.audioBase64,
                    contentType: response.contentType || 'audio/mpeg',
                });

                if (offscreenResult?.ok) {
                    playbackChannel = 'offscreen';
                    setSpeakButtonState('playing', speakBtn);
                    return;
                }

                console.log('[TTSPlaybackManager] Offscreen unavailable, falling back to content script');
                playbackChannel = 'content_script';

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
                        toolbarState.currentPlayingSource = null;
                        if (currentObjectUrl) {
                            URL.revokeObjectURL(currentObjectUrl);
                            currentObjectUrl = null;
                        }
                    });
                    audioElement.addEventListener('error', () => {
                        if (toolbarState.currentPlayingSource === 'click') {
                            setSpeakButtonState('error', speakBtn, '播放失败');
                            setTimeout(() => setSpeakButtonState('idle', speakBtn), 2000);
                        } else {
                            setSpeakButtonState('idle', speakBtn);
                        }
                        toolbarState.currentPlayingSource = null;
                    });
                }
                audioElement.src = currentObjectUrl;
                await audioElement.play();
                setSpeakButtonState('playing', speakBtn);
            } catch (err) {
                if (source === 'click') {
                    setSpeakButtonState('error', speakBtn, err.message);
                    setTimeout(() => setSpeakButtonState('idle', speakBtn), 2000);
                } else {
                    setSpeakButtonState('idle', speakBtn);
                }
                toolbarState.currentPlayingSource = null;
            }
        },

        stop() {
            if (playbackChannel === 'offscreen') {
                sendMessage({ type: 'TTS_OFFSCREEN_STOP' }).catch(() => {});
            } else if (audioElement) {
                audioElement.pause();
                audioElement.currentTime = 0;
            }
            playbackChannel = null;
            toolbarState.currentPlayingSource = null;
            const speakBtn = toolbar.querySelector('[data-action="speak"]');
            if (speakBtn) setSpeakButtonState('idle', speakBtn);
        }
    };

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
                iconWrap.innerHTML = '<svg class="lrc-btn-icon" viewBox="0 0 24 24"><path d="M6 5h12a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-12a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1z"/></svg>';
                btn.title = '停止';
                break;
            case 'error':
                iconWrap.innerHTML = '<svg class="lrc-btn-icon" viewBox="0 0 24 24" style="stroke:#ef4444;"><path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>';
                btn.title = errorMsg || '错误';
                break;
            default:
                iconWrap.innerHTML = '<svg class="lrc-btn-icon" viewBox="0 0 24 24"><path d="M15 8a5 5 0 0 1 0 8"/><path d="M17.7 5a9 9 0 0 1 0 14"/><path d="M6 15h-2a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h2l5-5v16z"/></svg>';
                btn.title = '朗读';
        }
        btn.appendChild(iconWrap);
    }

    // ---- 查字典 ----
    let isAILookupInProgress = false;

    async function handleDict() {
        if (dictPanel.classList.contains('open')) {
            dictPanel.classList.remove('open');
            dictPanel.innerHTML = '';
            return;
        }

        if (isAILookupInProgress) return;

        const text = toolbarState.selectedText;
        if (!text) return;

        const lang = toolbarState.selectedLang;
        const prototype = toolbarState.prototype;

        let lookupWord = text;
        if (text.includes(' ') && lang !== 'ja' && lang !== 'zh-hans' && lang !== 'yue') {
            lookupWord = text.split(/\s+/)[0];
        }

        dictPanel.innerHTML = '<div style="padding:8px;color:#6b7280;font-size:12px;">AI 解释中...</div>';
        dictPanel.classList.add('open');

        isAILookupInProgress = true;
        const context = toolbarState.sourceCard?.querySelector('.subtitle-words')?.textContent?.trim() || '';

        const priority = await getDictLookupPriority();

        if (priority === 'thirdparty-only') {
            const response = await sendMessage({ type: 'THIRD_PARTY_DICT_LOOKUP', word: lookupWord, lang, prototype, context });
            isAILookupInProgress = false;
            handleDictResponse(response, lookupWord, 'thirdparty');
            return;
        }

        if (priority === 'thirdparty-first') {
            const tpResponse = await sendMessage({ type: 'THIRD_PARTY_DICT_LOOKUP', word: lookupWord, lang, prototype, context });
            if (tpResponse?.result) {
                isAILookupInProgress = false;
                handleDictResponse(tpResponse, lookupWord, 'thirdparty');
                return;
            }
            const rfResponse = await sendMessage({ type: 'AI_DICT_LOOKUP', word: lookupWord, lang, prototype, context });
            isAILookupInProgress = false;
            handleDictResponse(rfResponse, lookupWord, 'readfrog');
            return;
        }

        const rfResponse = await sendMessage({ type: 'AI_DICT_LOOKUP', word: lookupWord, lang, prototype, context });
        if (rfResponse?.result) {
            isAILookupInProgress = false;
            handleDictResponse(rfResponse, lookupWord, 'readfrog');
            return;
        }

        const tpResponse = await sendMessage({ type: 'THIRD_PARTY_DICT_LOOKUP', word: lookupWord, lang, prototype, context });
        isAILookupInProgress = false;
        handleDictResponse(tpResponse, lookupWord, 'thirdparty');
    }

    async function getDictLookupPriority() {
        try {
            const result = await chrome.storage.local.get('lrc_dict_ai_config');
            return result?.lrc_dict_ai_config?.priority || 'readfrog-first';
        } catch (_) {
            return 'readfrog-first';
        }
    }

    function handleDictResponse(response, lookupWord, source) {
        if (response?.error) {
            renderAIDictError(response.error, response.errorType, lookupWord);
            return;
        }
        if (response?.result) {
            const selectedText = toolbarState.selectedText;
            let unified;
            if (source === 'glm') {
                unified = unifyGLMResult(response.result, selectedText, lookupWord);
            } else {
                unified = unifyAIResult(response.result, selectedText);
            }
            toolbarState.lookupResult = unified;
            renderAIDictPanel(unified, lookupWord);
        } else {
            dictPanel.innerHTML = '<div style="padding:8px;color:#6b7280;font-size:12px;">AI 返回为空</div>';
        }
    }


    const AI_DICT_FIELD_SCHEMA = [
        { name: 'term', label: 'Term', type: 'string', speaking: true },
        { name: 'phonetic', label: 'Phonetic', type: 'string', speaking: false },
        { name: 'partOfSpeech', label: 'Part of Speech', type: 'string', speaking: false },
        { name: 'definition', label: 'Definition', type: 'string', speaking: false },
        { name: 'example', label: 'Example', type: 'string', speaking: true },
        { name: 'paragraphs', label: 'Paragraphs', type: 'string', speaking: false, speakField: 'paragraphsPlain' },
        { name: 'paragraphsTranslation', label: 'Paragraphs Translation', type: 'string', speaking: false },
        { name: 'difficulty', label: 'Difficulty', type: 'string', speaking: false },
    ];

    const activeFieldSpeakButtons = new Map();

    function renderFieldIcon(type) {
        if (type === 'number') {
            return '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15h16M4 15l4-8 4 5.5 3-3.5 5 6"/></svg>';
        }
        return '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V4h16v3M9 20h6M12 4v16"/></svg>';
    }

    function renderFieldSpeakButton(fieldName, value) {
        const btnId = `field-speak-${fieldName}`;
        return `<button class="lrc-field-speak-btn" id="${btnId}" data-field="${fieldName}" data-text="${escapeHtml(value || '')}" title="朗读">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 8a5 5 0 0 1 0 8"/><path d="M17.7 5a9 9 0 0 1 0 14"/><path d="M6 15h-2a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h2l5-5v16z"/></svg>
        </button>`;
    }

    function renderAIDictPanel(result, lookupWord) {
        const cefrColors = { A1: '#22c55e', A2: '#4ade80', B1: '#f59e0b', B2: '#fb923c', C1: '#ef4444', C2: '#dc2626' };
        activeFieldSpeakButtons.clear();

        let html = '';

        html += `<div class="lrc-dict-source">`;
        html += `<div class="lrc-dict-source-text">${escapeHtml(lookupWord)}</div>`;
        html += `<div class="lrc-dict-source-actions">`;
        html += `<button class="lrc-field-speak-btn" data-field="source" data-text="${escapeHtml(lookupWord)}" title="朗读"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 8a5 5 0 0 1 0 8"/><path d="M17.7 5a9 9 0 0 1 0 14"/><path d="M6 15h-2a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h2l5-5v16z"/></svg></button>`;
        html += `</div></div>`;
        html += `<div class="lrc-dict-separator"></div>`;

        html += `<div class="lrc-dict-fields">`;
        for (const field of AI_DICT_FIELD_SCHEMA) {
            const value = result[field.name];
            if (value === undefined || value === null || value === '') continue;

            html += `<div class="lrc-dict-field" data-field-name="${field.label}">`;

            html += `<div class="lrc-dict-field-header">`;
            html += `<div class="lrc-dict-field-label">`;
            html += renderFieldIcon(field.type);
            html += `<span>${escapeHtml(field.label)}</span>`;
            html += `</div>`;
            if (field.speaking || field.speakField) {
                const speakValue = field.speakField ? (result[field.speakField] || value) : value;
                html += renderFieldSpeakButton(field.name, speakValue);
            }
            html += `</div>`;

            html += `<div class="lrc-dict-field-value`;
            if (field.name === 'phonetic') html += ` lrc-dict-phonetic`;
            if (field.name === 'difficulty') html += ` lrc-dict-difficulty`;
            html += `">`;

            if (field.name === 'difficulty') {
                const diffColor = cefrColors[value] || '#6b7280';
                html += `<span class="lrc-dict-badge" style="background:${diffColor};">${escapeHtml(value)}</span>`;
            } else {
                html += escapeHtml(value);
            }

            html += `</div>`;
            html += `</div>`;
        }
        html += `</div>`;

        if (result.source) {
            html += `<div class="lrc-dict-field-source">${escapeHtml(result.source)}</div>`;
        }

        html += `<div class="lrc-dict-actions">
            <button class="lrc-btn lrc-btn-primary" data-action="add-wordbook">加入单词本</button>
        </div>`;

        dictPanel.innerHTML = html;
    }

    function renderAIDictError(error, errorType, lookupWord, lang) {
        let errorMsg = '';
        let showRetry = true;

        switch (errorType) {
            case 'rate_limit_guest':
                errorMsg = '请求过于频繁，请登录 read-frog 以获取更多免费额度';
                showRetry = false;
                break;
            case 'rate_limit_user':
                errorMsg = '请求过于频繁，超过免费额度限制，请稍后再试';
                break;
            case 'timeout':
                errorMsg = '查询超时，请重试';
                break;
            case 'network':
                errorMsg = 'AI 解释失败：网络错误';
                break;
            case 'service_unavailable':
                errorMsg = 'AI 服务暂时不可用，请稍后重试';
                break;
            case 'parse':
                errorMsg = error || 'AI 返回格式异常';
                break;
            default:
                errorMsg = `AI 解释失败：${error}`;
        }

        let html = `<div style="padding:8px;color:#ef4444;font-size:12px;">${escapeHtml(errorMsg)}</div>`;
        if (showRetry) {
            html += `<div class="lrc-dict-actions"><button class="lrc-btn lrc-btn-secondary" data-action="dict">重试</button></div>`;
        }
        dictPanel.innerHTML = html;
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


    // ---- 复读此段 ----
    async function handleRepeat() {
        const card = toolbarState.sourceCard;
        if (!card) return;

        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) {
            const startMs = parseInt(card.dataset.timestamp || 0);
            const lineIndex = parseInt(card.dataset.lineIndex || 0);
            if (typeof window.setRepeatFromToolbar === 'function') {
                window.setRepeatFromToolbar(startMs, null, lineIndex);
            }
            return;
        }

        const wordsContainer = card.querySelector('.subtitle-words');
        if (!wordsContainer) return;

        const allWords = Array.from(wordsContainer.querySelectorAll('.word'));
        const involvedWords = [];

        for (let i = 0; i < selection.rangeCount; i++) {
            const range = selection.getRangeAt(i);
            for (const wordEl of allWords) {
                if (involvedWords.includes(wordEl)) continue;
                try {
                    if (range.intersectsNode(wordEl)) {
                        involvedWords.push(wordEl);
                    }
                } catch (_) {}
            }
        }

        if (involvedWords.length === 0) {
            const startMs = parseInt(card.dataset.timestamp || 0);
            const lineIndex = parseInt(card.dataset.lineIndex || 0);
            if (typeof window.setRepeatFromToolbar === 'function') {
                window.setRepeatFromToolbar(startMs, null, lineIndex);
            }
            return;
        }

        const firstWord = involvedWords[0];
        const lastWord = involvedWords[involvedWords.length - 1];
        const startTimeMs = parseInt(firstWord.dataset.timestamp || firstWord.closest('.subtitle-card')?.dataset.timestamp || 0);
        const lastWordIdx = allWords.indexOf(lastWord);
        let endTimeMs = startTimeMs + 1000;
        if (lastWordIdx < allWords.length - 1) {
            endTimeMs = parseInt(allWords[lastWordIdx + 1].dataset.timestamp || allWords[lastWordIdx + 1].closest('.subtitle-card')?.dataset.timestamp || 0);
            if (endTimeMs <= startTimeMs) endTimeMs = startTimeMs + 1000;
        } else {
            const cardTimestamp = parseInt(card.dataset.timestamp || 0);
            const nextCard = card.nextElementSibling;
            if (nextCard && nextCard.classList.contains('subtitle-card')) {
                endTimeMs = parseInt(nextCard.dataset.timestamp || 0);
            } else {
                endTimeMs = startTimeMs + 2000;
            }
        }

        if (typeof window.setRepeatFromToolbar === 'function') {
            window.setRepeatFromToolbar(startTimeMs, endTimeMs);
        } else {
            showToast(shadowRoot, '复读功能不可用');
        }
    }


    // ---- 加入单词本 ----
    async function handleAddWordbook() {
        const text = toolbarState.selectedText;
        if (!text) return;

        const lang = toolbarState.selectedLang;
        const result = toolbarState.lookupResult;
        const card = toolbarState.sourceCard;

        let wordData;
        if (result) {
            wordData = buildWordDataFromUnified(result, text);
            if (toolbarState.prototype) {
                wordData.word = toolbarState.prototype;
            }
        } else {
            wordData = {
                word: toolbarState.prototype || text,
                surface: text,
                reading: '',
                meaning: '',
                level: '',
                type: 'word',
            };
        }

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

    chrome.runtime.onMessage.addListener((message) => {
        if (message.type === 'TTS_PLAYBACK_ENDED') {
            playbackChannel = null;
            toolbarState.currentPlayingSource = null;
            const speakBtn = toolbar.querySelector('[data-action="speak"]');
            if (speakBtn) setSpeakButtonState('idle', speakBtn);
        } else if (message.type === 'TTS_PLAYBACK_ERROR') {
            const source = toolbarState.currentPlayingSource;
            playbackChannel = null;
            toolbarState.currentPlayingSource = null;
            const speakBtn = toolbar.querySelector('[data-action="speak"]');
            if (speakBtn && source === 'click') {
                setSpeakButtonState('error', speakBtn, message.error || '播放失败');
                setTimeout(() => setSpeakButtonState('idle', speakBtn), 2000);
            } else if (speakBtn) {
                setSpeakButtonState('idle', speakBtn);
            }
        }
    });

    _toolbarInstance = {
        hide,
        stopSpeak,
        enable() { _toolbarEnabled = true; },
        disable() { _toolbarEnabled = false; },
    };

    return _toolbarInstance;
}
