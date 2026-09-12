// status-component.test.mjs — StatusComponent 单元测试（C3 任务 3.4）
/* global process */
import { createStatusComponent } from '../../src/modules/ui-components/status-component.js';

if (typeof globalThis.document === 'undefined') {
    function makeEl(tag) {
        const el = {
            tagName: (tag || 'div').toUpperCase(),
            className: '', innerHTML: '', textContent: '',
            dataset: {}, children: [],
            parentNode: null,
            appendChild(c) { c.parentNode = this; this.children.push(c); },
            removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; },
            setAttribute: () => {}, getAttribute: () => null,
            addEventListener: () => {}, removeEventListener: () => {},
        };
        return el;
    }
    globalThis.document = { createElement: makeEl };
}

let pass = 0, fail = 0;
function assert(cond, msg) { if (cond) { pass++; console.log(`  ✅ ${msg}`); } else { fail++; console.error(`  ❌ ${msg}`); } }

console.log('\n=== StatusComponent 单元测试 ===\n');

// --- mount 创建 DOM 结构 ---
console.log('--- mount ---');
{
    const comp = createStatusComponent();
    assert(typeof comp.mount === 'function', 'mount 方法存在');
    assert(typeof comp.update === 'function', 'update 方法存在');
    assert(typeof comp.destroy === 'function', 'destroy 方法存在');
    assert(typeof comp.on === 'function', 'on 方法存在');

    const container = document.createElement('div');
    comp.mount(container);
    assert(container.children.length > 0, 'mount 后 container 有子元素');
    assert(container.children[0].className === 'status-component', '容器 className 为 status-component');
    assert(container.children[0].dataset.state === 'idle', '初始 dataset.state 为 idle');

    comp.destroy();
}

// --- update errorState ---
console.log('\n--- update errorState ---');
{
    const comp = createStatusComponent();
    const container = document.createElement('div');
    comp.mount(container);
    const statusEl = container.children[0];

    comp.update({ errorState: { message: '加载失败' } });
    assert(statusEl.dataset.state === 'error', 'errorState 后 dataset.state === error');
    assert(statusEl.children[1].textContent === '加载失败', 'errorState 消息正确设置');

    comp.destroy();
}

// --- update loadingState active true/false ---
console.log('\n--- update loadingState ---');
{
    const comp = createStatusComponent();
    const container = document.createElement('div');
    comp.mount(container);
    const statusEl = container.children[0];

    comp.update({ loadingState: { active: true, message: '加载中…' } });
    assert(statusEl.dataset.state === 'loading', 'loadingState active=true 后 state === loading');
    assert(statusEl.children[1].textContent === '加载中…', 'loadingState 消息正确设置');

    comp.update({ loadingState: { active: false } });
    assert(statusEl.dataset.state === 'idle', 'loadingState active=false 后 state === idle');
    assert(statusEl.children[1].textContent === '', 'loadingState active=false 后文本清空');

    comp.destroy();
}

// --- errorState 优先 loadingState ---
console.log('\n--- errorState 优先 loadingState ---');
{
    const comp = createStatusComponent();
    const container = document.createElement('div');
    comp.mount(container);
    const statusEl = container.children[0];

    comp.update({ errorState: { message: '错误' }, loadingState: { active: true, message: '加载中' } });
    assert(statusEl.dataset.state === 'error', '同时传入时 errorState 优先');
    assert(statusEl.children[1].textContent === '错误', '同时传入时显示 errorState 消息');

    comp.destroy();
}

// --- textContent 防 XSS ---
console.log('\n--- textContent 防 XSS ---');
{
    const comp = createStatusComponent();
    const container = document.createElement('div');
    comp.mount(container);
    const statusEl = container.children[0];

    const xssPayload = '<script>alert("xss")</script>';
    comp.update({ errorState: { message: xssPayload } });
    assert(statusEl.children[1].textContent === xssPayload, 'XSS payload 作为文本显示（textContent 不解析 HTML）');
    assert(!statusEl.children[1].innerHTML.includes('<script>'), 'innerHTML 不含 <script> 标签（textContent 赋值）');

    comp.destroy();
}

// --- update 空参数回归 idle ---
console.log('\n--- update 空参数 ---');
{
    const comp = createStatusComponent();
    const container = document.createElement('div');
    comp.mount(container);
    const statusEl = container.children[0];

    comp.update({ errorState: { message: '错误' } });
    assert(statusEl.dataset.state === 'error', '先设为 error');

    comp.update({});
    assert(statusEl.dataset.state === 'idle', '空参数后回归 idle');
    assert(statusEl.children[1].textContent === '', '空参数后文本清空');

    comp.destroy();
}

// --- destroy 清理 ---
console.log('\n--- destroy ---');
{
    const comp = createStatusComponent();
    const container = document.createElement('div');
    comp.mount(container);

    comp.destroy();
    assert(container.children.length === 0, 'destroy 后 container 无子元素');

    comp.destroy();
    assert(true, '重复 destroy 不抛异常');
}

// --- on 订阅 ---
console.log('\n--- on 订阅 ---');
{
    const comp = createStatusComponent();
    const unsub = comp.on('retry', () => {});
    assert(typeof unsub === 'function', 'on 返回取消函数');
    unsub();
    assert(true, '取消订阅不抛异常');
}

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);