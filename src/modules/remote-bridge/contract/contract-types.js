/**
 * @fileoverview Remote Source Bridge 契约类型定义
 *
 * 与平台无关的类型契约。以 JSDoc @typedef 标注，作为设计契约与
 * JSDoc 检查依据，不强制编译（项目为纯 JS）。
 *
 * 对应 design.md §2.2.2 接口签名与 §2.3.2 数据模型。
 */

/**
 * 支持的远程平台标识。
 * @typedef {('youtube' | 'bilibili')} PlatformId
 */

/**
 * 动作执行结果状态。
 * - ok：成功
 * - notReady：承载未就绪（attach 未完成或已断开）
 * - timeout：动作超时（控制 ≤300ms / getCurrentTime ≤50ms / 字幕 ≤3s）
 * - unsupported：平台不支持该动作（不省略，显式返回）
 * - degraded：降级模式下该动作不可用或受限
 * - error：执行错误（含 reason）
 * @typedef {('ok' | 'notReady' | 'timeout' | 'unsupported' | 'degraded' | 'error')} ActionResultStatus
 */

/**
 * 动作执行结果。
 * @template T
 * @typedef {Object} ActionResult
 * @property {ActionResultStatus} status
 * @property {T} [result] - 成功时的返回值
 * @property {string} [reason] - 失败/降级时的原因说明
 */

/**
 * Runtime 状态事件。
 * @typedef {Object} RuntimeEvent
 * @property {('ready' | 'disconnect' | 'timeupdate' | 'subtitleReady' | 'degrade')} type
 * @property {number} [currentTime] - timeupdate 事件携带
 * @property {string} [reason] - disconnect/degrade 事件携带
 * @property {('controlOnly' | 'hostFailed')} [mode] - degrade 事件携带
 * @property {string[]} [versions] - subtitleReady 事件携带可用版本 ID
 */

/**
 * 视频引用。YouTube 用 videoId；哔哩哔哩用 bvid/avid，解析后填充 resolvedAid/resolvedBvid/resolvedCid。
 * @typedef {Object} VideoRef
 * @property {string} [videoId] - YouTube 视频 ID
 * @property {string} [bvid] - 哔哩哔哩 BV 号
 * @property {string} [avid] - 哔哩哔哩 AV 号
 * @property {number} [cid] - 哔哩哔哩 cid（已知时直接传入）
 * @property {number} [resolvedAid] - 解析得到的 aid
 * @property {string} [resolvedBvid] - 解析得到的 bvid
 * @property {number} [resolvedCid] - 解析得到的 cid
 */

/**
 * 承载容器选项。
 * @typedef {Object} HostingOptions
 * @property {string} [sandbox] - iframe sandbox 属性，默认 'allow-scripts allow-same-origin allow-presentation'
 * @property {boolean} [hidden] - 是否隐藏承载容器，默认 true（无感承载）
 * @property {string} [maskCss] - 屏蔽来源页面原生 UI 的 CSS
 * @property {string[]} [subtitleStrategy] - 字幕获取策略优先级，如 ['webRequest','apiChain','debugger']
 */

/**
 * 承载描述符。一次承载请求的唯一描述。
 * @typedef {Object} HostingDescriptor
 * @property {PlatformId} platform
 * @property {VideoRef} videoRef
 * @property {HostingOptions} [options]
 */

/**
 * 单句字幕。
 * @typedef {Object} TranscriptCue
 * @property {number} start - 起始时间（秒，精度毫秒，>=0）
 * @property {number} end - 结束时间（秒，end>start）
 * @property {string} text - 纯文本（已剥离脚本/HTML）
 * @property {string} versionId - 所属版本 ID
 */

/**
 * 一个语言/版本的字幕。
 * @typedef {Object} TranscriptVersion
 * @property {string} versionId - 唯一版本标识，如 'ja-manual'/'zh-Hans-asr'/'ai-zh'
 * @property {string} language - 语言代码
 * @property {string} kind - 类型，如 'manual'/'asr'/'translation'
 * @property {TranscriptCue[]} cues
 */

/**
 * 归一化字幕顶层。
 * @typedef {Object} NormalizedTranscript
 * @property {PlatformId} platform
 * @property {TranscriptVersion[]} versions
 * @property {string} contractVersion - 契约版本号
 */

/**
 * 章节信息。
 * @typedef {Object} Chapter
 * @property {string} title
 * @property {number} startSeconds
 */

/**
 * 可用字幕版本概览。供 getTranscript 指定与上层切换。
 * @typedef {Object} VersionSummary
 * @property {string} versionId
 * @property {string} language
 * @property {string} kind
 * @property {string} name - 展示名
 */

/**
 * 媒体元数据。
 * @typedef {Object} MediaMetadata
 * @property {string} title
 * @property {number} duration - 秒，就绪后可得
 * @property {string} [coverUrl]
 * @property {Chapter[]} [chapters]
 * @property {VersionSummary[]} [subtitleVersions]
 */

export {};