// ============================================================
// force-main-path-switch.js — 强制主路径调试开关
// URL 参数 ?debug=no-degrade 为主（会话持久），window.__lrc_forceMainPath 为辅（运行时切换）
// 用途：测试期禁用降级，强制走主路径以区分"真降级"vs"误降级"
// ============================================================

const URL_PARAM_NAME = 'debug';
const URL_PARAM_VALUE = 'no-degrade';
const GLOBAL_FLAG_NAME = '__lrc_forceMainPath';

export class ForceMainPathSwitch {
    constructor() {
        this._urlParamEnabled = this._parseUrlParam();
        this._exposeGlobal();
    }

    _parseUrlParam() {
        try {
            const params = new URLSearchParams(window.location.search);
            return params.get(URL_PARAM_NAME) === URL_PARAM_VALUE;
        } catch (e) {
            return false;
        }
    }

    _exposeGlobal() {
        if (typeof window !== 'undefined') {
            if (!(GLOBAL_FLAG_NAME in window)) {
                window[GLOBAL_FLAG_NAME] = this._urlParamEnabled;
            }
        }
    }

    isEnabled() {
        if (typeof window !== 'undefined' && window[GLOBAL_FLAG_NAME] === true) {
            return true;
        }
        return this._urlParamEnabled;
    }
}