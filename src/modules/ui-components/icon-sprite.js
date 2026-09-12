/**
 * icon-sprite.js — 统一 SVG 图标库（C7 落地）
 *
 * SVG sprite + <use> 引用模式：injectIconSprite 注入隐藏 svg 容器到 Shadow Root / document，
 * 组件模板用 <svg class="icon"><use href="#icon-*"/></svg> 引用图标。
 *
 * 归层：shared/ui-components
 * 边界：不 import player/sidepanel、无 emoji
 */

const _ICON_SYMBOLS = `
<symbol id="icon-close" viewBox="0 0 24 24"><path d="M6 6L18 18M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></symbol>
<symbol id="icon-theme-dark" viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" fill="currentColor"/></symbol>
<symbol id="icon-theme-light" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="2" x2="12" y2="4"/><line x1="12" y1="20" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="6.34" y2="6.34"/><line x1="17.66" y1="17.66" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="4" y2="12"/><line x1="20" y1="12" x2="22" y2="12"/><line x1="4.93" y1="19.07" x2="6.34" y2="17.66"/><line x1="17.66" y1="6.34" x2="19.07" y2="4.93"/></g></symbol>
<symbol id="icon-fullscreen" viewBox="0 0 24 24"><path d="M3 9V3h6M21 9V3h-6M3 15v6h6M21 15v6h-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></symbol>
<symbol id="icon-drawer" viewBox="0 0 24 24"><path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></symbol>
<symbol id="icon-layout" viewBox="0 0 24 24"><rect x="3" y="4" width="8" height="16" rx="1" fill="currentColor"/><rect x="13" y="4" width="8" height="16" rx="1" fill="currentColor"/></symbol>
<symbol id="icon-pip" viewBox="0 0 24 24"><path d="M3 5h18v14H3z" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="none"/><rect x="12" y="11" width="7" height="5" rx="1" fill="currentColor"/></symbol>
<symbol id="icon-ab-loop" viewBox="0 0 24 24"><path d="M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></symbol>
<symbol id="icon-volume" viewBox="0 0 24 24"><path d="M11 5L6 9H2v6h4l5 4V5z" fill="currentColor"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></symbol>
<symbol id="icon-mute" viewBox="0 0 24 24"><path d="M11 5L6 9H2v6h4l5 4V5z" fill="currentColor"/><line x1="22" y1="9" x2="16" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><line x1="16" y1="9" x2="22" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></symbol>
<symbol id="icon-play" viewBox="0 0 24 24"><path d="M6 4l14 8-14 8V4z" fill="currentColor"/></symbol>
<symbol id="icon-pause" viewBox="0 0 24 24"><rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor"/></symbol>
<symbol id="icon-seek-prev" viewBox="0 0 24 24"><polygon points="19 20 9 12 19 4" fill="currentColor"/><rect x="5" y="4" width="2" height="16" rx="1" fill="currentColor"/></symbol>
<symbol id="icon-seek-next" viewBox="0 0 24 24"><polygon points="5 4 15 12 5 20" fill="currentColor"/><rect x="17" y="4" width="2" height="16" rx="1" fill="currentColor"/></symbol>
<symbol id="icon-folder" viewBox="0 0 24 24"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" fill="currentColor"/></symbol>
<symbol id="icon-link" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></symbol>
<symbol id="icon-music" viewBox="0 0 24 24"><path d="M9 18V5l12-2v13" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cx="6" cy="18" r="3" fill="currentColor"/><circle cx="18" cy="16" r="3" fill="currentColor"/></symbol>
<symbol id="icon-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" stroke="currentColor" stroke-width="2" fill="none"/><line x1="21" y1="21" x2="16.65" y2="16.65" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></symbol>
<symbol id="icon-refresh" viewBox="0 0 24 24"><path d="M23 4v6h-6M1 20v-6h6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></symbol>
<symbol id="icon-cc" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" stroke="currentColor" stroke-width="2" fill="none"/><path d="M7 12a2 2 0 0 1 4 0M13 12a2 2 0 0 1 4 0" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none"/></symbol>
<symbol id="icon-translate" viewBox="0 0 24 24"><path d="M3 5h12M9 3v2c0 4-2 7-5 9M5 9c0 2 2 4 5 4" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/><path d="M14 19l3-8 3 8M15 17h4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></symbol>
<symbol id="icon-error" viewBox="0 0 24 24"><path d="M12 2L1 23h22L12 2z" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="none"/><line x1="12" y1="9" x2="12" y2="14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="18" r="1.2" fill="currentColor"/></symbol>
<symbol id="icon-loading" viewBox="0 0 24 24"><path d="M12 2a10 10 0 0 0-10 10" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" fill="none"/><path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" fill="none" opacity="0.3"/></symbol>
`;

/**
 * SVG sprite 字符串（含全部图标 symbol 定义）。
 * 消费方用 <svg class="icon"><use href="#icon-*"/></svg> 引用。
 */
export const ICON_SPRITE_SVG = `<svg aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden;" id="icon-sprite">${_ICON_SYMBOLS}</svg>`;

/**
 * 图标 CSS 文本（.icon 通用样式）。
 */
export const ICON_CSS_TEXT = `.icon{width:1em;height:1em;fill:currentColor;display:inline-block;vertical-align:middle;pointer-events:none;flex-shrink:0;}`;

const _injected = new WeakSet();

/**
 * 将 SVG sprite + 图标 CSS 注入到指定根节点（ShadowRoot / Document / Element）。
 * 幂等：同一 root 仅注入一次。
 * @param {ShadowRoot|Document|Element} root
 */
export function injectIconSprite(root) {
    if (!root || _injected.has(root)) return;

    const styleEl = document.createElement('style');
    styleEl.textContent = ICON_CSS_TEXT;
    styleEl.dataset.iconStyles = 'true';

    const spriteContainer = document.createElement('div');
    spriteContainer.innerHTML = ICON_SPRITE_SVG;
    spriteContainer.dataset.iconSprite = 'true';

    if (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) {
        root.appendChild(styleEl);
        root.appendChild(spriteContainer);
    } else if (root === document) {
        document.head.appendChild(styleEl);
        document.head.appendChild(spriteContainer);
    } else {
        root.appendChild(styleEl);
        root.appendChild(spriteContainer);
    }

    _injected.add(root);
}

/**
 * 创建单个图标 SVG 元素字符串。
 * @param {string} name - 图标名（不含 icon- 前缀）
 * @returns {string} <svg class="icon"><use href="#icon-name"/></svg>
 */
export function iconUse(name) {
    return `<svg class="icon" aria-hidden="true"><use href="#icon-${name}"/></svg>`;
}