/**
 * @fileoverview PermissionGateway - 权限授权网关
 *
 * 同步判定 webRequest 权限。
 * debugger 途径在 MV3 中不可用（debugger 权限不能作为 optional_permission），
 * 已从 manifest 移除，相关方法返回 false。
 *
 * 对应 design.md §2.2.2 PermissionGateway。
 */

/**
 * 权限授权网关。
 */
export class PermissionGateway {
  /**
   * webRequest 权限是否就绪。
   * webRequest 在 manifest permissions 中声明，安装后即就绪。
   * @returns {boolean}
   */
  hasWebRequest() {
    return !!chrome.webRequest;
  }

  /**
   * debugger 权限是否已授予。
   * MV3 中 debugger 不能作为 optional_permission，始终返回 false。
   * @returns {Promise<boolean>}
   */
  async hasDebugger() {
    return false;
  }

  /**
   * 请求 debugger 权限。
   * MV3 中不可用，始终返回 false。
   * @returns {Promise<boolean>}
   */
  async requestDebugger() {
    return false;
  }
}