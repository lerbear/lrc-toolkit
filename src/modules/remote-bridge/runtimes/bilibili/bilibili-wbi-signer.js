/**
 * @fileoverview BilibiliWbiSigner - 哔哩哔哩 Wbi 签名算法
 *
 * bilibili playurl 接口要求的请求参数签名机制。经 /x/web-interface/nav 取 wbi key，
 * 经混淆表重排为 mixinKey，对查询参数排序+追加 wts 时间戳+MD5 得 w_rid。
 *
 * 对应 design_batch2.md §2.2.2.1。
 * spec §5.1.1 规则 9：签名确定性 + wbi key 内存缓存 + nav 失败抛错降级。
 */

/** Wbi 混淆表（bilibili 公开常量，64 个索引） */
const WBI_MIXIN_TABLE = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  36, 38, 39, 2, 47, 51, 8, 4, 8, 47, 4, 43, 48, 51, 8, 1,
  40, 52, 8, 2, 1, 49, 14, 3, 32, 7, 45, 4, 53, 5, 3, 1,
  5, 8, 47, 2, 1, 1, 4, 47, 4, 3, 1, 5, 8, 47, 2, 1, 1, 4,
];

const NAV_API_URL = 'https://api.bilibili.com/x/web-interface/nav';

/**
 * 哔哩哔哩 Wbi 签名器。
 */
export class BilibiliWbiSigner {
  constructor() {
    /** @type {{ key: string; subKey: string } | null} */
    this._wbiKeys = null;
  }

  /**
   * 获取 wbi key（首次调用 GET /x/web-interface/nav，内存缓存）。
   * @returns {Promise<{ key: string; subKey: string }>}
   * @throws {Error} nav 接口失败时抛错，由上层 BilibiliPlayurlFetcher 捕获降级
   */
  async getWbiKeys() {
    if (this._wbiKeys) return this._wbiKeys;

    let resp;
    try {
      resp = await fetch(NAV_API_URL, { credentials: 'include' });
    } catch (err) {
      throw new Error('wbi key fetch failed');
    }
    if (!resp.ok) throw new Error('wbi key fetch failed');

    const json = await resp.json();
    const wbiImg = json?.data?.wbi_img;
    if (!wbiImg?.img_url || !wbiImg?.sub_url) {
      throw new Error('wbi key fetch failed');
    }

    const key = this._extractKeyFromUrl(wbiImg.img_url);
    const subKey = this._extractKeyFromUrl(wbiImg.sub_url);
    if (!key || !subKey) throw new Error('wbi key fetch failed');

    this._wbiKeys = { key, subKey };
    return this._wbiKeys;
  }

  /**
   * 派生 mixinKey（key+subKey 经混淆表重排，纯函数）。
   * @param {string} key
   * @param {string} subKey
   * @returns {string[]}
   */
  deriveMixinKey(key, subKey) {
    const raw = (key + subKey).padEnd(64, '\0').slice(0, 64);
    return WBI_MIXIN_TABLE.map((i) => raw.charAt(i));
  }

  /**
   * 对查询参数签名（排序+wts+MD5+w_rid，确定性签名）。
   * @param {Object} params
   * @param {string[]} mixinKey
   * @returns {URLSearchParams}
   */
  sign(params, mixinKey) {
    const sortedKeys = Object.keys(params).sort();
    const wts = Math.floor(Date.now() / 1000);

    const searchParams = new URLSearchParams();
    for (const k of sortedKeys) {
      searchParams.append(k, String(params[k]));
    }
    searchParams.append('wts', String(wts));

    const query = searchParams.toString();
    const wRid = this._md5(query + mixinKey.join(''));
    searchParams.append('w_rid', wRid);

    return searchParams;
  }

  /**
   * 签名并返回完整 URL（组合 getWbiKeys + deriveMixinKey + sign）。
   * @param {string} baseUrl
   * @param {Object} params
   * @returns {Promise<string>}
   */
  async signUrl(baseUrl, params) {
    const { key, subKey } = await this.getWbiKeys();
    const mixinKey = this.deriveMixinKey(key, subKey);
    const signedParams = this.sign(params, mixinKey);
    return `${baseUrl}?${signedParams.toString()}`;
  }

  /**
   * 拆 URL 末段为 key（最后一个 / 后到 . 前）。
   * @param {string} url
   * @returns {string}
   */
  _extractKeyFromUrl(url) {
    const lastSlash = url.lastIndexOf('/');
    if (lastSlash === -1) return '';
    const segment = url.slice(lastSlash + 1);
    const dot = segment.indexOf('.');
    return dot === -1 ? segment : segment.slice(0, dot);
  }

  /**
   * 纯 JS MD5 实现（标准 512 位分组 4 轮 16 步，输入 UTF-8 字符串输出 32 位小写十六进制）。
   * 不使用 Web Crypto API 因 subtle.digest 异步且不支持 MD5。
   * @param {string} input
   * @returns {string}
   */
  _md5(input) {
    return md5Hex(input);
  }
}

// ── 纯 JS MD5 实现 ──────────────────────────────────────────────

const S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const K = [
  0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee,
  0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
  0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be,
  0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
  0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa,
  0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
  0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed,
  0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
  0xfffa3942, 0x8f1bbcdc, 0x6d6a3e8, 0xfde5380c,
  0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
  0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05,
  0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
  0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039,
  0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
  0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1,
  0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
];

function md5Hex(input) {
  const bytes = utf8ToBytes(input);
  const padded = padMessage(bytes);
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let i = 0; i < padded.length; i += 64) {
    const M = new Array(16);
    for (let j = 0; j < 16; j++) {
      M[j] = padded[i + j * 4] | (padded[i + j * 4 + 1] << 8) | (padded[i + j * 4 + 2] << 16) | (padded[i + j * 4 + 3] << 24);
    }

    let A = a0, B = b0, C = c0, D = d0;

    for (let n = 0; n < 64; n++) {
      let F, g;
      if (n < 16) {
        F = (B & C) | (~B & D);
        g = n;
      } else if (n < 32) {
        F = (D & B) | (~D & C);
        g = (5 * n + 1) % 16;
      } else if (n < 48) {
        F = B ^ C ^ D;
        g = (3 * n + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * n) % 16;
      }

      const tmp = (A + F + K[n] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + ((tmp << S[n]) | (tmp >>> (32 - S[n])))) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  return toHex(a0) + toHex(b0) + toHex(c0) + toHex(d0);
}

function utf8ToBytes(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0xd800 || code >= 0xe000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      i++;
      const surrogate = 0x10000 + ((code & 0x3ff) << 10) + (str.charCodeAt(i) & 0x3ff);
      bytes.push(
        0xf0 | (surrogate >> 18),
        0x80 | ((surrogate >> 12) & 0x3f),
        0x80 | ((surrogate >> 6) & 0x3f),
        0x80 | (surrogate & 0x3f),
      );
    }
  }
  return bytes;
}

function padMessage(bytes) {
  const originalLen = bytes.length;
  const padded = bytes.slice();
  padded.push(0x80);
  while (padded.length % 64 !== 56) padded.push(0);
  const bitLen = originalLen * 8;
  for (let i = 0; i < 8; i++) {
    padded.push((bitLen >>> (8 * i)) & 0xff);
  }
  return padded;
}

function toHex(n) {
  let hex = '';
  for (let i = 0; i < 4; i++) {
    const byte = (n >>> (8 * i)) & 0xff;
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}