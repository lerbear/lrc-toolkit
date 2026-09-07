/**
 * @fileoverview RuntimeRegistry - 平台注册与查找
 *
 * 平台→Runtime 工厂注册表。新增平台仅需
 *   register('netflix', () => new NetflixRuntime())
 * 上层经 get(platform) 取得实例。
 *
 * 对应 design.md §2.2.2 RuntimeRegistry。
 */

import { validateContractImplementation } from './media-runtime-contract.js';

/**
 * 平台 Runtime 注册表。
 *
 * register 时校验工厂产物是否实现契约全部动作，避免运行时遗漏。
 * 实例状态（非 window 挂载），符合 skill ESM 原则。
 */
export class RuntimeRegistry {
  constructor() {
    /** @type {Map<string, () => Object>} */
    this._factories = new Map();
  }

  /**
   * 注册平台 Runtime 工厂。
   * @param {PlatformId} platform
   * @param {() => Object} factory - 返回实现 MediaRuntimeContract 的实例
   * @throws {Error} 工厂产物未实现契约全部动作时抛出（含 missing 列表）
   */
  register(platform, factory) {
    if (typeof platform !== 'string' || !platform) {
      throw new Error(`RuntimeRegistry.register: invalid platform "${platform}"`);
    }
    if (typeof factory !== 'function') {
      throw new Error('RuntimeRegistry.register: factory must be a function');
    }
    const probe = factory();
    const check = validateContractImplementation(probe);
    if (!check.valid) {
      throw new Error(
        `RuntimeRegistry.register: platform "${platform}" missing actions: ${check.missing.join(', ')}`,
      );
    }
    this._factories.set(platform, factory);
  }

  /**
   * 取得平台 Runtime 实例。
   * @param {PlatformId} platform
   * @returns {Object | null} - 未注册时返回 null（spec §5.1.3 异常 1: 平台不支持）
   */
  get(platform) {
    const factory = this._factories.get(platform);
    if (!factory) return null;
    return factory();
  }

  /**
   * 已注册平台列表。
   * @returns {PlatformId[]}
   */
  supportedPlatforms() {
    return Array.from(this._factories.keys());
  }

  /**
   * 注销平台。
   * @param {PlatformId} platform
   */
  unregister(platform) {
    this._factories.delete(platform);
  }
}