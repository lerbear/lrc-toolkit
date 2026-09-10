// sub-fetch-logger.test.mjs — SubFetchLogger 单元测试（任务 3.2）
import { SubFetchLogger } from '../src/overlay/modules/sub-fetch-logger.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}

console.log('\n=== SubFetchLogger 单元测试 ===\n');

// --- start → ok 记录耗时 ---
console.log('--- start → ok ---');
{
    const logger = new SubFetchLogger();
    logger.start('track-fetch-view');
    const log = logger.getLog();
    assert(log.length === 0, 'start 后未记录条目');
    logger.ok('track-fetch-view');
    const log2 = logger.getLog();
    assert(log2.length === 1, `ok 后记录 1 条 (实际 ${log2.length})`);
    assert(log2[0].stage === 'track-fetch-view', 'stage 正确');
    assert(log2[0].status === 'ok', 'status=ok');
    assert(typeof log2[0].durationMs === 'number' && log2[0].durationMs >= 0, `durationMs 非负数 (实际 ${log2[0].durationMs})`);
    assert(typeof log2[0].timestamp === 'number', 'timestamp 存在');
}

// --- start → fail 记录 errorCode ---
console.log('\n--- start → fail ---');
{
    const logger = new SubFetchLogger();
    logger.start('track-fetch-wbi');
    logger.fail('track-fetch-wbi', 'OVERLAY_TRACK_FETCH_ALL_FAILED', { url: 'test' });
    const log = logger.getLog();
    assert(log.length === 1, '记录 1 条');
    assert(log[0].status === 'fail', 'status=fail');
    assert(log[0].errorCode === 'OVERLAY_TRACK_FETCH_ALL_FAILED', `errorCode 正确 (实际 ${log[0].errorCode})`);
    assert(log[0].extra && log[0].extra.url === 'test', 'extra 保留');
}

// --- getLog 返回副本 ---
console.log('\n--- getLog 副本 ---');
{
    const logger = new SubFetchLogger();
    logger.start('s1');
    logger.ok('s1');
    const log1 = logger.getLog();
    log1[0].stage = 'tampered';
    log1.push({ stage: 'fake' });
    const log2 = logger.getLog();
    assert(log2[0].stage === 's1', `修改副本不影响内部 (实际 ${log2[0].stage})`);
    assert(log2.length === 1, `push 到副本不影响内部长度 (实际 ${log2.length})`);
}

// --- 未 start 直接 ok 耗时 0 ---
console.log('\n--- 未 start 直接 ok ---');
{
    const logger = new SubFetchLogger();
    logger.ok('no-start-stage');
    const log = logger.getLog();
    assert(log[0].durationMs === 0, `未 start → durationMs=0 (实际 ${log[0].durationMs})`);
}

// --- 多阶段混合 ---
console.log('\n--- 多阶段混合 ---');
{
    const logger = new SubFetchLogger();
    logger.start('a'); logger.ok('a');
    logger.start('b'); logger.fail('b', 'ERR_B');
    logger.start('c'); logger.ok('c', { detail: 'ok' });
    const log = logger.getLog();
    assert(log.length === 3, `3 条记录 (实际 ${log.length})`);
    assert(log[0].stage === 'a' && log[1].stage === 'b' && log[2].stage === 'c', '顺序保留');
    assert(log[1].errorCode === 'ERR_B' && !log[0].errorCode, 'fail 有 errorCode ok 无');
    assert(log[2].extra && log[2].extra.detail === 'ok', 'extra 传递正确');
}

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);