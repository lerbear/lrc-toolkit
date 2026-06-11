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

// DES S-Boxes (Standard FIPS 46-3)
const SBOX = [
  [14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7,
   0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8,
   4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0,
   15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13],
  [15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10,
   3, 13, 4, 7, 15, 2, 8, 14, 12, 0, 1, 10, 6, 9, 11, 5,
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

const IP_TABLE = [57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3,
  61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7,
  56, 48, 40, 32, 24, 16, 8, 0, 58, 50, 42, 34, 26, 18, 10, 2,
  60, 52, 44, 36, 28, 20, 12, 4, 62, 54, 46, 38, 30, 22, 14, 6];

const IP_INV_TABLE = [39, 7, 47, 15, 55, 23, 63, 31, 38, 6, 46, 14, 54, 22, 62, 30,
  37, 5, 45, 13, 53, 21, 61, 29, 36, 4, 44, 12, 52, 20, 60, 28,
  35, 3, 43, 11, 51, 19, 59, 27, 34, 2, 42, 10, 50, 18, 58, 26,
  33, 1, 41, 9, 49, 17, 57, 25, 32, 0, 40, 8, 48, 16, 56, 24];

const P_TABLE = [15, 6, 19, 20, 28, 11, 27, 16, 0, 14, 22, 25, 4, 17, 30, 9,
  1, 7, 23, 13, 31, 26, 2, 8, 18, 12, 29, 5, 21, 10, 3, 24];

const PC1_TABLE = [56, 48, 40, 32, 24, 16, 8, 0, 57, 49, 41, 33, 25, 17, 9, 1,
  58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35, 62, 54, 46, 38,
  30, 22, 14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 60, 52, 44, 36,
  28, 20, 12, 4, 27, 19, 11, 3];

const PC2_TABLE = [13, 16, 10, 23, 0, 4, 2, 27, 14, 5, 20, 9, 22, 18, 11, 3,
  25, 7, 15, 6, 26, 19, 12, 1, 40, 51, 30, 36, 46, 54, 29, 39,
  50, 44, 32, 47, 43, 48, 38, 55, 33, 52, 45, 41, 49, 35, 28, 31];

const SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];

const E_TABLE = [31, 0, 1, 2, 3, 4, 3, 4, 5, 6, 7, 8, 7, 8, 9, 10,
  11, 12, 11, 12, 13, 14, 15, 16, 15, 16, 17, 18, 19, 20, 19, 20,
  21, 22, 23, 24, 23, 24, 25, 26, 27, 28, 27, 28, 29, 30, 31, 0];

/**
 * 将Uint8Array转换为二进制字符串
 */
function bytesToBinary(bytes) {
  return Array.from(bytes).map(b => b.toString(2).padStart(8, '0')).join('');
}

/**
 * 将二进制字符串转换为Uint8Array
 */
function binaryToBytes(binary) {
  const bytes = [];
  for (let i = 0; i < binary.length; i += 8) {
    bytes.push(parseInt(binary.slice(i, i + 8), 2));
  }
  return new Uint8Array(bytes);
}

/**
 * 置换函数
 */
function permute(input, table) {
  let output = '';
  for (let i = 0; i < table.length; i++) {
    output += input[table[i]];
  }
  return output;
}

/**
 * 左移函数
 */
function leftShift(key, shifts) {
  return key.slice(shifts) + key.slice(0, shifts);
}

/**
 * 生成子密钥
 */
function generateSubKeys(key) {
  const subKeys = [];
  let keyBinary = bytesToBinary(key);
  
  // PC-1 置换
  let permutedKey = permute(keyBinary, PC1_TABLE);
  
  // 分成左右两部分
  let left = permutedKey.slice(0, 28);
  let right = permutedKey.slice(28);
  
  // 生成16个子密钥
  for (let i = 0; i < 16; i++) {
    left = leftShift(left, SHIFTS[i]);
    right = leftShift(right, SHIFTS[i]);
    
    // PC-2 置换
    const combined = left + right;
    subKeys.push(permute(combined, PC2_TABLE));
  }
  
  return subKeys;
}

/**
 * f函数
 */
function fFunction(right, subKey) {
  // E扩展
  let expanded = '';
  for (let i = 0; i < E_TABLE.length; i++) {
    expanded += right[E_TABLE[i]];
  }
  
  // 与子密钥异或
  let xored = '';
  for (let i = 0; i < expanded.length; i++) {
    xored += expanded[i] === subKey[i] ? '0' : '1';
  }
  
  // S盒替换
  let sBoxOutput = '';
  for (let i = 0; i < 8; i++) {
    const chunk = xored.slice(i * 6, (i + 1) * 6);
    const row = parseInt(chunk[0] + chunk[5], 2);
    const col = parseInt(chunk.slice(1, 5), 2);
    const val = SBOX[i][row * 16 + col];
    sBoxOutput += val.toString(2).padStart(4, '0');
  }
  
  // P置换
  return permute(sBoxOutput, P_TABLE);
}

/**
 * DES解密单轮
 */
function desDecryptBlock(block, subKeys) {
  // 初始置换
  let permuted = permute(block, IP_TABLE);
  
  // 分成左右两部分
  let left = permuted.slice(0, 32);
  let right = permuted.slice(32);
  
  // 16轮Feistel网络 (解密时子密钥逆序)
  for (let i = 15; i >= 0; i--) {
    const fResult = fFunction(right, subKeys[i]);
    
    // L_{i+1} = R_i, R_{i+1} = L_i XOR f(R_i, K_i)
    let newRight = '';
    for (let j = 0; j < 32; j++) {
      newRight += left[j] === fResult[j] ? '0' : '1';
    }
    
    left = right;
    right = newRight;
  }
  
  // 交换左右并逆初始置换
  const combined = right + left;
  return permute(combined, IP_INV_TABLE);
}

/**
 * DES加密单轮
 */
function desEncryptBlock(block, subKeys) {
  // 初始置换
  let permuted = permute(block, IP_TABLE);
  
  // 分成左右两部分
  let left = permuted.slice(0, 32);
  let right = permuted.slice(32);
  
  // 16轮Feistel网络 (加密时子密钥正序)
  for (let i = 0; i < 16; i++) {
    const fResult = fFunction(right, subKeys[i]);
    
    // L_{i+1} = R_i, R_{i+1} = L_i XOR f(R_i, K_i)
    let newRight = '';
    for (let j = 0; j < 32; j++) {
      newRight += left[j] === fResult[j] ? '0' : '1';
    }
    
    left = right;
    right = newRight;
  }
  
  // 交换左右并逆初始置换
  const combined = right + left;
  return permute(combined, IP_INV_TABLE);
}

/**
 * 3DES ECB解密 (EDE模式: Decrypt K3 -> Encrypt K2 -> Decrypt K1)
 * 标准3DES解密是加密的逆运算: 加密为 E(K1)->D(K2)->E(K3), 解密为 D(K3)->E(K2)->D(K1)
 */
function tripleDesDecrypt(data, key) {
  // 将密钥分成三部分
  const key1 = key.slice(0, 8);
  const key2 = key.slice(8, 16);
  const key3 = key.slice(16, 24);
  
  // 生成子密钥
  const subKeys1 = generateSubKeys(key1);
  const subKeys2 = generateSubKeys(key2);
  const subKeys3 = generateSubKeys(key3);
  
  // 解密数据 (8字节块)
  const result = [];
  for (let i = 0; i < data.length; i += 8) {
    const block = data.slice(i, i + 8);
    const blockBinary = bytesToBinary(block);
    
    // 3DES EDE 解密: Decrypt(K3) -> Encrypt(K2) -> Decrypt(K1)
    let step1 = desDecryptBlock(blockBinary, subKeys3);
    let step2 = desEncryptBlock(step1, subKeys2);
    let step3 = desDecryptBlock(step2, subKeys1);
    
    const decryptedBytes = binaryToBytes(step3);
    result.push(...decryptedBytes);
  }
  
  return new Uint8Array(result);
}

/**
 * 使用Web Crypto API进行3DES解密
 */
async function tripleDesDecryptWebCrypto(data, keyString) {
  // Web Crypto API doesn't support ECB mode or no-padding directly.
  // Strategy: Decrypt all data with CBC + zero IV, then fix the CBC chaining.
  // CBC decryption: P_i = D(C_i) XOR C_{i-1}  (C_{-1} = IV = 0)
  // ECB decryption: P_i = D(C_i)
  // So: ECB_P_i = CBC_P_i XOR C_{i-1}  (for i > 0)
  //     ECB_P_0 = CBC_P_0  (since IV = 0)
  //
  // Problem: crypto.subtle.decrypt with CBC expects PKCS7 padding on last block.
  // Workaround: Append a dummy block to make PKCS7 valid, then ignore the extra output.
  
  try {
    const keyBytes = typeof keyString === 'string' 
      ? new TextEncoder().encode(keyString) 
      : keyString;
    
    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      keyBytes,
      { name: 'DES-EDE3-CBC' },
      false,
      ['decrypt']
    );
    
    const iv = new Uint8Array(8); // zero IV
    
    // Append a dummy encrypted block so that the total length is a multiple of 8
    // and the last block of the original data won't be treated as padding
    const paddedData = new Uint8Array(data.length + 8);
    paddedData.set(data, 0);
    // The dummy block can be anything - we'll discard its decryption output
    paddedData.set(data.slice(0, 8), data.length); // copy first block as dummy
    
    const decrypted = new Uint8Array(await crypto.subtle.decrypt(
      { name: 'DES-EDE3-CBC', iv },
      cryptoKey,
      paddedData
    ));
    
    // Remove the extra block from decryption output (PKCS7 padding removal may have removed some bytes)
    // The decrypted output should be at least data.length bytes
    // We only need the first data.length bytes
    const result = new Uint8Array(data.length);
    
    for (let i = 0; i < data.length; i += 8) {
      const blockIndex = i / 8;
      for (let j = 0; j < 8 && (i + j) < data.length; j++) {
        if (blockIndex === 0) {
          result[i + j] = decrypted[i + j];
        } else {
          // XOR with previous ciphertext block to undo CBC chaining
          result[i + j] = decrypted[i + j] ^ data[i - 8 + j];
        }
      }
    }
    
    return result;
  } catch (e) {
    console.warn('[QQMusic] Web Crypto 3DES failed, falling back to manual:', e.message);
    return tripleDesDecrypt(data, keyString);
  }
}

/**
 * zlib解压 (使用DecompressionStream API)
 */
async function zlibDecompress(data) {
  // Try 'deflate-raw' first (raw deflate, no zlib header)
  for (const format of ['deflate-raw', 'deflate', 'gzip']) {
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
 * 发送JSON POST请求
 */
async function postJsonRequest(url, data) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Referer': 'https://y.qq.com/',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    },
    body: JSON.stringify(data)
  });
  
  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }
  
  return response.json();
}

/**
 * 发送GET请求
 */
async function getRequest(url, params = {}) {
  const queryString = new URLSearchParams(params).toString();
  const fullUrl = queryString ? `${url}?${queryString}` : url;
  
  const response = await fetch(fullUrl, {
    headers: {
      'Referer': 'https://y.qq.com/',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    }
  });
  
  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }
  
  const text = await response.text();
  
  // 处理JSONP响应
  if (text.includes('callback(') || text.includes('jsonCallback(')) {
    const match = text.match(/\w+\((.*)\);?$/s);
    if (match) {
      return JSON.parse(match[1]);
    }
  }
  
  try {
    return JSON.parse(text);
  } catch (e) {
    return text;
  }
}

/**
 * 搜索歌曲
 * @param {string} keyword - 搜索关键词
 * @param {number} type - 0: 单曲, 2: 专辑, 1: 歌手, 3: 歌单
 * @param {number} page - 页码
 * @returns {Promise<Array>} 搜索结果
 */
export async function searchSongs(keyword, type = 0, page = 1) {
  const data = {
    req_1: {
      method: 'DoSearchForQQMusicDesktop',
      module: 'music.search.SearchCgiService',
      param: {
        num_per_page: 20,
        page_num: page,
        query: keyword,
        search_type: type
      }
    }
  };
  
  const result = await postJsonRequest(QQ_API.SEARCH, data);
  
  if (result.code !== 0 || !result.req_1?.data?.body?.song?.list) {
    return [];
  }
  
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
      console.log(`[QQMusic] getQrcLyric result:`, qrcResult);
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

      const response = await fetch(`${QQ_API.LYRIC_NEW}?${params}`, {
        headers: {
          'Referer': 'https://y.qq.com/',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
      });

      const text = await response.text();
      console.log(`[QQMusic] fcg_query_lyric_new response: length=${text.length}, preview=${text.slice(0, 300)}`);
      // Parse JSONP response
      const jsonMatch = text.match(/MusicJsonCallback_lrc\((.*)\)/s);
      if (jsonMatch) {
        const data = JSON.parse(jsonMatch[1]);
        console.log(`[QQMusic] fcg_query_lyric_new parsed: has lyric=${!!data.lyric}, has trans=${!!data.trans}, retcode=${data.retcode}`);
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
    console.log('[QQMusic] Trying musicu.fcg API for original lyrics...');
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

      const response = await fetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Referer': 'https://y.qq.com/',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        },
        body: JSON.stringify(postData)
      });

      const data = await response.json();
      console.log(`[QQMusic] musicu.fcg full response:`, JSON.stringify(data).slice(0, 500));

      // The response key includes the method name: "music.musichallSong.PlayLyricInfo.GetPlayLyricInfo"
      const lyricData = data?.['music.musichallSong.PlayLyricInfo.GetPlayLyricInfo']?.data;
      console.log(`[QQMusic] musicu.fcg lyric response: code=${data.code}, has lyric=${!!lyricData?.lyric}`);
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

  console.log(`[QQMusic] getLyric final result: lyric=${result.lyric?.length}, qrc=${result.qrc?.length}, translation=${result.translation?.length}, transliteration=${result.transliteration?.length}`);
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

  const response = await fetch(`${QQ_API.LYRIC_DOWNLOAD}?${params}`, {
    headers: {
      'Referer': 'https://y.qq.com/',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    }
  });

  const text = await response.text();
  console.log(`[QQMusic] getQrcLyric response: status=${response.status}, length=${text.length}, preview=${text.slice(0, 300)}`);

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

  // Debug: log all tag names found in the XML
  const allTags = new Set();
  function collectTags(node) {
    if (node.nodeType === 1) allTags.add(node.tagName);
    for (let i = 0; i < node.childNodes.length; i++) collectTags(node.childNodes[i]);
  }
  collectTags(doc.documentElement);
  console.log(`[QQMusic] XML tags found:`, Array.from(allTags).join(', '));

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
    console.log(`[QQMusic] Looking for tag <${tagName}>: found ${nodes.length}`);
    if (nodes.length === 0) continue;

    const rawContent = nodes[0].textContent?.trim();
    console.log(`[QQMusic] Tag <${tagName}> content length=${rawContent?.length}, isHex=${/^[0-9a-fA-F]+$/.test(rawContent?.slice(0, 50) || '')}`);
    if (!rawContent) continue;

    // Try to decrypt
    let decrypted = '';
    try {
      decrypted = await decryptQrcContent(rawContent);
      console.log(`[QQMusic] Decrypted ${tagName}: length=${decrypted?.length}, preview=${decrypted?.slice(0, 100)}`);
    } catch (e) {
      console.warn(`[QQMusic] Failed to decrypt ${tagName}:`, e);
      continue; // Skip this field instead of using raw encrypted content
    }

    if (!decrypted) continue;

    // Validate: decrypted content must look like valid lyrics (LRC/QRC format)
    // Skip if it's garbled binary data
    const isValidLyrics = /^\[.*\]/m.test(decrypted) || decrypted.includes('<?xml') || 
                          decrypted.includes('<Lyric_1') || /[\u4e00-\u9fff\u3040-\u30ff]{3,}/.test(decrypted);
    if (!isValidLyrics) {
      console.log(`[QQMusic] Tag <${tagName}> decrypted content doesn't look like valid lyrics, skipping`);
      continue;
    }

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
    console.log(`[QQMusic] Decrypting: hex length=${hexContent.length}, bytes=${encryptedBytes.length}`);

    // 3DES ECB解密 - 优先使用Web Crypto API（更可靠）
    let decryptedBytes;
    try {
      decryptedBytes = await tripleDesDecryptWebCrypto(encryptedBytes, QQ_KEY);
    } catch (e) {
      console.warn('[QQMusic] Web Crypto 3DES failed, trying manual:', e.message);
      decryptedBytes = tripleDesDecrypt(encryptedBytes, QQ_KEY);
    }
    console.log(`[QQMusic] After 3DES: first 20 bytes=[${Array.from(decryptedBytes.slice(0, 20)).map(b => b.toString(16).padStart(2, '0')).join(' ')}]`);

    // zlib解压
    try {
      const decompressed = await zlibDecompress(decryptedBytes);
      const text = new TextDecoder('utf-8').decode(decompressed);
      console.log(`[QQMusic] After zlib decompress: length=${text.length}, preview=${text.slice(0, 200)}`);

      // If result is XML, extract LyricContent
      if (text.includes('<?xml') || text.includes('<Lyric_1')) {
        return extractLyricContentFromXml(text);
      }
      return text;
    } catch (e) {
      console.warn('[QQMusic] zlib decompress failed, trying direct UTF-8:', e.message);
      // Decompression might fail if data isn't compressed
      // Try direct UTF-8 decode
      const text = new TextDecoder('utf-8', { fatal: false }).decode(decryptedBytes);
      if (text.includes('<?xml') || text.includes('<Lyric_1')) {
        return extractLyricContentFromXml(text);
      }
      // Check if it looks like valid LRC/QRC lyrics
      if (/^\[.*\]/m.test(text)) {
        return text;
      }
      // Garbled binary data - don't return it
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
  console.log('[QQMusic] getSongUrl response code:', result.code);
  
  if (result.code !== 0 || !result.req_0?.data?.midurlinfo?.[0]) {
    console.warn('[QQMusic] getSongUrl: no midurlinfo, result keys:', Object.keys(result));
    return '';
  }
  
  const midurlinfo = result.req_0.data.midurlinfo[0];
  const purl = midurlinfo.purl;
  const vkey = midurlinfo.vkey;
  console.log('[QQMusic] getSongUrl: purl length=', purl?.length, 'vkey length=', vkey?.length);
  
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
