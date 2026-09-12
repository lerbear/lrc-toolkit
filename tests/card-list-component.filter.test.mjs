// card-list-component.filter.test.mjs — C1 filter/clearFilter 单元测试
/* global process */
import { createCardListComponent } from '../src/modules/ui-components/card-list-component.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}

console.log('\n=== CardListComponent filter/clearFilter 单元测试 ===\n');

function makeMockCard(lineIndex) {
    return {
        className: 'subtitle-card',
        dataset: { lineIndex: String(lineIndex), timestamp: '0' },
        style: { display: '' },
        classList: { add: () => {}, remove: () => {}, contains: () => false },
        scrollIntoView: () => {},
        closest: function(sel) { return sel === '.subtitle-card' ? this : null; },
        addEventListener: () => {},
        querySelector: () => null,
        querySelectorAll: () => [],
    };
}

function makeMockRoot() {
    const cards = [];
    return {
        className: '',
        innerHTML: '',
        children: cards,
        style: {},
        classList: { add: () => {}, remove: () => {}, contains: () => false },
        addEventListener: () => {},
        removeEventListener: () => {},
        appendChild(c) { cards.push(c); },
        querySelector: () => null,
        querySelectorAll(sel) {
            if (sel === '.subtitle-card') return cards;
            return [];
        },
        scrollTop: 0,
    };
}

// --- filter 正常过滤 ---
console.log('--- filter 正常过滤 ---');
{
    const comp = createCardListComponent({ language: 'ja' });
    const root = makeMockRoot();
    comp.mount(root);

    const subtitles = [
        { text: 'hello', timestamp: 0 },
        { text: 'world', timestamp: 1000 },
        { text: 'foo', timestamp: 2000 },
    ];
    comp.update({ subtitles });

    // 模拟 querySelectorAll 返回 mock cards
    const mockCards = subtitles.map((_, i) => makeMockCard(i));
    root.children = mockCards;
    root.querySelectorAll = (sel) => sel === '.subtitle-card' ? mockCards : [];

    // 重新 update 以触发 _rebuildCards 缓存 _cardElements
    comp.update({ subtitles });
    root.querySelectorAll = (sel) => sel === '.subtitle-card' ? mockCards : [];

    comp.filter((card) => card.text.startsWith('h') || card.text.startsWith('f'));
    assert(mockCards[0].style.display === '', '以 h 开头的卡片可见 (hello)');
    assert(mockCards[1].style.display === 'none', '不以 h/f 开头的卡片隐藏 (world)');
    assert(mockCards[2].style.display === '', '以 f 开头的卡片可见 (foo)');

    comp.destroy();
}

// --- predicate 抛异常 Fail-closed ---
console.log('\n--- predicate 抛异常 Fail-closed ---');
{
    const comp = createCardListComponent({ language: 'ja' });
    const root = makeMockRoot();
    comp.mount(root);

    const subtitles = [
        { text: 'a', timestamp: 0 },
        { text: 'b', timestamp: 1000 },
    ];
    const mockCards = subtitles.map((_, i) => makeMockCard(i));
    root.children = mockCards;
    root.querySelectorAll = (sel) => sel === '.subtitle-card' ? mockCards : [];

    comp.update({ subtitles });

    const origWarn = console.warn;
    let warnCalled = false;
    console.warn = () => { warnCalled = true; };

    comp.filter((card) => {
        if (card.text === 'b') throw new Error('test error');
        return true;
    });

    console.warn = origWarn;
    assert(mockCards[0].style.display === '', '正常卡片可见');
    assert(mockCards[1].style.display === 'none', '抛异常卡片不可见 (Fail-closed)');
    assert(warnCalled, 'console.warn 被调用');

    comp.destroy();
}

// --- 全部抛异常所有卡片不可见 ---
console.log('\n--- 全部抛异常 ---');
{
    const comp = createCardListComponent({ language: 'ja' });
    const root = makeMockRoot();
    comp.mount(root);

    const subtitles = [
        { text: 'a', timestamp: 0 },
        { text: 'b', timestamp: 1000 },
    ];
    const mockCards = subtitles.map((_, i) => makeMockCard(i));
    root.children = mockCards;
    root.querySelectorAll = (sel) => sel === '.subtitle-card' ? mockCards : [];

    comp.update({ subtitles });

    const origWarn = console.warn;
    console.warn = () => {};

    comp.filter(() => { throw new Error('all fail'); });

    console.warn = origWarn;
    assert(mockCards[0].style.display === 'none', '卡片0不可见');
    assert(mockCards[1].style.display === 'none', '卡片1不可见');

    comp.destroy();
}

// --- clearFilter 幂等 ---
console.log('\n--- clearFilter 幂等 ---');
{
    const comp = createCardListComponent({ language: 'ja' });
    const root = makeMockRoot();
    comp.mount(root);

    const subtitles = [
        { text: 'a', timestamp: 0 },
        { text: 'b', timestamp: 1000 },
    ];
    const mockCards = subtitles.map((_, i) => makeMockCard(i));
    root.children = mockCards;
    root.querySelectorAll = (sel) => sel === '.subtitle-card' ? mockCards : [];

    comp.update({ subtitles });

    // 无过滤时 clearFilter 无操作
    comp.clearFilter();
    assert(mockCards[0].style.display === '', '无过滤时 clearFilter 无操作 (卡片0)');
    assert(mockCards[1].style.display === '', '无过滤时 clearFilter 无操作 (卡片1)');

    // 过滤后 clearFilter 全量恢复
    comp.filter(() => false);
    assert(mockCards[0].style.display === 'none', '过滤后卡片0隐藏');
    comp.clearFilter();
    assert(mockCards[0].style.display === '', 'clearFilter 后卡片0恢复');
    assert(mockCards[1].style.display === '', 'clearFilter 后卡片1恢复');

    // 再次 clearFilter 幂等
    comp.clearFilter();
    assert(mockCards[0].style.display === '', '再次 clearFilter 幂等');

    comp.destroy();
}

// --- update 刷新清除过滤状态 ---
console.log('\n--- update 刷新清除过滤状态 ---');
{
    const comp = createCardListComponent({ language: 'ja' });
    const root = makeMockRoot();
    comp.mount(root);

    const subtitles1 = [
        { text: 'a', timestamp: 0 },
        { text: 'b', timestamp: 1000 },
    ];
    const mockCards1 = subtitles1.map((_, i) => makeMockCard(i));
    root.children = mockCards1;
    root.querySelectorAll = (sel) => sel === '.subtitle-card' ? mockCards1 : [];

    comp.update({ subtitles: subtitles1 });
    comp.filter(() => false);
    assert(mockCards1[0].style.display === 'none', '过滤后卡片隐藏');

    // update 新数据
    const subtitles2 = [
        { text: 'x', timestamp: 0 },
        { text: 'y', timestamp: 1000 },
        { text: 'z', timestamp: 2000 },
    ];
    const mockCards2 = subtitles2.map((_, i) => makeMockCard(i));
    mockCards2.forEach(c => c.style.display = '');
    root.children = mockCards2;
    root.querySelectorAll = (sel) => sel === '.subtitle-card' ? mockCards2 : [];

    comp.update({ subtitles: subtitles2 });
    assert(mockCards2[0].style.display === '', 'update 后新卡片0无过滤残留');
    assert(mockCards2[1].style.display === '', 'update 后新卡片1无过滤残留');
    assert(mockCards2[2].style.display === '', 'update 后新卡片2无过滤残留');

    comp.destroy();
}

// --- filter 非函数 predicate 安全返回 ---
console.log('\n--- filter 非函数 predicate ---');
{
    const comp = createCardListComponent({ language: 'ja' });
    const root = makeMockRoot();
    comp.mount(root);

    const subtitles = [{ text: 'a', timestamp: 0 }];
    const mockCards = [makeMockCard(0)];
    root.children = mockCards;
    root.querySelectorAll = (sel) => sel === '.subtitle-card' ? mockCards : [];

    comp.update({ subtitles });
    comp.filter(null);
    assert(mockCards[0].style.display === '', '非函数 predicate 不改变 display');

    comp.destroy();
}

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);