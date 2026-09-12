// ============================================================
// overlay-container.js — Shadow DOM 容器（overlay 专用）
// ============================================================
// design.md §2.2.2 B 节
// 职责：Shadow DOM 创建、样式注入、挂载点查找与降级、资源清理。
// ============================================================

export class OverlayContainer {
    constructor() {
        this._root = null;
        this._hostElement = null;
        this._styleNode = null;
        this._pageStyleNode = null;
        this._originalParent = null;
        this._originalNextSibling = null;
    }

    /**
     * 查找挂载点并创建 Shadow DOM。
     * @param {HTMLElement} host - 宿主页面元素（降级用）
     * @param {string} selector - 挂载点选择器（优先）
     * @returns {ShadowRoot | null} Shadow Root，失败返回 null
     */
    mount(host, selector) {
        let mountPoint = null;
        if (selector) {
            mountPoint = document.querySelector(selector);
        }
        if (!mountPoint) {
            mountPoint = host || document.body;
        }
        if (!mountPoint) {
            console.error('[OverlayContainer] 无可用挂载点');
            return null;
        }

        if (typeof mountPoint.attachShadow !== 'function') {
            console.error('[OverlayContainer] 当前环境不支持 attachShadow');
            return null;
        }

        try {
            const wrapper = document.createElement('div');
            wrapper.id = 'lrc-overlay-wrapper';
            wrapper.style.cssText = 'all: initial; position: static;';
            mountPoint.appendChild(wrapper);

            this._root = wrapper.attachShadow({ mode: 'open' });
            this._hostElement = wrapper;

            const resetStyle = document.createElement('style');
            resetStyle.textContent = `
                :host, :root {
                    all: initial;
                    color: initial;
                    font-family: initial;
                    font-size: initial;
                    line-height: initial;
                }
            `;
            this._root.appendChild(resetStyle);
            this._styleNode = resetStyle;

            return this._root;
        } catch (e) {
            console.error('[OverlayContainer] attachShadow 失败:', e);
            return null;
        }
    }

    /**
     * 注入样式到 Shadow Root。
     * @param {string} css - CSS 字符串
     */
    injectStyles(css) {
        if (!this._root) {
            console.warn('[OverlayContainer] Shadow Root 未就绪，无法注入样式');
            return;
        }
        const styleEl = document.createElement('style');
        styleEl.textContent = css;
        this._root.appendChild(styleEl);
    }

    /**
     * 注入页面级样式（隐藏杂项 + 布局调整）到 document.head。
     * @param {string} css - CSS 字符串
     */
    injectPageStyles(css) {
        if (!css) return;
        let styleEl = document.getElementById('lrc-overlay-page-style');
        if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.id = 'lrc-overlay-page-style';
            (document.head || document.documentElement).appendChild(styleEl);
        }
        styleEl.textContent = css;
        this._pageStyleNode = styleEl;
    }

    /**
     * 获取 Shadow Root。
     * @returns {ShadowRoot | null}
     */
    getRoot() {
        return this._root;
    }

    /**
     * 获取宿主元素引用（替代外部对私有属性 _hostElement 的越界访问）。
     * @returns {HTMLElement | null}
     */
    getHostElement() {
        return this._hostElement;
    }

    /**
     * 将宿主元素移动到新父节点（用于全屏/画中画等场景）。
     * 首次调用记录原始锚点，后续调用不覆盖原始锚点。
     * @param {Element} newParent - 新父节点
     * @throws {TypeError} newParent 非 Element 时抛出
     */
    moveTo(newParent) {
        if (!(newParent instanceof Element)) {
            throw new TypeError(`[OverlayContainer] moveTo: newParent 必须是 Element，收到 ${typeof newParent}`);
        }
        if (!this._hostElement) return;

        if (this._originalParent === null) {
            this._originalParent = this._hostElement.parentNode;
            this._originalNextSibling = this._hostElement.nextSibling;
        }

        newParent.appendChild(this._hostElement);
    }

    /**
     * 恢复宿主元素到最初挂载位置。
     * 未调用 moveTo 时幂等无操作。
     */
    restorePosition() {
        if (this._originalParent === null || !this._hostElement) return;

        if (this._originalNextSibling) {
            this._originalParent.insertBefore(this._hostElement, this._originalNextSibling);
        } else {
            this._originalParent.appendChild(this._hostElement);
        }

        this._originalParent = null;
        this._originalNextSibling = null;
    }

    /**
     * 销毁 Shadow Root 并释放引用。
     */
    destroy() {
        if (this._root && this._hostElement) {
            try {
                this._hostElement.remove();
            } catch (e) {
                console.warn('[OverlayContainer] destroy 异常:', e);
            }
        }
        if (this._pageStyleNode) {
            this._pageStyleNode.remove();
            this._pageStyleNode = null;
        }
        this._root = null;
        this._hostElement = null;
        this._styleNode = null;
        this._originalParent = null;
        this._originalNextSibling = null;
    }
}