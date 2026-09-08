// ============================================================
// furigana-renderer.js — 分词注音渲染（overlay 专用）
// ============================================================
// design.md §2.2.2 + §5.8.1
// 职责：将分词结果（FuriganaPart[]）渲染为 Ruby 注音 DOM。
// 复用 shared 层 subtitle-segmenter 分词结果。
// ============================================================

export class FuriganaRenderer {
    constructor() {
        this._enabled = true;
    }

    /**
     * 渲染注音 DOM。
     * @param {Array} parts - FuriganaPart 数组（含 base/reading）
     * @returns {HTMLElement} 注音容器元素
     */
    render(parts) {
        const container = document.createElement('span');
        container.className = 'furigana-container';

        if (!parts || parts.length === 0) {
            return container;
        }

        for (const part of parts) {
            const el = document.createElement('span');
            el.className = 'furigana-part';

            if (part.reading && this._enabled && part.reading !== part.base) {
                const ruby = document.createElement('ruby');
                ruby.className = 'furigana-ruby';

                const rt = document.createElement('rt');
                rt.textContent = part.reading;
                rt.className = 'furigana-rt';

                ruby.appendChild(document.createTextNode(part.base));
                ruby.appendChild(rt);
                el.appendChild(ruby);
            } else {
                el.textContent = part.base;
            }

            container.appendChild(el);
        }

        return container;
    }

    /**
     * 设置注音显示/隐藏。
     * @param {boolean} on - 是否显示注音
     */
    setEnabled(on) {
        this._enabled = on;
    }

    /**
     * 检查是否支持给定语言的注音。
     * @param {string} lang - 语言代码
     * @returns {boolean}
     */
    supportsLanguage(lang) {
        return lang === 'ja';
    }
}