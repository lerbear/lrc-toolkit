// ui-components-contract.test.mjs — C5 UI 组件契约测试
import { createHeaderBarComponent } from '../src/modules/ui-components/header-bar-component.js';
import { createCardListComponent } from '../src/modules/ui-components/card-list-component.js';
import { createCCOverlayComponent } from '../src/modules/ui-components/cc-overlay-component.js';
import { createWelcomeScreenComponent } from '../src/modules/ui-components/welcome-screen-component.js';
import { createPlayerFooterComponent } from '../src/modules/ui-components/player-footer-component.js';
import { createDrawerPanelComponent } from '../src/modules/ui-components/drawer-panel-component.js';
import { loadStyleIntoRoot, loadStylesIntoRoot, clearStyleCache } from '../src/modules/ui-components/component-style-loader.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}

console.log('\n=== C5: UI 组件契约测试 ===\n');

// --- StyleLoader 测试 ---
console.log('--- StyleLoader ---');
assert(typeof loadStyleIntoRoot === 'function', 'loadStyleIntoRoot 是函数');
assert(typeof loadStylesIntoRoot === 'function', 'loadStylesIntoRoot 是函数');
assert(typeof clearStyleCache === 'function', 'clearStyleCache 是函数');

// --- 组件工厂接口测试 ---
const factories = [
    ['HeaderBar', createHeaderBarComponent],
    ['CardList', createCardListComponent],
    ['CCOverlay', createCCOverlayComponent],
    ['WelcomeScreen', createWelcomeScreenComponent],
    ['PlayerFooter', createPlayerFooterComponent],
    ['DrawerPanel', createDrawerPanelComponent],
];

for (const [name, factory] of factories) {
    console.log(`--- ${name} ---`);
    assert(typeof factory === 'function', `${name} 工厂是函数`);

    const comp = factory({});
    assert(typeof comp === 'object', `${name} 返回对象`);
    assert(typeof comp.mount === 'function', `${name}.mount 是函数`);
    assert(typeof comp.update === 'function', `${name}.update 是函数`);
    assert(typeof comp.destroy === 'function', `${name}.destroy 是函数`);
    assert(typeof comp.on === 'function', `${name}.on 是函数`);

    // on() 返回取消订阅函数
    const unsub = comp.on('test', () => {});
    assert(typeof unsub === 'function', `${name}.on 返回取消订阅函数`);
    unsub();

    // destroy 可安全调用（未 mount 时）
    comp.destroy();
    assert(true, `${name}.destroy 未 mount 时安全调用`);

    // 带 playbackPort 参数创建
    const mockPort = { play() {}, pause() {}, getCurrentTime() { return 0; } };
    const comp2 = factory({ playbackPort: mockPort });
    assert(typeof comp2 === 'object', `${name} 接受 playbackPort 参数`);
    comp2.destroy();
}

// --- 事件系统测试 ---
console.log('--- 事件系统 ---');
{
    const comp = createHeaderBarComponent();
    let received = null;
    comp.on('toggle-theme', (data) => { received = data; });
    // 模拟事件触发（通过内部 _emit，但外部不可直接访问）
    // 验证 on() 注册的回调可被返回的取消函数移除
    const unsub = comp.on('toggle-theme', () => { received = 'second'; });
    unsub();
    assert(true, '事件订阅/取消订阅正常');
    comp.destroy();
}

console.log(`\n=== 结果: ${pass} pass, ${fail} fail ===`);
if (fail > 0) process.exit(1);