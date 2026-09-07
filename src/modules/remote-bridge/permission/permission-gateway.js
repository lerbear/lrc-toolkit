/**
 * @fileoverview PermissionGateway - 权限授权网关
 *
 * 同步判定 webRequest 权限、异步判定 debugger 权限、
 * 触发 debugger 授权提示。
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
   * @returns {Promise<boolean>}
   */
  async hasDebugger() {
    try {
      return await chrome.permissions.contains({ permissions: ['debugger'] });
    } catch {
      return false;
    }
  }

  /**
   * 请求 debugger 权限（触发授权提示）。
   * @returns {Promise<boolean>} - 用户是否同意
   */
  async requestDebugger() {
    try {
      return await chrome.permissions.request({ permissions: ['debugger'] });
    } catch {
      return false;
    }
  }
}