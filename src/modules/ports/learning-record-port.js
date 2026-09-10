/**
 * learning-record-port.js — 学习记录端口契约
 *
 * 定义 LearningRecordPort 抽象接口，解除 player.js 与 LearningDB 的直接耦合。
 * 消费方（media-loader 等）经此端口访问学习记录能力，不直接 import learning-db.js。
 *
 * 入口层（player.js）创建具体适配器（learning-db-adapter.js）注入此端口。
 *
 * 归层：shared（端口契约被 player/sidepanel/overlay 共同消费）
 * 边界：不 import player/sidepanel
 */

import { LEARNING_RECORD_PORT } from './port-token.js';

export { LEARNING_RECORD_PORT };

/**
 * @typedef {Object} SourceInfo
 * @property {string} source_type - 来源类型（'local'|'youtube'|'bilibili'|...）
 * @property {string} source_id - 来源唯一标识
 * @property {Object} [source_meta] - 来源元信息
 */

/**
 * @typedef {Object} Pairing
 * @property {string} pairing_id - 配对 ID
 * @property {string} source_type - 视频来源类型
 * @property {string} source_id - 视频来源 ID
 * @property {Object} source_meta - 视频元信息
 * @property {Object} video_ref - 视频引用
 * @property {Object} subtitle_ref - 字幕引用
 */

/**
 * @typedef {Object} LearningRecord
 * @property {string} source_id - 来源 ID
 * @property {Object} data - 记录数据
 */

/**
 * @typedef {Object} Handle
 * @property {string} handle_id - 句柄 ID
 * @property {string} file_hash - 文件哈希
 * @property {boolean} verified - 是否已验证
 */

/**
 * @typedef {Object} LearningRecordPort
 * @property {() => Promise<void>} init - 初始化数据库
 * @property {(opts: {source_type: string, source_id: string, source_meta?: Object, video_ref: Object, subtitle_ref: Object}) => Promise<Pairing>} findOrCreatePairing - 查找或创建配对
 * @property {(source_id: string) => Promise<Pairing|null>} getPairing - 获取配对
 * @property {(pairing: Pairing) => Promise<void>} putPairing - 写入配对
 * @property {(record: LearningRecord) => Promise<void>} putRecord - 写入记录
 * @property {(source_id: string) => Promise<LearningRecord|null>} getRecord - 获取记录
 * @property {(cue_cache_id: string, format: string, cues: Array) => Promise<void>} putParsedCues - 写入解析缓存
 * @property {(cue_cache_id: string) => Promise<{format: string, cues: Array}|null>} getParsedCues - 获取解析缓存
 * @property {(file: File|Blob) => Promise<string>} computeFileHash - 计算文件哈希
 * @property {(handle: Handle) => Promise<void>} putHandle - 写入句柄
 * @property {(file_hash: string) => Promise<Handle|null>} getHandleByHash - 按哈希获取句柄
 * @property {(type: string, id: string) => string} makeSourceId - 构造来源 ID
 * @property {Object} SOURCE_TYPES - 来源类型常量
 */

export const LEARNING_RECORD_PORT_METHODS = Object.freeze([
    'init',
    'findOrCreatePairing', 'getPairing', 'putPairing',
    'putRecord', 'getRecord',
    'putParsedCues', 'getParsedCues',
    'computeFileHash',
    'putHandle', 'getHandleByHash',
    'makeSourceId',
    'SOURCE_TYPES',
]);