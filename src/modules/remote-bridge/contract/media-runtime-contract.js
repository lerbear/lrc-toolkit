/**
 * @fileoverview MediaRuntimeContract 契约动作集定义
 *
 * 与平台无关的播放控制动作集。任何平台 Runtime 须实现全部动作；
 * 确实无法支持的动作返回 {status:'unsupported'} 而非省略。
 *
 * 对应 design.md §2.2.2 MediaRuntimeContract。
 * 动作集须覆盖 spec §6.1 全部 11 个动作 + 状态事件 + 契约版本号。
 * 不出现 playVideo/postMessage/aid/cid 等平台专有词（spec §5.1.1 规则 3）。
 */

/**
 * 契约版本号。当动作集或事件结构发生不兼容变更时递增。
 * @type {string}
 */
export const CONTRACT_VERSION = 'v1';

/**
 * 契约动作集名称枚举，用于校验 Runtime 实现完整性。
 * @type {readonly string[]}
 */
export const CONTRACT_ACTIONS = Object.freeze([
  'getMetadata',
  'getTranscript',
  'getCurrentSubtitle',
  'getCurrentTime',
  'getDuration',
  'play',
  'pause',
  'seek',
  'setPlaybackRate',
  'captureFrame',
  'attach',
  'detach',
  'onEvent',
]);

/**
 * 契约状态事件类型枚举。
 * @type {readonly string[]}
 */
export const CONTRACT_EVENTS = Object.freeze([
  'ready',
  'disconnect',
  'timeupdate',
  'subtitleReady',
  'degrade',
]);

/**
 * @interface MediaRuntimeContract
 *
 * 与平台无关的远程媒体运行时契约。任何平台 Runtime 须实现全部动作。
 *
 * 前置条件：attach 成功并收到 ready 事件后，控制动作方可正常返回 ok；
 *   未就绪时返回 notReady 或排队。
 * 后置条件：detach 后所有动作返回 error，事件流终止；
 *   play/pause 幂等；seek 超范围截断至 [0, duration]。
 * 异常映射：notReady→上层显示加载态；timeout→触发 disconnect 检测；
 *   unsupported→对应功能禁用；degraded→降级 UI。
 *
 * @property {string} contractVersion - 契约版本号
 * @property {PlatformId} platform - 平台标识
 *
 * @function getMetadata
 * @returns {Promise<ActionResult<MediaMetadata>>}
 *
 * @function getTranscript
 * @param {string} [versionId] - 指定版本，缺省返回默认/首选版本
 * @returns {Promise<ActionResult<NormalizedTranscript | { noSubtitle: true }>>}
 *
 * @function getCurrentSubtitle
 * @returns {Promise<ActionResult<TranscriptCue | null>>}
 *
 * @function getCurrentTime
 * @returns {Promise<ActionResult<number>>} - 秒，≤50ms 返回
 *
 * @function getDuration
 * @returns {Promise<ActionResult<number>>}
 *
 * @function play
 * @returns {Promise<ActionResult>} - 幂等
 *
 * @function pause
 * @returns {Promise<ActionResult>} - 幂等
 *
 * @function seek
 * @param {number} timeSeconds - 超范围截断至 [0, duration]
 * @returns {Promise<ActionResult>}
 *
 * @function setPlaybackRate
 * @param {number} rate - 须为正数
 * @returns {Promise<ActionResult>}
 *
 * @function captureFrame
 * @returns {Promise<ActionResult<ImageData | { unsupported: true }>>}
 *
 * @function attach
 * @param {HostingDescriptor} hostingDescriptor
 * @returns {Promise<ActionResult>}
 *
 * @function detach
 * @returns {Promise<void>}
 *
 * @function onEvent
 * @param {(event: RuntimeEvent) => void} listener
 * @returns {() => void} - 取消订阅函数
 */

/**
 * 校验给定对象是否实现了 MediaRuntimeContract 全部动作。
 * 用于 Runtime 注册前的完整性检查，避免遗漏动作导致上层分支报错。
 * @param {Object} obj - 待校验对象
 * @returns {{ valid: boolean } | { valid: false; missing: string[] }}
 */
export function validateContractImplementation(obj) {
  const missing = CONTRACT_ACTIONS.filter((action) => typeof obj[action] !== 'function');
  if (missing.length > 0) {
    return { valid: false, missing };
  }
  return { valid: true };
}