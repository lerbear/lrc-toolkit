// ============================================================
// wordbook-bridge.js — 生词本桥接（overlay 专用）
// ============================================================
// design.md §2.2.2 J 节 + §4.4 步骤 6 消息协议
// 职责：经 chrome.runtime.sendMessage 与 background 通信读写生词本。
// ============================================================

const COMMAND_TIMEOUT = 5000;
const MAX_RETRIES = 1;

export class WordbookBridge {
    constructor() {
        this._markedWordsCache = null;
    }

    /**
     * 发送消息（带超时 + 重试）。
     * @param {Object} message
     * @returns {Promise<any>}
     */
    async _send(message) {
        for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
            try {
                const response = await Promise.race([
                    chrome.runtime.sendMessage(message),
                    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), COMMAND_TIMEOUT)),
                ]);
                return response;
            } catch (e) {
                if (attempt < MAX_RETRIES) {
                    await new Promise(r => setTimeout(r, 500));
                    continue;
                }
                console.error('[WordbookBridge] 消息失败:', e);
                return null;
            }
        }
        return null;
    }

    /**
     * 查词。
     * @param {string} word
     * @returns {Promise<Object|null>}
     */
    async lookup(word) {
        const response = await this._send({ type: 'LOOKUP_WORD', word });
        if (!response || !response.found) {
            return null;
        }
        return {
            word,
            meanings: response.meanings || [],
            reading: response.reading || '',
            examples: response.examples || [],
        };
    }

    /**
     * 添加生词。
     * @param {string} word
     * @param {Object} [context]
     * @returns {Promise<boolean>}
     */
    async addWord(word, context = {}) {
        const response = await this._send({ type: 'ADD_WORD', word, context });
        if (response?.success) {
            if (this._markedWordsCache) this._markedWordsCache.add(word);
            return true;
        }
        return false;
    }

    /**
     * 删除生词。
     * @param {string} word
     * @returns {Promise<boolean>}
     */
    async removeWord(word) {
        const response = await this._send({ type: 'REMOVE_WORD', word });
        if (response?.success) {
            if (this._markedWordsCache) this._markedWordsCache.delete(word);
            return true;
        }
        return false;
    }

    /**
     * 查询单词是否已标注。
     * @param {string} word
     * @returns {Promise<boolean>}
     */
    async isMarked(word) {
        if (this._markedWordsCache) {
            return this._markedWordsCache.has(word);
        }
        const response = await this._send({ type: 'IS_WORD_MARKED', word });
        return response?.marked || false;
    }

    /**
     * 获取已标注单词列表。
     * @returns {Promise<string[]>}
     */
    async getMarkedWords() {
        const response = await this._send({ type: 'GET_WORDBOOK' });
        const words = response?.words || [];
        this._markedWordsCache = new Set(words);
        return words;
    }
}