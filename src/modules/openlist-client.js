/**
 * OpenList API Client
 * 通过 background.js service worker 代理 API 调用（避免 CORS 限制）
 */
export class OpenListClient {
    constructor(baseUrl = 'http://127.0.0.1:5244', token = '') {
        this.baseUrl = baseUrl.replace(/\/+$/, '');
        this.token = token;
    }

    /**
     * 通过 background.js 代理发送请求（service worker 不受 CORS 限制）
     */
    async _request(method, path, body = null) {
        return new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({
                type: 'OPENLIST_API',
                method,
                path,
                body,
                baseUrl: this.baseUrl,
                token: this.token,
            }, (response) => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                    return;
                }
                if (!response) {
                    reject(new Error('No response from background'));
                    return;
                }
                if (response.error) {
                    reject(new Error(response.error));
                    return;
                }
                resolve(response.data);
            });
        });
    }

    /**
     * 测试连接是否可用
     * 使用 /api/public/settings 端点（OpenList v4 的公开端点）
     * 如果不可用则尝试 /api/ping
     */
    async ping() {
        try {
            const data = await this._request('GET', '/api/public/settings');
            return { ok: true, data };
        } catch (e) {
            // Fallback: try /api/ping
            try {
                const data = await this._request('GET', '/api/ping');
                return { ok: true, data };
            } catch (e2) {
                return { ok: false, error: e2.message };
            }
        }
    }

    /**
     * 登录获取 token
     */
    async login(username, password) {
        const result = await this._request('POST', '/api/auth/login', {
            username,
            password,
        });
        const token = result?.data?.token || result?.token || '';
        if (token) {
            this.token = token;
        }
        return result;
    }

    /**
     * 列出目录文件
     */
    async listFiles(path = '/', page = 1, perPage = 100, password = '') {
        return this._request('POST', '/api/fs/list', {
            path,
            page,
            per_page: perPage,
            password,
        });
    }

    /**
     * 获取文件详情（含下载/播放链接）
     */
    async getFileDetail(path, password = '') {
        return this._request('POST', '/api/fs/get', {
            path,
            password,
        });
    }

    /**
     * 获取目录信息
     */
    async getDirInfo(path) {
        return this._request('POST', '/api/fs/dirs', { path });
    }

    /**
     * 搜索文件
     */
    async search(keyword, scope = '/', page = 1, perPage = 20) {
        return this._request('POST', '/api/fs/search', {
            keyword,
            scope,
            page,
            per_page: perPage,
        });
    }
}
