import * as kuromoji from '@patdx/kuromoji';

let tokenizer = null;
let isInitializing = false;
let isReady = false;

const DIC_PATH = chrome.runtime.getURL('dict/kuromoji/');

const customLoader = {
  async loadArrayBuffer(url) {
    const fullUrl = DIC_PATH + url;
    console.log('[LRC Toolkit Offscreen] Loading dict:', fullUrl);
    const res = await fetch(fullUrl);
    if (!res.ok) {
      throw new Error(`Failed to fetch ${url}, status: ${res.status}`);
    }
    if (url.endsWith('.gz')) {
      const ds = new DecompressionStream('gzip');
      const decompressedStream = res.body.pipeThrough(ds);
      const reader = decompressedStream.getReader();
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
      return result.buffer;
    }
    return res.arrayBuffer();
  }
};

async function initTokenizer() {
  if (isReady && tokenizer) return true;
  if (isInitializing) {
    while (isInitializing) {
      await new Promise(r => setTimeout(r, 100));
    }
    return isReady;
  }

  isInitializing = true;
  try {
    console.log('[LRC Toolkit Offscreen] Initializing kuromoji tokenizer...');
    const startTime = Date.now();

    tokenizer = await new kuromoji.TokenizerBuilder({
      loader: customLoader,
    }).build();

    const elapsed = Date.now() - startTime;
    console.log(`[LRC Toolkit Offscreen] Kuromoji ready in ${elapsed}ms`);

    isReady = true;
    return true;
  } catch (e) {
    console.error('[LRC Toolkit Offscreen] Kuromoji init failed:', e);
    isReady = false;
    return false;
  } finally {
    isInitializing = false;
  }
}

function tokenize(text) {
  if (!tokenizer) return [];

  const tokens = tokenizer.tokenize(text);
  return tokens.map(t => ({
    surface: t.surface_form,
    pos: t.pos,
    partOfSpeech: [t.pos, t.pos_detail_1 || '*', t.pos_detail_2 || '*', '*'],
    posDetail1: t.pos_detail_1 || '',
    posDetail2: t.pos_detail_2 || '',
    reading: t.reading || '',
    readingForm: t.reading || '',
    pronunciation: t.pronunciation || '',
    basicForm: t.basic_form || '',
    basic_form: t.basic_form || '',
    dictionaryForm: t.basic_form || '',
    base_form: t.basic_form || '',
    isKnown: t.word_type !== 'UNKNOWN'
  }));
}

function segmentJapanese(chars) {
  if (!tokenizer || !chars || chars.length === 0) {
    return chars.map(c => ({
      char: c.char,
      tStartMs: c.tStartMs,
      surface: c.char,
      pos: 'その他',
      reading: '',
      basicForm: ''
    }));
  }

  const fullText = chars.map(c => c.char).join('');
  const tokens = tokenize(fullText);

  const words = [];
  let charIdx = 0;

  for (const token of tokens) {
    const surface = token.surface;
    if (!surface) continue;

    const surfaceChars = [...surface];
    const startIdx = charIdx;
    const endIdx = charIdx + surfaceChars.length;

    let wordStartMs = 0;
    if (startIdx < chars.length) {
      wordStartMs = chars[startIdx].tStartMs;
    }

    let wordEndMs = wordStartMs + 1000;
    if (endIdx < chars.length) {
      wordEndMs = chars[endIdx].tStartMs;
    } else if (startIdx > 0 && chars.length > 0) {
      const lastChar = chars[chars.length - 1];
      const avgDuration = lastChar.tStartMs / chars.length;
      wordEndMs = lastChar.tStartMs + avgDuration;
    }

    words.push({
      surface,
      tStartMs: wordStartMs,
      dDurationMs: wordEndMs - wordStartMs,
      pos: token.pos || 'その他',
      partOfSpeech: token.partOfSpeech || [token.pos || 'その他', '*', '*', '*'],
      reading: token.reading || '',
      readingForm: token.reading || '',
      pronunciation: token.pronunciation || '',
      basicForm: token.basicForm || token.basic_form || '',
      basic_form: token.basicForm || token.basic_form || '',
      dictionaryForm: token.dictionaryForm || token.basicForm || token.basic_form || '',
      base_form: token.dictionaryForm || token.basicForm || token.basic_form || '',
      isKnown: token.isKnown
    });

    charIdx = endIdx;
  }

  return words;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.target !== 'background') return false;

  if (message.type === 'CHECK_STATUS') {
    sendResponse({ ready: isReady, engine: 'kuromoji' });
    return false;
  }

  if (message.type === 'INIT_DICT') {
    initTokenizer().then(success => {
      sendResponse({ success, engine: 'kuromoji' });
    });
    return true;
  }

  if (message.type === 'TOKENIZE') {
    if (!isReady) {
      sendResponse({ error: 'Tokenizer not ready' });
      return false;
    }
    try {
      const tokens = tokenize(message.text);
      sendResponse({ tokens });
    } catch (e) {
      sendResponse({ error: e.message });
    }
    return false;
  }

  if (message.type === 'SEGMENT_SUBTITLES') {
    if (!isReady) {
      sendResponse({ error: 'Tokenizer not ready' });
      return false;
    }
    try {
      const words = segmentJapanese(message.chars);
      sendResponse({ words });
    } catch (e) {
      sendResponse({ error: e.message });
    }
    return false;
  }

  if (message.type === 'GET_CACHE_INFO') {
    sendResponse({ engine: 'kuromoji', ready: isReady, dictSize: '17MB (built-in)' });
    return false;
  }

  if (message.type === 'CLEAR_CACHE') {
    sendResponse({ success: true, message: 'Kuromoji has no external cache to clear' });
    return false;
  }

  return false;
});

initTokenizer();
