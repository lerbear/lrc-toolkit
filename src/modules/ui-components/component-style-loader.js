/**
 * component-style-loader.js — 样式注入工具
 *
 * 将 CSS 文本 fetch 注入到指定根节点（ShadowRoot / Document / Element）。
 * 用于 UI 组件层将样式注入 Shadow DOM 或主文档。
 *
 * 归层：shared/ui-components（player/sidepanel/overlay 共用）
 * 边界：不 import player/sidepanel
 */

const _styleCache = new Map();

/**
 * fetch CSS 文本并注入到指定根节点。
 * @param {string} styleUrl - CSS 文件 URL
 * @param {ShadowRoot|Document|Element} root - 注入目标根节点
 * @returns {Promise<HTMLStyleElement>} 创建的 <style> 元素
 */
export async function loadStyleIntoRoot(styleUrl, root) {
    let cssText = _styleCache.get(styleUrl);
    if (cssText === undefined) {
        const resp = await fetch(styleUrl);
        if (!resp.ok) {
            throw new Error(`[StyleLoader] Failed to fetch ${styleUrl}: ${resp.status}`);
        }
        cssText = await resp.text();
        _styleCache.set(styleUrl, cssText);
    }

    const styleEl = document.createElement('style');
    styleEl.textContent = cssText;
    styleEl.dataset.styleUrl = styleUrl;

    if (root instanceof ShadowRoot) {
        root.appendChild(styleEl);
    } else if (root === document) {
        document.head.appendChild(styleEl);
    } else {
        root.appendChild(styleEl);
    }

    return styleEl;
}

/**
 * 批量并行 fetch CSS 文本，按顺序注入到指定根节点。
 * @param {string[]} styleUrls - CSS 文件 URL 数组
 * @param {ShadowRoot|Document|Element} root - 注入目标根节点
 * @returns {Promise<HTMLStyleElement[]>} 创建的 <style> 元素数组
 */
export async function loadStylesIntoRoot(styleUrls, root) {
    const fetchPromises = styleUrls.map(async (url) => {
        let cssText = _styleCache.get(url);
        if (cssText === undefined) {
            const resp = await fetch(url);
            if (!resp.ok) {
                throw new Error(`[StyleLoader] Failed to fetch ${url}: ${resp.status}`);
            }
            cssText = await resp.text();
            _styleCache.set(url, cssText);
        }
        return { url, cssText };
    });

    const results = await Promise.all(fetchPromises);

    const styleEls = [];
    for (const { url, cssText } of results) {
        const styleEl = document.createElement('style');
        styleEl.textContent = cssText;
        styleEl.dataset.styleUrl = url;

        if (root instanceof ShadowRoot) {
            root.appendChild(styleEl);
        } else if (root === document) {
            document.head.appendChild(styleEl);
        } else {
            root.appendChild(styleEl);
        }

        styleEls.push(styleEl);
    }

    return styleEls;
}

/**
 * 清除样式缓存（用于测试或热重载）。
 */
export function clearStyleCache() {
    _styleCache.clear();
}