// card-list-component.filter-residue.test.mjs — 过滤残留回归测试（C6 任务 6.1）
/* global process */
import { createCardListComponent } from '../src/modules/ui-components/card-list-component.js';

let pass = 0, fail = 0;
function assert(cond, msg) { if (cond) { pass++; console.log(`  ✅ ${msg}`); } else { fail++; console.error(`  ❌ ${msg}`); } }

console.log('\n=== 过滤残留回归测试 ===\n');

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
        className: '', innerHTML: '', children: cards, style: {},
        classList: { add: () => {}, remove: () => {}, contains: () => false },
        addEventListener: () => {}, removeEventListener: () => {},
        appendChild(c) { cards.push(c); },
        querySelector: () => null,
        querySelectorAll(sel) { if (sel === '.subtitle-card') return cards; return []; },
        scrollTop: 0,
    };
}

function setupCards(root, lines) {
    const cards = lines.map((_, i) => makeMockCard(i));
    root.children = cards;
    root.querySelectorAll = (sel) => sel === '.subtitle-card' ? cards : [];
    return cards;
}

// --- 增删场景：filter 后 update 新数据无残留 ---
console.log('--- 增删场景 ---');
{
    const comp = createCardListComponent({ language: 'ja' });
    const root = makeMockRoot();
    comp.mount(root);

    const lines1 = [
        { text: 'a', timestamp: 0 },
        { text: 'b', timestamp: 1000 },
        { text: 'c', timestamp: 2000 },
    ];
    comp.update({ subtitles: lines1 });
    const cards1 = setupCards(root, lines1);
    comp.update({ subtitles: lines1 });

    comp.filter(line => line.text === 'a');
    assert(cards1[0].style.display === '', 'filter 后 a 可见');
    assert(cards1[1].style.display === 'none', 'filter 后 b 隐藏');
    assert(cards1[2].style.display === 'none', 'filter 后 c 隐藏');

    const lines2 = [
        { text: 'x', timestamp: 0 },
        { text: 'y', timestamp: 1000 },
    ];
    comp.update({ subtitles: lines2 });
    const cards2 = setupCards(root, lines2);
    comp.update({ subtitles: lines2 });

    assert(cards2[0].style.display !== 'none', '刷新后新卡片 x 无残留隐藏');
    assert(cards2[1].style.display !== 'none', '刷新后新卡片 y 无残留隐藏');

    comp.destroy();
}

// --- 刷新场景：filter 后 update 同一数据无残留 ---
console.log('\n--- 刷新场景 ---');
{
    const comp = createCardListComponent({ language: 'ja' });
    const root = makeMockRoot();
    comp.mount(root);

    const lines = [
        { text: 'a', timestamp: 0 },
        { text: 'b', timestamp: 1000 },
        { text: 'c', timestamp: 2000 },
    ];
    comp.update({ subtitles: lines });
    const cards1 = setupCards(root, lines);
    comp.update({ subtitles: lines });

    comp.filter(line => line.text === 'b');
    assert(cards1[0].style.display === 'none', 'filter 后 a 隐藏');
    assert(cards1[1].style.display === '', 'filter 后 b 可见');
    assert(cards1[2].style.display === 'none', 'filter 后 c 隐藏');

    comp.update({ subtitles: lines });
    const cards2 = setupCards(root, lines);
    comp.update({ subtitles: lines });

    assert(cards2[0].style.display !== 'none', '刷新后卡片 a 无残留隐藏');
    assert(cards2[1].style.display !== 'none', '刷新后卡片 b 无残留隐藏');
    assert(cards2[2].style.display !== 'none', '刷新后卡片 c 无残留隐藏');

    comp.destroy();
}

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);
