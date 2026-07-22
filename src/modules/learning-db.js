// ============================================================
// learning-db.js - 学习数据层（配对 / 记录 / 句柄 / 缓存）
// ============================================================
// 设计文档：DATA_MODEL.md
// 独立 DB（lrc-toolkit-learning），与 wordbook DB 解耦，互不影响。
// 提供 4 个 store 的 CRUD、source_id 生成、TTL 清理。
// ============================================================

export const DB_NAME = 'lrc-toolkit-learning';
export const DB_VERSION = 1;

export const STORES = Object.freeze({
    PAIRINGS:    'pairings',
    RECORDS:     'records',
    HANDLES:     'handles',
    PARSED_CUES: 'parsed_cues',
});

export const SOURCE_TYPES = Object.freeze({
    YOUTUBE:   'youtube',
    BILIBILI:  'bilibili',
    LOCAL:     'local',
    OPENLIST:  'openlist',
    NETEASE:   'netease',
    QQMUSIC:   'qqmusic',
    KUGOU:     'kugou',
});

let _db = null;
let _initPromise = null;

// ============================================================
// DB 打开 / 升级
// ============================================================

function _openDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (e) => {
            const db = e.target.result;

            if (!db.objectStoreNames.contains(STORES.PAIRINGS)) {
                const s = db.createObjectStore(STORES.PAIRINGS, { keyPath: 'pairing_id' });
                s.createIndex('source_type,source_id', ['source_type', 'source_id'], { unique: true });
                s.createIndex('source_id', 'source_id', { unique: false });
                s.createIndex('updated_at', 'updated_at', { unique: false });
            }

            if (!db.objectStoreNames.contains(STORES.RECORDS)) {
                const s = db.createObjectStore(STORES.RECORDS, { keyPath: 'source_id' });
                s.createIndex('last_played_at', 'last_played_at', { unique: false });
            }

            if (!db.objectStoreNames.contains(STORES.HANDLES)) {
                const s = db.createObjectStore(STORES.HANDLES, { keyPath: 'handle_id' });
                s.createIndex('file_hash', 'file_hash', { unique: true });
                s.createIndex('kind', 'kind', { unique: false });
                s.createIndex('last_verified_at', 'last_verified_at', { unique: false });
            }

            if (!db.objectStoreNames.contains(STORES.PARSED_CUES)) {
                const s = db.createObjectStore(STORES.PARSED_CUES, { keyPath: 'cue_cache_id' });
                s.createIndex('last_accessed_at', 'last_accessed_at', { unique: false });
                s.createIndex('parsed_at', 'parsed_at', { unique: false });
            }
        };

        request.onsuccess = (e) => resolve(e.target.result);
        request.onerror = (e) => reject(e.target.error);
        request.onblocked = () => reject(new Error('DB open blocked (close other tabs)'));
    });
}

export async function init() {
    if (_db) return _db;
    if (_initPromise) return _initPromise;
    _initPromise = _openDB().then((db) => {
        _db = db;
        _db.onversionchange = () => {
            _db.close();
            _db = null;
            _initPromise = null;
        };
        return _db;
    });
    return _initPromise;
}

async function _getDb() {
    if (!_db) await init();
    return _db;
}

// ============================================================
// 事务辅助
// ============================================================

function _tx(db, storeName, mode = 'readonly') {
    return db.transaction(storeName, mode).objectStore(storeName);
}

function _req(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

// ============================================================
// source_id 生成
// ============================================================

/**
 * 计算本地文件的内容指纹。
 * 取前 1MB + 文件大小做 SHA-256，毫秒级完成。
 * 截断到 32 字符（128 bit）足够防碰撞，体积小。
 */
export async function computeFileHash(file) {
    const SAMPLE_SIZE = 1 * 1024 * 1024;
    const sample = file.size > SAMPLE_SIZE ? file.slice(0, SAMPLE_SIZE) : file;
    const buf = await sample.arrayBuffer();
    const hashBuf = await crypto.subtle.digest('SHA-256', buf);

    const sizeBytes = new Uint8Array(new BigUint64Array([BigInt(file.size)]).buffer);
    const combined = new Uint8Array(hashBuf.byteLength + sizeBytes.byteLength);
    combined.set(new Uint8Array(hashBuf), 0);
    combined.set(sizeBytes, hashBuf.byteLength);
    const finalBuf = await crypto.subtle.digest('SHA-256', combined);

    const hex = [...new Uint8Array(finalBuf)]
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    return 'local:' + hex.slice(0, 32);
}

export function makeSourceId(type, id) {
    const prefix = {
        [SOURCE_TYPES.YOUTUBE]:  'yt:',
        [SOURCE_TYPES.BILIBILI]: 'bili:',
        [SOURCE_TYPES.LOCAL]:    'local:',
        [SOURCE_TYPES.OPENLIST]: 'openlist:',
        [SOURCE_TYPES.NETEASE]:  'netease:',
        [SOURCE_TYPES.QQMUSIC]:  'qqmusic:',
        [SOURCE_TYPES.KUGOU]:    'kugou:',
    }[type];
    if (!prefix) throw new Error(`Unknown source type: ${type}`);
    return prefix + id;
}

/**
 * 字幕文本内容 hash（用作 parsed_cues 的主键）
 */
export async function computeSubtitleHash(text) {
    const buf = new TextEncoder().encode(text);
    const hashBuf = await crypto.subtle.digest('SHA-256', buf);
    return [...new Uint8Array(hashBuf)]
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 32);
}

// ============================================================
// pairings CRUD
// ============================================================

export async function putPairing(pairing) {
    const db = await _getDb();
    const now = Math.floor(Date.now() / 1000);
    const record = {
        created_at: now,
        ...pairing,
        updated_at: now,
    };
    await _req(_tx(db, STORES.PAIRINGS, 'readwrite').put(record));
    return record;
}

export async function getPairing(source_id) {
    const db = await _getDb();
    const idx = _tx(db, STORES.PAIRINGS).index('source_id');
    return _req(idx.get(source_id));
}

export async function getPairingByTypeAndId(source_type, source_id) {
    const db = await _getDb();
    const idx = _tx(db, STORES.PAIRINGS).index('source_type,source_id');
    return _req(idx.get([source_type, source_id]));
}

export async function listPairings({ limit = 100, offset = 0 } = {}) {
    const db = await _getDb();
    const idx = _tx(db, STORES.PAIRINGS).index('updated_at');
    const all = await _req(idx.getAll());
    all.sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
    return all.slice(offset, offset + limit);
}

export async function deletePairing(pairing_id) {
    const db = await _getDb();
    await _req(_tx(db, STORES.PAIRINGS, 'readwrite').delete(pairing_id));
}

// ============================================================
// records CRUD
// ============================================================

export async function putRecord(record) {
    const db = await _getDb();
    const now = Math.floor(Date.now() / 1000);
    const existing = await _req(_tx(db, STORES.RECORDS).get(record.source_id));
    const merged = {
        first_played_at: now,
        play_count: 0,
        ...existing,
        ...record,
        last_played_at: now,
    };
    merged.play_count = (existing?.play_count || 0) + (record.increment_play ? 1 : 0);
    delete merged.increment_play;
    await _req(_tx(db, STORES.RECORDS, 'readwrite').put(merged));
    return merged;
}

export async function getRecord(source_id) {
    const db = await _getDb();
    return _req(_tx(db, STORES.RECORDS).get(source_id));
}

export async function listRecords({ limit = 100, offset = 0 } = {}) {
    const db = await _getDb();
    const idx = _tx(db, STORES.RECORDS).index('last_played_at');
    const all = await _req(idx.getAll());
    all.sort((a, b) => (b.last_played_at || 0) - (a.last_played_at || 0));
    return all.slice(offset, offset + limit);
}

export async function deleteRecord(source_id) {
    const db = await _getDb();
    await _req(_tx(db, STORES.RECORDS, 'readwrite').delete(source_id));
}

// ============================================================
// handles CRUD
// ============================================================

export async function putHandle(handle) {
    const db = await _getDb();
    const now = Math.floor(Date.now() / 1000);
    const record = {
        last_verified_at: now,
        ...handle,
    };
    await _req(_tx(db, STORES.HANDLES, 'readwrite').put(record));
    return record;
}

export async function getHandle(handle_id) {
    const db = await _getDb();
    return _req(_tx(db, STORES.HANDLES).get(handle_id));
}

export async function getHandleByHash(file_hash) {
    const db = await _getDb();
    const idx = _tx(db, STORES.HANDLES).index('file_hash');
    return _req(idx.get(file_hash));
}

export async function deleteHandle(handle_id) {
    const db = await _getDb();
    await _req(_tx(db, STORES.HANDLES, 'readwrite').delete(handle_id));
}

export async function touchHandleVerified(handle_id) {
    const db = await _getDb();
    const store = _tx(db, STORES.HANDLES, 'readwrite');
    const existing = await _req(store.get(handle_id));
    if (!existing) return null;
    existing.last_verified_at = Math.floor(Date.now() / 1000);
    await _req(store.put(existing));
    return existing;
}

// ============================================================
// parsed_cues CRUD
// ============================================================

export async function putParsedCues(cue_cache_id, format, cues) {
    const db = await _getDb();
    const now = Math.floor(Date.now() / 1000);
    const record = {
        cue_cache_id,
        format,
        cues,
        parsed_at: now,
        last_accessed_at: now,
    };
    await _req(_tx(db, STORES.PARSED_CUES, 'readwrite').put(record));
    return record;
}

export async function getParsedCues(cue_cache_id) {
    const db = await _getDb();
    const store = _tx(db, STORES.PARSED_CUES, 'readwrite');
    const record = await _req(store.get(cue_cache_id));
    if (record) {
        record.last_accessed_at = Math.floor(Date.now() / 1000);
        await _req(store.put(record));
    }
    return record;
}

export async function deleteParsedCues(cue_cache_id) {
    const db = await _getDb();
    await _req(_tx(db, STORES.PARSED_CUES, 'readwrite').delete(cue_cache_id));
}

export async function cleanExpiredCues(maxAgeDays = 30) {
    const db = await _getDb();
    const store = _tx(db, STORES.PARSED_CUES, 'readwrite');
    const idx = store.index('last_accessed_at');
    const threshold = Math.floor(Date.now() / 1000) - maxAgeDays * 86400;
    const expired = await _req(idx.getAll(IDBKeyRange.upperBound(threshold)));
    let deleted = 0;
    for (const item of expired) {
        await _req(store.delete(item.cue_cache_id));
        deleted++;
    }
    return deleted;
}

export async function clearAllParsedCues() {
    const db = await _getDb();
    await _req(_tx(db, STORES.PARSED_CUES, 'readwrite').clear());
    return true;
}

// ============================================================
// 批量清理 / 统计
// ============================================================

export async function clearAllRecords() {
    const db = await _getDb();
    await _req(_tx(db, STORES.RECORDS, 'readwrite').clear());
}

export async function clearAllPairings() {
    const db = await _getDb();
    const tx = db.transaction([STORES.PAIRINGS, STORES.RECORDS], 'readwrite');
    await _req(tx.objectStore(STORES.PAIRINGS).clear());
    await _req(tx.objectStore(STORES.RECORDS).clear());
}

export async function clearAllData() {
    const db = await _getDb();
    const tx = db.transaction(
        [STORES.PAIRINGS, STORES.RECORDS, STORES.HANDLES, STORES.PARSED_CUES],
        'readwrite'
    );
    await Promise.all([
        _req(tx.objectStore(STORES.PAIRINGS).clear()),
        _req(tx.objectStore(STORES.RECORDS).clear()),
        _req(tx.objectStore(STORES.HANDLES).clear()),
        _req(tx.objectStore(STORES.PARSED_CUES).clear()),
    ]);
}

export async function getStorageStats() {
    const db = await _getDb();
    const estimates = {};
    if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        estimates.quota = est.quota;
        estimates.usage = est.usage;
    }
    const counts = {};
    for (const name of Object.values(STORES)) {
        const store = _tx(db, name);
        counts[name] = await _req(store.count());
    }
    return { counts, ...estimates };
}

// ============================================================
// 高层辅助：寻找或创建 pairing（幂等）
// ============================================================

export async function findOrCreatePairing({ source_type, source_id, source_meta, video_ref, subtitle_ref }) {
    const existing = await getPairingByTypeAndId(source_type, source_id);
    if (existing) {
        const patch = {
            ...existing,
            source_meta: source_meta || existing.source_meta,
            video_ref: video_ref || existing.video_ref,
            subtitle_ref: subtitle_ref || existing.subtitle_ref,
        };
        return putPairing(patch);
    }
    const pairing_id = (globalThis.crypto?.randomUUID?.() ||
        'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            const v = c === 'x' ? r : (r & 0x3) | 0x8;
            return v.toString(16);
        }));
    return putPairing({ pairing_id, source_type, source_id, source_meta, video_ref, subtitle_ref });
}
