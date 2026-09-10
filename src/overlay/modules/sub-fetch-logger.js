// sub-fetch-logger.js — overlay 字幕降级结构化日志
// design.md §2.2.2 D 节、spec §4.4.2

export class SubFetchLogger {
    constructor() {
        this._logs = [];
        this._startTimes = {};
    }

    start(stage) {
        this._startTimes[stage] = Date.now();
    }

    ok(stage, extra) {
        this._record(stage, 'ok', null, extra);
    }

    fail(stage, errorCode, extra) {
        this._record(stage, 'fail', errorCode, extra);
    }

    _record(stage, status, errorCode, extra) {
        const startTime = this._startTimes[stage];
        const durationMs = startTime ? Date.now() - startTime : 0;
        const entry = { stage, status, durationMs, timestamp: Date.now() };
        if (errorCode) entry.errorCode = errorCode;
        if (extra) entry.extra = extra;
        this._logs.push(entry);
        const ecStr = errorCode ? ` errorCode=${errorCode}` : '';
        console.log(`[overlay-sub-fetch] stage=${stage} status=${status} durationMs=${durationMs}${ecStr}`);
        delete this._startTimes[stage];
    }

    getLog() {
        return this._logs.map(e => ({ ...e }));
    }
}