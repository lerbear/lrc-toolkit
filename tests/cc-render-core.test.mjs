// cc-render-core.test.mjs — TM-102 回归测试
import { findActiveLineIndex, isWordActive, findActiveWordIndex, composeCCContent } from '../src/modules/cc-render-core.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}
function assertContains(haystack, needle, msg) {
    assert(haystack.includes(needle), msg);
}

console.log('\n=== TM-102: cc-render-core.js 回归测试 ===\n');

// --- findActiveLineIndex ---
console.log('--- findActiveLineIndex ---');
{
    const data = [
        { timestamp: 0, text: 'a' },
        { timestamp: 2000, text: 'b' },
        { timestamp: 5000, text: 'c' },
    ];
    assert(findActiveLineIndex(data, 0) === 0, 't=0 → 行 0');
    assert(findActiveLineIndex(data, 1.5) === 0, 't=1.5s → 行 0');
    assert(findActiveLineIndex(data, 2.0) === 1, 't=2.0s → 行 1');
    assert(findActiveLineIndex(data, 4.9) === 1, 't=4.9s → 行 1');
    assert(findActiveLineIndex(data, 5.0) === 2, 't=5.0s → 行 2');
    assert(findActiveLineIndex(data, 6.0) === 2, 't=6.0s → 行 2（fallback 5s duration）');
    assert(findActiveLineIndex(data, 20.0) === -1, 't=20s → -1（超出 fallback）');
}
assert(findActiveLineIndex([], 0) === -1, '空数组返回 -1');
assert(findActiveLineIndex(null, 0) === -1, 'null 返回 -1');

// --- isWordActive ---
console.log('\n--- isWordActive ---');
assert(isWordActive(0, 1000, 500) === true, 'wStart=0,next=1000,t=500 → active');
assert(isWordActive(0, 1000, 0) === true, 't=wStart → active');
assert(isWordActive(0, 1000, 1000) === false, 't=nextStart → inactive');
assert(isWordActive(0, null, 500) === true, 'null nextStart, t=500 → active（fallback 1s）');
assert(isWordActive(0, null, 1500) === false, 'null nextStart, t=1500 → inactive（超过 1s fallback）');

// --- findActiveWordIndex ---
console.log('\n--- findActiveWordIndex ---');
{
    const words = [
        { surface: 'a', timestamp: 0 },
        { surface: 'b', timestamp: 1000 },
        { surface: 'c', timestamp: 2000 },
    ];
    assert(findActiveWordIndex(words, 0) === 0, 't=0 → word 0');
    assert(findActiveWordIndex(words, 999) === 0, 't=999 → word 0');
    assert(findActiveWordIndex(words, 1000) === 1, 't=1000 → word 1');
    assert(findActiveWordIndex(words, 2500) === 2, 't=2500 → word 2（fallback）');
    assert(findActiveWordIndex(words, 5000) === -1, 't=5000 → -1（超出）');
}
assert(findActiveWordIndex([], 0) === -1, '空 words 返回 -1');

// --- composeCCContent ---
console.log('\n--- composeCCContent ---');
{
    const line = {
        words: [
            { surface: 'Hello', reading: 'hello', timestamp: 0, is_vocab: true, vocab_meaning: '你好', vocab_level: 'N3' },
            { surface: 'world', reading: '', timestamp: 1000 },
        ],
        translation: '你好世界\n第二行',
    };
    const html = composeCCContent(line, { showRuby: true, showTranslation: true });

    assertContains(html, 'class="cc-jp-line"', 'CC 日文行容器');
    assertContains(html, 'class="cc-word knowledge-point"', '知识点 word');
    assertContains(html, 'data-meaning="你好"', '词汇属性');
    assertContains(html, 'data-level="N3"', 'JLPT 等级');
    assertContains(html, 'class="cc-ruby">hello', '注音内容');
    assertContains(html, 'class="cc-surface">Hello', 'surface 内容');
    assertContains(html, 'data-start="0"', 'word 时间戳');
    assertContains(html, 'class="cc-translation-line">你好世界', '翻译只显示第一行');
    assert(!html.includes('第二行'), '翻译第二行不显示');
}

// --- composeCCContent: showRuby=false ---
console.log('\n--- composeCCContent: showRuby=false ---');
{
    const line = { words: [{ surface: 'x', reading: 'reading', timestamp: 0 }], translation: '' };
    const html = composeCCContent(line, { showRuby: false, showTranslation: true });
    assertContains(html, 'class="cc-ruby"></span>', 'showRuby=false → 空 ruby');
}

// --- composeCCContent: showTranslation=false ---
console.log('\n--- composeCCContent: showTranslation=false ---');
{
    const line = { words: [{ surface: 'x', timestamp: 0 }], translation: 'trans' };
    const html = composeCCContent(line, { showRuby: true, showTranslation: false });
    assert(!html.includes('cc-translation-line'), 'showTranslation=false → 无翻译行');
}

// --- composeCCContent: 无 words 回退 ---
console.log('\n--- composeCCContent: 无 words 回退 ---');
{
    const line = { text: 'fallback text', translation: '' };
    const html = composeCCContent(line, { showRuby: true, showTranslation: true });
    assertContains(html, 'fallback text', '无 words 时显示 line.text');
}

console.log('\n=== 验证总结 ===');
console.log(`✅ 通过: ${pass}`);
console.log(`❌ 失败: ${fail}`);
console.log(fail === 0 ? '\n🎉 TM-102 回归测试全部通过！' : '\n⚠️ 存在失败用例，请检查！');
process.exit(fail === 0 ? 0 : 1);