// ============================================================
// ab-repeat.js — AB 复读 overlay 特化（overlay 专用）
// ============================================================
// design.md §2.2.2 H 节
// 职责：A/B 点 UI 标记 + 回跳执行（经 playbackPort.seekTo）。
// 状态机复用 shared 层 ab-loop（TM-103 提取）。
// ============================================================

import { createABLoopState } from '../../modules/ab-loop.js';

export class ABRepeat {
    constructor(playbackPort) {
        this._playbackPort = playbackPort;
        this._state = createABLoopState();
        this._onLoopCb = null;
    }

    /**
     * 设置 A 点。
     * @param {number} time - 秒
     */
    setA(time) {
        this._state.setA(time * 1000);
    }

    /**
     * 设置 B 点。
     * @param {number} time - 秒
     */
    setB(time) {
        this._state.setB(time * 1000);
    }

    /**
     * 启用 AB 复读。
     * @param {number} [aTime] - A 点（秒）
     * @param {number} [bTime] - B 点（秒）
     */
    enable(aTime, bTime) {
        if (aTime !== undefined && bTime !== undefined) {
            this._state.enable(aTime * 1000, bTime * 1000);
        } else {
            this._state.enable();
        }
    }

    /**
     * 禁用 AB 复读。
     */
    disable() {
        this._state.disable();
    }

    /**
     * 检查并执行回跳。
     * @param {number} currentTime - 当前播放时间（秒）
     * @returns {boolean} 是否触发了回跳
     */
    checkAndLoop(currentTime) {
        if (this._state.checkAndLoop(currentTime * 1000)) {
            const state = this._state.getState();
            if (this._playbackPort) {
                this._playbackPort.seekTo(state.a / 1000);
            }
            if (this._onLoopCb) {
                this._onLoopCb(state.a / 1000);
            }
            return true;
        }
        return false;
    }

    /**
     * 重置 AB 状态。
     */
    reset() {
        this._state.reset();
    }

    /**
     * 获取当前状态。
     * @returns {{ a: number, b: number, enabled: boolean }}
     */
    getState() {
        const s = this._state.getState();
        return {
            a: s.a / 1000,
            b: s.b / 1000,
            enabled: s.enabled,
        };
    }

    /**
     * 设置回跳回调。
     * @param {(time: number) => void} cb
     */
    onLoop(cb) {
        this._onLoopCb = cb;
    }
}