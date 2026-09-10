// subtitle-processor.test.mjs — bilibiliJsonToJson3 单元测试（任务 1.2）
import { bilibiliJsonToJson3, parseJson3 } from '../src/modules/subtitle-processor.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}

console.log('\n=== bilibiliJsonToJson3 单元测试 ===\n');

// --- 正常 body ---
console.log('--- 正常 body ---');
{
    const input = { body: [{ from: 1.5, to: 3.0, content: 'テスト' }] };
    const out = bilibiliJsonToJson3(input);
    assert(out.events.length === 1, `events 长度 1 (实际 ${out.events.length})`);
    assert(out.events[0].tStartMs === 1500, `tStartMs=1500 (实际 ${out.events[0].tStartMs})`);
    assert(out.events[0].dDurationMs === 1500, `dDurationMs=1500 (实际 ${out.events[0].dDurationMs})`);
    assert(out.events[0].segs.length === 1, 'segs 长度 1');
    assert(out.events[0].segs[0].utf8 === 'テスト', `utf8="テスト" (实际 "${out.events[0].segs[0].utf8}")`);
}

// --- 多行 body ---
console.log('\n--- 多行 body ---');
{
    const input = { body: [
        { from: 0, to: 1, content: 'A' },
        { from: 1, to: 2, content: 'B' },
        { from: 2, to: 3, content: 'C' },
    ] };
    const out = bilibiliJsonToJson3(input);
    assert(out.events.length === 3, `events 长度 3 (实际 ${out.events.length})`);
    assert(out.events[0].tStartMs === 0 && out.events[1].tStartMs === 1000 && out.events[2].tStartMs === 2000, 'tStartMs 递增 0/1000/2000');
}

// --- 缺字段兜底 ---
console.log('\n--- 缺字段兜底 ---');
{
    const out = bilibiliJsonToJson3({ body: [{ content: 'hello' }] });
    assert(out.events.length === 1, '缺 from/to 仍保留行');
    assert(out.events[0].tStartMs === 0, `from 缺失兜底 0 (实际 ${out.events[0].tStartMs})`);
    assert(out.events[0].dDurationMs === 0, `to 缺失兜底 from=0 → duration 0 (实际 ${out.events[0].dDurationMs})`);
    assert(out.events[0].segs[0].utf8 === 'hello', 'content 保留');
}
{
    const out = bilibiliJsonToJson3({ body: [{ from: 5, to: 6 }] });
    assert(out.events.length === 1, '缺 content 兜底空串但 duration>0 保留');
    assert(out.events[0].segs[0].utf8 === '', `content 缺失兜底 '' (实际 "${out.events[0].segs[0].utf8}")`);
    assert(out.events[0].tStartMs === 5000, `from=5 → tStartMs=5000`);
}

// --- 全空行跳过 ---
console.log('\n--- 全空行跳过 ---');
{
    const out = bilibiliJsonToJson3({ body: [{ from: 1, to: 1, content: '' }] });
    assert(out.events.length === 0, `content 空串且 duration 0 → 跳过 (实际 ${out.events.length})`);
}
{
    const out = bilibiliJsonToJson3({ body: [
        { from: 0, to: 1, content: 'keep' },
        { from: 2, to: 2, content: '' },
        { from: 3, to: 4, content: 'also' },
    ] });
    assert(out.events.length === 2, `混合：保留 2 行跳过 1 行 (实际 ${out.events.length})`);
    assert(out.events[0].segs[0].utf8 === 'keep' && out.events[1].segs[0].utf8 === 'also', '保留正确行');
}

// --- body 缺失/非数组返回空 events ---
console.log('\n--- body 缺失/非数组 ---');
{
    assert(bilibiliJsonToJson3({}).events.length === 0, '{} → events 空');
    assert(bilibiliJsonToJson3(null).events.length === 0, 'null → events 空');
    assert(bilibiliJsonToJson3(undefined).events.length === 0, 'undefined → events 空');
    assert(bilibiliJsonToJson3({ body: 'notarray' }).events.length === 0, 'body 非数组 → events 空');
    assert(bilibiliJsonToJson3({ body: null }).events.length === 0, 'body=null → events 空');
}

// --- from/to 负数钳零 ---
console.log('\n--- from/to 负数钳零 ---');
{
    const out = bilibiliJsonToJson3({ body: [{ from: -1, to: -0.5, content: 'neg' }] });
    assert(out.events[0].tStartMs === 0, `from=-1 → tStartMs 钳零 0 (实际 ${out.events[0].tStartMs})`);
    assert(out.events[0].dDurationMs === 500, `to-from=0.5 → dDurationMs=500 (实际 ${out.events[0].dDurationMs})`);
}
{
    const out = bilibiliJsonToJson3({ body: [{ from: -2, to: -3, content: 'neg2' }] });
    assert(out.events[0].tStartMs === 0, `from=-2 → tStartMs 钳零 0`);
    assert(out.events[0].dDurationMs === 0, `to-from=-1 → dDurationMs 钳零 0 (实际 ${out.events[0].dDurationMs})`);
}

// --- 与 parseJson3 端到端 ---
console.log('\n--- 与 parseJson3 端到端 ---');
{
    const biliJson = { body: [{ from: 1.5, to: 3.0, content: 'テスト' }] };
    const json3 = bilibiliJsonToJson3(biliJson);
    const parseResult = parseJson3(json3, 'ja');
    assert(parseResult.wordsWithTime.length > 0, `parseJson3 消费转换结果得 wordsWithTime (实际 ${parseResult.wordsWithTime.length})`);
    assert(parseResult.language === 'ja', `语言检测 ja (实际 ${parseResult.language})`);
}

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);