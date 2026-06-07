/**
 * OpenList API Client
 * 封装 OpenList 服务端的 HTTP API 调用
 */
export class OpenListClient {
    constructor(baseUrl = 'http://127.0.0.1:5244', token = '') {
        this.baseUrl = baseUrl.replace(/\/+$/, '');
        this.token = token;
    }

    _headers() {
        const headers = { 'Content-Type': 'application/json' };
        if (this.token) {
            headers['Authorization'] = this.token;
        }
        return headers;
    }

    async _request(method, path, body = null) {
        const url = `${this.baseUrl}${path}`;
        const options = {
            method,
            headers: this._headers(),
        };
        if (body) {
            options.body = JSON.stringify(body);
        }
        const resp = await fetch(url, options);
        if (!resp.ok) {
            const text = await resp.text().catch(() => '');
            throw new Error(`OpenList API ${resp.status}: ${text || resp.statusText}`);
        }
        return resp.json();
    }

    /**
     * 测试连接是否可用
     */
    async ping() {
        try {
            const resp = await fetch(`${this.baseUrl}/api/ping`, {
                method: 'GET',
                headers: this._headers(),
            });
            if (resp.ok) {
                const data = await resp.json().catch(() => ({}));
                return { ok: true, data };
            }
            return { ok: false, error: `HTTP ${resp.status}` };
        } catch (e) {
            return { ok: false, error: e.message };
        }
    }

    /**
     * 登录获取 token
     */
    async login(username, password) {
        const data = await this._request('POST', '/api/auth/login', {
            username,
            password,
        });
        if (data.token) {
            this.token = data.token;
        }
        return data;
    }

    /**
     * 列出目录文件
     * @param {string} path 目录路径
     * @param {number} page 页码
     * @param {number} perPage 每页数量
     * @param {string} password 目录密码
     */
    async listFiles(path = '/', page = 1, perPage = 0, password = '') {
        const body = {
            path,
            page,
            per_page: perPage,
            password,
        };
        return this._request('POST', '/api/fs/list', body);
    }

    /**
     * 获取文件详情（含下载/播放链接）
     * @param {string} path 文件路径
     * @param {string} password 目录密码
     */
    async getFileDetail(path, password = '') {
        const body = {
            path,
            password,
        };
        return this._request('POST', '/api/fs/get', body);
    }

    /**
     * 获取目录信息
     * @param {string} path 目录路径
     */
    async getDirInfo(path) {
        const body = { path };
        return this._request('POST', '/api/fs/dirs', body);
    }

    /**
     * 搜索文件
     * @param {string} keyword 关键词
     * @param {string} scope 搜索范围
     * @param {number} page 页码
     * @param {number} perPage 每页数量
     */
    async search(keyword, scope = '/', page = 1, perPage = 20) {
        const body = {
            keyword,
            scope,
            page,
            per_page: perPage,
        };
        return this._request('POST', '/api/fs/search', body);
    }

    /**
     * 获取设置（用于验证管理员权限）
     */
    async getSettings() {
        return this._request('GET', '/api/admin/setting/list');
    }
}
