// background-domain-allowlist.test.mjs — 域名白名单单元测试（任务 2.3）
import { _isAllowedBilibiliDomain, ALLOWED_BILIBILI_DOMAINS } from '../src/modules/bilibili-domain-allowlist.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
    if (cond) { pass++; console.log(`  ✅ ${msg}`); }
    else { fail++; console.error(`  ❌ ${msg}`); }
}

console.log('\n=== _isAllowedBilibiliDomain 单元测试 ===\n');

// --- 合法域名 ---
console.log('--- 合法域名 ---');
assert(_isAllowedBilibiliDomain('https://api.bilibili.com/x/web-interface/view') === true, 'api.bilibili.com → true');
assert(_isAllowedBilibiliDomain('https://www.bilibili.com/video/BV1xx') === true, 'www.bilibili.com → true');
assert(_isAllowedBilibiliDomain('https://bilibili.com') === true, 'bilibili.com 精确匹配 → true');
assert(_isAllowedBilibiliDomain('https://aisubtitle.hdslb.com/aisubtitle.json') === true, 'aisubtitle.hdslb.com → true');
assert(_isAllowedBilibiliDomain('https://hdslb.com/path') === true, 'hdslb.com 精确匹配 → true');
assert(_isAllowedBilibiliDomain('https://api.bilibili.com/x/player/wbi/v2?bvid=xxx') === true, 'player/wbi/v2 URL → true');

// --- 非法域名 ---
console.log('\n--- 非法域名 ---');
assert(_isAllowedBilibiliDomain('https://evil.com/x') === false, 'evil.com → false');
assert(_isAllowedBilibiliDomain('https://bilibili.com.evil.com/x') === false, 'bilibili.com.evil.com 绕过尝试 → false');
assert(_isAllowedBilibiliDomain('https://hdslb.com.evil.com/x') === false, 'hdslb.com.evil.com 绕过尝试 → false');
assert(_isAllowedBilibiliDomain('https://evilbilibili.com/x') === false, 'evilbilibili.com 前缀伪装 → false');
assert(_isAllowedBilibiliDomain('https://example.com') === false, 'example.com → false');

// --- 非 URL / 边界 ---
console.log('\n--- 非 URL / 边界 ---');
assert(_isAllowedBilibiliDomain(null) === false, 'null → false');
assert(_isAllowedBilibiliDomain(undefined) === false, 'undefined → false');
assert(_isAllowedBilibiliDomain('') === false, '空字符串 → false');
assert(_isAllowedBilibiliDomain('not-a-url') === false, '非 URL 字符串 → false');
assert(_isAllowedBilibiliDomain(123) === false, '数字 → false');
assert(_isAllowedBilibiliDomain('ftp://bilibili.com/x') === true, 'ftp 协议 bilibili.com → true（协议无关）');

// --- 常量 ---
console.log('\n--- 常量 ---');
assert(Array.isArray(ALLOWED_BILIBILI_DOMAINS) && ALLOWED_BILIBILI_DOMAINS.length === 2, 'ALLOWED_BILIBILI_DOMAINS 含 2 域名');
assert(ALLOWED_BILIBILI_DOMAINS.includes('bilibili.com') && ALLOWED_BILIBILI_DOMAINS.includes('hdslb.com'), '含 bilibili.com 与 hdslb.com');

console.log(`\n=== 结果: ${pass} passed, ${fail} failed ===\n`);
if (fail > 0) process.exit(1);