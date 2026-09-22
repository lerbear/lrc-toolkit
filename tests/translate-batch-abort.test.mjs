// translate-batch-abort.test.mjs - Google batch abort/timeout/concurrent 集成测试
// 模拟 translateWithGoogleBatch catch 块控制流，使用真实 classifyAbortReason + logTranslateAbort
import { classifyAbortReason, logTranslateAbort } from '../src/modules/translate-abort-utils.js';
import { assert, printSummary } from './test-helper.js';

console.log('\n=== Google batch abort/timeout/concurrent 集成测试 ===');

const TIMEOUT_MS = 10000;

// 模拟 translateWithGoogleBatch 核心逻辑（catch 块控制流与 background.js 一致）
async function mockTranslateBatch(texts, signal, fetchImpl, timeoutMs = TIMEOUT_MS) {
    const empty = () => new Array(texts.length).fill('');
    while (true) {
        if (signal?.aborted) return empty();
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        const onExternalAbort = () => controller.abort();
        if (signal) signal.addEventListener('abort', onExternalAbort, { once: true });
        let endpointReachable = true;
        try {
            const resp = await fetchImpl('endpoint', { signal: controller.signal });
            clearTimeout(timeout);
            if (signal) signal.removeEventListener('abort', onExternalAbort);
            if (resp.ok) {
                const result = await resp.json();
                return result;
            }
            return empty();
        } catch (e) {
            clearTimeout(timeout);
            if (signal) signal.removeEventListener('abort', onExternalAbort);
            const reason = classifyAbortReason(signal, controller);
            if (reason !== null) {
                logTranslateAbort(reason, texts.length, reason !== 'external-abort' ? timeoutMs : undefined);
                return empty();
            }
            console.error('[LRC Toolkit] Google batch error:', e.message);
            endpointReachable = false;
            return empty();
        }
    }
}

// 辅助：捕获 console.warn / console.error 调用
function captureConsole() {
    const warns = [];
    const errors = [];
    const origWarn = console.warn;
    const origError = console.error;
    console.warn = (...args) => warns.push(args);
    console.error = (...args) => errors.push(args);
    return {
        warns, errors,
        restore() { console.warn = origWarn; console.error = origError; }
    };
}

// 场景 a: 外部 signal 已 aborted 时立即返回空结果不发起 fetch
{
    const texts = ['hello', 'world'];
    const controller = new AbortController();
    controller.abort();
    let fetchCalled = false;
    const cap = captureConsole();
    const result = await mockTranslateBatch(texts, controller.signal, async () => { fetchCalled = true; });
    cap.restore();

    assert(Array.isArray(result) && result.length === 2, 'a: 返回等长数组');
    assert(result.every(r => r === ''), 'a: 返回空字符串数组');
    assert(!fetchCalled, 'a: 未发起 fetch');
    assert(cap.errors.length === 0, 'a: 无 error 级别日志');
}

// 场景 b: fetch 进行中外部 signal.abort() 触发
{
    const texts = ['foo', 'bar', 'baz'];
    const controller = new AbortController();
    const cap = captureConsole();
    const result = await mockTranslateBatch(
        texts,
        controller.signal,
        async (url, opts) => {
            // 模拟 fetch 被 abort 中断
            return new Promise((resolve, reject) => {
                opts.signal.addEventListener('abort', () => {
                    reject(new DOMException('signal is aborted without reason', 'AbortError'));
                });
                // 外部 abort 在 fetch 进行中触发
                setTimeout(() => controller.abort(), 10);
            });
        }
    );
    cap.restore();

    assert(Array.isArray(result) && result.length === 3, 'b: 返回等长数组');
    assert(result.every(r => r === ''), 'b: 返回空字符串数组');
    assert(cap.errors.length === 0, 'b: 无 error 级别日志');
    assert(cap.warns.length === 1, 'b: 输出 1 条 warn');
    // 外部 abort 经 onExternalAbort 传播到内部 controller，两者都 aborted → 'concurrent'
    assert(cap.warns[0][1]?.reason === 'concurrent', "b: reason='concurrent'（abort 传播）");
}

// 场景 c: timeout 触发
{
    const texts = ['test'];
    const cap = captureConsole();
    const result = await mockTranslateBatch(
        texts,
        undefined, // 无外部 signal
        async (url, opts) => {
            return new Promise((resolve, reject) => {
                opts.signal.addEventListener('abort', () => {
                    reject(new DOMException('signal is aborted without reason', 'AbortError'));
                });
                // 不 resolve，等 timeout 触发
            });
        },
        50 // 短 timeout 加速测试
    );
    cap.restore();

    assert(Array.isArray(result) && result.length === 1, 'c: 返回等长数组');
    assert(result.every(r => r === ''), 'c: 返回空字符串数组');
    assert(cap.errors.length === 0, 'c: 无 error 级别日志');
    assert(cap.warns.length === 1, 'c: 输出 1 条 warn');
    assert(cap.warns[0][1]?.reason === 'timeout', "c: reason='timeout'");
    assert(cap.warns[0][1]?.timeoutMs === 50, 'c: 含 timeoutMs 字段');
}

// 场景 d: 并发——外部 abort 与 timeout 极短时间内先后触发
{
    const texts = ['concurrent'];
    const controller = new AbortController();
    const cap = captureConsole();
    const result = await mockTranslateBatch(
        texts,
        controller.signal,
        async (url, opts) => {
            return new Promise((resolve, reject) => {
                opts.signal.addEventListener('abort', () => {
                    reject(new DOMException('signal is aborted without reason', 'AbortError'));
                });
                // 外部 abort 和 timeout 几乎同时触发
                setTimeout(() => controller.abort(), 10);
            });
        },
        15 // timeout 在外部 abort 之后不久触发
    );
    cap.restore();

    assert(Array.isArray(result) && result.length === 1, 'd: 返回等长数组');
    assert(result.every(r => r === ''), 'd: 返回空字符串数组');
    assert(cap.errors.length === 0, 'd: 无 error 级别日志');
    assert(cap.warns.length === 1, 'd: 仅输出 1 条 warn（无重复）');
    // 并发场景 reason 可能是 'external-abort' 或 'concurrent'，取决于哪个先触发
    // 关键是不抛未捕获异常、返回空结果、无 error 日志
    const reason = cap.warns[0]?.[1]?.reason;
    assert(reason === 'external-abort' || reason === 'concurrent' || reason === 'timeout',
        `d: reason 为有效值（实际: ${reason}）`);
}

// 场景 e: 正常返回路径不打印 abort 日志
{
    const texts = ['normal'];
    const cap = captureConsole();
    const result = await mockTranslateBatch(
        texts,
        undefined,
        async () => ({ ok: true, json: async () => ['translated'] })
    );
    cap.restore();

    assert(result[0] === 'translated', 'e: 正常返回翻译结果');
    assert(cap.warns.length === 0, 'e: 无 warn 日志');
    assert(cap.errors.length === 0, 'e: 无 error 日志');
}

// 场景 f: 真正的网络错误（非 abort）设置 endpointReachable=false 并打印 error
{
    const texts = ['fail'];
    const cap = captureConsole();
    const result = await mockTranslateBatch(
        texts,
        undefined,
        async () => { throw new TypeError('Network error'); }
    );
    cap.restore();

    assert(Array.isArray(result) && result.length === 1, 'f: 返回等长数组');
    assert(result.every(r => r === ''), 'f: 返回空字符串数组');
    assert(cap.errors.length === 1, 'f: 输出 1 条 error（真正网络错误）');
    assert(cap.warns.length === 0, 'f: 无 warn 日志（非 abort）');
}

const ok = printSummary('Google batch abort/timeout/concurrent 集成测试');
process.exit(ok ? 0 : 1);