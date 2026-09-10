/**
 * playback-control-port.js — 播放控制端口契约
 *
 * 定义 PlaybackControlPort 抽象接口，解除 player/modules 与 mediaEngine 的直接耦合。
 * 消费方（search-outline/subtitle-navigate/cc-overlay/card-management 等）经此端口
 * 访问播放控制能力，不直接 import media-engine.js。
 *
 * 入口层（player.js）创建具体适配器（media-engine-adapter.js）注入此端口。
 * overlay 入口可创建自己的适配器（overlay 专用 PlayerBridge 适配）注入同一契约。
 *
 * 归层：shared（端口契约被 player/sidepanel/overlay 共同消费）
 * 边界：不 import player/sidepanel
 */

import { PLAYBACK_CONTROL_PORT } from './port-token.js';

export { PLAYBACK_CONTROL_PORT };

/**
 * @typedef {Object} MediaMeta
 * @property {string|null} currentUrl - 当前加载的媒体 URL
 * @property {File|null} currentFile - 当前加载的文件对象
 * @property {string|null} currentBlobUrl - 当前 Blob URL（用于内存管理）
 * @property {string} mediaTitle - 媒体标题
 * @property {'none'|'native'|'youtube'} type - 媒体类型
 */

/**
 * @typedef {Object} PlaybackControlPort
 * @property {() => Promise<void>} play - 播放
 * @property {() => Promise<void>} pause - 暂停
 * @property {() => Promise<void>} togglePlay - 切换播放/暂停
 * @property {(time: number) => Promise<void>} seekTo - 跳转到指定时间（秒）
 * @property {(time: number) => Promise<void>} setCurrentTime - 设置当前时间（秒，同 seekTo 语义）
 * @property {() => number} getCurrentTime - 获取当前播放时间（秒），未初始化返回 0
 * @property {() => number} getDuration - 获取总时长（秒），未初始化返回 0
 * @property {() => boolean} isPaused - 是否暂停
 * @property {() => boolean} hasMedia - 是否已加载媒体
 * @property {(rate: number) => void} setPlaybackRate - 设置倍速
 * @property {() => number} getPlaybackRate - 获取倍速，未初始化返回 1
 * @property {(val: number) => void} setVolume - 设置音量（0-1）
 * @property {() => number} getVolume - 获取音量（0-1）
 * @property {(val: boolean) => void} setMuted - 设置静音
 * @property {() => boolean} isMuted - 是否静音
 * @property {(url: string, title: string, file?: File|null, autoplay?: boolean) => void} loadMedia - 加载媒体
 * @property {() => MediaMeta} getMediaMeta - 获取媒体元信息聚合
 * @property {() => HTMLVideoElement|HTMLAudioElement|null} getVideoElement - 获取底层 video/audio 元素
 * @property {(url: string|null) => void} setBlobUrl - 设置当前 Blob URL（用于内存管理）
 * @property {() => string|null} getBlobUrl - 获取当前 Blob URL
 * @property {() => void} stop - 停止播放并清理
 * @property {(callback: (state: {paused: boolean, currentTime: number, duration: number}) => void) => () => void} subscribe - 订阅播放状态变化，返回取消订阅函数
 */

export const PLAYBACK_CONTROL_PORT_METHODS = Object.freeze([
    'play', 'pause', 'togglePlay',
    'seekTo', 'setCurrentTime',
    'getCurrentTime', 'getDuration', 'isPaused', 'hasMedia',
    'setPlaybackRate', 'getPlaybackRate',
    'setVolume', 'getVolume', 'setMuted', 'isMuted',
    'loadMedia', 'getMediaMeta', 'getVideoElement',
    'setBlobUrl', 'getBlobUrl',
    'stop', 'subscribe',
]);