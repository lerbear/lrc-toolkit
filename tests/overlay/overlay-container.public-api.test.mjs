// overlay-container.public-api.test.mjs — C2 getHostElement/moveTo/restorePosition 单元测试
/* global process */
// Node.js 环境无 DOM 全局对象，注入最小 Element mock 供 instanceof 检查与 Object.create 使用
if (typeof globalThis.Element === 'undefined') {
    globalThis.Element = class Element {};
}

import { OverlayContainer } from '../../src/overlay/modules/overlay-container.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}

console.log('\n=== OverlayContainer 公开 API 单元测试 ===\n');

function makeMockEl(id) {
    const children = [];
    const el = Object.create(globalThis.Element.prototype);
    el.id = id || '';
    el.tagName = 'DIV';
    el.children = children;
    el.childNodes = children;
    el.parentNode = null;
    el.nextSibling = null;
    el.style = { cssText: '' };
    el.dataset = {};
    el.classList = { add: () => {}, remove: () => {}, contains: () => false };
    el.appendChild = function(c) { c.parentNode = this; this.children.push(c); };
    el.insertBefore = function(c, ref) { c.parentNode = this; const idx = this.children.indexOf(ref); if (idx >= 0) this.children.splice(idx, 0, c); else this.children.push(c); };
    el.remove = function() { if (this.parentNode) { const idx = this.parentNode.children.indexOf(this); if (idx >= 0) this.parentNode.children.splice(idx, 1); } this.parentNode = null; };
    el.removeChild = function(c) { const idx = this.children.indexOf(c); if (idx >= 0) this.children.splice(idx, 1); c.parentNode = null; };
    el.attachShadow = function() { return makeMockShadowRoot(); };
    el.addEventListener = () => {};
    el.removeEventListener = () => {};
    el.querySelector = () => null;
    el.querySelectorAll = () => [];
    el.getBoundingClientRect = () => ({ width: 0, height: 0 });
    return el;
}

function makeMockShadowRoot() {
    const children = [];
    return {
        children,
        appendChild(c) { children.push(c); },
        addEventListener: () => {},
        removeEventListener: () => {},
        querySelector: () => null,
        querySelectorAll: () => [],
    };
}

function setupDocument() {
    const docHead = makeMockEl('head');
    const docBody = makeMockEl('body');
    globalThis.document = {
        createElement: (tag) => makeMockEl(tag),
        querySelector: () => null,
        getElementById: () => null,
        head: docHead,
        documentElement: docHead,
        body: docBody,
    };
    return { docHead, docBody };
}

// --- getHostElement 返回稳定引用 ---
console.log('--- getHostElement ---');
{
    setupDocument();
    const container = new OverlayContainer();
    const host = makeMockEl('host');
    const root = container.mount(host, null);
    assert(root !== null, 'mount 成功');

    const el1 = container.getHostElement();
    const el2 = container.getHostElement();
    assert(el1 !== null, 'getHostElement 返回非 null');
    assert(el1 === el2, '多次调用返回同一引用');

    container.destroy();
}

// --- moveTo 正常移动 ---
console.log('\n--- moveTo 正常移动 ---');
{
    setupDocument();
    const container = new OverlayContainer();
    const host = makeMockEl('host');
    container.mount(host, null);

    const wrapper = container.getHostElement();
    const newParent = makeMockEl('newParent');
    container.moveTo(newParent);
    assert(wrapper.parentNode === newParent, 'moveTo 后 parentNode === newParent');

    container.destroy();
}

// --- moveTo 非 Element 抛 TypeError ---
console.log('\n--- moveTo 非 Element 抛 TypeError ---');
{
    setupDocument();
    const container = new OverlayContainer();
    const host = makeMockEl('host');
    container.mount(host, null);

    const wrapper = container.getHostElement();
    const origParent = wrapper.parentNode;

    let threw = false;
    try { container.moveTo(null); } catch (e) { threw = e instanceof TypeError; }
    assert(threw, 'moveTo(null) 抛 TypeError');
    assert(wrapper.parentNode === origParent, '抛异常后位置不变');

    threw = false;
    try { container.moveTo('string'); } catch (e) { threw = e instanceof TypeError; }
    assert(threw, "moveTo('string') 抛 TypeError");

    threw = false;
    try { container.moveTo(undefined); } catch (e) { threw = e instanceof TypeError; }
    assert(threw, 'moveTo(undefined) 抛 TypeError');

    container.destroy();
}

// --- 多次 moveTo 锚点不覆盖 ---
console.log('\n--- 多次 moveTo 锚点不覆盖 ---');
{
    setupDocument();
    const container = new OverlayContainer();
    const origHost = makeMockEl('origHost');
    container.mount(origHost, null);

    const wrapper = container.getHostElement();
    const origParent = wrapper.parentNode;

    const parentA = makeMockEl('A');
    const parentB = makeMockEl('B');
    container.moveTo(parentA);
    container.moveTo(parentB);
    assert(wrapper.parentNode === parentB, 'moveTo(B) 后 parentNode === B');

    container.restorePosition();
    assert(wrapper.parentNode === origParent, 'restorePosition 恢复至最初位置（非 B）');

    container.destroy();
}

// --- restorePosition 未 moveTo 时幂等 ---
console.log('\n--- restorePosition 幂等 ---');
{
    setupDocument();
    const container = new OverlayContainer();
    const host = makeMockEl('host');
    container.mount(host, null);

    const wrapper = container.getHostElement();
    const origParent = wrapper.parentNode;

    container.restorePosition();
    assert(wrapper.parentNode === origParent, '未 moveTo 时 restorePosition 无操作');

    container.restorePosition();
    assert(true, '再次 restorePosition 不抛异常');

    container.destroy();
}

// --- restorePosition 恢复后锚点清空 ---
console.log('\n--- restorePosition 锚点清空 ---');
{
    setupDocument();
    const container = new OverlayContainer();
    const host = makeMockEl('host');
    container.mount(host, null);

    const wrapper = container.getHostElement();
    const origParent = wrapper.parentNode;

    const newParent = makeMockEl('new');
    container.moveTo(newParent);
    container.restorePosition();
    assert(wrapper.parentNode === origParent, '恢复到原始位置');

    // 再次 restorePosition 应无操作（锚点已清空）
    container.restorePosition();
    assert(wrapper.parentNode === origParent, '锚点清空后 restorePosition 无操作');

    container.destroy();
}

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);