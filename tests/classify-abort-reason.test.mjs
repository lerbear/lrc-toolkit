// classify-abort-reason.test.mjs - classifyAbortReason 状态机单元测试
import { classifyAbortReason, logTranslateAbort } from '../src/modules/translate-abort-utils.js';
import { assert, printSummary } from './test-helper.js';

console.log('\n=== classifyAbortReason 状态机单元测试 ===');

// 辅助：创建指定 aborted 状态的 AbortController
function makeController(aborted) {
    const c = new AbortController();
    if (aborted) c.abort();
    return c;
}
function makeSignal(aborted) {
    return makeController(aborted).signal;
}

// 1. 四组合状态机
{
    const ext_f = makeSignal(false);
    const int_f = makeController(false);
    assert(classifyAbortReason(ext_f, int_f) === null,
        'ff → null（非 abort 异常）');

    const ext_t = makeSignal(true);
    const int_f2 = makeController(false);
    assert(classifyAbortReason(ext_t, int_f2) === 'external-abort',
        "tf → 'external-abort'（外部 signal 主动 abort）");

    const ext_f2 = makeSignal(false);
    const int_t = makeController(true);
    assert(classifyAbortReason(ext_f2, int_t) === 'timeout',
        "ft → 'timeout'（内部 timeout 触发）");

    const ext_t2 = makeSignal(true);
    const int_t2 = makeController(true);
    assert(classifyAbortReason(ext_t2, int_t2) === 'concurrent',
        "tt → 'concurrent'（二者并发触发）");
}

// 2. 边界：externalSignal === undefined
{
    const int_f = makeController(false);
    assert(classifyAbortReason(undefined, int_f) === null,
        'externalSignal=undefined, int=false → null');

    const int_t = makeController(true);
    assert(classifyAbortReason(undefined, int_t) === 'timeout',
        "externalSignal=undefined, int=true → 'timeout'");
}

// 3. 边界：internalController === undefined
{
    const ext_f = makeSignal(false);
    assert(classifyAbortReason(ext_f, undefined) === null,
        'ext=false, internalController=undefined → null');

    const ext_t = makeSignal(true);
    assert(classifyAbortReason(ext_t, undefined) === 'external-abort',
        "ext=true, internalController=undefined → 'external-abort'");
}

// 4. 边界：两者都 undefined
{
    assert(classifyAbortReason(undefined, undefined) === null,
        '两者都 undefined → null');
}

// 5. logTranslateAbort 日志格式验证
{
    const warnCalls = [];
    const origWarn = console.warn;
    console.warn = (...args) => warnCalls.push(args);

    logTranslateAbort('external-abort', 5);
    console.warn = origWarn;

    assert(warnCalls.length === 1, 'external-abort 输出 1 条 warn');
    assert(warnCalls[0][0] === '[LRC Toolkit] Google batch abort',
        '日志前缀正确');
    assert(warnCalls[0][1].reason === 'external-abort',
        '日志含 reason=external-abort');
    assert(warnCalls[0][1].textCount === 5,
        '日志含 textCount=5');
    assert(!('timeoutMs' in warnCalls[0][1]),
        'external-abort 不附 timeoutMs 字段');
    assert(typeof warnCalls[0][1].timestamp === 'string',
        '日志含 timestamp 字符串');
}

// 6. logTranslateAbort timeout 场景含 timeoutMs
{
    const warnCalls = [];
    const origWarn = console.warn;
    console.warn = (...args) => warnCalls.push(args);

    logTranslateAbort('timeout', 10, 10000);
    console.warn = origWarn;

    assert(warnCalls[0][1].reason === 'timeout', 'reason=timeout');
    assert(warnCalls[0][1].textCount === 10, 'textCount=10');
    assert(warnCalls[0][1].timeoutMs === 10000, 'timeoutMs=10000');
}

// 7. logTranslateAbort concurrent 场景含 timeoutMs
{
    const warnCalls = [];
    const origWarn = console.warn;
    console.warn = (...args) => warnCalls.push(args);

    logTranslateAbort('concurrent', 3, 10000);
    console.warn = origWarn;

    assert(warnCalls[0][1].reason === 'concurrent', 'reason=concurrent');
    assert(warnCalls[0][1].timeoutMs === 10000, 'concurrent 附 timeoutMs');
}

// 8. 严禁输出 "signal is aborted without reason" 字样
{
    const warnCalls = [];
    const origWarn = console.warn;
    console.warn = (...args) => warnCalls.push(args);

    logTranslateAbort('external-abort', 1);
    console.warn = origWarn;

    const serialized = JSON.stringify(warnCalls);
    assert(!serialized.includes('signal is aborted without reason'),
        '日志不含 "signal is aborted without reason" 字样');
}

const ok = printSummary('classifyAbortReason 状态机');
process.exit(ok ? 0 : 1);