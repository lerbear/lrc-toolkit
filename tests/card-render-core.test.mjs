// card-render-core.test.mjs — TM-101 回归测试
// 验证提取到 card-render-core.js 的纯函数输出正确性
import { parseHTML } from 'linkedom';
import { simpleMarkdown, buildCardHTML, buildAllCardsHTML, createWordElement, updateCardTranslationNotes } from '../src/modules/card-render-core.js';

const { document } = parseHTML('<!DOCTYPE html><html><body></body></html>');
globalThis.document = document;

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}
function assertContains(haystack, needle, msg) {
    assert(haystack.includes(needle), msg);
}

console.log('\n=== TM-101: card-render-core.js 回归测试 ===\n');

// --- simpleMarkdown ---
console.log('--- simpleMarkdown ---');
assert(simpleMarkdown('') === '', '空字符串返回空');
assert(simpleMarkdown('plain text') === 'plain text', '纯文本透传');
assert(simpleMarkdown('<b>') === '&lt;b&gt;', 'HTML 转义');
assertContains(simpleMarkdown('`code`'), '<span class="md-code">code</span>', '行内代码');
assertContains(simpleMarkdown('==hl=='), '<span class="md-highlight">hl</span>', '高亮');
assertContains(simpleMarkdown('**bold**'), '<span class="md-bold">bold</span>', '粗体');
assertContains(simpleMarkdown('*italic*'), '<span class="md-italic">italic</span>', '斜体');
assertContains(simpleMarkdown('__under__'), '<u>under</u>', '下划线');

// --- buildCardHTML ---
console.log('\n--- buildCardHTML ---');
{
    const line = {
        timestamp: 1000,
        speaker: 'Alice',
        words: [
            { surface: 'Hello', reading: 'hello', pos: 'EN', is_vocab: false },
            { surface: 'world', reading: '', pos: 'EN', is_vocab: true, vocab_meaning: '世界' },
        ],
        translation: '你好世界',
        notes: '',
    };
    const state = { lastSpeaker: null };
    const html = buildCardHTML(line, 0, 'en', state);

    assertContains(html, 'class="subtitle-card', '卡片容器 class');
    assertContains(html, 'data-timestamp="1000"', '行时间戳');
    assertContains(html, 'data-line-index="0"', '行索引');
    assertContains(html, 'data-lang="en"', '语言标记');
    assertContains(html, 'class="speaker-tag">Alice', '说话人标签');
    assertContains(html, 'class="word', 'word span');
    assertContains(html, 'class="reading">hello', '注音');
    assertContains(html, 'data-meaning="世界"', '词汇属性');
    assertContains(html, 'class="subtitle-translation">你好世界', '翻译');
    assert(state.lastSpeaker === 'Alice', 'state.lastSpeaker 更新');
}

// --- buildCardHTML: 说话人去重 ---
console.log('\n--- buildCardHTML: 说话人去重 ---');
{
    const state = { lastSpeaker: null };
    const line1 = { timestamp: 0, speaker: 'Bob', words: [], text: 'a', translation: '', notes: '' };
    buildCardHTML(line1, 0, 'ja', state);
    const line2 = { timestamp: 1000, speaker: 'Bob', words: [], text: 'b', translation: '', notes: '' };
    const html2 = buildCardHTML(line2, 1, 'ja', state);
    assert(!html2.includes('speaker-tag'), '相同说话人第二行不重复标签');
}

// --- buildCardHTML: 无 words 时回退 text ---
console.log('\n--- buildCardHTML: 无 words 回退 ---');
{
    const line = { timestamp: 0, speaker: null, words: [], text: 'fallback', translation: '', notes: '' };
    const html = buildCardHTML(line, 0, 'ja', { lastSpeaker: null });
    assertContains(html, 'fallback', '无 words 时显示 text');
}

// --- buildAllCardsHTML ---
console.log('\n--- buildAllCardsHTML ---');
{
    const data = [
        { timestamp: 0, speaker: 'A', words: [{ surface: 'x', pos: 'EN' }], translation: 't1', notes: '' },
        { timestamp: 2000, speaker: 'B', words: [{ surface: 'y', pos: 'EN' }], translation: 't2', notes: '' },
    ];
    const html = buildAllCardsHTML(data, 'en');
    assertContains(html, 'data-line-index="0"', '第一行索引');
    assertContains(html, 'data-line-index="1"', '第二行索引');
    assertContains(html, 't1', '第一行翻译');
    assertContains(html, 't2', '第二行翻译');
}
assert(buildAllCardsHTML([], 'en') === '', '空数组返回空字符串');
assert(buildAllCardsHTML(null, 'en') === '', 'null 返回空字符串');

// --- createWordElement ---
console.log('\n--- createWordElement ---');
{
    const word = {
        surface: 'test',
        reading: 'テスト',
        pos: '名詞',
        is_vocab: true,
        vocab_meaning: '测试',
        vocab_level: 'N3',
        jlpt: 'N3',
    };
    const el = createWordElement(word, 5, 3, 5000, 'ja');
    assert(el.tagName === 'SPAN', '返回 span 元素');
    assert(el.className.includes('word'), 'class 包含 word');
    assert(el.className.includes('ai-vocab'), 'class 包含 ai-vocab');
    assert(el.className.includes('jlpt-n3'), 'class 包含 jlpt-n3');
    assert(el.dataset.lineIndex === '5', 'data-line-index');
    assert(el.dataset.wordIndex === '3', 'data-word-index');
    assert(el.getAttribute('data-meaning') === '测试', 'data-meaning');
    const readingEl = el.querySelector('.reading');
    assert(readingEl && readingEl.textContent === 'テスト', '注音内容');
    const surfaceEl = el.querySelector('.surface');
    assert(surfaceEl && surfaceEl.textContent === 'test', 'surface 内容');
}

// --- createWordElement: EN 语言不显示 reading ---
console.log('\n--- createWordElement: EN 无 reading ---');
{
    const word = { surface: 'hello', reading: 'hello', pos: 'EN', is_vocab: false };
    const el = createWordElement(word, 0, 0, 0, 'en');
    assert(!el.querySelector('.reading'), 'EN 语言不渲染 reading span');
}

// --- updateCardTranslationNotes ---
console.log('\n--- updateCardTranslationNotes ---');
{
    const card = document.createElement('div');
    card.className = 'subtitle-card';
    const line = { translation: '**bold** text', notes: 'note1\nnote2' };
    updateCardTranslationNotes(card, line);

    const transBox = card.querySelector('.subtitle-translation-box');
    assert(transBox !== null, '创建 translation-box');
    const transEl = transBox.querySelector('.subtitle-translation');
    assert(transEl !== null, '创建 translation 元素');
    assertContains(transEl.innerHTML, 'md-bold', '翻译 markdown 渲染');
    const notesEl = transBox.querySelector('.subtitle-notes');
    assert(notesEl !== null, '创建 notes 元素');
    const noteLines = notesEl.querySelectorAll('.note-line');
    assert(noteLines.length === 2, `两行 note-line (实际 ${noteLines.length})`);
}

// --- updateCardTranslationNotes: 清空 ---
console.log('\n--- updateCardTranslationNotes: 清空 ---');
{
    const card = document.createElement('div');
    card.className = 'subtitle-card';
    updateCardTranslationNotes(card, { translation: 'has', notes: 'note' });
    assert(card.querySelector('.subtitle-translation-box') !== null, '先有 translation-box');
    updateCardTranslationNotes(card, { translation: '', notes: '' });
    assert(card.querySelector('.subtitle-translation-box') === null, '清空后 translation-box 移除');
}

// --- 回归: buildAllCardsHTML 输出可被 DOM 解析 ---
console.log('\n--- 回归: HTML 可被 DOM 解析 ---');
{
    const data = [
        { timestamp: 0, speaker: null, words: [{ surface: 'a', pos: 'EN', is_vocab: true, vocab_meaning: 'A' }], translation: '甲', notes: 'note' },
        { timestamp: 1000, speaker: null, words: [{ surface: 'b', pos: 'EN' }], translation: '', notes: '' },
    ];
    const html = buildAllCardsHTML(data, 'en');
    const { document: doc2 } = parseHTML(`<!DOCTYPE html><html><body>${html}</body></html>`);
    const cards = doc2.querySelectorAll('.subtitle-card');
    assert(cards.length === 2, `解析出 2 张卡片 (实际 ${cards.length})`);
    const vocabWords = doc2.querySelectorAll('.ai-vocab');
    assert(vocabWords.length === 1, '1 个 ai-vocab word');
}

console.log('\n=== 验证总结 ===');
console.log(`✅ 通过: ${pass}`);
console.log(`❌ 失败: ${fail}`);
console.log(fail === 0 ? '\n🎉 TM-101 回归测试全部通过！' : '\n⚠️ 存在失败用例，请检查！');
process.exit(fail === 0 ? 0 : 1);