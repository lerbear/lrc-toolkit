// bilibili-domain-allowlist.js — BILIBILI_FETCH 代理域名白名单校验
// design.md §2.2.2 B/E 节、spec §4.3.1

const ALLOWED_BILIBILI_DOMAINS = ['bilibili.com', 'hdslb.com'];

export function _isAllowedBilibiliDomain(url) {
    if (typeof url !== 'string' || !url) return false;
    try {
        const parsed = new URL(url);
        const hostname = parsed.hostname;
        return ALLOWED_BILIBILI_DOMAINS.some(domain =>
            hostname === domain || hostname.endsWith('.' + domain)
        );
    } catch (e) {
        return false;
    }
}

export { ALLOWED_BILIBILI_DOMAINS };