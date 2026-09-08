// subtitle-filter.test.mjs — TM-104 回归测试
import { filterSubtitles, highlightMatches } from '../src/modules/subtitle-filter.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}

console.log('\n=== TM-104: subtitle-filter.js 回归测试 ===\n');

// --- filterSubtitles: 基本搜索 ---
console.log('--- filterSubtitles: 基本搜索 ---');
{
    const lines = [
        { text: 'Hello world', translation: '你好世界' },
        { text: 'Goodbye', translation: '再见' },
        { text: 'Hello again', translation: '再次问候' },
    ];
    const result = filterSubtitles(lines, 'hello');
    assert(result.length === 2, `搜索 "hello" 匹配 2 行 (实际 ${result.length})`);
    assert(result[0] === 0, '第一匹配行索引 0');
    assert(result[1] === 2, '第二匹配行索引 2');
}

// --- filterSubtitles: 翻译搜索 ---
console.log('\n--- filterSubtitles: 翻译搜索 ---');
{
    const lines = [
        { text: 'abc', translation: '你好' },
        { text: 'def', translation: '世界' },
    ];
    const result = filterSubtitles(lines, '你好');
    assert(result.length === 1, '翻译搜索匹配 1 行');
    assert(result[0] === 0, '匹配行索引 0');
}

// --- filterSubtitles: searchInTranslation=false ---
console.log('\n--- filterSubtitles: 仅原文搜索 ---');
{
    const lines = [
        { text: 'abc', translation: 'hello' },
        { text: 'hello', translation: 'world' },
    ];
    const result = filterSubtitles(lines, 'hello', { searchInTranslation: false });
    assert(result.length === 1, '仅原文搜索匹配 1 行');
    assert(result[0] === 1, '匹配行索引 1');
}

// --- filterSubtitles: 空查询返回全部 ---
console.log('\n--- filterSubtitles: 空查询 ---');
{
    const lines = [{ text: 'a' }, { text: 'b' }];
    const result = filterSubtitles(lines, '');
    assert(result.length === 2, '空查询返回全部 2 行');
}

// --- filterSubtitles: hasTranslationOnly ---
console.log('\n--- filterSubtitles: 仅有翻译 ---');
{
    const lines = [
        { text: 'a', translation: 't1' },
        { text: 'b', translation: '' },
        { text: 'c', translation: 't3' },
    ];
    const result = filterSubtitles(lines, '', { hasTranslationOnly: true });
    assert(result.length === 2, '有翻译的行 2 行');
    assert(result[0] === 0 && result[1] === 2, '索引 0 和 2');
}

// --- filterSubtitles: hasVocabOnly ---
console.log('\n--- filterSubtitles: 仅有生词 ---');
{
    const lines = [
        { text: 'a', words: [{ surface: 'a', is_vocab: false }] },
        { text: 'b', words: [{ surface: 'b', is_vocab: true }] },
        { text: 'c', words: [] },
    ];
    const result = filterSubtitles(lines, '', { hasVocabOnly: true });
    assert(result.length === 1, '有生词的行 1 行');
    assert(result[0] === 1, '索引 1');
}

// --- filterSubtitles: 组合查询+筛选 ---
console.log('\n--- filterSubtitles: 组合 ---');
{
    const lines = [
        { text: 'hello', translation: '你好', words: [{ surface: 'hello', is_vocab: true }] },
        { text: 'hello', translation: '', words: [{ surface: 'hello', is_vocab: false }] },
    ];
    const result = filterSubtitles(lines, 'hello', { hasTranslationOnly: true });
    assert(result.length === 1, 'hello + 有翻译 → 1 行');
    assert(result[0] === 0, '索引 0');
}

// --- filterSubtitles: 边界 ---
console.log('\n--- filterSubtitles: 边界 ---');
assert(filterSubtitles([], 'x').length === 0, '空数组返回空');
assert(filterSubtitles(null, 'x').length === 0, 'null 返回空');

// --- highlightMatches: 基本高亮 ---
console.log('\n--- highlightMatches: 基本 ---');
{
    const fragments = highlightMatches('Hello world Hello', 'Hello');
    assert(fragments.length === 3, `3 个片段 (实际 ${fragments.length})`);
    assert(fragments[0].isMatch === true && fragments[0].text === 'Hello', '片段 0 匹配');
    assert(fragments[1].isMatch === false && fragments[1].text === ' world ', '片段 1 不匹配');
    assert(fragments[2].isMatch === true && fragments[2].text === 'Hello', '片段 2 匹配');
}

// --- highlightMatches: 无匹配 ---
console.log('\n--- highlightMatches: 无匹配 ---');
{
    const fragments = highlightMatches('abc', 'xyz');
    assert(fragments.length === 1, '1 个片段');
    assert(fragments[0].text === 'abc' && fragments[0].isMatch === false, '整个文本不匹配');
}

// --- highlightMatches: 空查询 ---
console.log('\n--- highlightMatches: 空查询 ---');
{
    const fragments = highlightMatches('abc', '');
    assert(fragments.length === 1, '1 个片段');
    assert(fragments[0].text === 'abc' && fragments[0].isMatch === false, '空查询返回原文本');
}

// --- highlightMatches: 大小写不敏感 ---
console.log('\n--- highlightMatches: 大小写 ---');
{
    const fragments = highlightMatches('Hello HELLO hello', 'hello');
    const matchCount = fragments.filter(f => f.isMatch).length;
    assert(matchCount === 3, `大小写不敏感匹配 3 处 (实际 ${matchCount})`);
}

// --- highlightMatches: 特殊字符 ---
console.log('\n--- highlightMatches: 特殊字符 ---');
{
    const fragments = highlightMatches('a.b.c', 'a.b');
    assert(fragments[0].isMatch === true && fragments[0].text === 'a.b', '正则特殊字符正确转义');
}

console.log('\n=== 验证总结 ===');
console.log(`✅ 通过: ${pass}`);
console.log(`❌ 失败: ${fail}`);
console.log(fail === 0 ? '\n🎉 TM-104 回归测试全部通过！' : '\n⚠️ 存在失败用例，请检查！');
process.exit(fail === 0 ? 0 : 1);