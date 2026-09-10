/**
 * port-token.js — 端口注入令牌常量
 *
 * 集中导出 Symbol.for 令牌，避免字符串键冲突。
 * 端口契约（PlaybackControlPort / LearningRecordPort）用这些令牌标识注入点，
 * 入口层创建适配器后经令牌注入到消费方（player/modules、ui-components）。
 *
 * 归层：shared（端口契约被 player/sidepanel/overlay 共同消费）
 * 边界：不 import player/sidepanel
 */

export const PLAYBACK_CONTROL_PORT = Symbol.for('PlaybackControlPort');
export const LEARNING_RECORD_PORT = Symbol.for('LearningRecordPort');