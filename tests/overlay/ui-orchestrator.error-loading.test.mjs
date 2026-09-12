// ui-orchestrator.error-loading.test.mjs — ui-orchestrator updateUI errorState/loadingState 分发测试（C3 任务 3.4）
/* global process */
import { createUIOrchestrator } from '../../src/overlay/modules/ui-orchestrator.js';

if (typeof globalThis.document === 'undefined') {
    function makeEl(tag) {
        const el = {
            tagName: (tag || 'div').toUpperCase(),
            className: '', innerHTML: '', textContent: '',
            dataset: {}, children: [],
            parentNode: null,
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

let pass = 0, fail = 0;
function assert(cond, msg) { if (cond) { pass++; console.log(`  ✅ ${msg}`); } else { fail++; console.error(`  ❌ ${msg}`); } }

console.log('\n=== ui-orchestrator errorState/loadingState 分发测试 ===\n');

function makeRoot() {
    return {
        children: [],
        appendChild(c) { this.children.push(c); },
        querySelector: () => null,
    };
}

// --- mountUI 创建 StatusComponent 并 mount ---
console.log('--- mountUI 编排 StatusComponent ---');
{
    const orchestrator = createUIOrchestrator();
    const root = makeRoot();
    orchestrator.mountUI(root, { playbackPort: {} });

    const shell = root.children.find(c => c.className === 'overlay-panel-shell');
    const statusRegion = shell.children.find(c => c.className && c.className.includes('overlay-region-status'));
    assert(statusRegion !== undefined, 'mountUI 创建 status 分区容器');
    assert(statusRegion.children.length > 0, 'status 分区有 StatusComponent 挂载');
    assert(statusRegion.children[0].className === 'status-component', '挂载的是 status-component');

    orchestrator.destroyUI();
}

// --- updateUI errorState 分发 ---
console.log('\n--- updateUI errorState 分发 ---');
{
    const orchestrator = createUIOrchestrator();
    const root = makeRoot();
    orchestrator.mountUI(root, { playbackPort: {} });

    const shell = root.children.find(c => c.className === 'overlay-panel-shell');
    const statusRegion = shell.children.find(c => c.className && c.className.includes('overlay-region-status'));
    const statusEl = statusRegion.children[0];

    orchestrator.updateUI({ errorState: { message: '字幕加载失败' } });
    assert(statusEl.dataset.state === 'error', 'updateUI errorState 分发至 StatusComponent（state === error）');
    assert(statusEl.children[1].textContent === '字幕加载失败', 'errorState 消息正确传递');

    orchestrator.destroyUI();
}

// --- updateUI loadingState 分发 ---
console.log('\n--- updateUI loadingState 分发 ---');
{
    const orchestrator = createUIOrchestrator();
    const root = makeRoot();
    orchestrator.mountUI(root, { playbackPort: {} });

    const shell = root.children.find(c => c.className === 'overlay-panel-shell');
    const statusRegion = shell.children.find(c => c.className && c.className.includes('overlay-region-status'));
    const statusEl = statusRegion.children[0];

    orchestrator.updateUI({ loadingState: { active: true, message: '加载中…' } });
    assert(statusEl.dataset.state === 'loading', 'updateUI loadingState 分发至 StatusComponent（state === loading）');
    assert(statusEl.children[1].textContent === '加载中…', 'loadingState 消息正确传递');

    orchestrator.updateUI({ loadingState: { active: false } });
    assert(statusEl.dataset.state === 'idle', 'loadingState active=false 分发（state === idle）');

    orchestrator.destroyUI();
}

// --- 现有 props 分发不变（向后兼容）---
console.log('\n--- 现有 props 向后兼容 ---');
{
    const orchestrator = createUIOrchestrator();
    const root = makeRoot();
    orchestrator.mountUI(root, { playbackPort: {} });

    orchestrator.updateUI({ subtitles: [], activeLineIndex: 0 });
    orchestrator.updateUI({ playbackState: { paused: false, currentTime: 10, duration: 100 } });
    orchestrator.updateUI({ mediaTitle: '测试' });
    orchestrator.updateUI({ ccSettings: { enabled: true } });
    orchestrator.updateUI({ drawerState: { tab: 'outline' } });
    assert(true, '现有 props 分发不抛异常（向后兼容）');

    const shell = root.children.find(c => c.className === 'overlay-panel-shell');
    const statusRegion = shell.children.find(c => c.className && c.className.includes('overlay-region-status'));
    const statusEl = statusRegion.children[0];
    assert(statusEl.dataset.state === 'idle', '无 errorState/loadingState 时 status 保持 idle');

    orchestrator.destroyUI();
}

// --- destroyUI 清理 StatusComponent ---
console.log('\n--- destroyUI 清理 StatusComponent ---');
{
    const orchestrator = createUIOrchestrator();
    const root = makeRoot();
    orchestrator.mountUI(root, { playbackPort: {} });

    orchestrator.updateUI({ errorState: { message: '错误' } });
    orchestrator.destroyUI();
    assert(true, 'destroyUI 后不抛异常');

    orchestrator.updateUI({ errorState: { message: '再错' } });
    assert(true, 'destroyUI 后 updateUI 不抛异常（_root 为 null 时安全返回）');
}

// --- errorState 优先 loadingState ---
console.log('\n--- errorState 优先 loadingState ---');
{
    const orchestrator = createUIOrchestrator();
    const root = makeRoot();
    orchestrator.mountUI(root, { playbackPort: {} });

    const shell = root.children.find(c => c.className === 'overlay-panel-shell');
    const statusRegion = shell.children.find(c => c.className && c.className.includes('overlay-region-status'));
    const statusEl = statusRegion.children[0];

    orchestrator.updateUI({ errorState: { message: '错误' }, loadingState: { active: true, message: '加载中' } });
    assert(statusEl.dataset.state === 'error', '同时传入时 errorState 优先');

    orchestrator.destroyUI();
}

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);