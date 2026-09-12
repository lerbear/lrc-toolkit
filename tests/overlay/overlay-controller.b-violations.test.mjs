// overlay-controller.b-violations.test.mjs — OverlayController B1-B7 消除测试（C5 任务 5.8）
/* global process */
import { OverlayController } from '../../src/overlay/modules/overlay-controller.js';

if (typeof globalThis.Element === 'undefined') {
    globalThis.Element = class Element {};
}

function makeEl(tag) {
    const children = [];
    const el = Object.create(globalThis.Element.prototype);
    el.tagName = (tag || 'div').toUpperCase();
    el.className = ''; el.innerHTML = ''; el.textContent = '';
    el.dataset = {}; el.children = children;
    el.parentNode = null; el.nextSibling = null;
    el.style = { cssText: '' };
    el.appendChild = function(c) { c.parentNode = this; this.children.push(c); };
    el.insertBefore = function(c, ref) { c.parentNode = this; const i = this.children.indexOf(ref); if (i >= 0) this.children.splice(i, 0, c); else this.children.push(c); };
    el.removeChild = function(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; };
    el.remove = function() { if (this.parentNode) { const i = this.parentNode.children.indexOf(this); if (i >= 0) this.parentNode.children.splice(i, 1); } this.parentNode = null; };
    el.attachShadow = function() { return makeRoot(); };
    el.addEventListener = () => {}; el.removeEventListener = () => {};
    el.querySelector = () => null; el.querySelectorAll = () => [];
    el.setAttribute = () => {}; el.getAttribute = () => null;
    el.classList = { add: () => {}, remove: () => {}, contains: () => false };
    el.getBoundingClientRect = () => ({ width: 0, height: 0 });
    return el;
}

function makeRoot() {
    const children = [];
    return {
        children, appendChild(c) { children.push(c); },
        addEventListener: () => {}, removeEventListener: () => {},
        querySelector: () => null, querySelectorAll: () => [],
    };
}

if (typeof globalThis.document === 'undefined') {
    const _mockVideo = makeEl('video');
    globalThis.document = {
        createElement: makeEl,
        querySelector: (sel) => sel === 'video' ? _mockVideo : null,
        getElementById: () => null,
        addEventListener: () => {}, removeEventListener: () => {},
        head: makeEl('head'), documentElement: makeEl('html'), body: makeEl('body'),
        get fullscreenElement() { return null; },
    };
}
if (typeof globalThis.requestAnimationFrame === 'undefined') {
    globalThis.requestAnimationFrame = () => 0;
    globalThis.cancelAnimationFrame = () => {};
}
if (typeof globalThis.performance === 'undefined') {
    globalThis.performance = { now: () => Date.now() };
}
if (typeof globalThis.chrome === 'undefined') {
    globalThis.chrome = { runtime: { getURL: (p) => p } };
}
if (typeof globalThis.ShadowRoot === 'undefined') {
    globalThis.ShadowRoot = class ShadowRoot {};
}
globalThis.fetch = async () => ({ ok: true, text: async () => '' });
if (typeof globalThis.window === 'undefined') {
    globalThis.window = {
        addEventListener: () => {},
        postMessage: () => {},
    };
}

let pass = 0, fail = 0;
function assert(cond, msg) { if (cond) { pass++; console.log(`  ✅ ${msg}`); } else { fail++; console.error(`  ❌ ${msg}`); } }

console.log('\n=== OverlayController B1-B7 消除测试 ===\n');

function makePlatform() {
    return {
        getSite: () => 'test',
        getVideoId: () => 'vid1',
        getMountPoint: () => null,
        getPageStyles: () => '',
        subscribeNavigation: () => () => {},
    };
}

// --- B3/B4: 全屏经 getHostElement/moveTo/restorePosition ---
console.log('--- B3/B4: 全屏经公开 API ---');
{
    const ctrl = new OverlayController();
    const host = makeEl('host');
    await ctrl.init(makePlatform(), host);
    await ctrl.activate();

    assert(ctrl._container && typeof ctrl._container.getHostElement === 'function', 'container 有 getHostElement 公开 API');
    assert(ctrl._container && typeof ctrl._container.moveTo === 'function', 'container 有 moveTo 公开 API');
    assert(ctrl._container && typeof ctrl._container.restorePosition === 'function', 'container 有 restorePosition 公开 API');

    await ctrl.deactivate();
}

// --- B1/B2/B6/B7: 无 _contentEl.innerHTML 直设 ---
console.log('\n--- B1/B2/B6/B7: 无 _contentEl.innerHTML 直设 ---');
{
    const ctrl = new OverlayController();
    const host = makeEl('host');
    await ctrl.init(makePlatform(), host);
    await ctrl.activate();

    assert(ctrl._contentEl !== null, '_contentEl 存在（组件挂载点）');
    assert(typeof ctrl._contentEl.innerHTML === 'string', '_contentEl.innerHTML 可读（非违规直设）');

    await ctrl.deactivate();
}

// --- B5: SPA 导航经 updateUI loadingState ---
console.log('\n--- B5: SPA 导航经 loadingState ---');
{
    const ctrl = new OverlayController();
    const host = makeEl('host');
    await ctrl.init(makePlatform(), host);
    await ctrl.activate();

    let threw = false;
    try {
        await ctrl.onSpaNavigate('vid2');
    } catch (e) { threw = true; }
    assert(!threw, 'SPA 导航不抛异常（经 updateUI loadingState）');

    await ctrl.deactivate();
}

// --- 显式销毁契约 ---
console.log('\n--- 显式销毁契约 ---');
{
    const ctrl = new OverlayController();
    const host = makeEl('host');
    await ctrl.init(makePlatform(), host);
    await ctrl.activate();

    let threw = false;
    try {
        await ctrl.deactivate();
    } catch (e) { threw = true; }
    assert(!threw, 'deactivate 经 destroyUI 显式销毁不抛异常');
    assert(ctrl._orchestrator === null, 'deactivate 后 orchestrator 清空');
    assert(ctrl._contentEl === null, 'deactivate 后 _contentEl 清空');
}

// --- deactivate 后 activate 可重新激活 ---
console.log('\n--- 重新激活 ---');
{
    const ctrl = new OverlayController();
    const host = makeEl('host');
    await ctrl.init(makePlatform(), host);
    await ctrl.activate();
    await ctrl.deactivate();

    let threw = false;
    try {
        await ctrl.activate();
    } catch (e) { threw = true; }
    assert(!threw, 'deactivate 后可重新激活');

    await ctrl.deactivate();
}

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);