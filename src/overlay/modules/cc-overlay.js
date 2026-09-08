// ============================================================
// cc-overlay.js — CC 覆盖 overlay 特化（overlay 专用）
// ============================================================
// design.md §2.2.2 G 节
// 职责：在宿主视频画面上叠加 CC 层，复用 shared 层 cc-render-core。
//       挂载与时间驱动由 overlay rAF 提供。
// ============================================================

import { composeCCContent } from '../../modules/cc-render-core.js';

export class CCOverlay {
    constructor() {
        this._container = null;
        this._contentEl = null;
        this._config = {
            enabled: false,
            fontSize: 18,
            fontColor: '#ffffff',
            bgColor: 'rgba(0, 0, 0, 0.65)',
            position: 'bottom',
            showFurigana: true,
        };
        this._currentLine = null;
    }

    /**
     * 挂载 CC 层到容器。
     * @param {HTMLElement} container - 视频容器或全屏容器
     */
    mount(container) {
        this._container = container;
        if (!container) return;

        const existing = container.querySelector('.overlay-cc');
        if (existing) existing.remove();

        this._contentEl = document.createElement('div');
        this._contentEl.className = 'overlay-cc';
        this._applyStyles();
        container.appendChild(this._contentEl);
    }

    /**
     * 更新 CC 内容。
     * @param {Object|null} line - 字幕行
     */
    update(line) {
        if (!this._contentEl || !this._config.enabled) return;
        this._currentLine = line;

        if (!line) {
            this._contentEl.innerHTML = '';
            return;
        }

        this._contentEl.innerHTML = composeCCContent(line, {
            showRuby: this._config.showFurigana,
            showTranslation: true,
        });
    }

    /**
     * 设置 CC 配置。
     * @param {Object} config
     */
    setConfig(config) {
        this._config = { ...this._config, ...config };
        if (this._contentEl) {
            this._applyStyles();
            if (this._currentLine) {
                this.update(this._currentLine);
            }
        }
    }

    /**
     * 应用样式。
     */
    _applyStyles() {
        if (!this._contentEl) return;
        this._contentEl.style.fontSize = this._config.fontSize + 'px';
        this._contentEl.style.color = this._config.fontColor;
        this._contentEl.style.backgroundColor = this._config.bgColor;

        const positions = {
            top: { top: '10px', bottom: 'auto' },
            center: { top: '50%', bottom: 'auto', transform: 'translateY(-50%)' },
            bottom: { top: 'auto', bottom: '40px' },
        };
        const pos = positions[this._config.position] || positions.bottom;
        Object.assign(this._contentEl.style, pos);
    }

    /**
     * 销毁 CC 层。
     */
    destroy() {
        if (this._contentEl) {
            this._contentEl.remove();
            this._contentEl = null;
        }
        this._container = null;
        this._currentLine = null;
    }
}