// learning-db-adapter.test.mjs — C3 适配器单元测试
import { createLearningDBAdapter } from '../src/player/adapters/learning-db-adapter.js';
import { LEARNING_RECORD_PORT } from '../src/modules/ports/port-token.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}

console.log('\n=== C3: learning-db-adapter 测试 ===\n');

function createMockLearningDB() {
    return {
        _calls: {},
        async init() { this._calls.init = true; },
        async findOrCreatePairing(opts) { this._calls.findOrCreatePairing = opts; return { pairing_id: 'p1', ...opts }; },
        async getPairing(sid) { this._calls.getPairing = sid; return { pairing_id: 'p1', source_id: sid }; },
        async putPairing(p) { this._calls.putPairing = p; },
        async putRecord(r) { this._calls.putRecord = r; },
        async getRecord(sid) { this._calls.getRecord = sid; return { source_id: sid, data: {} }; },
        async putParsedCues(id, fmt, cues) { this._calls.putParsedCues = { id, fmt, cues }; },
        async getParsedCues(id) { this._calls.getParsedCues = id; return { format: 'srt', cues: [] }; },
        async computeFileHash(file) { this._calls.computeFileHash = file; return 'hash123'; },
        async putHandle(h) { this._calls.putHandle = h; },
        async getHandleByHash(fh) { this._calls.getHandleByHash = fh; return { handle_id: 'h1', file_hash: fh }; },
        makeSourceId(type, id) { this._calls.makeSourceId = { type, id }; return `${type}:${id}`; },
    };
}

console.log('--- 契约令牌 ---');
{
    const mock = createMockLearningDB();
    const adapter = createLearningDBAdapter(mock);
    assert(adapter[LEARNING_RECORD_PORT] === true, '适配器带 LEARNING_RECORD_PORT 令牌');
}

console.log('\n--- 方法委托 ---');
{
    const mock = createMockLearningDB();
    const adapter = createLearningDBAdapter(mock);

    adapter.init();
    assert(mock._calls.init === true, 'init 委托');

    adapter.makeSourceId('youtube', 'vid1');
    assert(mock._calls.makeSourceId.type === 'youtube', 'makeSourceId type 委托');
    assert(mock._calls.makeSourceId.id === 'vid1', 'makeSourceId id 委托');
}

console.log('\n--- 异步方法委托 ---');
{
    const mock = createMockLearningDB();
    const adapter = createLearningDBAdapter(mock);

    const pairing = await adapter.findOrCreatePairing({ source_type: 'youtube', source_id: 'v1' });
    assert(pairing.pairing_id === 'p1', 'findOrCreatePairing 返回值');
    assert(mock._calls.findOrCreatePairing.source_type === 'youtube', 'findOrCreatePairing opts 委托');

    const rec = await adapter.getRecord('src1');
    assert(rec.source_id === 'src1', 'getRecord 返回值');

    const hash = await adapter.computeFileHash({});
    assert(hash === 'hash123', 'computeFileHash 返回值');

    const handle = await adapter.getHandleByHash('fh1');
    assert(handle.file_hash === 'fh1', 'getHandleByHash 返回值');

    await adapter.putRecord({ source_id: 's1', data: { x: 1 } });
    assert(mock._calls.putRecord.source_id === 's1', 'putRecord 委托');

    await adapter.putParsedCues('cid', 'srt', []);
    assert(mock._calls.putParsedCues.id === 'cid', 'putParsedCues 委托');
    assert(mock._calls.putParsedCues.fmt === 'srt', 'putParsedCues format 委托');
}

console.log('\n--- SOURCE_TYPES 透传 ---');
{
    const mock = createMockLearningDB();
    const adapter = createLearningDBAdapter(mock);
    assert(adapter.SOURCE_TYPES.YOUTUBE === 'youtube', 'SOURCE_TYPES.YOUTUBE 透传');
    assert(adapter.SOURCE_TYPES.BILIBILI === 'bilibili', 'SOURCE_TYPES.BILIBILI 透传');
    assert(adapter.SOURCE_TYPES.LOCAL === 'local', 'SOURCE_TYPES.LOCAL 透传');
}

console.log(`\n=== 结果: ${pass} pass, ${fail} fail ===`);
if (fail > 0) process.exit(1);