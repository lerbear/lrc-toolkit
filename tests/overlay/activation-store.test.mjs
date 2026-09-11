// activation-store.test.mjs — activation-store 单元测试（O1 任务 1.3）
import {
    getActivationPreference,
    setActivationPreference,
    shouldAutoActivate,
    OVERLAY_STORAGE_KEY,
    SUPPORTED_PLATFORMS,
} from '../../src/overlay/modules/activation-store.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}

console.log('\n=== activation-store 单元测试 ===\n');

const originalChrome = global.chrome;
const store = {};

function resetStore() {
    for (const k of Object.keys(store)) delete store[k];
}

global.chrome = {
    storage: {
        local: {
            get: async (keys) => {
                const arr = Array.isArray(keys) ? keys : [keys];
                const result = {};
                for (const k of arr) if (k in store) result[k] = store[k];
                return result;
            },
            set: async (obj) => { Object.assign(store, obj); },
        },
    },
};

// --- 首次 shouldAutoActivate 返回 false（硬约束）---
console.log('--- 首次 shouldAutoActivate 返回 false ---');
{
    resetStore();
    const result = await shouldAutoActivate('bilibili');
    assert(result === false, '首次无记录返回 false（不自动出现）');
    const result2 = await shouldAutoActivate('youtube');
    assert(result2 === false, 'youtube 首次无记录返回 false');
}

// --- getActivationPreference 默认 false ---
console.log('\n--- getActivationPreference 默认 false ---');
{
    resetStore();
    const result = await getActivationPreference('bilibili');
    assert(result === false, '无记录默认 false');
}

// --- setActivationPreference 写入后读取 ---
console.log('\n--- setActivationPreference 写入后读取 ---');
{
    resetStore();
    await setActivationPreference('bilibili', true);
    const result = await getActivationPreference('bilibili');
    assert(result === true, '写入 true 后读取为 true');

    await setActivationPreference('bilibili', false);
    const result2 = await getActivationPreference('bilibili');
    assert(result2 === false, '写入 false 后读取为 false');
}

// --- shouldAutoActivate 写入后反映偏好 ---
console.log('\n--- shouldAutoActivate 写入后反映偏好 ---');
{
    resetStore();
    await setActivationPreference('youtube', true);
    const result = await shouldAutoActivate('youtube');
    assert(result === true, '写入 true 后 shouldAutoActivate=true');

    const result2 = await shouldAutoActivate('bilibili');
    assert(result2 === false, 'bilibili 未写入仍 false');
}

// --- 跨会话持久化（store 模拟持久层）---
console.log('\n--- 跨会话持久化 ---');
{
    resetStore();
    await setActivationPreference('bilibili', true);
    await setActivationPreference('youtube', true);
    const bili = await getActivationPreference('bilibili');
    const yt = await getActivationPreference('youtube');
    assert(bili === true && yt === true, '两平台偏好均持久化');

    const stored = store[OVERLAY_STORAGE_KEY];
    assert(stored && stored.bilibili === true && stored.youtube === true, 'storage 内部结构正确');
}

// --- 无效 platform 参数 ---
console.log('\n--- 无效 platform 参数 ---');
{
    resetStore();
    const result = await getActivationPreference('invalid');
    assert(result === false, '无效 platform get 返回 false');
    await setActivationPreference('invalid', true);
    assert(Object.keys(store).length === 0, '无效 platform set 不写入');
    const result2 = await shouldAutoActivate('invalid');
    assert(result2 === false, '无效 platform shouldAutoActivate 返回 false');
}

// --- 常量导出 ---
console.log('\n--- 常量导出 ---');
{
    assert(OVERLAY_STORAGE_KEY === 'overlay_activation_pref', `OVERLAY_STORAGE_KEY 正确 (实际 ${OVERLAY_STORAGE_KEY})`);
    assert(Array.isArray(SUPPORTED_PLATFORMS) && SUPPORTED_PLATFORMS.length === 2, 'SUPPORTED_PLATFORMS 含 2 平台');
    assert(SUPPORTED_PLATFORMS.includes('bilibili') && SUPPORTED_PLATFORMS.includes('youtube'), '含 bilibili/youtube');
}

global.chrome = originalChrome;

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);