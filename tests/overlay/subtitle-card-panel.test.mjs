// subtitle-card-panel.test.mjs — SubtitleCardPanel 改造测试（C4 任务 4.5）
/* global process */
import { SubtitleCardPanel } from '../../src/overlay/modules/subtitle-card-panel.js';

if (typeof globalThis.document === 'undefined') {
    function makeEl(tag) {
        const children = [];
        const el = {
            tagName: (tag || 'div').toUpperCase(),
            className: '', _innerHTML: '', dataset: {}, children,
            parentNode: null,
            get innerHTML() { return this._innerHTML; },
            set innerHTML(v) { this._innerHTML = v; this._innerHTMLSetCount = (this._innerHTMLSetCount || 0) + 1; },
            _innerHTMLSetCount: 0,
            appendChild(c) { c.parentNode = this; this.children.push(c); },
            removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; },
            remove() { if (this.parentNode) { const i = this.parentNode.children.indexOf(this); if (i >= 0) this.parentNode.children.splice(i, 1); } this.parentNode = null; },
            setAttribute: () => {}, getAttribute: () => null,
            addEventListener: () => {}, removeEventListener: () => {},
            querySelector: () => null, querySelectorAll: () => [],
            classList: { add: () => {}, remove: () => {}, contains: () => false },
            style: {}, scrollIntoView: () => {},
            getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
        };
        return el;
    }
    globalThis.document = { createElement: makeEl };
}
if (typeof globalThis.requestAnimationFrame === 'undefined') {
    globalThis.requestAnimationFrame = () => 0;
    globalThis.cancelAnimationFrame = () => {};
}

let pass = 0, fail = 0;
function assert(cond, msg) { if (cond) { pass++; console.log(`  ✅ ${msg}`); } else { fail++; console.error(`  ❌ ${msg}`); } }

console.log('\n=== SubtitleCardPanel 改造测试（C4） ===\n');

// --- A1/A2: filter/clearFilter 经声明式接口 ---
console.log('--- A1/A2: filter/clearFilter 经声明式接口 ---');
{
    const panel = new SubtitleCardPanel();
    const root = document.createElement('div');
    panel.mount(root);

    const lines = [
        { timestamp: 1000, text: 'line1' },
        { timestamp: 2000, text: 'line2' },
        { timestamp: 3000, text: 'line3' },
    ];
    panel.render(lines);

    let threw = false;
    try {
        panel.filter(line => line.timestamp > 1500);
    } catch (e) { threw = true; }
    assert(!threw, 'filter 经声明式接口不抛异常');

    threw = false;
    try {
        panel.clearFilter();
    } catch (e) { threw = true; }
    assert(!threw, 'clearFilter 经声明式接口不抛异常');

    panel.destroy();
}

// --- A3: 空字幕经 update 接口而非 mount 点 innerHTML 直设 ---
console.log('\n--- A3: 空字幕经 update 接口 ---');
{
    const panel = new SubtitleCardPanel();
    const root = document.createElement('div');
    panel.mount(root);

    let threw = false;
    try {
        panel.render([]);
    } catch (e) { threw = true; }
    assert(!threw, '空字幕经 update 接口不抛异常');
    assert(panel._cardComponent !== null, '空字幕时组件已创建（经 update 接口）');

    panel.destroy();
}

// --- A4: destroy 由 component.destroy 负责 ---
console.log('\n--- A4: destroy 由 component.destroy 负责 ---');
{
    const panel = new SubtitleCardPanel();
    const root = document.createElement('div');
    panel.mount(root);

    panel.render([{ timestamp: 1000, text: 'line1' }]);
    assert(panel._cardComponent !== null, 'render 后组件存在');

    panel.destroy();
    assert(panel._cardComponent === null, 'destroy 后 _cardComponent 清空（由 component.destroy 负责）');
}

// --- filter 未 render 时不抛异常 ---
console.log('\n--- filter 未 render 时安全 ---');
{
    const panel = new SubtitleCardPanel();
    const root = document.createElement('div');
    panel.mount(root);

    let threw = false;
    try {
        panel.filter(() => true);
        panel.clearFilter();
    } catch (e) { threw = true; }
    assert(!threw, '未 render 时 filter/clearFilter 不抛异常');

    panel.destroy();
}

// --- render 正常字幕后高亮 ---
console.log('\n--- render + highlight 正常 ---');
{
    const panel = new SubtitleCardPanel();
    const root = document.createElement('div');
    panel.mount(root);

    const lines = [
        { timestamp: 1000, text: 'line1' },
        { timestamp: 2000, text: 'line2' },
    ];
    panel.render(lines);

    let threw = false;
    try {
        panel.highlight(0);
        panel.highlight(1);
    } catch (e) { threw = true; }
    assert(!threw, 'highlight 经组件 update 不抛异常');

    panel.destroy();
}

// --- destroy 后操作安全 ---
console.log('\n--- destroy 后安全 ---');
{
    const panel = new SubtitleCardPanel();
    const root = document.createElement('div');
    panel.mount(root);
    panel.render([{ timestamp: 1000, text: 'line1' }]);
    panel.destroy();

    let threw = false;
    try {
        panel.render([]);
        panel.highlight(0);
        panel.filter(() => true);
        panel.clearFilter();
    } catch (e) { threw = true; }
    assert(!threw, 'destroy 后各方法不抛异常');
}

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);