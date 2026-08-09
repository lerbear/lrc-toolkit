// ============================================================
// wordbook.js - 单词本模块（收藏/书签功能）
// ============================================================
// 自包含模块，不依赖外部 _log。
// 提供基于 IndexedDB 的持久化收藏存储，内存缓存用于快速查询，
// 支持同词多来源折叠、CRUD 操作及 CSV/Anki 导出。
// ============================================================

// ---- 日志函数来自 window（过渡期，state.js 挂载） ----
var _log = typeof window._log === 'function' ? window._log : ((...args) => { if (false) console.log('[Wordbook]', ...args); });

    // ---- 常量 ----
    const DB_NAME = 'lrc-toolkit-wordbook';
    const DB_VERSION = 1;
    const STORE_NAME = 'bookmarks';

    // ---- 内存缓存 ----
    // key: word (原型), value: 完整 bookmark 对象
    const _cache = new Map();

    // ---- IndexedDB 实例 ----
    let _db = null;

    // ============================================================
    // IndexedDB 操作
    // ============================================================

    /**
     * 打开/升级数据库
     */
    function _openDB() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                    store.createIndex('word', 'word', { unique: true });
                    store.createIndex('level', 'level', { unique: false });
                    store.createIndex('type', 'type', { unique: false });
                    store.createIndex('createdAt', 'createdAt', { unique: false });
                }
            };

            request.onsuccess = (e) => {
                _db = e.target.result;
                _log('[Wordbook] IndexedDB 打开成功');
                resolve(_db);
            };

            request.onerror = (e) => {
                console.error('[Wordbook] IndexedDB 打开失败:', e.target.error);
                reject(e.target.error);
            };
        });
    }

    /**
     * 通用写入事务（put）
     */
    function _dbPut(bookmark) {
        return new Promise((resolve, reject) => {
            if (!_db) { reject(new Error('DB 未初始化')); return; }
            const tx = _db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const req = store.put(bookmark);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => {
                console.error('[Wordbook] DB put 失败:', req.error);
                reject(req.error);
            };
        });
    }

    /**
     * 通用删除事务
     */
    function _dbDelete(id) {
        return new Promise((resolve, reject) => {
            if (!_db) { reject(new Error('DB 未初始化')); return; }
            const tx = _db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const req = store.delete(id);
            req.onsuccess = () => resolve();
            req.onerror = () => {
                console.error('[Wordbook] DB delete 失败:', req.error);
                reject(req.error);
            };
        });
    }

    /**
     * 从 IndexedDB 加载全部书签到内存缓存
     */
    function _loadAllFromDB() {
        return new Promise((resolve, reject) => {
            if (!_db) { reject(new Error('DB 未初始化')); return; }
            const tx = _db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const req = store.getAll();
            req.onsuccess = () => {
                const bookmarks = req.result || [];
                _cache.clear();
                bookmarks.forEach(b => _cache.set(b.word, b));
                _log(`[Wordbook] 从 DB 加载了 ${bookmarks.length} 条书签`);
                resolve(bookmarks);
            };
            req.onerror = () => {
                console.error('[Wordbook] DB getAll 失败:', req.error);
                reject(req.error);
            };
        });
    }

    // ============================================================
    // 事件派发
    // ============================================================

    function _dispatchEvent(name, detail) {
        document.dispatchEvent(new CustomEvent(name, { detail }));
        // 跨页面广播（Chrome 扩展环境下生效）
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
            try {
                chrome.runtime.sendMessage({ type: 'WORDBOOK_CHANGED', event: name, detail });
            } catch (e) {
                // 忽略（可能没有接收方）
            }
        }
    }

    // ============================================================
    // 公开 API
    // ============================================================

    /**
     * 初始化：打开 IndexedDB 并加载全部书签到内存
     */
    async function init() {
        try {
            await _openDB();
            await _loadAllFromDB();
            _log('[Wordbook] 初始化完成');
        } catch (err) {
            console.error('[Wordbook] 初始化失败:', err);
        }
    }

    // 暴露 ready Promise，供外部等待初始化完成
    const _ready = init();

    /**
     * 判断某个原型词是否已收藏（O(1) 查找）
     * @param {string} word - 原型词
     * @returns {boolean}
     */
    function isBookmarked(word) {
        return _cache.has(word);
    }

    /**
     * 添加收藏。若该原型词已存在，则将来源追加到 sources 数组；
     * 若来源已存在（同 mediaTitle），则更新该来源。
     *
     * @param {Object} wordData - { word, surface, reading, meaning, level, type }
     * @param {Object} sourceData - { mediaTitle, mediaType, timestamp, contextSentence, subtitleIndex, screenshot }
     * @returns {Promise<Object>} 最终的书签对象
     */
    async function addBookmark(wordData, sourceData) {
        const { word, surface, reading, meaning, level, type } = wordData;
        if (!word) {
            console.warn('[Wordbook] addBookmark: word 不能为空');
            return null;
        }

        // 确保 IndexedDB 已初始化
        if (!_db) {
            await _ready;
        }

        const now = Date.now();
        let bookmark = _cache.get(word);
        let isNew = false;

        if (bookmark) {
            // 已存在：查找同 mediaTitle 的来源，有则更新，无则追加
            const srcIndex = bookmark.sources.findIndex(
                s => s.mediaTitle === sourceData.mediaTitle
            );
            const newSource = {
                source_id: sourceData.source_id || '',
                mediaTitle: sourceData.mediaTitle || '',
                mediaType: sourceData.mediaType || 'audio',
                timestamp: sourceData.timestamp ?? null,
                contextSentence: sourceData.contextSentence || '',
                subtitleIndex: sourceData.subtitleIndex ?? null,
                screenshot: sourceData.screenshot || null,
            };

            if (srcIndex >= 0) {
                bookmark.sources[srcIndex] = newSource;
            } else {
                bookmark.sources.push(newSource);
            }
            bookmark.updatedAt = now;

            // 更新词的元信息（可能来自不同来源有更完整的数据）
            if (surface) bookmark.surface = surface;
            if (reading) bookmark.reading = reading;
            if (meaning) bookmark.meaning = meaning;
            if (level) bookmark.level = level;
            if (type) bookmark.type = type;
        } else {
            // 新建书签
            isNew = true;
            bookmark = {
                id: _generateId(word),
                word,
                surface: surface || word,
                reading: reading || '',
                meaning: meaning || '',
                level: level || '',
                type: type || 'word',
                sources: [{
                    source_id: sourceData.source_id || '',
                    mediaTitle: sourceData.mediaTitle || '',
                    mediaType: sourceData.mediaType || 'audio',
                    timestamp: sourceData.timestamp ?? null,
                    contextSentence: sourceData.contextSentence || '',
                    subtitleIndex: sourceData.subtitleIndex ?? null,
                    screenshot: sourceData.screenshot || null,
                }],
                createdAt: now,
                updatedAt: now,
            };
        }

        // 持久化到 IndexedDB
        try {
            await _dbPut(bookmark);
            _cache.set(word, bookmark);
            _log(`[Wordbook] ${isNew ? '新增' : '更新'}收藏: ${word}`);

            // 派发事件
            _dispatchEvent('wordbook:changed', { word, bookmark });
            if (isNew) {
                _dispatchEvent('wordbook:added', { word, bookmark });
            }
        } catch (err) {
            console.error('[Wordbook] addBookmark 持久化失败:', err);
        }

        return bookmark;
    }

    /**
     * 移除整个书签条目（按原型词）
     * @param {string} word - 原型词
     */
    async function removeBookmark(word) {
        const bookmark = _cache.get(word);
        if (!bookmark) return;

        if (!_db) await _ready;

        try {
            await _dbDelete(bookmark.id);
            _cache.delete(word);
            _log(`[Wordbook] 移除收藏: ${word}`);

            _dispatchEvent('wordbook:changed', { word, bookmark: null });
            _dispatchEvent('wordbook:removed', { word });
        } catch (err) {
            console.error('[Wordbook] removeBookmark 失败:', err);
        }
    }

    /**
     * 移除某个来源。若移除后 sources 为空，则删除整个条目。
     * @param {string} word - 原型词
     * @param {string} mediaTitle - 媒体标题
     */
    async function removeSource(word, mediaTitle) {
        const bookmark = _cache.get(word);
        if (!bookmark) return;

        const beforeLen = bookmark.sources.length;
        bookmark.sources = bookmark.sources.filter(s => s.mediaTitle !== mediaTitle);

        if (bookmark.sources.length === beforeLen) return; // 无变化

        if (bookmark.sources.length === 0) {
            // 没有来源了，删除整个条目
            await removeBookmark(word);
            return;
        }

        bookmark.updatedAt = Date.now();

        try {
            await _dbPut(bookmark);
            _log(`[Wordbook] 移除来源: ${mediaTitle} (词: ${word})`);
            _dispatchEvent('wordbook:changed', { word, bookmark });
        } catch (err) {
            console.error('[Wordbook] removeSource 持久化失败:', err);
        }
    }

    /**
     * 获取全部书签（从内存缓存）
     * @returns {Object[]}
     */
    function getAllBookmarks() {
        return Array.from(_cache.values());
    }

    /**
     * 获取指定原型词的书签
     * @param {string} word
     * @returns {Object|null}
     */
    function getBookmark(word) {
        return _cache.get(word) || null;
    }

    /**
     * 获取统计信息
     * @returns {{ total: number, byLevel: Object, byType: Object, byMediaType: Object }}
     */
    function getStats() {
        const stats = {
            total: _cache.size,
            byLevel: {},
            byType: {},
            byMediaType: {},
        };

        _cache.forEach((bookmark) => {
            // 按等级统计
            const level = bookmark.level || 'unknown';
            stats.byLevel[level] = (stats.byLevel[level] || 0) + 1;

            // 按类型统计
            const type = bookmark.type || 'word';
            stats.byType[type] = (stats.byType[type] || 0) + 1;

            // 按媒体类型统计（去重：一个词可能来自多种媒体类型）
            const seenMediaTypes = new Set();
            bookmark.sources.forEach(s => {
                const mt = s.mediaType || 'audio';
                if (!seenMediaTypes.has(mt)) {
                    seenMediaTypes.add(mt);
                    stats.byMediaType[mt] = (stats.byMediaType[mt] || 0) + 1;
                }
            });
        });

        return stats;
    }

    /**
     * 导出为 CSV 字符串
     * 列: 单词, 表层形, 读音, 释义, 等级, 类型, 来源数, 来源列表, 收藏时间
     * @returns {string}
     */
    function exportCSV() {
        const BOM = '\uFEFF';
        const header = '单词,表层形,读音,释义,等级,类型,来源数,来源列表,收藏时间\n';

        const rows = getAllBookmarks().map(b => {
            const sourceList = b.sources.map(s => {
                let desc = s.mediaTitle || '';
                if (s.timestamp !== null) {
                    desc += ` (${_formatTimestamp(s.timestamp)})`;
                }
                return desc;
            }).join('; ');

            const fields = [
                b.word,
                b.surface,
                b.reading,
                b.meaning,
                b.level,
                b.type,
                String(b.sources.length),
                sourceList,
                new Date(b.createdAt).toLocaleString(),
            ];

            return fields.map(_csvEscape).join(',');
        }).join('\n');

        return BOM + header + rows;
    }

    /**
     * 导出为 Anki 兼容的 TSV 字符串
     * 列: 单词\t读音\t释义\t等级\t类型\t例句\t来源
     * 例句取第一个来源的 contextSentence
     * @returns {string}
     */
    function exportAnki() {
        const rows = getAllBookmarks().map(b => {
            const primarySource = b.sources[0] || {};
            const contextSentence = primarySource.contextSentence || '';
            const mediaTitle = primarySource.mediaTitle || '';

            const fields = [
                b.word,
                b.reading,
                b.meaning,
                b.level,
                b.type,
                contextSentence,
                mediaTitle,
            ];

            return fields.map(_ankiEscape).join('\t');
        }).join('\n');

        return rows;
    }

    /**
     * 返回已收藏单词的 Set，用于快速过滤
     * @returns {Set<string>}
     */
    function getBookmarkedWordSet() {
        return new Set(_cache.keys());
    }

    // ============================================================
    // 内部工具函数
    // ============================================================

    /**
     * 生成书签唯一 ID
     */
    function _generateId(word) {
        return `wb_${word}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    }

    /**
     * CSV 字段转义
     */
    function _csvEscape(value) {
        const str = String(value ?? '');
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
            return '"' + str.replace(/"/g, '""') + '"';
        }
        return str;
    }

    /**
     * Anki TSV 字段转义（替换制表符和换行符）
     */
    function _ankiEscape(value) {
        return String(value ?? '')
            .replace(/\t/g, ' ')
            .replace(/\n/g, '<br>');
    }

    /**
     * 毫秒时间戳格式化为 mm:ss
     */
    function _formatTimestamp(ms) {
        if (ms == null) return '';
        const totalSec = Math.floor(ms / 1000);
        const min = Math.floor(totalSec / 60);
        const sec = totalSec % 60;
        return `${min}:${String(sec).padStart(2, '0')}`;
    }

    // ============================================================
    // 挂载到 window 并自动初始化
    // ============================================================

    export const Wordbook = {
        init,
        isBookmarked,
        addBookmark,
        removeBookmark,
        removeSource,
        getAllBookmarks,
        getBookmark,
        getStats,
        exportCSV,
        exportAnki,
        getBookmarkedWordSet,
        updateDashboard,
        refresh: async function() {
            _cache.clear();
            await _loadAllFromDB();
        },
        _ready,
    };

    // 注意：init() 已在上面通过 _ready = init() 自动调用

    // ============================================================
    // 单词本 UI 逻辑（Dashboard + 模态框）
    // ============================================================

    /**
     * 更新设置面板中的 Dashboard
     */
    function updateDashboard() {
        const statsEl = document.getElementById('wordbook-dashboard-stats');
        if (!statsEl) return;

        const stats = getStats();
        if (stats.total === 0) {
            statsEl.innerHTML = '<div style="text-align:center; color:var(--text-tertiary); font-size:13px; padding:10px 0;">还没有收藏任何词汇</div>';
            return;
        }

        // 统计信息
        const mediaTypeIcons = { video: '🎬', audio: '🎵', text: '📄' };
        const mediaTypeStats = Object.entries(stats.byMediaType).map(([type, count]) =>
            `${mediaTypeIcons[type] || '📄'} ${count}`
        ).join('  ');

        const levelStats = Object.entries(stats.byLevel)
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([level, count]) => `${level}: ${count}`)
            .join('  ');

        statsEl.innerHTML = `
            <div>
                <div>总计 <strong>${stats.total}</strong> 词  |  ${mediaTypeStats}</div>
                ${levelStats ? `<div style="margin-top:4px;">${levelStats}</div>` : ''}
            </div>
        `;

        // 最近收藏（如果容器存在）
        const recentEl = document.getElementById('wordbook-dashboard-recent');
        if (!recentEl) return;

        const allBookmarks = getAllBookmarks()
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, 10);

        recentEl.innerHTML = allBookmarks.map(b => {
            const sourceIcon = b.sources[0] ? (mediaTypeIcons[b.sources[0].mediaType] || '📄') : '📄';
            const sourceTitle = b.sources[0]?.mediaTitle || '';
            return `<div class="wordbook-recent-item">
                <span><strong>${b.word}</strong> <span style="color:var(--text-tertiary);">${b.reading}</span></span>
                <span style="color:var(--text-tertiary);">${sourceIcon} ${sourceTitle}</span>
            </div>`;
        }).join('');
    }

    /**
     * 打开单词本模态框
     */
    export const openWordbookModal = function() {
        const overlay = document.getElementById('wordbook-modal-overlay');
        if (!overlay) return;
        overlay.classList.add('visible');
        renderWordbookList();
    };

    /**
     * 关闭单词本模态框
     */
    export const closeWordbookModal = function() {
        const overlay = document.getElementById('wordbook-modal-overlay');
        if (overlay) overlay.classList.remove('visible');
    };

    /**
     * 渲染单词本列表
     */
    function renderWordbookList(filter) {
        const listEl = document.getElementById('wordbook-modal-list');
        const footerEl = document.getElementById('wordbook-modal-footer');
        if (!listEl) return;

        let bookmarks = getAllBookmarks();

        // 应用筛选
        if (filter) {
            if (filter.search) {
                const q = filter.search.toLowerCase();
                bookmarks = bookmarks.filter(b =>
                    b.word.toLowerCase().includes(q) ||
                    b.reading.toLowerCase().includes(q) ||
                    b.meaning.toLowerCase().includes(q)
                );
            }
            if (filter.type) {
                bookmarks = bookmarks.filter(b => b.type === filter.type);
            }
            if (filter.level) {
                bookmarks = bookmarks.filter(b => b.level === filter.level);
            }
        }

        // 按收藏时间倒序
        bookmarks.sort((a, b) => b.createdAt - a.createdAt);

        if (bookmarks.length === 0) {
            listEl.innerHTML = '<div class="wordbook-empty">没有找到匹配的词汇</div>';
        } else {
            const mediaTypeIcons = { video: '🎬', audio: '🎵', text: '📄' };
            listEl.innerHTML = bookmarks.map(b => {
                const sourcesHtml = b.sources.map(s => {
                    const icon = mediaTypeIcons[s.mediaType] || '📄';
                    const time = s.timestamp != null ? ` (${_formatTimestamp(s.timestamp)})` : '';
                    const context = s.contextSentence ? ` "${s.contextSentence.substring(0, 30)}${s.contextSentence.length > 30 ? '...' : ''}"` : '';
                    return `<div class="wordbook-item-source">
                        <span class="wordbook-source-icon">${icon}</span>
                        <span>${s.mediaTitle}${time}</span>
                        ${context ? `<span style="color:var(--text-tertiary);font-style:italic;">${context}</span>` : ''}
                    </div>`;
                }).join('');

                const typeLabels = { 'word': '单词', 'phrase': '词组', 'grammar': '语法', 'structure': '语法' };
                const typeLabel = typeLabels[b.type] || b.type;

                return `<div class="wordbook-item" data-word="${b.word}">
                    <div class="wordbook-item-header">
                        <div>
                            <span class="wordbook-item-word">${b.word}</span>
                            ${b.reading ? `<span class="wordbook-item-reading">${b.reading}</span>` : ''}
                        </div>
                        <div style="display:flex;gap:4px;align-items:center;">
                            <span style="font-size:10px;padding:2px 6px;border-radius:10px;background:#e0e7ff;color:#4f46e5;font-weight:600;">${typeLabel}</span>
                            ${b.level ? `<span style="font-size:10px;padding:2px 6px;border-radius:10px;background:#f3f4f6;color:#6b7280;font-weight:600;">${b.level}</span>` : ''}
                            <button class="wordbook-remove-btn" data-remove-word="${b.word}" title="移除收藏">✕</button>
                        </div>
                    </div>
                    <div class="wordbook-item-meaning">${(b.meaning || '暂无释义').replace(/\n/g, '<br>')}</div>
                    ${b.sources.length > 0 ? `<div class="wordbook-item-sources">${sourcesHtml}</div>` : ''}
                </div>`;
            }).join('');
        }

        // CSP 兼容：事件委托替代 onclick
        listEl.querySelectorAll('[data-remove-word]').forEach(btn => {
            btn.addEventListener('click', () => {
                const word = btn.getAttribute('data-remove-word');
                if (word) removeWordbookItem(word);
            });
        });

        // 底部统计
        if (footerEl) {
            footerEl.innerHTML = `<span>共 ${bookmarks.length} 词</span><span>总计 ${getStats().total} 词已收藏</span>`;
        }
    }

    /**
     * 筛选单词本列表
     */
    export const filterWordbookList = function() {
        const searchInput = document.getElementById('wordbook-search-input');
        const typeSelect = document.getElementById('wordbook-filter-type');
        const levelSelect = document.getElementById('wordbook-filter-level');

        renderWordbookList({
            search: searchInput?.value?.trim() || '',
            type: typeSelect?.value || '',
            level: levelSelect?.value || '',
        });
    };

    /**
     * 移除单词本中的词条
     */
    export const removeWordbookItem = async function(word) {
        if (!confirm(`确定要移除「${word}」吗？`)) return;
        await removeBookmark(word);
        renderWordbookList();
        updateDashboard();
        // 同步知识点列表
        if (window._syncStudylistBookmarkState) {
            window._syncStudylistBookmarkState(word);
        }
    };

    /**
     * 导出单词本
     */
    export const exportWordbook = function(format) {
        let content, filename, mimeType;
        if (format === 'csv') {
            content = exportCSV();
            filename = `wordbook_${new Date().toISOString().slice(0, 10)}.csv`;
            mimeType = 'text/csv;charset=utf-8';
        } else {
            content = exportAnki();
            filename = `wordbook_${new Date().toISOString().slice(0, 10)}.txt`;
            mimeType = 'text/plain;charset=utf-8';
        }

        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
    };

    // 监听 wordbook 变更事件，自动更新 Dashboard
    document.addEventListener('wordbook:changed', () => {
        updateDashboard();
    });

    // 页面加载后初始化 Dashboard
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            setTimeout(updateDashboard, 500);
        });
    } else {
        // DOM 已就绪（脚本在 body 底部加载时的情况）
        setTimeout(updateDashboard, 500);
    }

// === 过渡期 window 挂载（Phase 2-6 保留，Phase 7 删除 shared/ 后移除）===
// 原因：shared/ 下的 study-list.js / player-app.js 仍以 window.Wordbook 引用。
window.Wordbook = Wordbook;
window.openWordbookModal = openWordbookModal;
window.closeWordbookModal = closeWordbookModal;
window.filterWordbookList = filterWordbookList;
window.removeWordbookItem = removeWordbookItem;
window.exportWordbook = exportWordbook;
