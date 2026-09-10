// test-helper.js - 共享测试辅助工具
export let passCount = 0;
export let failCount = 0;

export function assert(condition, message) {
    if (condition) {
        passCount++;
        console.log(`  ✅ ${message}`);
    } else {
        failCount++;
        console.error(`  ❌ ${message}`);
    }
}

export function resetCounters() {
    passCount = 0;
    failCount = 0;
}

export function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

export function createMockVideo(currentTime = 0, playbackRate = 1) {
    const listeners = {};
    const video = {
        currentTime,
        playbackRate,
        addEventListener: (event, cb) => {
            if (!listeners[event]) listeners[event] = [];
            listeners[event].push(cb);
        },
        removeEventListener: (event, cb) => {
            if (listeners[event]) {
                listeners[event] = listeners[event].filter(l => l !== cb);
            }
        },
        emit: (event) => {
            if (listeners[event]) {
                listeners[event].forEach(cb => cb());
            }
        },
    };
    return video;
}

export function createMockSubtitles(count, intervalMs = 2000) {
    const data = [];
    for (let i = 0; i < count; i++) {
        data.push({
            timestamp: i * intervalMs,
            text: `line-${i}`,
            translation: '',
        });
    }
    return data;
}

export function setupChromeMock() {
    let mockCallCount = 0;
    globalThis.chrome = {
        runtime: {
            sendMessage: async (msg) => {
                mockCallCount++;
                if (msg.type === 'TRANSLATE') {
                    const translations = msg.texts.map(t => `[译]${t}`);
                    return { translations };
                }
                if (msg.type === 'TRANSLATE_ABORT') return {};
                return {};
            },
        },
        storage: {
            local: {
                get: async () => ({}),
                set: async () => {},
            },
        },
    };
    return {
        getCallCount: () => mockCallCount,
        resetCallCount: () => { mockCallCount = 0; },
    };
}

export function printSummary(label) {
    console.log('\n=== 验证总结 ===');
    console.log(`✅ 通过: ${passCount}`);
    console.log(`❌ 失败: ${failCount}`);
    console.log(failCount === 0 ? `\n🎉 ${label} 全部通过！` : '\n⚠️ 存在失败用例，请检查！');
    return failCount === 0;
}