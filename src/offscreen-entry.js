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

// ========== Intl.Segmenter + kuromoji ハイブリッド分詞 ==========
// Intl.Segmenterで語境界を決定し、kuromojiで品詞・原形・読みを付与する

// 合并ルール: Intl.Segmenterの過剰分割を修正
const _MERGE_RULES = [
  {
    // 単仮名活用語尾: 求め+ら、求めら+れ、出+さ、混+じ、美+し 等
    name: '単仮名活用',
    test: (prev, curr) => {
      if (!prev.isWordLike || !curr.isWordLike) return false;
      if (curr.segment.length !== 1) return false;
      if (!/^[\u3040-\u309f]$/.test(curr.segment)) return false;
      if (/^[はがにとでのをへもかやよね]$/.test(curr.segment)) return false;
      // 助詞・接続詞の後には合并しない（ので+ご 等の誤合并を防ぐ）
      if (/^(ので|のに|から|まで|より|けど|けれど|けれども|が|と|し|や|の|か|な|ね|よ|さ|わ|ぞ|ぜ|とも|かしら|かも|だの|やら|なり|つつ|ながら|ものの|ものを|ばかり|だけ|しか|くらい|ほど|まで|かどうか)$/.test(prev.segment)) return false;
      const prevLooksStem = /[\u4e00-\u9fff]/.test(prev.segment) || prev.merged;
      return prevLooksStem;
    }
  },
  {
    // 動詞活用語尾: 行き+ました、食べ+た 等
    name: '動詞活用',
    test: (prev, curr) => {
      if (!prev.isWordLike || !curr.isWordLike) return false;
      const auxPatterns = /^(ました|まし|ませ|ましょ|たい|たがっ|ている|てい|てお|てみ|てく|てき|てあ|てしま|ては|ても|られる|られ|させる|させ|される|され|できる|でき|た|て|ない|なかった|なく|ぬ|ん|よう|らしい|べき|そう|すぎる|すぎ|ながら|なくて|ねば|まくる|っぱなし|いる|ある|くれる|もらう|いく|くる|みる|おく|しまう|しい|しく|って|った|んで|んだ|んだり|んでも|わせ|わせる|かせ|かせる|たり|ちゃ|ちゃう|ちゃった|ちゃったり|なさい|ください|ろ|よ|う)$/;
      const prevLooksVerbStem = /[\u4e00-\u9fff]/.test(prev.segment) || prev.merged;
      return prevLooksVerbStem && auxPatterns.test(curr.segment);
    }
  },
  {
    // 単漢字動詞語幹: 組+んで、飛+び、降+り、起+こ 等
    // Intl.Segmenterは漢字1文字の動詞語幹を独立させてしまう
    name: '単漢字動詞',
    test: (prev, curr) => {
      if (!prev.isWordLike || !curr.isWordLike) return false;
      // 前が単漢字1文字のみ
      if (prev.segment.length !== 1) return false;
      if (!/^[\u4e00-\u9fff]$/.test(prev.segment)) return false;
      // 後がひらがなの動詞活用語尾（1〜4文字）
      if (!/^[\u3040-\u309f]{1,4}$/.test(curr.segment)) return false;
      // 単仮名助詞は除外
      if (/^[はがにとでのをへもかやよね]$/.test(curr.segment)) return false;
      return true;
    }
  },
  {
    // サ変動詞: 発表+した、発表+して、発表+する
    name: 'サ変動詞',
    test: (prev, curr) => {
      if (!prev.isWordLike || !curr.isWordLike) return false;
      const suruPatterns = /^(した|して|する|される|させる|できる|しろ|せよ|しよう|できる|できない|できない|される|させられる)$/;
      return /[\u4e00-\u9fff]/.test(prev.segment) && suruPatterns.test(curr.segment);
    }
  },
  {
    // 接尾辞: 積極+的、情報+化、大人+気
    name: '接尾辞',
    test: (prev, curr) => {
      if (!prev.isWordLike || !curr.isWordLike) return false;
      return /[\u4e00-\u9fff]{1,}$/.test(prev.segment) && /^(的|化|性|者|家|員|長|大|小|風|気|感|型|級|版|製|制|法|率|量|数|力|学|論|主|派|系|側|面|用|帯|期|代|式|状|態|観|中|人|手|目|等|達|ら|たち|ども)$/.test(curr.segment);
    }
  },
  {
    // 形容詞否定: 美し+く+ない、高+く+ない
    name: '形容詞否定',
    test: (prev, curr) => {
      if (!prev.isWordLike || !curr.isWordLike) return false;
      return (prev.merged || /[\u4e00-\u9fff]/.test(prev.segment)) && /^(ない|なかった|なく|なくて)$/.test(curr.segment);
    }
  },
  {
    // 名詞+らしい/みたい: 子供+らしい、大人+みたい
    name: '名詞+らしい',
    test: (prev, curr) => {
      if (!prev.isWordLike || !curr.isWordLike) return false;
      return /[\u4e00-\u9fff]/.test(prev.segment) && /^(らしい|みたい|っぽい|ぎみ|がち|め|げ)$/.test(curr.segment);
    }
  },
  {
    // 形容詞名詞化: 高+さ、悲し+み
    name: '形容詞名詞化',
    test: (prev, curr) => {
      if (!prev.isWordLike || !curr.isWordLike) return false;
      return (prev.merged || /[\u4e00-\u9fff]/.test(prev.segment)) && /^(さ|み)$/.test(curr.segment);
    }
  },
  {
    // 複合助詞: に+ついて、の+で
    name: '複合助詞',
    test: (prev, curr) => {
      if (!prev.isWordLike || !curr.isWordLike) return false;
      return /^[にのがとでへをはも]$/.test(prev.segment) && /^(について|によって|において|にとって|にたいして|として|にわたって|をもとに|にかけて|にそって|ので|のに|から|まで|より|へと|での|での|での|にて|として|によって|についての|における)$/.test(curr.segment);
    }
  },
  {
    // 補助動詞(て系): て+いる、て+しまう
    name: '補助動詞(て系)',
    test: (prev, curr) => {
      if (!prev.isWordLike || !curr.isWordLike) return false;
      return /^(て|で)$/.test(prev.segment) && /^(いる|ある|くれる|もらう|いく|くる|みる|おく|しまう|ください|しまう|しまう)$/.test(curr.segment);
    }
  },
  {
    // 助動詞連続: た+り、た+ら
    name: '助動詞連続',
    test: (prev, curr) => {
      if (!prev.isWordLike || !curr.isWordLike) return false;
      return prev.merged && /^(り|ら|ば|と|し|か|な|よ|ね|さ)$/.test(curr.segment) && /^[\u3040-\u309f]+$/.test(curr.segment);
    }
  },
  {
    // 開き括弧を次の語に合并
    name: '開き括弧',
    test: (prev, curr) => {
      if (curr.isWordLike) return false;
      return /^[「『（(【[<〈〔〖《]$/.test(curr.segment);
    }
  },
  {
    // 閉じ括弧を前の語に合并
    name: '閉じ括弧',
    test: (prev, curr) => {
      if (curr.isWordLike) return false;
      return /^[」』）)】\]>〉〕〗》]$/.test(curr.segment);
    }
  },
  {
    // 活用続き: 已合并語+短いひらがな
    name: '活用続き',
    test: (prev, curr) => {
      if (!prev.isWordLike || !curr.isWordLike) return false;
      if (!prev.merged) return false;
      if (curr.segment.length > 4) return false;
      if (!/^[\u3040-\u309f]+$/.test(curr.segment)) return false;
      if (/^[はがにとでのをへもかやよね]$/.test(curr.segment)) return false;
      const CP = /^(について|によって|において|にとって|にたいして|として|にわたって|をもとに|にかけて|にそって|ので|のに|から|まで|より|こと|もの|とき|ひと|ところ|よう|そう|ほう|わけ|はず|ため|つもり|まま|うち|かぎり|かねる|こちら|そちら|あちら|どちら|なに|だれ|いつ|どこ)$/;
      if (CP.test(curr.segment)) return false;
      return true;
    }
  }
];

// カタカナ→ひらがな変換
function _katakanaToHiragana(str) {
  return str.replace(/[\u30a1-\u30f6]/g, ch => {
    const code = ch.charCodeAt(0) - 0x60;
    return String.fromCharCode(code);
  });
}

function tokenizeHybrid(text) {
  if (!tokenizer) return tokenize(text);

  try {
    // Step 1: Intl.Segmenter で語境界を取得
    if (typeof Intl === 'undefined' || !Intl.Segmenter) {
      console.warn('[LRC Toolkit Offscreen] Intl.Segmenter not available, falling back to pure kuromoji');
      return tokenize(text);
    }
    const segmenter = new Intl.Segmenter('ja', { granularity: 'word' });
    const intlSegments = [...segmenter.segment(text)];

  const items = intlSegments.map(s => ({
    segment: s.segment,
    isWordLike: s.isWordLike,
    index: s.index,
    merged: false,
    _removed: false
  }));

  // Step 2: 反復合并ルールを適用
  let changed = true;
  let maxIterations = 50;
  while (changed && maxIterations-- > 0) {
    changed = false;
    const active = items.filter(it => !it._removed);
    for (let i = 1; i < active.length; i++) {
      const prev = active[i - 1];
      const curr = active[i];
      for (const rule of _MERGE_RULES) {
        if (rule.test(prev, curr)) {
          if (rule.name === '開き括弧') {
            curr.merged = true;
            continue;
          }
          prev.segment += curr.segment;
          prev.merged = true;
          curr._removed = true;
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
  }

  // Step 3: kuromoji で全文を形態素解析
  const kuromojiTokens = tokenizer.tokenize(text);

  // kuromoji token の位置インデックスを構築
  let kuromojiPos = 0;
  const kuromojiIndexed = kuromojiTokens.map(t => {
    const surface = t.surface_form;
    const start = text.indexOf(surface, kuromojiPos);
    const actualStart = start >= 0 ? start : kuromojiPos;
    kuromojiPos = actualStart + surface.length;
    return {
      surface: surface,
      start: actualStart,
      end: actualStart + surface.length,
      pos: t.pos,
      posDetail1: t.pos_detail_1 || '',
      posDetail2: t.pos_detail_2 || '',
      reading: t.reading || '',
      basicForm: t.basic_form || '',
      isKnown: t.word_type !== 'UNKNOWN'
    };
  });

  // Step 4: 合并後の各語に kuromoji の品詞・原形・読みをマッピング
  const mergedItems = items.filter(it => !it._removed);
  const result = [];

  for (const item of mergedItems) {
    const wordStart = item.index;
    const wordEnd = wordStart + item.segment.length;

    // 重なる kuromoji token を検索
    const overlapping = kuromojiIndexed.filter(t =>
      t.start < wordEnd && t.end > wordStart
    );

    if (!item.isWordLike && overlapping.length === 0) {
      // 非語（句読点など）
      result.push({
        surface: item.segment,
        pos: '記号',
        partOfSpeech: ['記号', '*', '*', '*'],
        posDetail1: '',
        posDetail2: '',
        reading: '',
        readingForm: '',
        pronunciation: '',
        basicForm: item.segment,
        basic_form: item.segment,
        dictionaryForm: item.segment,
        base_form: item.segment,
        isKnown: false
      });
      continue;
    }

    // 品詞: 最初の実質的な語の品詞を採用
    const mainToken = overlapping.find(t =>
      t.pos === '動詞' || t.pos === '形容詞' || t.pos === '名詞' || t.pos === '形容動詞'
    ) || overlapping.find(t => t.pos !== '助詞' && t.pos !== '助動詞' && t.pos !== '記号') || overlapping[0];

    // 原形: 最初の実質的な語の原形を採用
    const basicForm = mainToken ? (mainToken.basicForm || mainToken.surface) : item.segment;

    // 読み: 全 kuromoji token の読みを結合
    let readingForm = '';
    for (const t of overlapping) {
      if (t.reading && t.pos !== '記号' && t.pos !== '補助記号') {
        readingForm += _katakanaToHiragana(t.reading);
      }
    }

    // 品詞が取得できない場合のフォールバック
    const pos = mainToken ? mainToken.pos : (item.isWordLike ? '名詞' : '記号');
    const posDetail1 = mainToken ? mainToken.posDetail1 : '*';
    const posDetail2 = mainToken ? mainToken.posDetail2 : '*';

    result.push({
      surface: item.segment,
      pos: pos,
      partOfSpeech: [pos, posDetail1, posDetail2, '*'],
      posDetail1: posDetail1,
      posDetail2: posDetail2,
      reading: readingForm,
      readingForm: readingForm,
      pronunciation: readingForm,
      basicForm: basicForm,
      basic_form: basicForm,
      dictionaryForm: basicForm,
      base_form: basicForm,
      isKnown: mainToken ? mainToken.isKnown : false
    });
  }

  return result;
  } catch (e) {
    console.error('[LRC Toolkit Offscreen] tokenizeHybrid failed, falling back:', e);
    return tokenize(text);
  }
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

let offscreenAudio = null;
let offscreenObjectUrl = null;

function handleOffscreenPlay(message) {
    if (offscreenAudio) {
        offscreenAudio.pause();
        offscreenAudio = null;
    }
    if (offscreenObjectUrl) {
        URL.revokeObjectURL(offscreenObjectUrl);
        offscreenObjectUrl = null;
    }

    try {
        const binaryStr = atob(message.audioBase64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
            bytes[i] = binaryStr.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: message.contentType || 'audio/mpeg' });
        offscreenObjectUrl = URL.createObjectURL(blob);
        offscreenAudio = new Audio(offscreenObjectUrl);

        offscreenAudio.addEventListener('ended', () => {
            chrome.runtime.sendMessage({ type: 'TTS_PLAYBACK_ENDED' }).catch(() => {});
            if (offscreenObjectUrl) {
                URL.revokeObjectURL(offscreenObjectUrl);
                offscreenObjectUrl = null;
            }
            offscreenAudio = null;
        });

        offscreenAudio.addEventListener('error', (e) => {
            chrome.runtime.sendMessage({ type: 'TTS_PLAYBACK_ERROR', error: offscreenAudio.error?.message || '播放失败' }).catch(() => {});
            if (offscreenObjectUrl) {
                URL.revokeObjectURL(offscreenObjectUrl);
                offscreenObjectUrl = null;
            }
            offscreenAudio = null;
        });

        offscreenAudio.play().catch(err => {
            chrome.runtime.sendMessage({ type: 'TTS_PLAYBACK_ERROR', error: err.message }).catch(() => {});
        });
    } catch (err) {
        chrome.runtime.sendMessage({ type: 'TTS_PLAYBACK_ERROR', error: err.message }).catch(() => {});
    }
}

function handleOffscreenStop() {
    if (offscreenAudio) {
        offscreenAudio.pause();
        offscreenAudio.currentTime = 0;
        offscreenAudio = null;
    }
    if (offscreenObjectUrl) {
        URL.revokeObjectURL(offscreenObjectUrl);
        offscreenObjectUrl = null;
    }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.target !== 'background') return false;

    if (message.type === 'TTS_OFFSCREEN_PLAY') {
        handleOffscreenPlay(message);
        sendResponse({ ok: true });
        return false;
    }

    if (message.type === 'TTS_OFFSCREEN_STOP') {
        handleOffscreenStop();
        sendResponse({ ok: true });
        return false;
    }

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

  if (message.type === 'TOKENIZE_HYBRID') {
    if (!isReady) {
      sendResponse({ error: 'Tokenizer not ready' });
      return false;
    }
    try {
      const tokens = tokenizeHybrid(message.text);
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
