// ab-loop.test.mjs — TM-103 回归测试
import { createABLoopState } from '../src/modules/ab-loop.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}

console.log('\n=== TM-103: ab-loop.js 回归测试 ===\n');

// --- 基本状态 ---
console.log('--- 基本状态 ---');
{
    const ab = createABLoopState();
    const s = ab.getState();
    assert(s.enabled === false, '初始 enabled=false');
    assert(s.a === 0, '初始 a=0');
    assert(s.b === 0, '初始 b=0');
    assert(s.duration === 0, '初始 duration=0');
}

// --- enable / disable ---
console.log('\n--- enable / disable ---');
{
    const ab = createABLoopState({ duration: 100000 });
    ab.enable(10000, 50000);
    const s = ab.getState();
    assert(s.enabled === true, 'enable 后 enabled=true');
    assert(s.a === 10000, 'a=10000');
    assert(s.b === 50000, 'b=50000');
    ab.disable();
    assert(ab.getState().enabled === false, 'disable 后 enabled=false');
}

// --- A > B 自动交换 ---
console.log('\n--- A > B 自动交换 ---');
{
    const ab = createABLoopState({ duration: 100000 });
    ab.enable(60000, 30000);
    const s = ab.getState();
    assert(s.a === 30000, 'A=60s,B=30s → 交换后 a=30s');
    assert(s.b === 60000, 'A=60s,B=30s → 交换后 b=60s');
}

// --- [0, duration] 钳制 ---
console.log('\n--- [0, duration] 钳制 ---');
{
    const ab = createABLoopState({ duration: 100000 });
    ab.enable(-5000, 200000);
    const s = ab.getState();
    assert(s.a === 0, 'A=-5s → 钳制为 0');
    assert(s.b === 100000, 'B=200s → 钳制为 duration=100s');
}

// --- setA / setB 单独设置 ---
console.log('\n--- setA / setB ---');
{
    const ab = createABLoopState({ duration: 100000 });
    ab.enable(10000, 50000);
    ab.setA(20000);
    assert(ab.getState().a === 20000, 'setA(20000)');
    ab.setB(80000);
    assert(ab.getState().b === 80000, 'setB(80000)');
    ab.setA(90000);
    assert(ab.getState().a === 80000, 'setA>B → 交换: a=80000');
    assert(ab.getState().b === 90000, 'setA>B → 交换: b=90000');
}

// --- checkAndLoop ---
console.log('\n--- checkAndLoop ---');
{
    const ab = createABLoopState({ duration: 100000 });
    ab.enable(10000, 50000);
    assert(ab.checkAndLoop(40000) === false, 't=40s < B=50s → 不回跳');
    assert(ab.checkAndLoop(50000) === true, 't=50s = B=50s → 回跳');
    assert(ab.checkAndLoop(60000) === true, 't=60s > B=50s → 回跳');
    ab.disable();
    assert(ab.checkAndLoop(60000) === false, 'disabled → 不回跳');
}

// --- reset ---
console.log('\n--- reset ---');
{
    const ab = createABLoopState({ duration: 100000 });
    ab.enable(10000, 50000);
    ab.reset();
    const s = ab.getState();
    assert(s.enabled === false, 'reset 后 enabled=false');
    assert(s.a === 0, 'reset 后 a=0');
    assert(s.b === 0, 'reset 后 b=0');
}

// --- setDuration 后重新钳制 ---
console.log('\n--- setDuration ---');
{
    const ab = createABLoopState({ duration: 100000 });
    ab.enable(10000, 50000);
    ab.setDuration(30000);
    const s = ab.getState();
    assert(s.duration === 30000, 'duration=30000');
    assert(s.b === 30000, 'B 钳制到新 duration');
    assert(s.a === 10000, 'A 不变（在新范围内）');
}

// --- 无 duration 时不钳制上界 ---
console.log('\n--- 无 duration ---');
{
    const ab = createABLoopState();
    ab.enable(10000, 50000);
    const s = ab.getState();
    assert(s.a === 10000, '无 duration: a=10000');
    assert(s.b === 50000, '无 duration: b=50000');
    ab.setA(-100);
    assert(ab.getState().a === 0, '无 duration: 负值仍钳制为 0');
}

console.log('\n=== 验证总结 ===');
console.log(`✅ 通过: ${pass}`);
console.log(`❌ 失败: ${fail}`);
console.log(fail === 0 ? '\n🎉 TM-103 回归测试全部通过！' : '\n⚠️ 存在失败用例，请检查！');
process.exit(fail === 0 ? 0 : 1);