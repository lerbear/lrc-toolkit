// ui-orchestrator.test.mjs — UIOrchestrator 单元测试（O5 任务 5.2）
import { createUIOrchestrator } from '../../src/overlay/modules/ui-orchestrator.js';

if (typeof globalThis.document === 'undefined') {
    function makeEl() {
        return {
            className: '', innerHTML: '', dataset: {}, children: [],
            appendChild(c) { this.children.push(c); },
            addEventListener: () => {}, removeEventListener: () => {},
            querySelector: () => null, querySelectorAll: () => [],
            remove: () => {},
            classList: { add: () => {}, remove: () => {}, contains: () => false },
            style: {}, scrollIntoView: () => {},
            getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
        };
    }
    globalThis.document = { createElement: makeEl };
}

let pass = 0, fail = 0;
function assert(cond, msg) { if (cond) { pass++; console.log(`  ✅ ${msg}`); } else { fail++; console.error(`  ❌ ${msg}`); } }

console.log('\n=== ui-orchestrator 单元测试 ===\n');

function makeRoot() {
    return {
        children: [],
        appendChild(c) { this.children.push(c); },
        querySelector: () => null,
    };
}

await (async () => {
    // --- mountUI 创建布局壳 + 组件 ---
    console.log('--- mountUI ---');
    {
        const orchestrator = createUIOrchestrator();
        const root = makeRoot();
        assert(typeof orchestrator.mountUI === 'function', 'mountUI 方法存在');
        assert(typeof orchestrator.updateUI === 'function', 'updateUI 方法存在');
        assert(typeof orchestrator.on === 'function', 'on 方法存在');
        assert(typeof orchestrator.destroyUI === 'function', 'destroyUI 方法存在');

        orchestrator.mountUI(root, { playbackPort: { play: () => {} } });
        assert(root.children.length > 0, 'mountUI 后 root 有子元素（布局壳）');

        orchestrator.destroyUI();
        assert(true, 'mountUI + destroyUI 不抛异常');
    }

    // --- updateUI 分发不抛异常 ---
    console.log('\n--- updateUI 分发 ---');
    {
        const orchestrator = createUIOrchestrator();
        const root = makeRoot();
        orchestrator.mountUI(root, { playbackPort: {} });

        orchestrator.updateUI({ subtitles: [], activeLineIndex: 0 });
        orchestrator.updateUI({ playbackState: { paused: false, currentTime: 10, duration: 100 } });
        orchestrator.updateUI({ mediaTitle: '测试' });
        orchestrator.updateUI({ ccSettings: { enabled: true } });
        orchestrator.updateUI({ drawerState: { tab: 'outline' } });
        assert(true, 'updateUI 各 props 分发不抛异常');

        orchestrator.destroyUI();
    }

    // --- on 订阅与取消 ---
    console.log('\n--- on 订阅与取消 ---');
    {
        const orchestrator = createUIOrchestrator();
        const unsub = orchestrator.on('card-click', () => {});
        assert(typeof unsub === 'function', 'on 返回取消函数');
        unsub();
        assert(true, '取消订阅不抛异常');
    }

    // --- destroyUI 清理 ---
    console.log('\n--- destroyUI 清理 ---');
    {
        const orchestrator = createUIOrchestrator();
        const root = makeRoot();
        orchestrator.mountUI(root, { playbackPort: {} });
        orchestrator.destroyUI();
        orchestrator.destroyUI();
        assert(true, '重复 destroyUI 不抛异常');
    }

    // --- mountUI 幂等 ---
    console.log('\n--- mountUI 幂等 ---');
    {
        const orchestrator = createUIOrchestrator();
        const root = makeRoot();
        orchestrator.mountUI(root, { playbackPort: {} });
        orchestrator.mountUI(root, { playbackPort: {} });
        const shells = root.children.filter(c => c.className === 'overlay-panel-shell');
        assert(shells.length === 1, '重复 mountUI 不创建第二个布局壳');
        orchestrator.destroyUI();
    }

    // --- 无 playbackPort 不崩溃 ---
    console.log('\n--- 无 playbackPort ---');
    {
        const orchestrator = createUIOrchestrator();
        const root = makeRoot();
        orchestrator.mountUI(root, {});
        assert(true, '无 playbackPort mountUI 不抛异常');
        orchestrator.destroyUI();
    }

    // --- updateUI 未 mount 时不抛异常 ---
    console.log('\n--- updateUI 未 mount ---');
    {
        const orchestrator = createUIOrchestrator();
        orchestrator.updateUI({ subtitles: [] });
        assert(true, '未 mount 时 updateUI 不抛异常');
    }
})();

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);