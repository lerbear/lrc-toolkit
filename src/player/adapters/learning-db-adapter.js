/**
 * learning-db-adapter.js — LearningDB 端口适配器
 *
 * 将 LearningDB 包装为 LearningRecordPort 契约实现。
 * 入口层（player.js）创建适配器后注入到消费方（media-loader 等）。
 *
 * 归层：player/adapters（仅 player 消费，包装 LearningDB 集成）
 * 边界：不 import sidepanel，不修改 LearningDB 对外接口
 */

import { LEARNING_RECORD_PORT } from '../../modules/ports/port-token.js';
import { SOURCE_TYPES } from '../../modules/learning-db.js';

/**
 * 创建 LearningDB 端口适配器。
 * @param {Object} LearningDB - learning-db 模块命名空间（含全部 export 的方法）
 * @returns {LearningRecordPort}
 */
export function createLearningDBAdapter(LearningDB) {
    return {
        [LEARNING_RECORD_PORT]: true,

        async init() {
            return LearningDB.init();
        },

        async findOrCreatePairing(opts) {
            return LearningDB.findOrCreatePairing(opts);
        },

        async getPairing(source_id) {
            return LearningDB.getPairing(source_id);
        },

        async putPairing(pairing) {
            return LearningDB.putPairing(pairing);
        },

        async putRecord(record) {
            return LearningDB.putRecord(record);
        },

        async getRecord(source_id) {
            return LearningDB.getRecord(source_id);
        },

        async putParsedCues(cue_cache_id, format, cues) {
            return LearningDB.putParsedCues(cue_cache_id, format, cues);
        },

        async getParsedCues(cue_cache_id) {
            return LearningDB.getParsedCues(cue_cache_id);
        },

        async computeFileHash(file) {
            return LearningDB.computeFileHash(file);
        },

        async putHandle(handle) {
            return LearningDB.putHandle(handle);
        },

        async getHandleByHash(file_hash) {
            return LearningDB.getHandleByHash(file_hash);
        },

        makeSourceId(type, id) {
            return LearningDB.makeSourceId(type, id);
        },

        SOURCE_TYPES,
    };
}