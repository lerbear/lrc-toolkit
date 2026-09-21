/**
 * @fileoverview RemoteBridgeCoordinator - 全流程编排器
 *
 * 编排"解析平台→取得 Runtime→创建 HostingContainer→加载来源→
 * 建立控制通道→（按需）取字幕→归一化→输出事件"全流程。
 *
 * 对应 design.md §2.1.3 状态机与 §2.2.2 RemoteBridgeCoordinator。
 */

import { RuntimeRegistry } from '../contract/runtime-registry.js';
import { YouTubeRuntime } from '../runtimes/youtube-runtime.js';
import { BilibiliRuntime } from '../runtimes/bilibili-runtime.js';
import { DegradationHandler } from '../permission/degradation-handler.js';

/**
 * @typedef {import('../contract/contract-types.js').HostingDescriptor} HostingDescriptor
 * @typedef {import('../contract/contract-types.js').RuntimeEvent} RuntimeEvent
 */

const HOST_TIMEOUT = 30000;

/**
 * 全流程编排器。
 */
export class RemoteBridgeCoordinator {
  /**
   * @param {Object} [options]
   * @param {RuntimeRegistry} [options.registry]
   * @param {DegradationHandler} [options.degradation]
   */
  constructor(options = {}) {
    this.registry = options.registry || new RuntimeRegistry();
    this.degradation = options.degradation || new DegradationHandler();

    if (this.registry.supportedPlatforms().length === 0) {
      this.registry.register('youtube', () => new YouTubeRuntime());
      this.registry.register('bilibili', () => new BilibiliRuntime());
    }

    /** @type {Object | null} */
    this._runtime = null;
    /** @type {'idle' | 'resolving' | 'ready' | 'degraded' | 'failed' | 'disconnected'} */
    this._phase = 'idle';
    /** @type {Set<(state: Object) => void>} */
    this._stateListeners = new Set();
  }

  /**
   * @param {Object} state
   */
  _emitState(state) {
    this._phase = state.phase;
    this._stateListeners.forEach((cb) => cb(state));
  }

  /**
   * 编排承载全流程。
   * @param {HostingDescriptor} descriptor
   * @returns {Promise<{ status: 'ok' } | { status: 'degraded'; mode: string; reason: string } | { status: 'failed'; reason: string }>}
   */
  async host(descriptor) {
    this._emitState({ phase: 'resolving' });

    const runtime = this.registry.get(descriptor.platform);
    if (!runtime) {
      this._emitState({ phase: 'failed', reason: `unsupportedPlatform:${descriptor.platform}` });
      return { status: 'failed', reason: `unsupportedPlatform:${descriptor.platform}` };
    }

    this._runtime = runtime;

    const runtimeOff = runtime.onEvent((event) => {
      if (event.type === 'degrade') {
        this._emitState({ phase: 'degraded', mode: event.mode, reason: event.reason });
      }
      if (event.type === 'disconnect') {
        this._emitState({ phase: 'disconnected', reason: event.reason });
      }
    });

    try {
      const result = await Promise.race([
        runtime.attach(descriptor),
        new Promise((_, reject) => setTimeout(() => reject(new Error('hostTimeout')), HOST_TIMEOUT)),
      ]);

      if (result.status === 'ok') {
        this._emitState({ phase: 'ready', runtime });
        return { status: 'ok' };
      }

      if (result.status === 'degraded') {
        const deg = this.degradation.evaluate(result);
        this._emitState({ phase: 'degraded', mode: deg.mode, reason: deg.reason || result.reason });
        return { status: 'degraded', mode: deg.mode, reason: deg.reason || result.reason };
      }

      this._emitState({ phase: 'failed', reason: result.reason || 'attachFailed' });
      return { status: 'failed', reason: result.reason || 'attachFailed' };
    } catch (err) {
      const deg = this.degradation.evaluate(err);
      if (deg.mode !== 'none') {
        this._emitState({ phase: 'degraded', mode: deg.mode, reason: deg.reason });
        return { status: 'degraded', mode: deg.mode, reason: deg.reason };
      }
      this._emitState({ phase: 'failed', reason: err.message || 'unknownError' });
      return { status: 'failed', reason: err.message || 'unknownError' };
    }
  }

  /**
   * 取得可用 Runtime。
   * @returns {Object | null}
   */
  getRuntime() {
    return (this._phase === 'ready' || this._phase === 'degraded') ? this._runtime : null;
  }

  /**
   * 订阅状态。
   * @param {(state: Object) => void} listener
   * @returns {() => void}
   */
  onState(listener) {
    this._stateListeners.add(listener);
    return () => this._stateListeners.delete(listener);
  }

  /**
   * 销毁。
   */
  destroy() {
    this._runtime?.detach();
    this._runtime = null;
    this._emitState({ phase: 'idle' });
  }
}