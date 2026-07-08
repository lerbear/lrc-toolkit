/**
 * 网易云音乐 API 模块
 * 实现搜索、获取逐字歌词、AES-CBC 加密和 RSA 加密
 * 参考: 163MusicLyrics 项目
 */

const NETEASE_API = {
  SEARCH: 'https://music.163.com/api/search/get/web',
  SEARCH_WEAPI: 'https://music.163.com/weapi/cloudsearch/get/web',
  LYRIC: 'https://music.163.com/weapi/song/lyric',
  DETAIL: 'https://music.163.com/weapi/v3/song/detail',
  SONG_DETAIL_API: 'https://music.163.com/api/song/detail',
  URL: 'https://music.163.com/weapi/song/enhance/player/url'
};

const CONSTANTS = {
  MODULUS: '00e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7',
  NONCE: '0CoJUm6Qyw8W8jud',
  PUBKEY: '010001',
  VI: '0102030405060708'
};

/**
 * 生成随机密钥
 */
function createSecretKey(length = 16) {
  const chars = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}

/**
 * AES-CBC 加密
 */
async function aesEncrypt(data, key) {
  const encoder = new TextEncoder();
  const dataBuffer = encoder.encode(data);
  const keyBuffer = encoder.encode(key);
  const ivBuffer = encoder.encode(CONSTANTS.VI);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBuffer,
    { name: 'AES-CBC' },
    false,
    ['encrypt']
  );

  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-CBC', iv: ivBuffer },
    cryptoKey,
    dataBuffer
  );

  return btoa(String.fromCharCode(...new Uint8Array(encrypted)));
}

/**
 * RSA 加密 (使用 BigInt)
 */
function rsaEncrypt(text) {
  // 反转文本
  const reversedText = text.split('').reverse().join('');
  
  // 将文本转换为十六进制
  const textHex = Array.from(reversedText)
    .map(c => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('');
  
  // BigInt 运算
  const a = BigInt('0x' + textHex);
  const b = BigInt('0x' + CONSTANTS.PUBKEY);
  const c = BigInt('0x' + CONSTANTS.MODULUS);
  
  // 模幂运算
  const result = modPow(a, b, c);
  
  // 转换为十六进制并填充到256位
  let hexResult = result.toString(16);
  if (hexResult.length > 256) {
    hexResult = hexResult.slice(-256);
  } else {
    hexResult = hexResult.padStart(256, '0');
  }
  
  return hexResult;
}

/**
 * 模幂运算 (BigInt)
 */
function modPow(base, exp, mod) {
  let result = BigInt(1);
  let b = base % mod;
  let e = exp;
  
  while (e > 0) {
    if (e % BigInt(2) === BigInt(1)) {
      result = (result * b) % mod;
    }
    b = (b * b) % mod;
    e = e / BigInt(2);
  }
  
  return result;
}

/**
 * 准备加密数据
 */
async function prepareData(rawData) {
  const secretKey = createSecretKey(16);
  const encSecKey = rsaEncrypt(secretKey);
  
  // 第一次 AES 加密
  const firstEncrypt = await aesEncrypt(rawData, CONSTANTS.NONCE);
  // 第二次 AES 加密
  const params = await aesEncrypt(firstEncrypt, secretKey);
  
  return {
    params,
    encSecKey
  };
}

/**
 * 发送 POST 请求
 */
async function postRequest(url, data, signal) {
  const encryptedData = await prepareData(JSON.stringify(data));
  
  const formData = new URLSearchParams();
  formData.append('params', encryptedData.params);
  formData.append('encSecKey', encryptedData.encSecKey);
  
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Referer': 'https://music.163.com/',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    },
    body: formData.toString(),
    signal
  });
  
  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }
  
  return response.json();
}

/**
 * 搜索歌曲
 * @param {string} keyword - 搜索关键词
 * @param {number} type - 1: 单曲, 10: 专辑, 100: 歌手, 1000: 歌单
 * @param {number} limit - 返回数量
 * @returns {Promise<Array>} 搜索结果
 */
export async function searchSongs(keyword, type = 1, limit = 20, signal) {
  // 使用 /api/ 非加密接口（weapi 接口已被风控，返回 50000005）
  const params = new URLSearchParams({
    s: keyword,
    type: type.toString(),
    offset: '0',
    limit: limit.toString()
  });

  const response = await fetch(`${NETEASE_API.SEARCH}?${params.toString()}`, {
    method: 'GET',
    headers: {
      'Referer': 'https://music.163.com/',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    },
    signal
  });

  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }

  const result = await response.json();

  if (result.code !== 200) {
    throw new Error(`Search failed: ${result.code}`);
  }

  // /api/ 接口返回的结构与 weapi 略有不同
  const songs = result.result?.songs || result.result;
  if (!songs || !Array.isArray(songs)) {
    return [];
  }

  const mapped = songs.map(song => ({
    id: song.id.toString(),
    name: song.name,
    artists: song.artists?.map(a => a.name).join(', ') || '',
    album: song.album?.name || '',
    albumPic: song.album?.picUrl || '',
    duration: song.duration || song.dt || 0,
    source: 'netease'
  }));

  // /api/ 搜索不返回 picUrl，补充封面图
  const songsWithoutPic = mapped.filter(s => !s.albumPic);
  if (songsWithoutPic.length > 0) {
    const pics = await fetchAlbumPics(songsWithoutPic.map(s => s.id));
    songsWithoutPic.forEach(s => {
      if (pics[s.id]) s.albumPic = pics[s.id];
    });
  }

  return mapped;
}

/**
 * 通过 /api/song/detail 批量补充封面图
 * /api/ 搜索接口不返回 picUrl，需要额外请求补充
 */
async function fetchAlbumPics(songIds) {
  try {
    const response = await fetch(`${NETEASE_API.SONG_DETAIL_API}?ids=${encodeURIComponent(JSON.stringify(songIds.map(Number)))}`, {
      method: 'GET',
      headers: {
        'Referer': 'https://music.163.com/',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });
    if (!response.ok) return {};
    const data = await response.json();
    const pics = {};
    if (data.code === 200 && data.songs) {
      data.songs.forEach(s => {
        const picUrl = s.album?.picUrl || s.album?.blurPicUrl || '';
        if (picUrl) pics[s.id.toString()] = picUrl;
      });
    }
    return pics;
  } catch (e) {
    return {};
  }
}

/**
 * 获取歌曲详情
 * @param {string[]} songIds - 歌曲ID数组
 * @returns {Promise<Object>} 歌曲详情
 */
export async function getSongDetails(songIds) {
  const songs = songIds.map(id => ({ id }));
  
  const data = {
    c: JSON.stringify(songs),
    csrf_token: ''
  };
  
  const result = await postRequest(NETEASE_API.DETAIL, data);
  
  if (result.code !== 200) {
    throw new Error(`Get details failed: ${result.code}`);
  }
  
  const details = {};
  result.songs?.forEach(song => {
    details[song.id.toString()] = {
      id: song.id.toString(),
      name: song.name,
      artists: song.ar?.map(a => a.name).join(', ') || '',
      album: song.al?.name || '',
      albumPic: song.al?.picUrl || '',
      duration: song.dt || 0
    };
  });
  
  return details;
}

/**
 * 获取歌词 (包括逐字歌词 YRC)
 * @param {string} songId - 歌曲ID
 * @returns {Promise<Object>} 歌词数据
 */
export async function getLyric(songId) {
  const data = {
    id: songId,
    os: 'pc',
    lv: '-1',    // 普通歌词
    kv: '-1',
    tv: '-1',    // 翻译歌词
    rv: '-1',    // 音译歌词
    yv: '-1',    // 逐字歌词 (YRC)
    ytv: '-1',
    yrv: '-1',
    csrf_token: ''
  };
  
  const result = await postRequest(NETEASE_API.LYRIC, data);
  
  if (result.code !== 200) {
    throw new Error(`Get lyric failed: ${result.code}`);
  }
  
  return {
    lyric: result.lrc?.lyric || '',
    translation: result.tlyric?.lyric || '',
    transliteration: result.romalrc?.lyric || '',
    yrc: result.yrc?.lyric || '',  // 逐字歌词
    ytlrc: result.ytlrc?.lyric || '',  // 逐字翻译
    yromalrc: result.yromalrc?.lyric || ''  // 逐字音译
  };
}

/**
 * 获取歌曲播放链接
 * @param {string[]} songIds - 歌曲ID数组
 * @param {number} bitrate - 比特率 (默认 999000)
 * @returns {Promise<Object>} 播放链接
 */
export async function getSongUrl(songIds, bitrate = 999000) {
  const data = {
    ids: `[${songIds.join(',')}]`,
    br: bitrate.toString(),
    csrf_token: ''
  };
  
  const result = await postRequest(NETEASE_API.URL, data);
  
  if (result.code !== 200) {
    throw new Error(`Get URL failed: ${result.code}`);
  }
  
  const urls = {};
  result.data?.forEach(item => {
    urls[item.id.toString()] = item.url || '';
  });
  
  return urls;
}

/**
 * 解析 YRC 逐字歌词为内部格式
 * @param {string} yrcText - YRC 歌词文本
 * @returns {Array} 解析后的歌词数组
 */
export function parseYRC(yrcText) {
  if (!yrcText) return [];
  
  const lines = [];
  const lineRegex = /\[(\d+),(\d+)\](.*)/g;
  
  let match;
  while ((match = lineRegex.exec(yrcText)) !== null) {
    const lineStartTime = parseInt(match[1]);
    const lineDuration = parseInt(match[2]);
    const lineContent = match[3];
    
    // Create a new regex for each line to avoid lastIndex issues
    const words = [];
    const wordRegex = /\((\d+),(\d+),(\d+)\)([^()]*)/g;
    let wordMatch;
    while ((wordMatch = wordRegex.exec(lineContent)) !== null) {
      const wordStartTime = parseInt(wordMatch[1]);
      const wordDuration = parseInt(wordMatch[2]);
      const wordText = wordMatch[4];
      
      if (wordText) {
        words.push({
          startTime: wordStartTime,
          duration: wordDuration,
          endTime: wordStartTime + wordDuration,
          text: wordText,
          surface: wordText
        });
      }
    }
    
    // If no word-level matches, treat the whole line as one word
    if (words.length === 0 && lineContent.trim()) {
      words.push({
        startTime: 0,
        duration: lineDuration,
        endTime: lineDuration,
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
 * 将 YRC 歌词转换为播放器内部格式
 * @param {Array} yrcLines - 解析后的 YRC 歌词行
 * @returns {Array} 播放器内部格式
 */
export function convertYRCLinesToPlayerFormat(yrcLines) {
  return yrcLines.map((line, index) => ({
    timestamp: line.startTime,
    text: line.text,
    translation: '',
    notes: '',
    speaker: '-',
    words: line.words.map(w => ({
      surface: w.surface,
      reading: '',
      pos: '',
      timestamp: line.startTime + w.startTime,  // YRC word time is relative to line start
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
  getSongDetails,
  getLyric,
  getSongUrl,
  parseYRC,
  convertYRCLinesToPlayerFormat
};
