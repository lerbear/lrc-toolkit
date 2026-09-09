// ============================================================
// platform-adapter.js — 平台适配抽象基类（overlay 专用）
// ============================================================
// design.md §2.2.2 C 节
// 职责：定义平台无关接口，子类（YouTubeAdapter/BilibiliAdapter）实现各方法。
// ============================================================

export class PlatformAdapter {
    /**
     * 获取 overlay 挂载点元素。
     * @returns {HTMLElement | null}
     */
    getMountPoint() {
        throw new Error('NotImplementedError: getMountPoint() must be implemented by subclass');
    }

    /**
     * 获取视频元素。
     * @returns {HTMLVideoElement | null}
     */
    getVideoElement() {
        throw new Error('NotImplementedError: getVideoElement() must be implemented by subclass');
    }

    /**
     * 获取全屏容器元素。
     * @returns {HTMLElement | null}
     */
    getFullscreenContainer() {
        throw new Error('NotImplementedError: getFullscreenContainer() must be implemented by subclass');
    }

    /**
     * 订阅 SPA 导航事件。
     * @param {(videoId: string) => void} callback - 导航回调
     * @returns {() => void} 取消订阅函数
     */
    subscribeNavigation(callback) {
        throw new Error('NotImplementedError: subscribeNavigation() must be implemented by subclass');
    }

    /**
     * 获取当前视频 ID。
     * @returns {string}
     */
    getVideoId() {
        throw new Error('NotImplementedError: getVideoId() must be implemented by subclass');
    }

    /**
     * 获取平台标识。
     * @returns {'youtube' | 'bilibili'}
     */
    getSite() {
        throw new Error('NotImplementedError: getSite() must be implemented by subclass');
    }

    /**
     * 获取页面级样式（隐藏杂项 + 调整布局）。
     * 注入到 document <head>，不影响 Shadow DOM 内部。
     * @returns {string} CSS 字符串
     */
    getPageStyles() {
        return '';
    }
}