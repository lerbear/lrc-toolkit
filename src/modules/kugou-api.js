/**
 * 酷狗音乐 API 模块
 * 实现搜索、获取播放链接、获取歌词（KRC 逐字 + LRC fallback）
 * 参考: guohuiyuan/music-lib (kugou 包) 与 Music-Downloader 项目
 *
 * 扩展页面有 host_permissions 豁免 CORS，直接 fetch 即可。
 * 不设置自定义 headers（Referer/User-Agent 在浏览器 fetch 中是 forbidden
 * header，手动设置无效且可能触发预检）。
 */

const KUGOU_API = {
  SEARCH: 'https://songsearch.kugou.com/song_search_v2',
  PLAY_DATA: 'https://wwwapi.kugou.com/yy/index.php?r=play/getdata',
  SONG_INFO: 'https://m.kugou.com/app/i/getSongInfo.php',
  LYRIC_SEARCH: 'https://krcs.kugou.com/search',
  LYRIC_DOWNLOAD: 'https://lyrics.kugou.com/download'
};

// KRC 解密密钥 (与酷狗官方 KRC 加密一致)
const KRC_KEY = [0x40, 0x47, 0x61, 0x77, 0x5e, 0x32, 0x74, 0x47, 0x51, 0x36, 0x31, 0x2d, 0xce, 0xd2, 0x6e, 0x69];

const KRC_TAG_RE = /^\[([A-Za-z]+):([^\]]*)\]$/;
const KRC_LINE_RE = /^\[(\d+),(\d+)\](.*)$/;
const KRC_WORD_RE = /(?:\[\d+,\d+\])?<(\d+),(\d+),\d+>([^<]*)/g;

/**
 * 清理搜索结果中的 HTML 标签和实体
 */
function cleanSearchText(value) {
  if (!value) return '';
  const tmp = document.createElement('div');
  tmp.innerHTML = value;
  return (tmp.textContent || tmp.innerText || '').trim();
}

/**
 * 搜索歌曲
 * @param {string} keyword - 搜索关键词
 * @param {number} page - 页码 (从 1 开始)
 * @param {number} pageSize - 每页数量
 * @returns {Promise<Array>} 搜索结果
 */
export async function searchSongs(keyword, page = 1, pageSize = 20, signal) {
  const params = new URLSearchParams({
    keyword,
    platform: 'WebFilter',
    format: 'json',
    page: String(page),
    pagesize: String(pageSize),
    userid: '-1',
    clientver: '',
    tag: 'em',
    filter: '2',
    iscorrection: '1',
    privilege_filter: '0',
    _: String(Date.now())
  });

  const response = await fetch(`${KUGOU_API.SEARCH}?${params.toString()}`);

  const result = await response.json();

  if (result.status !== 1 || !result.data?.lists) {
    return [];
  }

  return result.data.lists.map(item => {
    // 优先取 FileHash 作为主 hash
    const fileHash = (item.FileHash || '').toLowerCase();
    const sqHash = (item.SQFileHash || '').toLowerCase();
    const hqHash = (item.HQFileHash || '').toLowerCase();
    const finalHash = fileHash || sqHash || hqHash || (item.ResFileHash || '').toLowerCase();

    // 封面图：将 {size} 占位符替换为 240
    let coverUrl = item.Image || '';
    if (coverUrl) {
      coverUrl = coverUrl.replace('{size}', '240');
    }

    return {
      id: finalHash,            // 用 hash 作为唯一 ID
      hash: finalHash,          // 同时保留 hash 字段
      name: cleanSearchText(item.SongName),
      artists: cleanSearchText(item.SingerName),
      album: cleanSearchText(item.AlbumName),
      albumPic: coverUrl,
      duration: item.Duration ? item.Duration * 1000 : 0,  // 转毫秒
      source: 'kugou',
      // 保留多档 hash，便于后续切换音质
      extra: {
        hash: finalHash,
        sq_hash: sqHash,
        hq_hash: hqHash,
        file_hash: fileHash,
        album_id: item.AlbumID || '',
        privilege: String(item.Privilege || 0)
      }
    };
  });
}

/**
 * 生成类 UUID 的 mid 值（供酷狗 API 使用）
 */
function generateKugouMid() {
  const hex = () => ((1 + Math.random()) * 0x10000 | 0).toString(16).substring(1);
  return `${hex()}${hex()}-${hex()}-${hex()}-${hex()}-${hex()}${hex()}${hex()}`;
}

/**
 * 获取歌曲播放链接
 * 优先使用 m.kugou.com 移动端 API（参考 music-lib），fallback 到 wwwapi.kugou.com
 * @param {string} hash - 歌曲 hash
 * @param {string} albumId - 专辑 ID（可选，提高成功率）
 * @returns {Promise<string>} 播放 URL
 */
export async function getSongUrl(hash, albumId) {
  if (!hash) throw new Error('hash is required');

  // 方案1: m.kugou.com 移动端 API（与 music-lib 的 fetchSongInfo 一致）
  try {
    const params = new URLSearchParams({
      cmd: 'playInfo',
      hash: hash.toLowerCase()
    });

    const response = await fetch(`${KUGOU_API.SONG_INFO}?${params.toString()}`);

    const result = await response.json();
    if (result.url) {
      return result.url;
    }
  } catch (e) {
    console.warn('[KugouAPI] m.kugou.com getSongUrl failed, trying fallback:', e.message);
  }

  // 方案2: wwwapi.kugou.com PC 网页端 API
  try {
    const mid = generateKugouMid();
    const params = new URLSearchParams({
      r: 'play/getdata',
      callback: '',
      hash: hash.toLowerCase(),
      dfid: '-',
      appid: '1014',
      mid: mid,
      platid: '4',
      album_id: albumId || '0',
      _: String(Date.now())
    });

    const response = await fetch(`https://wwwapi.kugou.com/yy/index.php?${params.toString()}`);

    const result = await response.json();
    if (result.status === 1 && result.data?.play_url) {
      return result.data.play_url;
    }
  } catch (e) {
    console.warn('[KugouAPI] wwwapi.kugou.com getSongUrl failed:', e.message);
  }

  throw new Error('无法获取酷狗播放链接（可能为付费歌曲或地区限制）');
}

/**
 * 获取歌词 (优先 KRC 逐字格式，fallback 到 LRC)
 * @param {string} hash - 歌曲 hash
 * @param {number} duration - 歌曲时长 (毫秒)
 * @returns {Promise<Object>} 歌词数据 { lyric, krc, isKRC }
 */
export async function getLyric(hash, duration = 0) {
  if (!hash) throw new Error('hash is required');

  const searchParams = new URLSearchParams({
    ver: '1',
    client: 'mobi',
    duration: String(duration),
    hash: hash.toLowerCase(),
    album_audio_id: ''
  });

  const searchResp = await fetch(`${KUGOU_API.LYRIC_SEARCH}?${searchParams.toString()}`);

  const searchResult = await searchResp.json();

  if (!searchResult.candidates?.length) {
    return { lyric: '', krc: '', isKRC: false, translation: '', transliteration: '' };
  }

  const candidate = searchResult.candidates[0];

  // 优先尝试 KRC 格式 (逐字)
  const krcResult = await downloadLyric(candidate, 'krc');
  if (krcResult) {
    const translation = parseKugouTranslation(krcResult.language || '');
    return {
      lyric: '',
      krc: krcResult.content,
      isKRC: true,
      translation,
      transliteration: ''
    };
  }

  // fallback: LRC 格式
  const lrcResult = await downloadLyric(candidate, 'lrc');
  return {
    lyric: lrcResult?.content || '',
    krc: '',
    isKRC: false,
    translation: parseKugouTranslation(lrcResult?.language || ''),
    transliteration: ''
  };
}

/**
 * 解析酷狗翻译字段 (language)
 * language 字段为 base64 编码的 JSON，包含原文和翻译
 * 结构: { content: [{ lyricContent: [["text"]], type: 0|1 }] }
 * type 0 = 原文, type 1 = 翻译
 * @param {string} languageField - base64 编码的 language 字段
 * @returns {string} 翻译文本 (每行一个)
 */
function parseKugouTranslation(languageField) {
  if (!languageField) return '';
  try {
    const decoded = atob(languageField);
    const data = JSON.parse(decoded);

    if (!data.content || !Array.isArray(data.content)) return '';

    // 找到 type=1 (翻译) 的内容
    const transItem = data.content.find(item => item.type === 1);
    if (!transItem?.lyricContent) return '';

    // lyricContent 是二维数组，每行的第一个元素是翻译文本
    const lines = transItem.lyricContent.map(line => Array.isArray(line) ? (line[0] || '') : (line || ''));
    return lines.join('\n');
  } catch (e) {
    console.warn('[KugouAPI] parseKugouTranslation failed:', e);
    return '';
  }
}

/**
 * 下载歌词内容
 * @param {Object} candidate - 候选歌词 (含 id 与 accesskey)
 * @param {string} fmt - 格式: 'krc' 或 'lrc'
 * @returns {Promise<{content: string, contentType: number, language: string}|null>}
 */
async function downloadLyric(candidate, fmt) {
  const params = new URLSearchParams({
    ver: '1',
    client: 'pc',
    id: String(candidate.id),
    accesskey: candidate.accesskey,
    fmt,
    charset: 'utf8'
  });

  const resp = await fetch(`${KUGOU_API.LYRIC_DOWNLOAD}?${params.toString()}`);

  const result = await resp.json();
  if (!result.content) return null;

  // KRC 与 LRC 内容均为 base64 编码
  let decoded;
  try {
    decoded = atob(result.content);
  } catch (e) {
    console.warn('[KugouAPI] base64 decode failed:', e);
    return null;
  }

  // KRC 格式: contenttype=2 表示 LRC，否则需要解密
  if (fmt === 'krc' && result.contenttype !== 2) {
    // KRC 解密: 前4字节为 magic，之后与 KRC_KEY 异或，最后 zlib 解压
    const bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
    try {
      const decrypted = await decryptKRC(bytes);
      return { content: decrypted, contentType: 1, language: result.language || '' };
    } catch (e) {
      console.warn('[KugouAPI] KRC decrypt failed, treating as LRC:', e);
      return null;
    }
  }

  // LRC 或 contenttype=2 的 KRC (实际为纯文本 LRC)
  return { content: decoded, contentType: result.contenttype, language: result.language || '' };
}

/**
 * 解密 KRC 内容
 * 前4字节为 magic ("krc1" 之类)，跳过；之后与 KRC_KEY 异或；最后 zlib 解压
 */
function decryptKRC(bytes) {
  if (bytes.length < 4) throw new Error('KRC content too short');

  const encrypted = bytes.slice(4);
  const plain = new Uint8Array(encrypted.length);
  for (let i = 0; i < encrypted.length; i++) {
    plain[i] = encrypted[i] ^ KRC_KEY[i % KRC_KEY.length];
  }

  // zlib 解压 (使用 DecompressionStream，Chrome 80+ 支持)
  return new Promise((resolve, reject) => {
    const blob = new Blob([plain]);
    const ds = new DecompressionStream('deflate');
    const stream = blob.stream().pipeThrough(ds);
    const reader = new Response(stream).text();
    reader.then(text => resolve(text)).catch(reject);
  });
}

/**
 * 解析 KRC 逐字歌词为内部格式
 * @param {string} krcText - 已解密的 KRC 文本
 * @returns {Array} 解析后的歌词行数组
 */
export function parseKRC(krcText) {
  if (!krcText) return [];

  const lines = [];
  const rawLines = krcText.split(/\r?\n/);

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) continue;

    // 跳过 tag 行: [ti:...] [ar:...] 等
    if (KRC_TAG_RE.test(line)) continue;

    const m = KRC_LINE_RE.exec(line);
    if (!m) continue;

    const lineStart = parseInt(m[1], 10);
    const lineDuration = parseInt(m[2], 10);
    const content = m[3];
    const lineEnd = lineStart + lineDuration;

    const words = [];
    KRC_WORD_RE.lastIndex = 0;
    let wordMatch;
    while ((wordMatch = KRC_WORD_RE.exec(content)) !== null) {
      const wordStart = lineStart + parseInt(wordMatch[1], 10);
      const wordDuration = parseInt(wordMatch[2], 10);
      const wordText = wordMatch[3];
      if (wordText) {
        words.push({
          startTime: wordStart,
          duration: wordDuration,
          endTime: wordStart + wordDuration,
          text: wordText,
          surface: wordText
        });
      }
    }

    // 无逐字信息时，整行作为一个 word
    if (words.length === 0 && content.trim()) {
      words.push({
        startTime: lineStart,
        duration: lineDuration,
        endTime: lineEnd,
        text: content.trim(),
        surface: content.trim()
      });
    }

    if (words.length > 0) {
      lines.push({
        startTime: lineStart,
        duration: lineDuration,
        endTime: lineEnd,
        text: words.map(w => w.text).join(''),
        words: words
      });
    }
  }

  return lines;
}

/**
 * 将 KRC 歌词行转换为播放器内部格式
 * 与 netease-api.js 的 convertYRCLinesToPlayerFormat 对齐
 * @param {Array} krcLines - parseKRC 返回的行
 * @returns {Array} 播放器内部格式
 */
export function convertKRCLinesToPlayerFormat(krcLines) {
  return krcLines.map((line, index) => ({
    timestamp: line.startTime,
    text: line.text,
    translation: '',
    notes: '',
    speaker: '-',
    words: line.words.map(w => ({
      surface: w.surface,
      reading: '',
      pos: '',
      timestamp: w.startTime,          // KRC word 时间已是绝对时间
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
  getSongUrl,
  getLyric,
  parseKRC,
  convertKRCLinesToPlayerFormat
};
