/**
 * QQ 音乐 API 模块
 * 实现搜索、获取歌词
 * 参考: 163MusicLyrics 项目
 */

const QQ_API = {
  SEARCH: 'https://u.y.qq.com/cgi-bin/musicu.fcg',
  LYRIC_NEW: 'https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg',
  LYRIC_DOWNLOAD: 'https://c.y.qq.com/qqmusic/fcgi-bin/lyric_download.fcg',
  SONG_DETAIL: 'https://c.y.qq.com/v8/fcg-bin/fcg_play_single_song.fcg',
  SONG_URL: 'https://u.y.qq.com/cgi-bin/musicu.fcg'
};

const QQ_KEY = new Uint8Array([
  0x21, 0x40, 0x23, 0x29, 0x28, 0x2a, 0x24, 0x25,
  0x31, 0x32, 0x33, 0x5a, 0x58, 0x43, 0x21, 0x40,
  0x21, 0x40, 0x23, 0x29, 0x28, 0x4e, 0x48, 0x4c
]);

/**
 * 3DES ECB解密 (QQ 音乐 QRC 专用)
 * 移植自 music-lib 项目 qrc_des.go 的自定义 DES 实现
 * 注意: 这不是标准 FIPS DES，是 QQ 音乐专用的位操作变体
 */

// QRC S-Box (与标准 FIPS 46-3 S-Box 相同)
const QRC_SBOX = [
  [14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7,
   0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8,
   4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0,
   15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13],
  [15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10,
   3, 13, 4, 7, 15, 2, 8, 15, 12, 0, 1, 10, 6, 9, 11, 5,
   0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15,
   13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9],
  [10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8,
   13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1,
   13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7,
   1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12],
  [7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15,
   13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9,
   10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4,
   3, 15, 0, 6, 10, 1, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14],
  [2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9,
   14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6,
   4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14,
   11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3],
  [12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11,
   10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8,
   9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6,
   4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13],
  [4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1,
   13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6,
   1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2,
   6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12],
  [13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7,
   1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2,
   7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8,
   2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11]
];

const QRC_KEY_RND_SHIFT = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
const QRC_KEY_PERM_C = [56, 48, 40, 32, 24, 16, 8, 0, 57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35];
const QRC_KEY_PERM_D = [62, 54, 46, 38, 30, 22, 14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 60, 52, 44, 36, 28, 20, 12, 4, 27, 19, 11, 3];
const QRC_KEY_COMPRESSION = [13, 16, 10, 23, 0, 4, 2, 27, 14, 5, 20, 9, 22, 18, 11, 3, 25, 7, 15, 6, 26, 19, 12, 1, 40, 51, 30, 36, 46, 54, 29, 39, 50, 44, 32, 47, 43, 48, 38, 55, 33, 52, 45, 41, 49, 35, 28, 31];

// 从字节数组中提取第 b 位，左移到第 c 位
// 注意: Go 的整数除法在 JS 中需要 Math.floor
function qrcBitNum(a, b, c) {
  return ((a[Math.floor(b / 32) * 4 + 3 - Math.floor((b % 32) / 8)] >> (7 - b % 8)) & 1) << c >>> 0;
}

// 从 uint32 a 中提取第 b 位 (MSB索引)，左移到第 c 位
function qrcBitNumIntr(a, b, c) {
  return ((a >>> (31 - b)) & 1) << c >>> 0;
}

// uint32 a 左移 b 位，取 MSB，再右移 c 位
function qrcBitNumIntl(a, b, c) {
  return (((a << b) & 0x80000000) >>> c) >>> 0;
}

// S-Box 行列索引计算
function qrcSBoxBit(a) {
  return (a & 32) | ((a & 31) >> 1) | ((a & 1) << 4);
}

// 初始置换 (IP)，返回 [s0, s1]
function qrcInitialPermutation(input) {
  const s0 = qrcBitNum(input, 57, 31) | qrcBitNum(input, 49, 30) | qrcBitNum(input, 41, 29) | qrcBitNum(input, 33, 28) |
    qrcBitNum(input, 25, 27) | qrcBitNum(input, 17, 26) | qrcBitNum(input, 9, 25) | qrcBitNum(input, 1, 24) |
    qrcBitNum(input, 59, 23) | qrcBitNum(input, 51, 22) | qrcBitNum(input, 43, 21) | qrcBitNum(input, 35, 20) |
    qrcBitNum(input, 27, 19) | qrcBitNum(input, 19, 18) | qrcBitNum(input, 11, 17) | qrcBitNum(input, 3, 16) |
    qrcBitNum(input, 61, 15) | qrcBitNum(input, 53, 14) | qrcBitNum(input, 45, 13) | qrcBitNum(input, 37, 12) |
    qrcBitNum(input, 29, 11) | qrcBitNum(input, 21, 10) | qrcBitNum(input, 13, 9) | qrcBitNum(input, 5, 8) |
    qrcBitNum(input, 63, 7) | qrcBitNum(input, 55, 6) | qrcBitNum(input, 47, 5) | qrcBitNum(input, 39, 4) |
    qrcBitNum(input, 31, 3) | qrcBitNum(input, 23, 2) | qrcBitNum(input, 15, 1) | qrcBitNum(input, 7, 0);

  const s1 = qrcBitNum(input, 56, 31) | qrcBitNum(input, 48, 30) | qrcBitNum(input, 40, 29) | qrcBitNum(input, 32, 28) |
    qrcBitNum(input, 24, 27) | qrcBitNum(input, 16, 26) | qrcBitNum(input, 8, 25) | qrcBitNum(input, 0, 24) |
    qrcBitNum(input, 58, 23) | qrcBitNum(input, 50, 22) | qrcBitNum(input, 42, 21) | qrcBitNum(input, 34, 20) |
    qrcBitNum(input, 26, 19) | qrcBitNum(input, 18, 18) | qrcBitNum(input, 10, 17) | qrcBitNum(input, 2, 16) |
    qrcBitNum(input, 60, 15) | qrcBitNum(input, 52, 14) | qrcBitNum(input, 44, 13) | qrcBitNum(input, 36, 12) |
    qrcBitNum(input, 28, 11) | qrcBitNum(input, 20, 10) | qrcBitNum(input, 12, 9) | qrcBitNum(input, 4, 8) |
    qrcBitNum(input, 62, 7) | qrcBitNum(input, 54, 6) | qrcBitNum(input, 46, 5) | qrcBitNum(input, 38, 4) |
    qrcBitNum(input, 30, 3) | qrcBitNum(input, 22, 2) | qrcBitNum(input, 14, 1) | qrcBitNum(input, 6, 0);

  return [s0 >>> 0, s1 >>> 0];
}

// 逆置换 (IP^-1)，返回 8 字节
function qrcInversePermutation(s0, s1) {
  const data = new Uint8Array(8);
  data[3] = (qrcBitNumIntr(s1, 7, 7) | qrcBitNumIntr(s0, 7, 6) | qrcBitNumIntr(s1, 15, 5) | qrcBitNumIntr(s0, 15, 4) | qrcBitNumIntr(s1, 23, 3) | qrcBitNumIntr(s0, 23, 2) | qrcBitNumIntr(s1, 31, 1) | qrcBitNumIntr(s0, 31, 0)) & 0xff;
  data[2] = (qrcBitNumIntr(s1, 6, 7) | qrcBitNumIntr(s0, 6, 6) | qrcBitNumIntr(s1, 14, 5) | qrcBitNumIntr(s0, 14, 4) | qrcBitNumIntr(s1, 22, 3) | qrcBitNumIntr(s0, 22, 2) | qrcBitNumIntr(s1, 30, 1) | qrcBitNumIntr(s0, 30, 0)) & 0xff;
  data[1] = (qrcBitNumIntr(s1, 5, 7) | qrcBitNumIntr(s0, 5, 6) | qrcBitNumIntr(s1, 13, 5) | qrcBitNumIntr(s0, 13, 4) | qrcBitNumIntr(s1, 21, 3) | qrcBitNumIntr(s0, 21, 2) | qrcBitNumIntr(s1, 29, 1) | qrcBitNumIntr(s0, 29, 0)) & 0xff;
  data[0] = (qrcBitNumIntr(s1, 4, 7) | qrcBitNumIntr(s0, 4, 6) | qrcBitNumIntr(s1, 12, 5) | qrcBitNumIntr(s0, 12, 4) | qrcBitNumIntr(s1, 20, 3) | qrcBitNumIntr(s0, 20, 2) | qrcBitNumIntr(s1, 28, 1) | qrcBitNumIntr(s0, 28, 0)) & 0xff;
  data[7] = (qrcBitNumIntr(s1, 3, 7) | qrcBitNumIntr(s0, 3, 6) | qrcBitNumIntr(s1, 11, 5) | qrcBitNumIntr(s0, 11, 4) | qrcBitNumIntr(s1, 19, 3) | qrcBitNumIntr(s0, 19, 2) | qrcBitNumIntr(s1, 27, 1) | qrcBitNumIntr(s0, 27, 0)) & 0xff;
  data[6] = (qrcBitNumIntr(s1, 2, 7) | qrcBitNumIntr(s0, 2, 6) | qrcBitNumIntr(s1, 10, 5) | qrcBitNumIntr(s0, 10, 4) | qrcBitNumIntr(s1, 18, 3) | qrcBitNumIntr(s0, 18, 2) | qrcBitNumIntr(s1, 26, 1) | qrcBitNumIntr(s0, 26, 0)) & 0xff;
  data[5] = (qrcBitNumIntr(s1, 1, 7) | qrcBitNumIntr(s0, 1, 6) | qrcBitNumIntr(s1, 9, 5) | qrcBitNumIntr(s0, 9, 4) | qrcBitNumIntr(s1, 17, 3) | qrcBitNumIntr(s0, 17, 2) | qrcBitNumIntr(s1, 25, 1) | qrcBitNumIntr(s0, 25, 0)) & 0xff;
  data[4] = (qrcBitNumIntr(s1, 0, 7) | qrcBitNumIntr(s0, 0, 6) | qrcBitNumIntr(s1, 8, 5) | qrcBitNumIntr(s0, 8, 4) | qrcBitNumIntr(s1, 16, 3) | qrcBitNumIntr(s0, 16, 2) | qrcBitNumIntr(s1, 24, 1) | qrcBitNumIntr(s0, 24, 0)) & 0xff;
  return data;
}

// F 函数
function qrcF(state, key) {
  const t1 = qrcBitNumIntl(state, 31, 0) | ((state & 0xf0000000) >>> 1) | qrcBitNumIntl(state, 4, 5) |
    qrcBitNumIntl(state, 3, 6) | ((state & 0x0f000000) >>> 3) | qrcBitNumIntl(state, 8, 11) |
    qrcBitNumIntl(state, 7, 12) | ((state & 0x00f00000) >>> 5) | qrcBitNumIntl(state, 12, 17) |
    qrcBitNumIntl(state, 11, 18) | ((state & 0x000f0000) >>> 7) | qrcBitNumIntl(state, 16, 23);

  const t2 = qrcBitNumIntl(state, 15, 0) | ((state & 0x0000f000) << 15) | qrcBitNumIntl(state, 20, 5) |
    qrcBitNumIntl(state, 19, 6) | ((state & 0x00000f00) << 13) | qrcBitNumIntl(state, 24, 11) |
    qrcBitNumIntl(state, 23, 12) | ((state & 0x000000f0) << 11) | qrcBitNumIntl(state, 28, 17) |
    qrcBitNumIntl(state, 27, 18) | ((state & 0x0000000f) << 9) | qrcBitNumIntl(state, 0, 23);

  const lrg = [
    (t1 >>> 24) & 0xff,
    (t1 >>> 16) & 0xff,
    (t1 >>> 8) & 0xff,
    (t2 >>> 24) & 0xff,
    (t2 >>> 16) & 0xff,
    (t2 >>> 8) & 0xff
  ];
  for (let i = 0; i < lrg.length; i++) {
    lrg[i] ^= key[i];
  }

  let s = (QRC_SBOX[0][qrcSBoxBit(lrg[0] >> 2)] << 28) |
    (QRC_SBOX[1][qrcSBoxBit(((lrg[0] & 0x03) << 4) | (lrg[1] >> 4))] << 24) |
    (QRC_SBOX[2][qrcSBoxBit(((lrg[1] & 0x0f) << 2) | (lrg[2] >> 6))] << 20) |
    (QRC_SBOX[3][qrcSBoxBit(lrg[2] & 0x3f)] << 16) |
    (QRC_SBOX[4][qrcSBoxBit(lrg[3] >> 2)] << 12) |
    (QRC_SBOX[5][qrcSBoxBit(((lrg[3] & 0x03) << 4) | (lrg[4] >> 4))] << 8) |
    (QRC_SBOX[6][qrcSBoxBit(((lrg[4] & 0x0f) << 2) | (lrg[5] >> 6))] << 4) |
    QRC_SBOX[7][qrcSBoxBit(lrg[5] & 0x3f)];
  s = s >>> 0;

  return (qrcBitNumIntl(s, 15, 0) | qrcBitNumIntl(s, 6, 1) | qrcBitNumIntl(s, 19, 2) |
    qrcBitNumIntl(s, 20, 3) | qrcBitNumIntl(s, 28, 4) | qrcBitNumIntl(s, 11, 5) |
    qrcBitNumIntl(s, 27, 6) | qrcBitNumIntl(s, 16, 7) | qrcBitNumIntl(s, 0, 8) |
    qrcBitNumIntl(s, 14, 9) | qrcBitNumIntl(s, 22, 10) | qrcBitNumIntl(s, 25, 11) |
    qrcBitNumIntl(s, 4, 12) | qrcBitNumIntl(s, 17, 13) | qrcBitNumIntl(s, 30, 14) |
    qrcBitNumIntl(s, 9, 15) | qrcBitNumIntl(s, 1, 16) | qrcBitNumIntl(s, 7, 17) |
    qrcBitNumIntl(s, 23, 18) | qrcBitNumIntl(s, 13, 19) | qrcBitNumIntl(s, 31, 20) |
    qrcBitNumIntl(s, 26, 21) | qrcBitNumIntl(s, 2, 22) | qrcBitNumIntl(s, 8, 23) |
    qrcBitNumIntl(s, 18, 24) | qrcBitNumIntl(s, 12, 25) | qrcBitNumIntl(s, 29, 26) |
    qrcBitNumIntl(s, 5, 27) | qrcBitNumIntl(s, 21, 28) | qrcBitNumIntl(s, 10, 29) |
    qrcBitNumIntl(s, 3, 30) | qrcBitNumIntl(s, 24, 31)) >>> 0;
}

// 密钥调度，返回 16 个 6 字节子密钥
function qrcKeySchedule(key, mode) {
  const schedule = [];
  for (let i = 0; i < 16; i++) schedule.push(new Uint8Array(6));

  let c = 0, d = 0;
  for (let i = 0; i < 28; i++) {
    c |= qrcBitNum(key, QRC_KEY_PERM_C[i], 31 - i);
    d |= qrcBitNum(key, QRC_KEY_PERM_D[i], 31 - i);
  }
  c = c >>> 0;
  d = d >>> 0;

  for (let i = 0; i < 16; i++) {
    const shift = QRC_KEY_RND_SHIFT[i];
    c = ((c << shift) | (c >>> (28 - shift))) & 0xfffffff0;
    d = ((d << shift) | (d >>> (28 - shift))) & 0xfffffff0;

    let toGen = i;
    if (mode === 0) { // decrypt
      toGen = 15 - i;
    }

    for (let j = 0; j < 24; j++) {
      schedule[toGen][Math.floor(j / 8)] |= qrcBitNumIntr(c, QRC_KEY_COMPRESSION[j], 7 - (j % 8));
    }
    for (let j = 24; j < 48; j++) {
      schedule[toGen][Math.floor(j / 8)] |= qrcBitNumIntr(d, QRC_KEY_COMPRESSION[j] - 27, 7 - (j % 8));
    }
  }
  return schedule;
}

// DES 单块加密/解密 (16 轮 Feistel)
function qrcDESCrypt(input, key) {
  let [s0, s1] = qrcInitialPermutation(input);
  for (let i = 0; i < 15; i++) {
    const prev = s1;
    s1 = (qrcF(s1, key[i]) ^ s0) >>> 0;
    s0 = prev;
  }
  s0 = (qrcF(s1, key[15]) ^ s0) >>> 0;
  return qrcInversePermutation(s0, s1);
}

// 3DES EDE 解密单块 (8字节): D(K3) -> E(K2) -> D(K1)
function qrcTripleDESDecrypt(block) {
  const keys = [
    qrcKeySchedule(QQ_KEY.slice(16), 0),  // K3 = key[16:24], decrypt
    qrcKeySchedule(QQ_KEY.slice(8), 1),    // K2 = key[8:16], encrypt
    qrcKeySchedule(QQ_KEY, 0)              // K1 = key[0:8] (slice(0) = full key, but only first 8 bytes used by keySchedule), decrypt
  ];

  let data = block;
  for (let i = 0; i < 3; i++) {
    data = qrcDESCrypt(data, keys[i]);
  }
  return data;
}

// 3DES ECB 解密整个数据 (每 8 字节独立解密)
function tripleDesDecrypt(data, key) {
  // key 参数保留以保持接口兼容，但实际使用全局 QQ_KEY
  const result = [];
  for (let i = 0; i < data.length; i += 8) {
    const block = data.slice(i, i + 8);
    const decrypted = qrcTripleDESDecrypt(block);
    result.push(...decrypted);
  }
  return new Uint8Array(result);
}

/**
 * zlib解压 (使用DecompressionStream API)
 */
async function zlibDecompress(data) {
  // Go 用 zlib.NewReader = 标准 zlib (带 2 字节 header 0x78)
  // 'deflate' = 标准 zlib, 'deflate-raw' = raw deflate, 'gzip' = gzip
  for (const format of ['deflate', 'deflate-raw', 'gzip']) {
    try {
      const ds = new DecompressionStream(format);
      const writer = ds.writable.getWriter();
      const reader = ds.readable.getReader();

      writer.write(data);
      writer.close();

      const chunks = [];
      let totalLength = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        totalLength += value.length;
      }

      const result = new Uint8Array(totalLength);
      let offset = 0;
      for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.length;
      }
      return result;
    } catch (e) {
      continue;
    }
  }
  throw new Error('All decompression formats failed');
}

/**
 * 十六进制字符串转Uint8Array
 */
function hexToBytes(hex) {
  const bytes = [];
  for (let i = 0; i < hex.length; i += 2) {
    bytes.push(parseInt(hex.slice(i, i + 2), 16));
  }
  return new Uint8Array(bytes);
}

/**
 * Uint8Array转字符串
 */
function bytesToString(bytes) {
  return new TextDecoder('utf-8').decode(bytes);
}

/**
 * 检查是否为十六进制字符串
 */
function isHex(str) {
  if (!str || str.length % 2 !== 0) return false;
  return /^[0-9a-fA-F]+$/.test(str);
}

/**
 * 解密QQ音乐歌词
 */
async function decryptLyrics(encryptedLyrics) {
  if (!isHex(encryptedLyrics)) {
    return encryptedLyrics; // 如果不是十六进制，直接返回
  }
  
  const encryptedData = hexToBytes(encryptedLyrics);
  
  // 3DES ECB解密 (使用手动实现，Web Crypto不支持ECB模式)
  const decrypted = tripleDesDecrypt(encryptedData, QQ_KEY);
  
  // zlib解压
  const decompressed = await zlibDecompress(decrypted);
  
  return bytesToString(decompressed);
}

/**
 * 生成GUID
 */
function generateGuid() {
  let guid = '';
  for (let i = 0; i < 10; i++) {
    guid += Math.floor(Math.random() * 10);
  }
  return guid;
}

/**
 * 生成 NMTID (与 163MusicLyrics 的 Guid.NewGuid() 格式一致：带连字符的 UUID)
 */
function generateNmtid() {
  const hex = () => ((1 + Math.random()) * 0x10000 | 0).toString(16).substring(1);
  return `${hex()}${hex()}-${hex()}-${hex()}-${hex()}-${hex()}${hex()}${hex()}`;
}

// 缓存 NMTID
let _cachedNmtid = null;

async function getNmtid() {
  if (_cachedNmtid) return _cachedNmtid;
  _cachedNmtid = generateNmtid();
  console.log('[QQMusic] Generated new NMTID:', _cachedNmtid.slice(0, 8) + '...');
  return _cachedNmtid;
}

/**
 * 发送JSON POST请求 (通过 background service worker 代理，绕过 CORS + 设置 Cookie)
 * @param {string} url - 请求 URL
 * @param {object} data - POST body
 * @param {object} opts - { referer: string }
 */
async function postJsonRequest(url, data, opts = {}) {
  const nmtid = await getNmtid();
  let resp;
  try {
    resp = await chrome.runtime.sendMessage({
      type: 'QQ_MUSIC_FETCH',
      url,
      method: 'POST',
      body: data,
      nmtid,
      referer: opts.referer
    });
  } catch (e) {
    console.error('[QQMusic] sendMessage error:', e);
    throw new Error(`SW communication error: ${e.message}`);
  }

  if (!resp || !resp.ok) {
    throw new Error(`HTTP error! ${resp?.status || resp?.error || 'unknown'}`);
  }

  return JSON.parse(resp.text);
}

/**
 * 发送GET请求 (通过 background service worker 代理)
 * @param {string} url - 请求 URL
 * @param {object} params - query params
 * @param {object} opts - { referer: string }
 */
async function getRequest(url, params = {}, opts = {}) {
  const queryString = new URLSearchParams(params).toString();
  const fullUrl = queryString ? `${url}?${queryString}` : url;
  const nmtid = await getNmtid();
  let resp;
  try {
    resp = await chrome.runtime.sendMessage({
      type: 'QQ_MUSIC_FETCH',
      url: fullUrl,
      method: 'GET',
      nmtid,
      referer: opts.referer
    });
  } catch (e) {
    console.error('[QQMusic] sendMessage error:', e);
    throw new Error(`SW communication error: ${e.message}`);
  }

  if (!resp || !resp.ok) {
    throw new Error(`HTTP error! ${resp?.status || resp?.error || 'unknown'}`);
  }

  return resp.text;
}

/**
 * 搜索歌曲
 * @param {string} keyword - 搜索关键词
 * @param {number} type - 0: 单曲, 2: 专辑, 1: 歌手, 3: 歌单
 * @param {number} page - 页码
 * @returns {Promise<Array>} 搜索结果
 */
export async function searchSongs(keyword, type = 0, page = 1) {
  // 方式1: 使用 musicu.fcg (DoSearchForQQMusicDesktop) - 新接口
  // 参数类型严格匹配 163MusicLyrics: num_per_page/page_num 为字符串, search_type 为数字
  const data = {
    req_1: {
      method: 'DoSearchForQQMusicDesktop',
      module: 'music.search.SearchCgiService',
      param: {
        num_per_page: '20',
        page_num: '1',
        query: keyword,
        search_type: type
      }
    },
    comm: {
      uin: 0,
      format: 'json',
      ct: 24,
      cv: 0
    }
  };

  try {
    const result = await postJsonRequest(QQ_API.SEARCH, data, { referer: 'https://y.qq.com/' });

    if (result.code === 0 && result.req_1?.data?.body?.song?.list?.length > 0) {
      return result.req_1.data.body.song.list.map(song => ({
        id: song.id?.toString() || song.songid?.toString() || '',
        mid: song.mid || song.songmid || '',
        name: song.title || song.songname || '',
        artists: song.singer?.map(s => s.name).join(', ') || '',
        album: song.album?.name || song.albumname || '',
        albumPic: song.album?.pmid ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${song.album.pmid}.jpg` : '',
        duration: song.interval ? song.interval * 1000 : 0,
        source: 'qq'
      }));
    }

    // code 2001 = 反爬，或 list 为空但 estimate_sum > 0 (服务器有结果但不返回)
    if (result.req_1?.code === 2001 || (result.req_1?.data?.body?.song?.list?.length === 0 && result.req_1?.data?.meta?.estimate_sum > 0)) {
      console.warn('[QQMusic] musicu.fcg search returned no results (anti-scraping or empty list), falling back to search_for_qq_cp');
      return await searchSongsLegacy(keyword, page);
    }

    return [];
  } catch (e) {
    console.warn('[QQMusic] musicu.fcg search failed, falling back to search_for_qq_cp:', e.message);
    return await searchSongsLegacy(keyword, page);
  }
}

/**
 * 旧版搜索接口 (search_for_qq_cp / client_search_cp) - music-lib 项目使用的方式
 * 更简单，反爬检测较弱
 */
async function searchSongsLegacy(keyword, page = 1) {
  const params = {
    w: keyword,
    format: 'json',
    p: page.toString(),
    n: '20'
  };

  // 尝试两个旧端点 (search_for_qq_cp 和 client_search_cp)
  // Referer 由 DNR 规则统一设置为 https://y.qq.com/
  const endpoints = [
    'https://c.y.qq.com/soso/fcgi-bin/search_for_qq_cp',
    'https://c.y.qq.com/soso/fcgi-bin/client_search_cp'
  ];

  for (const endpoint of endpoints) {
    try {
      const epName = endpoint.split('/').pop();
      const text = await getRequest(endpoint, params);

      let result;
      try {
        result = JSON.parse(text);
      } catch (e) {
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          result = JSON.parse(jsonMatch[0]);
        } else {
          console.warn(`[QQMusic] ${epName} response is not valid JSON`);
          continue;
        }
      }

      if (result.code === 0 && result.data?.song?.list?.length > 0) {
        return result.data.song.list.map(song => ({
          id: song.songid?.toString() || '',
          mid: song.songmid || '',
          name: song.songname || '',
          artists: song.singer?.map(s => s.name).join(', ') || '',
          album: song.albumname || '',
          albumPic: song.albummid ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${song.albummid}.jpg` : '',
          duration: song.interval ? song.interval * 1000 : 0,
          source: 'qq'
        }));
      }
      console.warn(`[QQMusic] ${epName} returned code=${result.code}, message=${result.message || 'N/A'}, list length=${result.data?.song?.list?.length || 0}`);
    } catch (e) {
      console.warn(`[QQMusic] ${endpoint.split('/').pop()} failed:`, e.message);
    }
  }

  return [];
}

/**
 * 获取歌词 (普通歌词 + QRC逐字歌词)
 * @param {string} songId - 歌曲数字ID
 * @param {string} songMid - 歌曲MID
 * @returns {Promise<Object>} 歌词数据
 */
export async function getLyric(songId, songMid) {
  const result = {
    lyric: '',
    translation: '',
    transliteration: '',
    qrc: ''
  };

  // 1. Try to get lyrics via lyric_download.fcg (3DES decryption)
  // This gives both regular lyrics and QRC verbatim lyrics
  if (songId) {
    try {
      const qrcResult = await getQrcLyric(songId);
      if (qrcResult) {
        if (qrcResult.lyric) {
          if (/\[\d+,\d+\]/.test(qrcResult.lyric)) {
            result.qrc = qrcResult.lyric;
          } else {
            result.lyric = qrcResult.lyric;
          }
        }
        if (qrcResult.translation) result.translation = qrcResult.translation;
        if (qrcResult.transliteration) result.transliteration = qrcResult.transliteration;
      }
    } catch (e) {
      console.warn('[QQMusic] Failed to get lyrics via lyric_download:', e);
    }
  }

  // 2. If no lyrics yet, try the regular lyrics API (Base64 encoded)
  if (!result.lyric && !result.qrc && songMid) {
    try {
      const params = new URLSearchParams({
        songmid: songMid,
        g_tk: '5381',
        format: 'jsonp',
        callback: 'MusicJsonCallback_lrc',
        pcachetime: Date.now().toString(),
        loginUin: '0',
        hostUin: '0',
        inCharset: 'utf8',
        outCharset: 'utf8',
        notice: '0',
        platform: 'yqq',
        needNewCode: '0'
      });

      const text = await getRequest(QQ_API.LYRIC_NEW, Object.fromEntries(params));
      // Parse JSONP response
      const jsonMatch = text.match(/MusicJsonCallback_lrc\((.*)\)/s);
      if (jsonMatch) {
        const data = JSON.parse(jsonMatch[1]);
        if (data.lyric) {
          // Decode Base64 with proper UTF-8 handling
          const binaryStr = atob(data.lyric);
          const bytes = new Uint8Array(binaryStr.length);
          for (let i = 0; i < binaryStr.length; i++) {
            bytes[i] = binaryStr.charCodeAt(i);
          }
          result.lyric = new TextDecoder('utf-8').decode(bytes);
        }
        if (data.trans) {
          const binaryStr = atob(data.trans);
          const bytes = new Uint8Array(binaryStr.length);
          for (let i = 0; i < binaryStr.length; i++) {
            bytes[i] = binaryStr.charCodeAt(i);
          }
          result.translation = new TextDecoder('utf-8').decode(bytes);
        }
      }
    } catch (e) {
      console.warn('[QQMusic] Failed to get regular lyrics:', e);
    }
  }

  // 3. If still no lyrics, try musicu.fcg API
  if (!result.lyric && !result.qrc && songMid) {
    try {
      const postData = {
        "music.musichallSong.PlayLyricInfo.GetPlayLyricInfo": {
          "module": "music.musichallSong.PlayLyricInfo",
          "method": "GetPlayLyricInfo",
          "param": {
            "songMID": songMid,
            "songID": songId ? parseInt(songId) : 0
          }
        },
        "comm": {
          "uin": 0,
          "format": "json",
          "ct": 24,
          "cv": 0
        }
      };

      const data = await postJsonRequest('https://u.y.qq.com/cgi-bin/musicu.fcg', postData);

      // The response key includes the method name: "music.musichallSong.PlayLyricInfo.GetPlayLyricInfo"
      const lyricData = data?.['music.musichallSong.PlayLyricInfo.GetPlayLyricInfo']?.data;
      if (lyricData?.lyric) {
        // Base64 decode with UTF-8
        const binaryStr = atob(lyricData.lyric);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
        const decoded = new TextDecoder('utf-8').decode(bytes);
        if (/\[\d+,\d+\]/.test(decoded)) {
          result.qrc = decoded;
        } else {
          result.lyric = decoded;
        }
      }
      if (lyricData?.trans) {
        const binaryStr = atob(lyricData.trans);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
        result.translation = new TextDecoder('utf-8').decode(bytes);
      }
    } catch (e) {
      console.warn('[QQMusic] Failed to get lyrics via musicu.fcg:', e);
    }
  }

  return result;
}

/**
 * 获取歌词 via lyric_download.fcg (3DES解密)
 * 返回解密后的歌词文本（可能是QRC或普通LRC格式）
 */
async function getQrcLyric(songId) {
  const params = new URLSearchParams({
    version: '15',
    miniversion: '82',
    lrctype: '4',
    musicid: songId
  });

  const text = await getRequest(QQ_API.LYRIC_DOWNLOAD, Object.fromEntries(params));

  // Remove XML comments
  let cleanText = text.replace(/<!--|-->/g, '');

  // Normalize XML: handle special characters that break DOMParser
  // Replace bare & that aren't part of XML entities
  cleanText = cleanText.replace(/&(?!(?:[a-zA-Z]{2,6};|#\d{2,4};))/g, '&amp;');
  // Remove BOM and leading garbage before <?xml
  const xmlIdx = cleanText.indexOf('<?xml');
  if (xmlIdx > 0) {
    cleanText = cleanText.slice(xmlIdx);
  }
  cleanText = cleanText.replace(/^[\u0000\uFEFF]+/, '');

  // Remove illegal self-closing tags like <miniversion="1" />
  // Pattern: <tag="value" /> where there's no space between < and = (malformed)
  // Ported from C# reference: RemoveIllegalContent
  cleanText = cleanText.replace(/<[^>]+\/>/g, function(match) {
    // Check if this is a malformed self-closing tag
    // A well-formed tag has space between tag name and first attribute
    // e.g. <tag attr="val" /> vs <attr="val" />
    const eqIdx = match.indexOf('=');
    if (eqIdx === -1) return match; // No =, keep it
    const beforeEq = match.slice(1, eqIdx); // Between < and =
    if (!beforeEq.includes(' ')) {
      // No space before =, this is malformed like <miniversion="1" />
      return '';
    }
    return match;
  });

  // Parse XML
  const parser = new DOMParser();
  const doc = parser.parseFromString(cleanText, 'text/xml');

  // Check for parse errors
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    console.warn('[QQMusic] XML parse error:', parseError.textContent?.slice(0, 200));
  }

  // Map XML tag names to their roles (same as reference project)
  const fieldMap = {
    'content': 'orig',
    'contentts': 'ts',
    'contentroma': 'roma',
    'Lyric_1': 'lyric'
  };

  const results = {};

  for (const [tagName, key] of Object.entries(fieldMap)) {
    const nodes = doc.getElementsByTagName(tagName);
    if (nodes.length === 0) continue;

    const rawContent = nodes[0].textContent?.trim();
    if (!rawContent) continue;

    // Try to decrypt
    let decrypted = '';
    try {
      decrypted = await decryptQrcContent(rawContent);
    } catch (e) {
      console.warn(`[QQMusic] Failed to decrypt ${tagName}:`, e);
      continue;
    }

    if (!decrypted) continue;

    // Validate: decrypted content must look like valid lyrics
    const isValidLyrics = /^\[.*\]/m.test(decrypted) || decrypted.includes('<?xml') ||
                          decrypted.includes('<Lyric_1') || /[\u4e00-\u9fff\u3040-\u30ff]{3,}/.test(decrypted);
    if (!isValidLyrics) continue;

    // If decrypted content is XML, extract LyricContent attribute
    if (decrypted.includes('<?xml') || decrypted.includes('<Lyric_1')) {
      try {
        const subDoc = parser.parseFromString(decrypted, 'text/xml');
        const subNodes = subDoc.getElementsByTagName('Lyric_1');
        if (subNodes.length > 0) {
          const lyricContent = subNodes[0].getAttribute('LyricContent');
          if (lyricContent) {
            results[key] = decodeURIComponent(lyricContent);
            continue;
          }
        }
      } catch (e) {
        // Ignore XML parse errors
      }
    }

    results[key] = decrypted;
  }

  // Return all extracted fields so caller can use lyric + translation
  // IMPORTANT: 'orig' (from <content>) is the original lyrics, 'ts' (from <contentts>) is translation
  // Never use translation as main lyric - let other APIs provide original lyrics instead
  return {
    lyric: results.lyric || results.orig || '',
    translation: results.ts || '',
    transliteration: results.roma || ''
  };
}

/**
 * 解密QRC内容 (3DES ECB + zlib)
 */
async function decryptQrcContent(hexContent) {
  if (!/^[0-9a-fA-F]+$/.test(hexContent)) {
    return hexContent; // Not encrypted, return as-is
  }

  try {
    const encryptedBytes = hexToBytes(hexContent);

    // 3DES ECB解密 (QQ 音乐专用自定义 DES 实现，移植自 music-lib Go 代码)
    const decryptedBytes = tripleDesDecrypt(encryptedBytes, QQ_KEY);

    // zlib解压
    try {
      const decompressed = await zlibDecompress(decryptedBytes);
      const text = new TextDecoder('utf-8').decode(decompressed);

      // If result is XML, extract LyricContent
      if (text.includes('<?xml') || text.includes('<Lyric_1')) {
        return extractLyricContentFromXml(text);
      }
      return text;
    } catch (e) {
      // Decompression might fail if data isn't compressed
      // Try direct UTF-8 decode
      const text = new TextDecoder('utf-8', { fatal: false }).decode(decryptedBytes);
      if (text.includes('<?xml') || text.includes('<Lyric_1')) {
        return extractLyricContentFromXml(text);
      }
      if (/^\[.*\]/m.test(text)) {
        return text;
      }
      return '';
    }
  } catch (e) {
    console.warn('[QQMusic] 3DES decryption failed:', e);
    return '';
  }
}

/**
 * 从XML中提取LyricContent
 */
function extractLyricContentFromXml(xmlText) {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'text/xml');
    const lyricNodes = doc.getElementsByTagName('Lyric_1');
    if (lyricNodes.length > 0) {
      const content = lyricNodes[0].getAttribute('LyricContent');
      if (content) {
        return decodeURIComponent(content);
      }
    }
  } catch (e) {
    // Ignore parse errors
  }
  return xmlText;
}

/**
 * 获取歌曲详情
 * @param {string} songId - 歌曲ID
 * @returns {Promise<Object>} 歌曲详情
 */
export async function getSongDetail(songId) {
  const callback = 'getOneSongInfoCallback';
  const params = {
    [/^\d+$/.test(songId) ? 'songid' : 'songmid']: songId,
    tpl: 'yqq_song_detail',
    format: 'jsonp',
    callback: callback,
    g_tk: '5381',
    jsonpCallback: callback,
    loginUin: '0',
    hostUin: '0',
    outCharset: 'utf8',
    notice: '0',
    platform: 'yqq',
    needNewCode: '0'
  };
  
  const result = await getRequest(QQ_API.SONG_DETAIL, params);
  
  if (result.code !== 0 || !result.data) {
    throw new Error('Failed to get song detail');
  }
  
  const song = result.data[0];
  return {
    id: song.id?.toString() || '',
    mid: song.mid || '',
    name: song.title || '',
    artists: song.singer?.map(s => s.name).join(', ') || '',
    album: song.album?.name || '',
    albumPic: song.album?.pmid ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${song.album.pmid}.jpg` : '',
    duration: song.interval ? song.interval * 1000 : 0,
    url: ''  // 需要通过其他接口获取
  };
}

/**
 * 获取歌曲播放链接
 * @param {string} songMid - 歌曲MID
 * @returns {Promise<string>} 播放链接
 */
export async function getSongUrl(songMid) {
  const guid = generateGuid();
  
  const data = {
    req: {
      method: 'GetCdnDispatch',
      module: 'CDN.SrfCdnDispatchServer',
      param: {
        guid: guid,
        calltype: '0',
        userip: ''
      }
    },
    req_0: {
      method: 'CgiGetVkey',
      module: 'vkey.GetVkeyServer',
      param: {
        guid: guid,
        songmid: [songMid],
        songtype: [0],
        uin: '0',
        loginflag: 1,
        platform: '20'
      }
    },
    comm: {
      uin: 0,
      format: 'json',
      ct: 24,
      cv: 0
    }
  };
  
  const result = await postJsonRequest(QQ_API.SONG_URL, data);

  if (result.code !== 0 || !result.req_0?.data?.midurlinfo?.[0]) {
    console.warn('[QQMusic] getSongUrl: no midurlinfo');
    return '';
  }

  const midurlinfo = result.req_0.data.midurlinfo[0];
  const purl = midurlinfo.purl;
  const vkey = midurlinfo.vkey;
  
  if (!purl && !vkey) {
    console.warn('[QQMusic] getSongUrl: no purl or vkey, song may require VIP');
    return '';
  }
  
  // sip is in req_0.data.sip (array of CDN hosts)
  const sip = result.req_0?.data?.sip?.[0] || result.req?.data?.freeflowsip?.[0] || 'http://dl.stream.qqmusic.qq.com/';
  
  if (purl) {
    return sip + purl;
  }
  
  // Fallback: construct URL from songmid + vkey
  if (vkey) {
    return `${sip}C400${songMid}.m4a?fromtag=38&guid=${guid}&vkey=${vkey}`;
  }
  
  return '';
}

/**
 * 解析 QRC 逐字歌词
 * @param {string} qrcText - QRC 歌词文本
 * @returns {Array} 解析后的歌词数组
 */
export function parseQRC(qrcText) {
  if (!qrcText) return [];
  
  const lines = [];
  
  // 解析逐字歌词行 [start,duration]word(start,duration)word...
  const lineRegex = /\[(\d+),(\d+)\]([^\[]+)/g;
  
  let match;
  while ((match = lineRegex.exec(qrcText)) !== null) {
    const lineStartTime = parseInt(match[1]);
    const lineDuration = parseInt(match[2]);
    const lineContent = match[3];
    
    // Create a new regex for each line to avoid lastIndex issues
    const words = [];
    const wordRegex = /([^\(]*)\((\d+),(\d+)\)/g;
    let wordMatch;
    while ((wordMatch = wordRegex.exec(lineContent)) !== null) {
      const wordText = wordMatch[1];
      const wordStartTime = parseInt(wordMatch[2]);
      const wordDuration = parseInt(wordMatch[3]);
      
      if (wordText) {
        words.push({
          startTime: lineStartTime + wordStartTime,
          duration: wordDuration,
          endTime: lineStartTime + wordStartTime + wordDuration,
          text: wordText,
          surface: wordText
        });
      }
    }
    
    // If no word-level matches, treat the whole line as one word
    if (words.length === 0 && lineContent.trim()) {
      words.push({
        startTime: lineStartTime,
        duration: lineDuration,
        endTime: lineStartTime + lineDuration,
        text: lineContent.trim(),
        surface: lineContent.trim()
      });
    }
    
    if (words.length > 0) {
      lines.push({
        startTime: lineStartTime,
        duration: lineDuration,
        endTime: lineStartTime + lineDuration,
        text: words.map(w => w.text).join(''),
        words: words
      });
    }
  }
  
  return lines;
}

/**
 * 将 QRC 歌词转换为播放器内部格式
 * @param {Array} qrcLines - 解析后的 QRC 歌词行
 * @returns {Array} 播放器内部格式
 */
export function convertQRCLinesToPlayerFormat(qrcLines) {
  return qrcLines.map((line, index) => ({
    timestamp: line.startTime,
    text: line.text,
    translation: '',
    notes: '',
    speaker: '-',
    words: line.words.map(w => ({
      surface: w.surface,
      reading: '',
      pos: '',
      timestamp: w.startTime,
      is_vocab: false,
      vocab_meaning: '',
      vocab_level: ''
    })),
    endTime: line.endTime,
    index: index
  }));
}

export default {
  searchSongs,
  getLyric,
  getSongDetail,
  getSongUrl,
  parseQRC,
  convertQRCLinesToPlayerFormat
};
