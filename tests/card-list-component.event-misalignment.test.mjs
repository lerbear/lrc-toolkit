// card-list-component.event-misalignment.test.mjs — 过滤状态下事件错位回归测试（C6 任务 6.2）
/* global process */
import { createCardListComponent } from '../src/modules/ui-components/card-list-component.js';

let pass = 0, fail = 0;
function assert(cond, msg) { if (cond) { pass++; console.log(`  ✅ ${msg}`); } else { fail++; console.error(`  ❌ ${msg}`); } }

console.log('\n=== 过滤状态下事件错位回归测试 ===\n');

function makeMockCard(lineIndex) {
    return {
        className: 'subtitle-card',
        dataset: { lineIndex: String(lineIndex), timestamp: String(lineIndex * 1000) },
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
    const handlers = {};
    return {
        className: '', innerHTML: '', children: cards, style: {},
        classList: { add: () => {}, remove: () => {}, contains: () => false },
        addEventListener(event, handler) { handlers[event] = handler; },
        removeEventListener: () => {},
        appendChild(c) { cards.push(c); },
        querySelector: () => null,
        querySelectorAll(sel) { if (sel === '.subtitle-card') return cards; return []; },
        scrollTop: 0,
        _handlers: handlers,
    };
}

function setupCards(root, lines) {
    const cards = lines.map((_, i) => makeMockCard(i));
    root.children = cards;
    root.querySelectorAll = (sel) => sel === '.subtitle-card' ? cards : [];
    return cards;
}

// --- 过滤下点击可见卡片：事件 lineIndex 正确 ---
console.log('--- 过滤下点击可见卡片 ---');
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
    const cards = setupCards(root, lines);
    comp.update({ subtitles: lines });

    comp.filter(line => line.text === 'a' || line.text === 'c');
    assert(cards[0].style.display === '', 'a 可见');
    assert(cards[1].style.display === 'none', 'b 隐藏');
    assert(cards[2].style.display === '', 'c 可见');

    let clickedLineIndex = null;
    comp.on('card-click', ({ lineIndex }) => { clickedLineIndex = lineIndex; });

    root._handlers.click({ target: cards[2] });
    assert(clickedLineIndex === 2, '点击卡片 c (lineIndex=2) 事件 lineIndex 正确');

    clickedLineIndex = null;
    root._handlers.click({ target: cards[0] });
    assert(clickedLineIndex === 0, '点击卡片 a (lineIndex=0) 事件 lineIndex 正确');

    comp.destroy();
}

// --- clearFilter 后恢复全部卡片事件正常 ---
console.log('\n--- clearFilter 后恢复 ---');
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
    const cards = setupCards(root, lines);
    comp.update({ subtitles: lines });

    comp.filter(line => line.text === 'a');
    assert(cards[1].style.display === 'none', 'b 被过滤隐藏');

    comp.clearFilter();
    assert(cards[0].style.display === '', 'clearFilter 后 a 可见');
    assert(cards[1].style.display === '', 'clearFilter 后 b 可见');
    assert(cards[2].style.display === '', 'clearFilter 后 c 可见');

    let clickedLineIndex = null;
    comp.on('card-click', ({ lineIndex }) => { clickedLineIndex = lineIndex; });

    root._handlers.click({ target: cards[1] });
    assert(clickedLineIndex === 1, 'clearFilter 后点击原被过滤卡片 b (lineIndex=1) 事件正确');

    comp.destroy();
}

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);