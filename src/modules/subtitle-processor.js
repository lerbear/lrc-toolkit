import { SEGMENT_CONFIG } from './config.js';

function _katakanaToHiragana(str) {
  if (!str) return '';
  var result = '';
  for (var i = 0; i < str.length; i++) {
    var code = str.charCodeAt(i);
    if (0x30A1 <= code && code <= 0x30F6) {
      result += String.fromCharCode(code - 0x60);
    } else {
      result += str[i];
    }
  }
  return result;
}

function _hasKanji(str) {
  if (!str) return false;
  for (var i = 0; i < str.length; i++) {
    var code = str.charCodeAt(i);
    if (0x4E00 <= code && code <= 0x9FAF) return true;
  }
  return false;
}

function smartCharTimestamps(chars, startTime, endTime) {
  if (!chars || chars.length === 0) return [];
  if (chars.length === 1) return [startTime];
  var duration = endTime - startTime;
  if (duration <= 0) return chars.map(function() { return startTime; });
  var timestamps = [];
  var charDuration = duration / chars.length;
  var currentTime = startTime;
  for (var i = 0; i < chars.length; i++) {
    timestamps.push(Math.round(currentTime));
    currentTime += charDuration;
  }
  if (timestamps[timestamps.length - 1] > endTime) {
    timestamps[timestamps.length - 1] = Math.round(endTime);
  }
  return timestamps;
}

/**
 * 构建英文字符位置到词索引的映射
 * 用于将 YouTube 原生换行的字符位置转换为 wordsWithTime 中的词索引
 * @param {string} text - 块文本（不含换行）
 * @param {number} wordStartOffset - 该块在 wordsWithTime 中的起始索引
 * @returns {Object} 字符位置 → 全局词索引的映射
 */
function _buildCharToWordIndexMap(text, wordStartOffset) {
  var map = {};
  var charPos = 0;
  var wordIdx = 0;
  var inWord = false;
  for (var i = 0; i < text.length; i++) {
    var ch = text[i];
    if (ch === ' ') {
      inWord = false;
      charPos++;
    } else {
      if (!inWord) {
        // 新词开始，记录该词起始字符位置对应的词索引
        map[charPos] = wordStartOffset + wordIdx;
        wordIdx++;
        inWord = true;
      }
      charPos++;
    }
  }
  return map;
}

export function parseJson3(data, langHint) {
  var events = data.events || [];
  var allBlocks = [];

  for (var eventIdx = 0; eventIdx < events.length; eventIdx++) {
    var event = events[eventIdx];
    if (!event.segs) continue;
    var tStart = event.tStartMs || 0;
    var segs = event.segs;
    var eventDuration = event.dDurationMs || 0;
    // 保留所有含 utf8 的 seg（包括 '\n'），用于检测换行位置
    var textSegs = segs.filter(function(s) { return s.utf8; });
    // 将 \n 替换为空格，保留词边界（避免 "Hello\nworld" 变成 "Helloworld"）
    var processedSegs = textSegs.map(function(s) {
      if (s.utf8 === '\n') {
        return { utf8: ' ', tOffsetMs: s.tOffsetMs };
      }
      return s;
    });
    if (!processedSegs.some(function(s) { return s.utf8.trim(); })) continue;
    var text = processedSegs.map(function(s) { return s.utf8; }).join('');
    var charCount = text.replace(/ /g, '').length;
    // 记录 YouTube 原生换行在文本中的位置（\n 被替换为空格后的位置）
    // 指向空格后的第一个字符（即下一个词的首字符），以便正确映射到词索引
    var lineBreakPositions = [];
    var pos = 0;
    for (var lb = 0; lb < textSegs.length; lb++) {
      if (textSegs[lb].utf8 === '\n') {
        pos += 1; // \n 被替换为空格，占 1 个字符位置
        lineBreakPositions.push(pos); // 指向空格后的下一个字符位置
      } else {
        pos += textSegs[lb].utf8.length;
      }
    }
    allBlocks.push({
      index: eventIdx,
      startMs: tStart,
      durationMs: eventDuration,
      textSegs: processedSegs,
      text: text,
      charCount: charCount,
      lineBreakPositions: lineBreakPositions
    });
  }

  allBlocks.sort(function(a, b) { return a.startMs - b.startMs; });

  var language = langHint || 'auto';
  if (language === 'auto') {
    var sampleText = '';
    for (var si = 0; si < allBlocks.length && sampleText.length < 5000; si++) {
      sampleText += allBlocks[si].text;
    }
    var yueChars = new Set(['係', '嘅', '咁', '嚟', '唔', '乜', '啲', '嗰', '呢', '喺', '咗']);
    var hasYue = false;
    var hasKana = false;
    for (var ci = 0; ci < sampleText.length; ci++) {
      var code = sampleText.charCodeAt(ci);
      if ((0x3040 <= code && code <= 0x309F) || (0x30A0 <= code && code <= 0x30FF)) { hasKana = true; break; }
    }
    if (!hasKana) {
      for (var ci2 = 0; ci2 < sampleText.length; ci2++) {
        if (yueChars.has(sampleText[ci2])) { hasYue = true; break; }
      }
    }
    if (hasKana) language = 'ja';
    else if (hasYue) language = 'yue';
    else language = 'en';
  }

  var wordsWithTime = [];
  // 收集所有 block 的换行位置，转换为全局词索引（英文）或字符索引（日文）
  var lineBreakWordIndices = [];

  for (var blockIdx = 0; blockIdx < allBlocks.length; blockIdx++) {
    var block = allBlocks[blockIdx];
    var tStart = block.startMs;
    var eventDuration = block.durationMs;
    var textSegs = block.textSegs;
    var text = block.text;
    var charCount = block.charCount;
    var blockLineBreaks = block.lineBreakPositions || [];

    var nextStart = null;
    if (blockIdx + 1 < allBlocks.length) {
      nextStart = allBlocks[blockIdx + 1].startMs;
    }
    var actualDuration = nextStart ? (nextStart - tStart) : eventDuration;

    var hasCharTimestamps = textSegs.some(function(seg) { return (seg.tOffsetMs || 0) > 0; });

    if (hasCharTimestamps) {
      var segTimes = textSegs.map(function(seg) { return tStart + (seg.tOffsetMs || 0); });

      if (language === 'en') {
        var blockWordStartIdx = wordsWithTime.length;
        for (var i = 0; i < textSegs.length; i++) {
          var textSeg = textSegs[i].utf8;
          var absStart = segTimes[i];
          var absEnd = (i + 1 < segTimes.length) ? segTimes[i + 1] : (absStart + 500);
          var segWords = textSeg.split(/\s+/).filter(function(w) { return w; });
          if (!segWords.length) continue;
          var wordTimestamps = smartCharTimestamps(segWords, absStart, absEnd);
          for (var j = 0; j < segWords.length; j++) {
            wordsWithTime.push({
              char: segWords[j],
              tStart: wordTimestamps[j],
              isPrecise: true,
              isEstimated: false,
              isSeverelyEstimated: false
            });
          }
        }
        // 将 block 内的字符级换行位置转换为词索引
        if (blockLineBreaks.length > 0) {
          var charPosToWordIdx = _buildCharToWordIndexMap(text, blockWordStartIdx);
          for (var bi = 0; bi < blockLineBreaks.length; bi++) {
            var wordIdx = charPosToWordIdx[blockLineBreaks[bi]];
            if (wordIdx !== undefined) {
              lineBreakWordIndices.push(wordIdx);
            }
          }
        }
      } else {
        for (var i2 = 0; i2 < textSegs.length; i2++) {
          var textSeg2 = textSegs[i2].utf8;
          var absStart2 = segTimes[i2];
          for (var ci3 = 0; ci3 < textSeg2.length; ci3++) {
            var ch = textSeg2[ci3];
            // 跳过空格（原 \n 被替换为空格）和换行
            if (ch && ch !== '\n' && ch !== ' ') {
              wordsWithTime.push({
                char: ch,
                tStart: absStart2,
                isPrecise: true,
                isEstimated: false,
                isSeverelyEstimated: false
              });
            }
          }
        }
      }
    } else {
      if (language === 'en') {
        var blockWordStartIdx2 = wordsWithTime.length;
        var allWords = [];
        for (var si = 0; si < textSegs.length; si++) {
          var segText = (textSegs[si].utf8 || '').trim();
          if (segText) allWords.push.apply(allWords, segText.split(/\s+/));
        }
        if (allWords.length) {
          var msPerWord = allWords.length > 0 ? eventDuration / allWords.length : eventDuration;
          for (var j2 = 0; j2 < allWords.length; j2++) {
            wordsWithTime.push({
              char: allWords[j2],
              tStart: tStart + j2 * msPerWord,
              isPrecise: false,
              isEstimated: true,
              isSeverelyEstimated: false
            });
          }
        }
        // 将 block 内的字符级换行位置转换为词索引
        if (blockLineBreaks.length > 0) {
          var charPosToWordIdx2 = _buildCharToWordIndexMap(text, blockWordStartIdx2);
          for (var bi2 = 0; bi2 < blockLineBreaks.length; bi2++) {
            var wordIdx2 = charPosToWordIdx2[blockLineBreaks[bi2]];
            if (wordIdx2 !== undefined) {
              lineBreakWordIndices.push(wordIdx2);
            }
          }
        }
      } else {
        var msPerChar = charCount > 0 ? eventDuration / charCount : eventDuration;
        var isSeverelyEstimated = false;
        if (actualDuration > eventDuration * 1.5) {
          eventDuration = actualDuration;
          msPerChar = charCount > 0 ? eventDuration / charCount : eventDuration;
          isSeverelyEstimated = true;
        }
        var charDuration = charCount > 0 ? eventDuration / charCount : eventDuration;
        for (var j3 = 0; j3 < text.length; j3++) {
          var ch2 = text[j3];
          // 跳过空格（原 \n 被替换为空格）和换行
          if (ch2 && ch2 !== '\n' && ch2 !== ' ') {
            wordsWithTime.push({
              char: ch2,
              tStart: tStart + j3 * charDuration,
              isPrecise: false,
              isEstimated: true,
              isSeverelyEstimated: isSeverelyEstimated
            });
          }
        }
      }
    }
  }

  if (wordsWithTime.length > 0 && language === 'ja') {
    var deduplicated = [];
    for (var di = 0; di < wordsWithTime.length; di++) {
      var item = wordsWithTime[di];
      if (deduplicated.length > 0) {
        var last = deduplicated[deduplicated.length - 1];
        if (last.char === item.char && Math.abs(last.tStart - item.tStart) < 30) continue;
      }
      deduplicated.push(item);
    }

    var OVERLAP_WINDOW = 20;
    var finalDedup = [deduplicated[0]];
    for (var fi = 1; fi < deduplicated.length; fi++) {
      var curr = deduplicated[fi];
      var tailLen = Math.min(OVERLAP_WINDOW, finalDedup.length);
      var tailChars = '';
      for (var ti2 = finalDedup.length - tailLen; ti2 < finalDedup.length; ti2++) {
        tailChars += finalDedup[ti2].char;
      }
      var headChars = '';
      var headCount = 0;
      for (var hi2 = fi; hi2 < deduplicated.length && headCount < OVERLAP_WINDOW; hi2++) {
        headChars += deduplicated[hi2].char;
        headCount++;
      }
      var overlapLen = 0;
      for (var ol = Math.min(tailChars.length, headChars.length); ol >= 2; ol--) {
        var tailEnd = tailChars.substring(tailChars.length - ol);
        var headStart = headChars.substring(0, ol);
        if (tailEnd === headStart) {
          overlapLen = ol;
          break;
        }
      }
      if (overlapLen >= 2) {
        var skipCount = 0;
        while (fi < deduplicated.length && skipCount < overlapLen) {
          fi++;
          skipCount++;
        }
        fi--;
        continue;
      }
      finalDedup.push(curr);
    }
    deduplicated = finalDedup;

    var idx = 0;
    while (idx < deduplicated.length) {
      if (idx === 0) { idx++; continue; }
      if (deduplicated[idx].tStart <= deduplicated[idx - 1].tStart) {
        var regionStart = idx - 1;
        var regionEnd = idx;
        while (regionEnd < deduplicated.length) {
          if (deduplicated[regionEnd].tStart <= deduplicated[regionStart].tStart) {
            regionEnd++;
          } else {
            break;
          }
        }
        var charCount2 = regionEnd - regionStart - 1;
        var minDuration = charCount2 * 10 + 10;
        var nextValidTime = null;
        var searchIdx = regionEnd;
        while (searchIdx < deduplicated.length) {
          var candidateTime = deduplicated[searchIdx].tStart;
          if (candidateTime - deduplicated[regionStart].tStart >= minDuration) {
            nextValidTime = candidateTime;
            break;
          }
          searchIdx++;
        }
        if (nextValidTime === null) {
          nextValidTime = deduplicated[regionStart].tStart + Math.max(1000, minDuration);
        }
        var baseTime = deduplicated[regionStart].tStart;
        var duration2 = nextValidTime - baseTime;
        var charDur2 = duration2 / (charCount2 + 1);
        for (var k = 0; k < charCount2; k++) {
          var fixIdx = regionStart + 1 + k;
          deduplicated[fixIdx].tStart = Math.round(baseTime + charDur2 * (k + 1));
        }
        idx = regionStart;
      }
      idx++;
    }
    wordsWithTime = deduplicated;
  }

  return { wordsWithTime: wordsWithTime, language: language, lineBreakWordIndices: lineBreakWordIndices };
}

/**
 * 将 bilibili 字幕 JSON 归一化为 json3 格式，供 parseJson3 消费。
 * bilibili 格式：{ body: [{ from, to, content }] }（时间单位：秒）
 * json3 格式：{ events: [{ tStartMs, dDurationMs, segs: [{ utf8 }] }] }（时间单位：毫秒）
 * 兜底规则：from 缺失按 0、to 缺失按 from、content 缺失按 ''；全空行（content 空串且 duration 0）跳过。
 * @param {Object} bilibiliJson - bilibili 字幕 JSON
 * @returns {{ events: Array }} json3 格式对象；body 缺失/非数组时返回 { events: [] }
 */
export function bilibiliJsonToJson3(bilibiliJson) {
  const body = Array.isArray(bilibiliJson?.body) ? bilibiliJson.body : [];
  const events = [];
  for (const item of body) {
    const from = Number(item?.from ?? 0);
    const to = Number(item?.to ?? from);
    const content = String(item?.content ?? '');
    const tStartMs = Math.max(0, Math.round(from * 1000));
    const dDurationMs = Math.max(0, Math.round((to - from) * 1000));
    if (content === '' && dDurationMs === 0) continue;
    events.push({
      tStartMs,
      dDurationMs,
      segs: [{ utf8: content }],
    });
  }
  return { events };
}

export function detectLanguage(parseResult) {
  return parseResult.language || 'en';
}

export function segmentEnglishSubtitles(parseResult) {
  var wordsData = parseResult.wordsWithTime;
  if (!wordsData || wordsData.length === 0) return [];

  var maxLineWords = SEGMENT_CONFIG.en.maxWords;
  var maxCurrentWords = SEGMENT_CONFIG.en.maxCurrentWords;
  var shortThresholdWords = SEGMENT_CONFIG.en.shortThresholdWords;
  var singleSentenceLimitWords = SEGMENT_CONFIG.en.singleSentenceLimitWords;
  var timeGapMs = SEGMENT_CONFIG.en.timeGapMs;

  // 构建 YouTube 原生换行的词索引 Set
  var lineBreakSet = new Set(parseResult.lineBreakWordIndices || []);

  // 1. 按句号分句 + YouTube 原生换行感知
  var sentences = [];
  var currentSentence = [];

  for (var i = 0; i < wordsData.length; i++) {
    var wordData = wordsData[i];
    var word = wordData.char;
    var wordStripped = word.trim();
    currentSentence.push({ word: word, tStart: wordData.tStart });

    var hasLineBreak = lineBreakSet.has(i + 1);
    var isSentenceEnd = wordStripped && '.!?'.indexOf(wordStripped[wordStripped.length - 1]) !== -1;

    if (isSentenceEnd || hasLineBreak) {
      sentences.push(currentSentence);
      currentSentence = [];
    }
  }
  if (currentSentence.length > 0) {
    sentences.push(currentSentence);
  }

  // 2. 合并短句为行（时间戳感知 + 句子完整性保护）
  var mergedLines = [];
  var currentLineWords = [];
  var currentLineWordCount = 0;

  for (var si = 0; si < sentences.length; si++) {
    var sentence = sentences[si];
    var sentenceWordCount = sentence.length;
    var shouldSplit = false;

    if (currentLineWords.length > 0) {
      // 时间戳感知：两句间时间间隔
      var lastTime = currentLineWords[currentLineWords.length - 1].tStart;
      var firstTime = sentence[0].tStart;
      var timeGap = firstTime - lastTime;

      // 规则A：时间间隔过大 → 强制拆分
      if (timeGap > timeGapMs) {
        shouldSplit = true;
      }
      // 规则B：新句子本身太长 → 拆分
      else if (sentenceWordCount > singleSentenceLimitWords) {
        shouldSplit = true;
      }
      // 规则C：当前行已累积较多词 → 拆分
      else if (currentLineWordCount > maxCurrentWords) {
        shouldSplit = true;
      }
      // 规则D：合并后总词数超限
      else if (currentLineWordCount + sentenceWordCount > maxLineWords) {
        var lastWordStripped = currentLineWords[currentLineWords.length - 1].word.trim();
        if (lastWordStripped && '.!?,;:'.indexOf(lastWordStripped[lastWordStripped.length - 1]) !== -1) {
          shouldSplit = true;
        } else if (currentLineWordCount + sentenceWordCount > maxLineWords + 3) {
          shouldSplit = true;
        }
      }
      // 规则E：句子完整性保护
      else if (currentLineWordCount <= shortThresholdWords
               && !_oldLineHasSentenceEnd(currentLineWords)
               && _oldLineHasSentenceEnd(sentence)) {
        shouldSplit = true;
      }
    }

    if (shouldSplit) {
      mergedLines.push(currentLineWords);
      currentLineWords = [];
      currentLineWordCount = 0;
    }

    currentLineWords = currentLineWords.concat(sentence);
    currentLineWordCount += sentenceWordCount;
  }
  if (currentLineWords.length > 0) {
    mergedLines.push(currentLineWords);
  }

  function splitLongLine(lineWords, maxWords) {
    maxWords = maxWords || maxLineWords;
    if (lineWords.length <= maxWords) return [lineWords];
    var result = [];
    var queue = [lineWords];
    var iterations = 0;
    while (queue.length > 0 && iterations < 1000) {
      iterations++;
      var current = queue.shift();
      if (current.length <= maxWords) { result.push(current); continue; }
      var splitPositions = [];
      for (var pi = 0; pi < current.length; pi++) {
        var ws = current[pi].word.trim();
        var weight = 0;
        if (ws && '.!?'.indexOf(ws[ws.length - 1]) !== -1) weight = 3;
        else if (ws && ws[ws.length - 1] === ',') weight = 2;
        else if (ws && ';:'.indexOf(ws[ws.length - 1]) !== -1) weight = 1;
        if (weight > 0 && pi >= 3) {
          splitPositions.push({ idx: pi, weight: weight });
        }
      }
      splitPositions.sort(function(a, b) {
        if (b.weight !== a.weight) return b.weight - a.weight;
        return Math.abs(a.idx - Math.floor(current.length / 2)) - Math.abs(b.idx - Math.floor(current.length / 2));
      });
      var bestSplitPos = null;
      for (var sp = 0; sp < splitPositions.length; sp++) {
        if (splitPositions[sp].idx >= current.length - 1) continue;
        if (splitPositions[sp].idx >= 3) { bestSplitPos = splitPositions[sp].idx; break; }
      }
      if (bestSplitPos === null || bestSplitPos >= maxWords) {
        bestSplitPos = maxWords - 1;
        if (bestSplitPos < 1) bestSplitPos = 1;
      }
      var part1 = current.slice(0, bestSplitPos + 1);
      var part2 = current.slice(bestSplitPos + 1);
      queue.push(part1);
      if (part2.length > 0) queue.push(part2);
    }
    return result;
  }

  var finalLines = [];
  for (var li = 0; li < mergedLines.length; li++) {
    var splitResults = splitLongLine(mergedLines[li], maxLineWords);
    for (var ri = 0; ri < splitResults.length; ri++) {
      finalLines.push(splitResults[ri]);
    }
  }

  return finalLines.map(function(lineWords) {
    var tStartMs = lineWords[0].tStart;
    var text = lineWords.map(function(w) { return w.word; }).join(' ');
    return {
      text: text,
      tStartMs: tStartMs,
      words: lineWords.map(function(w, idx) {
        var nextWord = lineWords[idx + 1];
        var surface = w.word;
        var isPunct = surface.length <= 2 && /^[.,!?;:'"()\[\]{}\-–—…]+$/.test(surface);
        return {
          surface: surface,
          dictionaryForm: surface.toLowerCase().replace(/[.,!?;:'"()\[\]{}]+$/, ''),
          readingForm: '',
          partOfSpeech: [isPunct ? 'Punctuation' : 'EN', '*', '*', '*'],
          isOov: false,
          tStartMs: w.tStart,
          tEndMs: nextWord ? nextWord.tStart : (w.tStart + 500)
        };
      })
    };
  });
}

/**
 * 检查旧格式词数组({ word, tStart })的最后一个词是否以句末标点结尾
 */
function _oldLineHasSentenceEnd(lineWords) {
  if (!lineWords || lineWords.length === 0) return false;
  var last = lineWords[lineWords.length - 1];
  var lastChar = (last.word || '').trim();
  return lastChar && '.!?'.indexOf(lastChar[lastChar.length - 1]) !== -1;
}

var OPENING_BRACKETS = new Set(['「', '『', '（', '(', '【', '[', '<', '〈']);
var CLOSING_BRACKETS = new Set(['」', '』', '）', ')', '】', ']', '>', '〉']);

var POS_COLORS_MAP = {
  '名詞': 'green', '動詞': 'blue', '形容詞': 'yellow', '形容動詞': 'purple',
  '助詞': 'orange', '助動詞': 'blue', '副詞': 'brown', '連体詞': 'gray',
  '接続詞': 'light_orange', '感動詞': 'light_green', '補助記号': 'light_gray',
  '記号': 'light_gray', '接頭詞': 'purple_gray', '接尾詞': 'deep_purple', 'その他': 'white'
};

function getPosColor(pos) {
  return POS_COLORS_MAP[pos] || 'white';
}

function _enforceMonotonicity(alignedData, minDurationMs) {
  minDurationMs = minDurationMs || 0;
  if (!alignedData || alignedData.length === 0) return;
  var prevT = -minDurationMs;
  for (var i = 0; i < alignedData.length; i++) {
    if (alignedData[i].tStart !== null && alignedData[i].tStart !== undefined) {
      prevT = alignedData[i].tStart - minDurationMs;
      break;
    }
  }
  for (var j = 0; j < alignedData.length; j++) {
    var currentT = alignedData[j].tStart;
    if (currentT === null || currentT === undefined) {
      currentT = prevT + minDurationMs;
      alignedData[j].tStart = currentT;
    }
    var minAllowed = prevT + minDurationMs;
    if (currentT < minAllowed) {
      currentT = Math.round(minAllowed);
      alignedData[j].tStart = currentT;
    }
    prevT = currentT;
  }
}

function _alignText(sourceCharsData, targetText) {
  var isWordMode = false;
  if (sourceCharsData && sourceCharsData.length > 0 && sourceCharsData[0].char.length > 1) {
    isWordMode = true;
  }

  var workingData = sourceCharsData;
  if (isWordMode) {
    var expandedChars = [];
    for (var wordIdx = 0; wordIdx < sourceCharsData.length; wordIdx++) {
      var word = sourceCharsData[wordIdx].char;
      var wordTime = sourceCharsData[wordIdx].tStart;
      for (var ci = 0; ci < word.length; ci++) {
        expandedChars.push({
          char: word[ci],
          tStart: wordTime
        });
      }
    }
    workingData = expandedChars;
  }

  var sourceStr = workingData.map(function(x) { return x.char; }).join('');
  var sourceSafe = sourceStr.replace(/\n/g, ' ');
  var targetSafe = targetText.replace(/\n/g, ' ');

  if (sourceSafe === targetSafe) {
    return workingData.slice();
  }

  // 使用 LCS 最优匹配算法替代贪心算法
  var m = sourceSafe.length;
  var n = targetSafe.length;

  // 构建 DP 表
  var dp = [];
  for (var i = 0; i <= m; i++) {
    dp[i] = new Uint16Array(n + 1);
  }

  for (var si = 1; si <= m; si++) {
    for (var ti = 1; ti <= n; ti++) {
      if (sourceSafe[si - 1] === targetSafe[ti - 1]) {
        dp[si][ti] = dp[si - 1][ti - 1] + 1;
      } else {
        dp[si][ti] = Math.max(dp[si - 1][ti], dp[si][ti - 1]);
      }
    }
  }

  // 回溯找到匹配位置
  var matches = []; // { srcIdx, tgtIdx }
  var si = m, ti = n;
  while (si > 0 && ti > 0) {
    if (sourceSafe[si - 1] === targetSafe[ti - 1]) {
      matches.push({ srcIdx: si - 1, tgtIdx: ti - 1 });
      si--;
      ti--;
    } else if (dp[si - 1][ti] >= dp[si][ti - 1]) {
      si--;
    } else {
      ti--;
    }
  }
  matches.reverse();

  // 构建对齐结果
  var alignedData = [];
  for (var k = 0; k < targetText.length; k++) {
    alignedData.push({ char: targetText[k], tStart: null });
  }

  // 将匹配的源字符时间戳映射到目标字符
  for (var mi = 0; mi < matches.length; mi++) {
    var match = matches[mi];
    // sourceSafe[match.srcIdx] 对应 workingData 中的某个位置
    // 需要找到 sourceSafe 中第 match.srcIdx 个字符对应的 workingData 索引
    var srcCharIdx = 0;
    var workingIdx = 0;
    for (var wi = 0; wi < workingData.length; wi++) {
      var wChar = workingData[wi].char;
      if (wChar === '\n') {
        // 换行符在 sourceSafe 中被替换为空格
        if (srcCharIdx === match.srcIdx) {
          workingIdx = wi;
          break;
        }
        srcCharIdx++;
        if (srcCharIdx > match.srcIdx) {
          workingIdx = wi;
          break;
        }
      } else {
        if (srcCharIdx === match.srcIdx) {
          workingIdx = wi;
          break;
        }
        srcCharIdx++;
        if (srcCharIdx > match.srcIdx) {
          workingIdx = wi;
          break;
        }
      }
    }
    if (workingIdx < workingData.length) {
      alignedData[match.tgtIdx].tStart = workingData[workingIdx].tStart;
    }
  }

  // 填充未匹配位置的时间戳
  var len = alignedData.length;
  var idx = 0;
  while (idx < len) {
    if (alignedData[idx].tStart === null) {
      var j = idx;
      while (j < len && alignedData[j].tStart === null) j++;
      var prevT = idx > 0 ? alignedData[idx - 1].tStart : 0;
      var nextT = j < len ? alignedData[j].tStart : null;
      if (nextT !== null) {
        var duration = Math.max(nextT - prevT, 0);
        var count = j - idx;
        var step = duration / (count + 1);
        for (var k = 0; k < count; k++) {
          alignedData[idx + k].tStart = Math.round(prevT + step * (k + 1));
        }
      } else {
        for (var k2 = 0; k2 < j - idx; k2++) {
          alignedData[idx + k2].tStart = Math.round(prevT + 50 * (k2 + 1));
        }
      }
      idx = j;
    } else {
      idx++;
    }
  }

  _enforceMonotonicity(alignedData);
  return alignedData;
}

function _cleanLines(lines) {
  var cleaned = [];
  var keptIndices = [];
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].slice();
    if (!line || line.length === 0) continue;
    while (line.length > 0 && line[0].char.trim() === '') line.shift();
    while (line.length > 0 && line[line.length - 1].char.trim() === '') line.pop();
    if (line.length > 0) {
      cleaned.push(line);
      keptIndices.push(i);
    }
  }
  return { lines: cleaned, keptIndices: keptIndices };
}

function getSplitScore(splitIdx, currentWords, currentLen, minChars, maxChars) {
  var word = currentWords[splitIdx];
  var nextWord = splitIdx + 1 < currentWords.length ? currentWords[splitIdx + 1] : null;
  var score = 0;
  if (word.text.endsWith('、') || word.text.endsWith(',')) {
    score += 200;
  }
  if (nextWord) {
    var currentColor = getPosColor(word.pos || '');
    var nextColor = getPosColor(nextWord.pos || '');
    if (currentColor === nextColor && currentColor !== 'white') {
      score -= 50;
    }
  }
  var testLen = 0;
  for (var w = 0; w <= splitIdx; w++) {
    testLen += currentWords[w].text.replace(/ /g, '').length;
  }
  var remainingLen = currentLen - testLen;
  var balance = Math.abs(testLen - remainingLen);
  score += Math.max(0, 50 - balance);
  if (minChars <= testLen && testLen <= maxChars) {
    score += 30;
  }
  return score;
}

export async function segmentJapaneseSubtitlesAsync(parseResult, tokenizeFn) {
  var wordsData = parseResult.wordsWithTime;
  if (!wordsData || wordsData.length === 0) return [];

  var maxChars = 35;
  var minChars = 20;
  var CHUNK_SIZE = 2000;
  var totalChars = wordsData.length;

  if (totalChars <= CHUNK_SIZE) {
    var fullText = wordsData.map(function(w) { return w.char; }).join('');
    var tokens = await tokenizeFn(fullText);
    if (!tokens) {
      return segmentByTimeGap(wordsData, 500, maxChars);
    }
    return _segmentJapaneseChunkWithTokens(wordsData, tokens, maxChars, minChars);
  }

  var chunks = _splitIntoChunks(wordsData, CHUNK_SIZE);

  var allLines = [];
  for (var ci = 0; ci < chunks.length; ci++) {
    var chunk = chunks[ci];
    var chunkText = chunk.map(function(w) { return w.char; }).join('');

    try {
      var tokens = await tokenizeFn(chunkText);
      if (tokens) {
        var chunkLines = _segmentJapaneseChunkWithTokens(chunk, tokens, maxChars, minChars);
        allLines = allLines.concat(chunkLines);
      } else {
        var fallbackLines = segmentByTimeGap(chunk, 500, maxChars);
        allLines = allLines.concat(fallbackLines);
      }
    } catch (e) {
      console.warn('[LRC Toolkit] Chunk tokenize failed:', e);
      var fallbackLines = segmentByTimeGap(chunk, 500, maxChars);
      allLines = allLines.concat(fallbackLines);
    }
  }

  return allLines;
}

function _splitIntoChunks(wordsData, chunkSize) {
  var chunks = [];
  var chunkStart = 0;
  var totalChars = wordsData.length;

  while (chunkStart < totalChars) {
    var chunkEnd = Math.min(chunkStart + chunkSize, totalChars);

    if (chunkEnd < totalChars) {
      var found = false;
      var searchBack = chunkEnd;
      var safetyLimit = Math.max(chunkStart + Math.floor(chunkSize * 0.6), chunkStart + 200);

      while (searchBack > safetyLimit) {
        var ch = wordsData[searchBack].char;
        if (ch === '。' || ch === '！' || ch === '？' || ch === '！' || ch === '？' || ch === '.' || ch === '!' || ch === '?') {
          chunkEnd = searchBack + 1;
          found = true;
          break;
        }
        searchBack--;
      }

      if (!found) {
        searchBack = chunkEnd;
        safetyLimit = Math.max(chunkStart + Math.floor(chunkSize * 0.6), chunkStart + 200);
        while (searchBack > safetyLimit) {
          var ch2 = wordsData[searchBack].char;
          if (ch2 === '、' || ch2 === ',' || ch2 === ' ' || ch2 === '　') {
            chunkEnd = searchBack + 1;
            break;
          }
          searchBack--;
        }
      }
    }

    chunks.push(wordsData.slice(chunkStart, chunkEnd));
    chunkStart = chunkEnd;
  }

  return chunks;
}

function _segmentJapaneseChunkWithTokens(wordsData, tokens, maxChars, minChars) {
  var fullText = wordsData.map(function(w) { return w.char; }).join('');
  var alignedData = _alignText(wordsData, fullText);

  var words = [];
  var searchPos = 0;
  var prevPosTag = null;
  var prevPosDetail = null;
  var pendingPrefix = '';
  var pendingPrefixRawLen = 0;

  for (var ti = 0; ti < tokens.length; ti++) {
    var token = tokens[ti];
    var rawSurface = token.surface_form || token.surface || '';
    var posTag = token.pos || 'その他';
    var posDetail = token.pos_detail_1 || token.posDetail1 || '*';

    if (OPENING_BRACKETS.has(rawSurface)) {
      pendingPrefix += rawSurface;
      pendingPrefixRawLen += rawSurface.length;
      var openIdx = fullText.indexOf(rawSurface, searchPos);
      if (openIdx >= 0) {
        searchPos = openIdx + rawSurface.length;
      }
      prevPosTag = posTag;
      prevPosDetail = posDetail;
      continue;
    }

    if (CLOSING_BRACKETS.has(rawSurface)) {
      if (words.length > 0) {
        words[words.length - 1].text += rawSurface;
        var closeIdx = fullText.indexOf(rawSurface, words[words.length - 1].end);
        if (closeIdx >= 0) {
          words[words.length - 1].end = closeIdx + rawSurface.length;
          searchPos = closeIdx + rawSurface.length;
        }
      } else {
        var closeIdx2 = fullText.indexOf(rawSurface, searchPos);
        if (closeIdx2 >= 0) {
          searchPos = closeIdx2 + rawSurface.length;
        }
      }
      prevPosTag = posTag;
      prevPosDetail = posDetail;
      continue;
    }

    var shouldAddBoundary = true;

    if (prevPosTag !== null) {
      var isPunctuation = ['補助記号', '記号', '空白'].indexOf(posTag) !== -1;
      var isTeParticle = posTag === '助詞' && posDetail === '接続助詞' && (rawSurface === 'て' || rawSurface === 'で' || rawSurface === 'ば');
      var isSuffix = posTag === '接尾辞' || (posTag === '名詞' && posDetail === '接尾');
      var isKeiyoudoushiGokan = posTag === '名詞' && (posDetail === '形容動詞語幹' || posDetail === 'ナイ形容詞語幹');
      var prevIsKeiyoudoushiGokan = prevPosTag === '名詞' && (prevPosDetail === '形容動詞語幹' || prevPosDetail === 'ナイ形容詞語幹');

      if (posTag === '助動詞' && (['動詞', '形容詞', '形容動詞'].indexOf(prevPosTag) !== -1 || prevIsKeiyoudoushiGokan)) {
        shouldAddBoundary = false;
      } else if (prevPosTag === '動詞' && isTeParticle) {
        shouldAddBoundary = false;
      } else if (isPunctuation) {
        shouldAddBoundary = false;
      } else if (isSuffix && ['名詞', '接頭辞'].indexOf(prevPosTag) !== -1) {
        shouldAddBoundary = false;
      } else if (posTag === '助動詞' && prevPosTag === '助動詞') {
        shouldAddBoundary = false;
      }
    }

    var surface = rawSurface;
    if (pendingPrefix) {
      surface = pendingPrefix + rawSurface;
    }

    var searchFrom = pendingPrefix ? Math.max(0, searchPos - pendingPrefixRawLen) : searchPos;
    var foundIdx = fullText.indexOf(surface, searchFrom);
    if (foundIdx < 0) {
      foundIdx = fullText.indexOf(rawSurface, searchPos);
      if (foundIdx >= 0) {
        surface = rawSurface;
        pendingPrefix = '';
        pendingPrefixRawLen = 0;
      }
    }

    if (foundIdx < 0) {
      prevPosTag = posTag;
      prevPosDetail = posDetail;
      pendingPrefix = '';
      pendingPrefixRawLen = 0;
      continue;
    }

    var startPos = foundIdx;
    var endPos = foundIdx + surface.length;
    searchPos = endPos;

    var isSentenceEnd = surface.length > 0 && '。！？!?'.indexOf(surface[surface.length - 1]) !== -1;

    if (shouldAddBoundary) {
      words.push({
        start: startPos,
        end: endPos,
        text: surface,
        pos: posTag,
        isSentenceEnd: isSentenceEnd,
        dictionaryForm: token.basic_form || token.basicForm || surface,
        readingForm: _hasKanji(surface) ? _katakanaToHiragana(token.reading || '') : '',
        partOfSpeech: [posTag, posDetail, (token.pos_detail_2 || token.posDetail2 || '*'), '*'],
        isOov: !token.isKnown
      });
    } else {
      if (words.length > 0) {
        words[words.length - 1].text += surface;
        words[words.length - 1].end = endPos;
        if (isSentenceEnd) {
          words[words.length - 1].isSentenceEnd = true;
        }
        var isPunct = ['補助記号', '記号', '空白'].indexOf(posTag) !== -1;
        if (!isPunct && (token.reading || '')) {
          words[words.length - 1].readingForm += _katakanaToHiragana(token.reading || '');
        }
      }
    }

    pendingPrefix = '';
    pendingPrefixRawLen = 0;
    prevPosTag = posTag;
    prevPosDetail = posDetail;
  }

  if (words.length === 0) {
    return alignedData.map(function(item) {
      return { text: item.char, tStartMs: item.tStart, words: [] };
    });
  }

  var buildResult = _buildLinesFromWords(words, alignedData, maxChars, minChars);
  var lines = buildResult.lines;
  var lineWordRanges = buildResult.lineWordRanges;
  var cleanResult = _cleanLines(lines);
  lines = cleanResult.lines;
  var keptIndices = cleanResult.keptIndices;
  var cleanedWordRanges = keptIndices.map(function(idx) { return lineWordRanges[idx]; });

  // _buildLinesFromWords 已包含合并短行逻辑，无需再次合并
  var mergedLines = lines;
  var mergedWordRanges = cleanedWordRanges;

  return mergedLines.map(function(line, lineIdx) {
    var lineText = line.map(function(x) { return x.char; }).join('');
    var tStartMs = line.length > 0 ? line[0].tStart : 0;
    var range = mergedWordRanges[lineIdx] || { start: 0, end: 0 };
    var lineWordsInfo = words.slice(range.start, range.end);

    return {
      text: lineText,
      tStartMs: tStartMs,
      words: lineWordsInfo.map(function(w, idx) {
        var nextW = idx + 1 < lineWordsInfo.length ? lineWordsInfo[idx + 1] : null;
        var wordStartChar = alignedData[w.start];
        var wordEndChar = nextW ? alignedData[nextW.start] : (w.end > 0 ? alignedData[w.end - 1] : null);
        return {
          surface: w.text,
          dictionaryForm: w.dictionaryForm || w.text,
          readingForm: w.readingForm || '',
          partOfSpeech: w.partOfSpeech || [w.pos || 'その他', '*', '*', '*'],
          isOov: w.isOov || false,
          tStartMs: wordStartChar ? wordStartChar.tStart : tStartMs,
          tEndMs: wordEndChar ? wordEndChar.tStart : (tStartMs + 500)
        };
      })
    };
  });
}

function _buildLinesFromWords(words, alignedData, maxChars, minChars) {
  // 三步策略（借鉴 Python 版）: 先在句号处断句 → 合并短行 → 拆分长行
  // 同时加入时间间隔断句：当两个词之间的时间间隔超过阈值时强制断开

  var TIME_GAP_THRESHOLD = 2000; // ms，超过此间隔强制断句

  // ---- Step 1: 在句号处断句 + 时间间隔断句 ----
  var rawLines = [];
  var rawWordRanges = [];
  var currentWords = [];
  var currentStartIdx = 0;

  function flushRawLine(endIdx) {
    if (currentWords.length === 0) return;
    var lineChars = [];
    for (var w = currentStartIdx; w < endIdx; w++) {
      lineChars = lineChars.concat(alignedData.slice(words[w].start, words[w].end));
    }
    rawLines.push(lineChars);
    rawWordRanges.push({ start: currentStartIdx, end: endIdx });
    currentWords = [];
    currentStartIdx = endIdx;
  }

  for (var wi = 0; wi < words.length; wi++) {
    var word = words[wi];

    // 检查时间间隔：当前词与上一个词的时间间隔
    if (currentWords.length > 0) {
      var prevWord = words[wi - 1];
      var prevCharTime = alignedData[prevWord.end - 1] ? alignedData[prevWord.end - 1].tStart : null;
      var currCharTime = alignedData[word.start] ? alignedData[word.start].tStart : null;
      if (prevCharTime !== null && currCharTime !== null) {
        var timeGap = currCharTime - prevCharTime;
        if (timeGap > TIME_GAP_THRESHOLD) {
          // 时间间隔过大，强制断句
          flushRawLine(wi);
        }
      }
    }

    currentWords.push(word);

    if (word.isSentenceEnd) {
      flushRawLine(wi + 1);
    }
  }

  // 处理剩余的词
  if (currentWords.length > 0) {
    flushRawLine(words.length);
  }

  // ---- Step 2: 合并短行 ----
  var mergedLines = [];
  var mergedWordRanges = [];
  var mi = 0;
  while (mi < rawLines.length) {
    var currentLine = rawLines[mi];
    var currentText = currentLine.map(function(x) { return x.char; }).join('');
    var currentLineLen = currentText.replace(/ /g, '').replace(/\n/g, '').length;
    var isShort = currentLineLen < 8;

    if (isShort && mi + 1 < rawLines.length) {
      var nextLine = rawLines[mi + 1];
      var nextText = nextLine.map(function(x) { return x.char; }).join('');
      var nextLen = nextText.replace(/ /g, '').replace(/\n/g, '').length;
      var nextIsShort = nextLen < 8;
      var currentEnd = currentLine.length > 0 ? currentLine[currentLine.length - 1].tStart : null;
      var nextStart = nextLine.length > 0 ? nextLine[0].tStart : null;
      var timeGap = (currentEnd !== null && nextStart !== null) ? nextStart - currentEnd : null;
      var isClose = timeGap !== null && timeGap < 2000;

      // 只合并两个都短且时间接近的行
      if (nextIsShort && isClose) {
        mergedLines.push(currentLine.concat(nextLine));
        mergedWordRanges.push({
          start: rawWordRanges[mi].start,
          end: rawWordRanges[mi + 1].end
        });
        mi += 2;
        continue;
      }
    }

    mergedLines.push(currentLine);
    mergedWordRanges.push(rawWordRanges[mi]);
    mi++;
  }

  // ---- Step 3: 拆分长行 ----
  var finalLines = [];
  var finalWordRanges = [];

  function splitLongLine(lineChars, wordRange) {
    var lineText = lineChars.map(function(x) { return x.char; }).join('');
    var lineLen = lineText.replace(/ /g, '').replace(/\n/g, '').length;
    if (lineLen <= maxChars) {
      finalLines.push(lineChars);
      finalWordRanges.push(wordRange);
      return;
    }

    var rangeStart = wordRange.start;
    var rangeEnd = wordRange.end;

    // 优先在逗号词处拆分，要求左右两侧都 >= minChars
    var bestSplitWordIdx = -1;
    var bestBalance = Infinity;

    for (var wIdx = rangeStart + 1; wIdx < rangeEnd; wIdx++) {
      var prevW = words[wIdx - 1];
      if (prevW.text.endsWith('、') || prevW.text.endsWith(',')) {
        var leftLen = 0;
        for (var w = rangeStart; w < wIdx; w++) {
          leftLen += words[w].text.replace(/ /g, '').length;
        }
        var rightLen = lineLen - leftLen;
        if (leftLen >= minChars && rightLen >= minChars) {
          var balance = Math.abs(leftLen - rightLen);
          if (balance < bestBalance) {
            bestBalance = balance;
            bestSplitWordIdx = wIdx;
          }
        }
      }
    }

    if (bestSplitWordIdx >= 0) {
      var firstChars = [];
      for (var w2 = rangeStart; w2 < bestSplitWordIdx; w2++) {
        firstChars = firstChars.concat(alignedData.slice(words[w2].start, words[w2].end));
      }
      var secondChars = [];
      for (var w3 = bestSplitWordIdx; w3 < rangeEnd; w3++) {
        secondChars = secondChars.concat(alignedData.slice(words[w3].start, words[w3].end));
      }
      finalLines.push(firstChars);
      finalWordRanges.push({ start: rangeStart, end: bestSplitWordIdx });
      finalLines.push(secondChars);
      finalWordRanges.push({ start: bestSplitWordIdx, end: rangeEnd });
      return;
    }

    // 无逗号则在中间词边界拆分
    var midWordIdx = Math.floor((rangeStart + rangeEnd) / 2);
    if (midWordIdx > rangeStart && midWordIdx < rangeEnd) {
      var firstChars2 = [];
      for (var w4 = rangeStart; w4 < midWordIdx; w4++) {
        firstChars2 = firstChars2.concat(alignedData.slice(words[w4].start, words[w4].end));
      }
      var secondChars2 = [];
      for (var w5 = midWordIdx; w5 < rangeEnd; w5++) {
        secondChars2 = secondChars2.concat(alignedData.slice(words[w5].start, words[w5].end));
      }
      finalLines.push(firstChars2);
      finalWordRanges.push({ start: rangeStart, end: midWordIdx });
      finalLines.push(secondChars2);
      finalWordRanges.push({ start: midWordIdx, end: rangeEnd });
    } else {
      finalLines.push(lineChars);
      finalWordRanges.push(wordRange);
    }
  }

  for (var li = 0; li < mergedLines.length; li++) {
    splitLongLine(mergedLines[li], mergedWordRanges[li]);
  }

  return { lines: finalLines, lineWordRanges: finalWordRanges };
}

function _mergeShortLines(lines) {
  var mergedLines = [];
  var mi = 0;
  while (mi < lines.length) {
    var currentLine = lines[mi];
    var currentText = currentLine.map(function(x) { return x.char; }).join('');
    var currentLineLen = currentText.replace(/ /g, '').replace(/\n/g, '').length;
    var currentStart = currentLine.length > 0 ? currentLine[0].tStart : null;
    var currentEnd = currentLine.length > 0 ? currentLine[currentLine.length - 1].tStart : null;
    var isShort = currentLineLen < 8;

    if (isShort && mi + 1 < lines.length) {
      var nextLine = lines[mi + 1];
      var nextText = nextLine.map(function(x) { return x.char; }).join('');
      var nextLen = nextText.replace(/ /g, '').replace(/\n/g, '').length;
      var nextStart = nextLine.length > 0 ? nextLine[0].tStart : null;
      var nextIsShort = nextLen < 8;
      var timeGap = (currentEnd !== null && nextStart !== null) ? nextStart - currentEnd : null;
      var isClose = timeGap !== null && timeGap < 2000;
      if (nextIsShort && isClose) {
        mergedLines.push(currentLine.concat(nextLine));
        mi += 2;
        continue;
      }
    }

    mergedLines.push(currentLine);
    mi++;
  }
  return mergedLines;
}

export function segmentJapaneseSubtitles(parseResult, tokenizer) {
  var wordsData = parseResult.wordsWithTime;
  if (!wordsData || wordsData.length === 0) return [];

  var maxChars = 35;
  var minChars = 20;

  if (!tokenizer) {
    return segmentByTimeGap(wordsData, 500, maxChars);
  }

  var CHUNK_SIZE = 2000;
  var totalChars = wordsData.length;

  if (totalChars <= CHUNK_SIZE) {
    return _segmentJapaneseChunk(wordsData, tokenizer, maxChars, minChars);
  }

  var chunks = _splitIntoChunks(wordsData, CHUNK_SIZE);
  var allLines = [];

  for (var ci = 0; ci < chunks.length; ci++) {
    var chunkLines = _segmentJapaneseChunk(chunks[ci], tokenizer, maxChars, minChars);
    allLines = allLines.concat(chunkLines);
  }

  return allLines;
}

function _segmentJapaneseChunk(wordsData, tokenizer, maxChars, minChars) {
  var fullText = wordsData.map(function(w) { return w.char; }).join('');
  var alignedData = _alignText(wordsData, fullText);

  var words = [];
  var tokens = tokenizer.tokenize(fullText);
  var searchPos = 0;
  var prevPosTag = null;
  var prevPosDetail = null;
  var pendingPrefix = '';
  var pendingPrefixRawLen = 0;

  for (var ti = 0; ti < tokens.length; ti++) {
    var token = tokens[ti];
    var rawSurface = token.surface_form || token.surface || '';
    var posTag = token.pos || 'その他';
    var posDetail = token.pos_detail_1 || token.posDetail1 || '*';

    if (OPENING_BRACKETS.has(rawSurface)) {
      pendingPrefix += rawSurface;
      pendingPrefixRawLen += rawSurface.length;
      var openIdx = fullText.indexOf(rawSurface, searchPos);
      if (openIdx >= 0) {
        searchPos = openIdx + rawSurface.length;
      }
      prevPosTag = posTag;
      prevPosDetail = posDetail;
      continue;
    }

    if (CLOSING_BRACKETS.has(rawSurface)) {
      if (words.length > 0) {
        words[words.length - 1].text += rawSurface;
        var closeIdx = fullText.indexOf(rawSurface, words[words.length - 1].end);
        if (closeIdx >= 0) {
          words[words.length - 1].end = closeIdx + rawSurface.length;
          searchPos = closeIdx + rawSurface.length;
        }
      } else {
        var closeIdx2 = fullText.indexOf(rawSurface, searchPos);
        if (closeIdx2 >= 0) {
          searchPos = closeIdx2 + rawSurface.length;
        }
      }
      prevPosTag = posTag;
      prevPosDetail = posDetail;
      continue;
    }

    var shouldAddBoundary = true;

    if (prevPosTag !== null) {
      var isPunctuation = ['補助記号', '記号', '空白'].indexOf(posTag) !== -1;
      var isTeParticle = posTag === '助詞' && posDetail === '接続助詞' && (rawSurface === 'て' || rawSurface === 'で' || rawSurface === 'ば');
      var isSuffix = posTag === '接尾辞' || (posTag === '名詞' && posDetail === '接尾');
      var isKeiyoudoushiGokan = posTag === '名詞' && (posDetail === '形容動詞語幹' || posDetail === 'ナイ形容詞語幹');
      var prevIsKeiyoudoushiGokan = prevPosTag === '名詞' && (prevPosDetail === '形容動詞語幹' || prevPosDetail === 'ナイ形容詞語幹');

      if (posTag === '助動詞' && (['動詞', '形容詞', '形容動詞'].indexOf(prevPosTag) !== -1 || prevIsKeiyoudoushiGokan)) {
        shouldAddBoundary = false;
      } else if (prevPosTag === '動詞' && isTeParticle) {
        shouldAddBoundary = false;
      } else if (isPunctuation) {
        shouldAddBoundary = false;
      } else if (isSuffix && ['名詞', '接頭辞'].indexOf(prevPosTag) !== -1) {
        shouldAddBoundary = false;
      } else if (posTag === '助動詞' && prevPosTag === '助動詞') {
        shouldAddBoundary = false;
      }
    }

    var surface = rawSurface;
    if (pendingPrefix) {
      surface = pendingPrefix + rawSurface;
    }

    var searchFrom = pendingPrefix ? Math.max(0, searchPos - pendingPrefixRawLen) : searchPos;
    var foundIdx = fullText.indexOf(surface, searchFrom);
    if (foundIdx < 0) {
      foundIdx = fullText.indexOf(rawSurface, searchPos);
      if (foundIdx >= 0) {
        surface = rawSurface;
        pendingPrefix = '';
        pendingPrefixRawLen = 0;
      }
    }

    if (foundIdx < 0) {
      prevPosTag = posTag;
      prevPosDetail = posDetail;
      pendingPrefix = '';
      pendingPrefixRawLen = 0;
      continue;
    }

    var startPos = foundIdx;
    var endPos = foundIdx + surface.length;
    searchPos = endPos;

    var isSentenceEnd = surface.length > 0 && '。！？!?'.indexOf(surface[surface.length - 1]) !== -1;

    if (shouldAddBoundary) {
      words.push({
        start: startPos,
        end: endPos,
        text: surface,
        pos: posTag,
        isSentenceEnd: isSentenceEnd,
        dictionaryForm: token.basic_form || token.basicForm || surface,
        readingForm: _hasKanji(surface) ? _katakanaToHiragana(token.reading || '') : '',
        partOfSpeech: [posTag, posDetail, (token.pos_detail_2 || token.posDetail2 || '*'), '*'],
        isOov: !token.isKnown
      });
    } else {
      if (words.length > 0) {
        words[words.length - 1].text += surface;
        words[words.length - 1].end = endPos;
        if (isSentenceEnd) {
          words[words.length - 1].isSentenceEnd = true;
        }
        var isPunct = ['補助記号', '記号', '空白'].indexOf(posTag) !== -1;
        if (!isPunct && (token.reading || '')) {
          words[words.length - 1].readingForm += _katakanaToHiragana(token.reading || '');
        }
      }
    }

    pendingPrefix = '';
    pendingPrefixRawLen = 0;
    prevPosTag = posTag;
    prevPosDetail = posDetail;
  }

  if (words.length === 0) {
    return alignedData.map(function(item) {
      return { char: item.char, tStart: item.tStart };
    });
  }

  var buildResult = _buildLinesFromWords(words, alignedData, maxChars, minChars);
  var lines = buildResult.lines;
  var lineWordRanges = buildResult.lineWordRanges;
  var cleanResult = _cleanLines(lines);
  lines = cleanResult.lines;
  var keptIndices = cleanResult.keptIndices;
  var cleanedWordRanges = keptIndices.map(function(idx) { return lineWordRanges[idx]; });

  // _buildLinesFromWords 已包含合并短行逻辑，无需再次合并
  var mergedLines = lines;
  var mergedWordRanges = cleanedWordRanges;

  return mergedLines.map(function(line, lineIdx) {
    var lineText = line.map(function(x) { return x.char; }).join('');
    var tStartMs = line.length > 0 ? line[0].tStart : 0;
    var range = mergedWordRanges[lineIdx] || { start: 0, end: 0 };
    var lineWordsInfo = words.slice(range.start, range.end);

    return {
      text: lineText,
      tStartMs: tStartMs,
      words: lineWordsInfo.map(function(w, idx) {
        var nextW = idx + 1 < lineWordsInfo.length ? lineWordsInfo[idx + 1] : null;
        var wordStartChar = alignedData[w.start];
        var wordEndChar = nextW ? alignedData[nextW.start] : (w.end > 0 ? alignedData[w.end - 1] : null);
        return {
          surface: w.text,
          dictionaryForm: w.dictionaryForm || w.text,
          readingForm: w.readingForm || '',
          partOfSpeech: w.partOfSpeech || [w.pos || 'その他', '*', '*', '*'],
          isOov: w.isOov || false,
          tStartMs: wordStartChar ? wordStartChar.tStart : tStartMs,
          tEndMs: wordEndChar ? wordEndChar.tStart : (tStartMs + 500)
        };
      })
    };
  });
}

function segmentByTimeGap(wordsData, gapMs, maxChars) {
  if (!wordsData || wordsData.length === 0) return [];
  var lines = [];
  var lineChars = [wordsData[0]];

  for (var i = 1; i < wordsData.length; i++) {
    var gap = wordsData[i].tStart - wordsData[i - 1].tStart;
    var currentLen = lineChars.map(function(c) { return c.char; }).join('').length;
    if (gap > gapMs || currentLen >= maxChars) {
      lines.push(lineChars);
      lineChars = [wordsData[i]];
    } else {
      lineChars.push(wordsData[i]);
    }
  }
  if (lineChars.length > 0) lines.push(lineChars);

  return lines.map(function(lc, lineIdx, allLines) {
    var nextLine = allLines[lineIdx + 1];
    var lineEndMs = nextLine ? nextLine[0].tStart : (lc[lc.length - 1].tStart + 1000);
    return {
      text: lc.map(function(c) { return c.char; }).join(''),
      tStartMs: lc[0].tStart,
      words: lc.map(function(c, idx) {
        return {
          surface: c.char,
          dictionaryForm: c.char,
          readingForm: c.char,
          partOfSpeech: ['Unknown', '*', '*', '*'],
          isOov: true,
          tStartMs: c.tStart,
          tEndMs: (idx + 1 < lc.length) ? lc[idx + 1].tStart : lineEndMs
        };
      })
    };
  });
}

/**
 * 使用 BudouX + Intl.Segmenter 的统一断句函数
 * 替代原有的日/英双轨逻辑
 *
 * 英文路径：预拆分(时间间隔+换行) → 文本重构 → englishHeuristicChunk + varianceBalancedBreak → 映射回时间戳
 * 日文路径：BudouX + 方差平衡 → 映射回时间戳
 *
 * @param {object} parseResult - 解析结果，包含 wordsWithTime 和 language
 * @param {string} lang - 语言代码 ('ja', 'en', 'zh-hans')
 * @param {object} segmenter - SubtitleSegmenter 实例
 * @returns {Array} 断句后的行数组
 */
export function segmentSubtitlesUnified(parseResult, lang, segmenter) {
  var wordsData = parseResult.wordsWithTime;
  if (!wordsData || wordsData.length === 0) return [];

  var maxChars = SEGMENT_CONFIG.maxChars;
  var minChars = SEGMENT_CONFIG.minChars;
  if (lang === 'ja') {
    maxChars = SEGMENT_CONFIG.ja.maxChars;
    minChars = SEGMENT_CONFIG.ja.minChars;
  } else if (lang === 'en') {
    maxChars = SEGMENT_CONFIG.en.maxChars || SEGMENT_CONFIG.maxChars;
    minChars = SEGMENT_CONFIG.en.minChars || SEGMENT_CONFIG.minChars;
  }

  // 英语：走语义断句路径（englishHeuristicChunk + varianceBalancedBreak）
  if (lang === 'en') {
    return _segmentEnglishSemantic(wordsData, maxChars, minChars, segmenter, parseResult.lineBreakWordIndices || []);
  }

  // 日语/中文：wordsWithTime 的 char 是单字符
  var fullText = wordsData.map(function(w) { return w.char; }).join('');
  var charTimeMap = _buildCharTimeMap(wordsData, fullText, '');

  // 使用 SubtitleSegmenter 进行语义断句
  var chunks = segmenter.getVisualChunks(fullText, lang, maxChars, minChars);

  // 使用 Intl.Segmenter 进行词法分词
  var intlWords = segmenter.getWords(fullText, lang);

  // 将断句结果映射回带时间戳的行
  var lines = [];
  var charOffset = 0;

  for (var ci = 0; ci < chunks.length; ci++) {
    var chunkText = chunks[ci];
    var chunkStart = charOffset;
    var chunkEnd = charOffset + chunkText.length;

    var lineStartMs = _getTimeAtPosition(charTimeMap, chunkStart);
    var lineEndMs = _getTimeAtPosition(charTimeMap, chunkEnd - 1);

    var lineWords = _getWordsInRange(intlWords, chunkStart, chunkEnd, lineStartMs, lineEndMs, lang, charTimeMap);

    lines.push({
      text: chunkText,
      tStartMs: lineStartMs,
      durationMs: Math.max(lineEndMs - lineStartMs, 100),
      words: lineWords
    });

    charOffset = chunkEnd;
  }

  lines = _mergeShortLinesUnified(lines, maxChars);

  return lines;
}

/**
 * 英语语义断句 — 文本级语义断句 + 词级时间戳映射
 *
 * 流程：
 *   1. 预拆分：按时间间隔和 YouTube 原生换行将词流切为时间段
 *   2. 语义断句：每个时间段重构文本 → englishHeuristicChunk + varianceBalancedBreak
 *   3. 词级映射：将文本块映射回原始词的时间戳（避免 charTimeMap 对齐问题）
 *   4. 短行合并
 *
 * @param {Array} wordsData - 词级时间数据（char 为单词）
 * @param {number} maxChars - 单行最大字符数
 * @param {number} minChars - 单行最小字符数
 * @param {object} segmenter - SubtitleSegmenter 实例
 * @param {Array} lineBreakWordIndices - YouTube 原生换行对应的词索引数组
 */
function _segmentEnglishSemantic(wordsData, maxChars, minChars, segmenter, lineBreakWordIndices) {
  var timeGapMs = SEGMENT_CONFIG.en.timeGapMs;
  var lineBreakSet = new Set(lineBreakWordIndices || []);

  // ---- Step 1: 预拆分 — 按时间间隔和换行位置切分词流 ----
  var temporalSegments = [];
  var currentSeg = [];

  for (var i = 0; i < wordsData.length; i++) {
    if (currentSeg.length > 0) {
      var prevTime = wordsData[i - 1].tStart;
      var currTime = wordsData[i].tStart;
      var timeGap = currTime - prevTime;
      var hasLineBreak = lineBreakSet.has(i);

      if (timeGap > timeGapMs || hasLineBreak) {
        temporalSegments.push(currentSeg);
        currentSeg = [];
      }
    }
    currentSeg.push(wordsData[i]);
  }
  if (currentSeg.length > 0) temporalSegments.push(currentSeg);

  // ---- Step 2+3: 对每个时间段进行语义断句 + 词级映射 ----
  var allLines = [];

  for (var si = 0; si < temporalSegments.length; si++) {
    var segment = temporalSegments[si];
    if (segment.length === 0) continue;

    // 重构文本（词间用空格连接）
    var fullText = segment.map(function(w) { return w.char; }).join(' ');

    // 语义断句：englishHeuristicChunk + varianceBalancedBreak
    var chunks = segmenter.getVisualChunks(fullText, 'en', maxChars, minChars);

    // 词级映射：将文本块映射回原始词
    var wordOffset = 0; // 当前映射到 segment 中第几个词

    for (var ci = 0; ci < chunks.length; ci++) {
      var chunkText = chunks[ci];
      if (!chunkText || !chunkText.trim()) continue;

      // 从 chunkText 还原词列表
      var chunkWords = chunkText.split(/\s+/).filter(function(w) { return w; });

      // 在 segment 中从 wordOffset 开始匹配这些词
      var matchedWords = [];
      var searchIdx = wordOffset;

      for (var wi = 0; wi < chunkWords.length; wi++) {
        var targetWord = chunkWords[wi];
        // 在 segment 中找到匹配的词（容错：忽略大小写和标点差异）
        while (searchIdx < segment.length) {
          var srcWord = segment[searchIdx].char;
          var srcClean = srcWord.replace(/[.,!?;:'"()\[\]{}\-–—…]+$/, '');
          var tgtClean = targetWord.replace(/[.,!?;:'"()\[\]{}\-–—…]+$/, '');
          if (srcClean.toLowerCase() === tgtClean.toLowerCase() || srcWord === targetWord) {
            matchedWords.push(segment[searchIdx]);
            searchIdx++;
            break;
          }
          searchIdx++;
        }
      }

      wordOffset = searchIdx;

      if (matchedWords.length === 0) continue;

      // 构建输出行
      var tStartMs = matchedWords[0].tStart;
      var lineWordsInfo = matchedWords.map(function(w, idx) {
        var nextWord = idx + 1 < matchedWords.length ? matchedWords[idx + 1] : null;
        var surface = w.char;
        var isPunct = surface.length <= 2 && /^[.,!?;:'"()\[\]{}\-–—…]+$/.test(surface);
        return {
          surface: surface,
          dictionaryForm: surface.toLowerCase().replace(/[.,!?;:'"()\[\]{}]+$/, ''),
          readingForm: '',
          partOfSpeech: [isPunct ? 'Punctuation' : 'EN', '*', '*', '*'],
          isOov: false,
          tStartMs: w.tStart,
          tEndMs: nextWord ? nextWord.tStart : (w.tStart + 500)
        };
      });

      allLines.push({
        text: chunkText,
        tStartMs: tStartMs,
        durationMs: Math.max((lineWordsInfo[lineWordsInfo.length - 1].tEndMs || tStartMs + 500) - tStartMs, 100),
        words: lineWordsInfo
      });
    }
  }

  // ---- Step 4: 短行合并 ----
  allLines = _mergeShortLinesUnified(allLines, maxChars);

  return allLines;
}

/**
 * 英语统一断句 — 基于 wordsWithTime 的单词级断句（备用路径）
 * 直接使用原始单词数据，不经过 Intl.Segmenter
 *
 * 三阶段策略（对齐非插件版 Python）：
 *   1. 按句号分句 + YouTube 原生换行感知
 *   2. 短句合并（时间戳感知 + 句子完整性保护）
 *   3. BFS 拆分超长行
 *
 * @param {Array} wordsData - 词级时间数据
 * @param {number} maxChars - 单行最大字符数
 * @param {number} minChars - 单行最小字符数
 * @param {object} segmenter - SubtitleSegmenter 实例（未使用，保留接口兼容）
 * @param {Array} lineBreakWordIndices - YouTube 原生换行对应的词索引数组
 */
function _segmentEnglishUnified(wordsData, maxChars, minChars, segmenter, lineBreakWordIndices) {
  var maxWords = SEGMENT_CONFIG.en.maxWords;
  var timeGapMs = SEGMENT_CONFIG.en.timeGapMs;
  var shortThresholdWords = SEGMENT_CONFIG.en.shortThresholdWords;

  // 构建 lineBreakWordIndices 的 Set 以便 O(1) 查询
  var lineBreakSet = new Set(lineBreakWordIndices || []);

  // 1. 按句号分句 + YouTube 原生换行感知
  var sentences = [];
  var currentSentence = [];
  // 记录每个句子在 wordsData 中的起止词索引
  var sentenceRanges = [];

  for (var i = 0; i < wordsData.length; i++) {
    var wd = wordsData[i];
    var word = wd.char;
    var wordStripped = word.trim();
    currentSentence.push(wd);

    // YouTube 原生换行：如果当前词之后有换行标记，优先在此处断句
    var hasLineBreak = lineBreakSet.has(i + 1); // 换行在词 i 之后
    var isSentenceEnd = wordStripped && '.!?'.indexOf(wordStripped[wordStripped.length - 1]) !== -1;

    if (isSentenceEnd || hasLineBreak) {
      sentences.push(currentSentence);
      sentenceRanges.push({ start: i - currentSentence.length + 1, end: i + 1 });
      currentSentence = [];
    }
  }
  if (currentSentence.length > 0) {
    sentences.push(currentSentence);
    sentenceRanges.push({ start: wordsData.length - currentSentence.length, end: wordsData.length });
  }

  // 2. 合并短句为行（时间戳感知 + 句子完整性保护）
  var mergedLines = [];
  var currentLine = [];
  var currentLineWordCount = 0;

  for (var si = 0; si < sentences.length; si++) {
    var sentence = sentences[si];
    var sentenceWordCount = sentence.length;
    var shouldSplit = false;

    if (currentLine.length > 0) {
      // 计算当前行最后一个词与下一句第一个词的时间间隔
      var lastTime = currentLine[currentLine.length - 1].tStart;
      var firstTime = sentence[0].tStart;
      var timeGap = firstTime - lastTime;

      // 规则A：时间间隔过大 → 强制拆分（对齐非插件版 Python 的 3 秒阈值）
      if (timeGap > timeGapMs) {
        shouldSplit = true;
      }
      // 规则B：新句子本身太长 → 拆分，避免超长句被粘到当前行尾部
      else if (sentenceWordCount > SEGMENT_CONFIG.en.singleSentenceLimitWords) {
        shouldSplit = true;
      }
      // 规则C：当前行已累积较多词 → 拆分
      else if (currentLineWordCount > SEGMENT_CONFIG.en.maxCurrentWords) {
        shouldSplit = true;
      }
      // 规则D：合并后总词数超限
      else if (currentLineWordCount + sentenceWordCount > maxWords) {
        var lastWordStripped = currentLine[currentLine.length - 1].char.trim();
        // 当前行以句末标点结尾 → 自然断点，拆分
        if (lastWordStripped && '.!?,;:'.indexOf(lastWordStripped[lastWordStripped.length - 1]) !== -1) {
          shouldSplit = true;
        }
        // 超出太多 → 强制拆分
        else if (currentLineWordCount + sentenceWordCount > maxWords + 3) {
          shouldSplit = true;
        }
      }
      // 规则E：句子完整性保护 — 避免长句残余碎片 + 下一句开头被粘在一起
      // 如果当前行是短残余（≤shortThresholdWords）且没有句末标点，下一句是完整句（有句末标点）→ 不合并
      else if (currentLineWordCount <= shortThresholdWords
               && !_lineHasSentenceEnd(currentLine)
               && _lineHasSentenceEnd(sentence)) {
        shouldSplit = true;
      }
    }

    if (shouldSplit) {
      mergedLines.push(currentLine);
      currentLine = [];
      currentLineWordCount = 0;
    }

    currentLine = currentLine.concat(sentence);
    currentLineWordCount += sentenceWordCount;
  }
  if (currentLine.length > 0) mergedLines.push(currentLine);

  // 3. 拆分超长行
  var finalLines = [];
  for (var li = 0; li < mergedLines.length; li++) {
    var splitResults = _splitLongEnglishLine(mergedLines[li], maxWords);
    for (var ri = 0; ri < splitResults.length; ri++) {
      finalLines.push(splitResults[ri]);
    }
  }

  // 4. 转换为输出格式
  return finalLines.map(function(lineWords) {
    var tStartMs = lineWords[0].tStart;
    var text = lineWords.map(function(w) { return w.char; }).join(' ');
    return {
      text: text,
      tStartMs: tStartMs,
      words: lineWords.map(function(w, idx) {
        var nextWord = lineWords[idx + 1];
        var surface = w.char;
        var isPunct = surface.length <= 2 && /^[.,!?;:'"()\[\]{}\-–—…]+$/.test(surface);
        return {
          surface: surface,
          dictionaryForm: surface.toLowerCase().replace(/[.,!?;:'"()\[\]{}]+$/, ''),
          readingForm: '',
          partOfSpeech: [isPunct ? 'Punctuation' : 'EN', '*', '*', '*'],
          isOov: false,
          tStartMs: w.tStart,
          tEndMs: nextWord ? nextWord.tStart : (w.tStart + 500)
        };
      })
    };
  });
}

/**
 * 检查一组词的最后一个词是否以句末标点(.!?)结尾
 */
function _lineHasSentenceEnd(lineWords) {
  if (!lineWords || lineWords.length === 0) return false;
  var last = lineWords[lineWords.length - 1];
  var lastChar = (last.char || last || '').trim();
  return lastChar && '.!?'.indexOf(lastChar[lastChar.length - 1]) !== -1;
}

/**
 * 拆分超长英语行（BFS 方式，对齐 Python split_long_line 英语版）
 */
function _splitLongEnglishLine(lineWords, maxWords) {
  if (lineWords.length <= maxWords) return [lineWords];
  var result = [];
  var queue = [lineWords];
  var iterations = 0;
  while (queue.length > 0 && iterations < 1000) {
    iterations++;
    var current = queue.shift();
    if (current.length <= maxWords) { result.push(current); continue; }
    var splitPositions = [];
    for (var pi = 0; pi < current.length; pi++) {
      var ws = current[pi].char.trim();
      var weight = 0;
      if (ws && '.!?'.indexOf(ws[ws.length - 1]) !== -1) weight = 3;
      else if (ws && ws[ws.length - 1] === ',') weight = 2;
      else if (ws && ';:'.indexOf(ws[ws.length - 1]) !== -1) weight = 1;
      if (weight > 0 && pi >= 3) {
        splitPositions.push({ idx: pi, weight: weight });
      }
    }
    splitPositions.sort(function(a, b) {
      if (b.weight !== a.weight) return b.weight - a.weight;
      return Math.abs(a.idx - Math.floor(current.length / 2)) - Math.abs(b.idx - Math.floor(current.length / 2));
    });
    var bestSplitPos = null;
    for (var sp = 0; sp < splitPositions.length; sp++) {
      if (splitPositions[sp].idx >= current.length - 1) continue;
      if (splitPositions[sp].idx >= 3) { bestSplitPos = splitPositions[sp].idx; break; }
    }
    if (bestSplitPos === null || bestSplitPos >= maxWords) {
      bestSplitPos = maxWords - 1;
      if (bestSplitPos < 1) bestSplitPos = 1;
    }
    var part1 = current.slice(0, bestSplitPos + 1);
    var part2 = current.slice(bestSplitPos + 1);
    queue.push(part1);
    if (part2.length > 0) queue.push(part2);
  }
  return result;
}

/**
 * 构建字符→时间戳映射
 * @param {Array} wordsData - 原始词数据
 * @param {string} fullText - 拼接后的全文
 * @param {string} separator - 词间分隔符（英语为空格，日语为空）
 */
function _buildCharTimeMap(wordsData, fullText, separator) {
  var map = [];

  // Group consecutive chars with the same tStart into segments,
  // then distribute timestamps evenly within each segment
  var i = 0;
  while (i < wordsData.length) {
    var segStart = i;
    var segTStart = wordsData[i].tStart;

    // Find the end of this segment (consecutive chars with same tStart)
    while (i < wordsData.length && wordsData[i].tStart === segTStart) {
      i++;
    }

    // Calculate the end time for this segment
    var segEndTime;
    if (i < wordsData.length) {
      segEndTime = wordsData[i].tStart;
    } else if (segStart > 0) {
      // Last segment: estimate duration based on previous segment duration
      var prevDuration = wordsData[segStart].tStart - wordsData[segStart - 1].tStart;
      segEndTime = wordsData[segStart].tStart + Math.max(prevDuration, 500);
    } else {
      segEndTime = segTStart + 500;
    }

    // Count total chars in this segment (excluding separator)
    var totalChars = 0;
    for (var j = segStart; j < i; j++) {
      totalChars += wordsData[j].char.length;
    }

    // Distribute timestamps evenly within the segment
    var segDuration = segEndTime - segTStart;
    var charIdx = 0;
    for (var j2 = segStart; j2 < i; j2++) {
      var wordChars = wordsData[j2].char;
      for (var k = 0; k < wordChars.length; k++) {
        var charTime = totalChars > 1
          ? segTStart + Math.round(segDuration * charIdx / (totalChars - 1 || 1))
          : segTStart;
        map.push({ char: wordChars[k], tStart: charTime });
        charIdx++;
      }

      // Add separator between words (for English)
      if (separator && j2 < i - 1) {
        map.push({ char: separator, tStart: segEndTime });
      }
    }
  }

  return map;
}

/**
 * 获取指定位置的时间戳
 */
function _getTimeAtPosition(charTimeMap, pos) {
  if (pos < 0) return 0;
  if (pos >= charTimeMap.length) pos = charTimeMap.length - 1;

  // 从 charTimeMap 找到最近的有时间戳的位置
  for (var offset = 0; offset <= Math.max(pos, charTimeMap.length - pos); offset++) {
    if (pos - offset >= 0 && charTimeMap[pos - offset].tStart != null) {
      return charTimeMap[pos - offset].tStart;
    }
    if (pos + offset < charTimeMap.length && charTimeMap[pos + offset].tStart != null) {
      return charTimeMap[pos + offset].tStart;
    }
  }
  return 0;
}

/**
 * 获取指定范围内的词信息
 * 标点符号合并到前一词（与 kuromoji 路径行为一致）
 */
function _getWordsInRange(intlWords, start, end, lineStartMs, lineEndMs, lang, charTimeMap) {
  var words = [];
  for (var i = 0; i < intlWords.length; i++) {
    var w = intlWords[i];
    if (w.index >= end) break;
    if (w.index + w.segment.length <= start) continue;

    // 词在行范围内
    var wordStart = Math.max(w.index, start);
    var wordEnd = Math.min(w.index + w.segment.length, end);
    var wordText = w.segment;

    // 计算词的时间戳
    // 优先使用 charTimeMap 中的精确时间戳（来自 YouTube json3 等有字符级时间的数据）
    // 降级为字符位置比例插值（用于估算时间的数据）
    var wordStartMs, wordEndMsCalc;
    if (charTimeMap && charTimeMap.length > 0) {
      wordStartMs = _getTimeAtPosition(charTimeMap, wordStart);
      wordEndMsCalc = _getTimeAtPosition(charTimeMap, wordEnd - 1);
      // 如果词尾和词首时间相同（单字符词或时间戳缺失），用下一个字符的时间作为词尾
      if (wordEndMsCalc <= wordStartMs && wordEnd < charTimeMap.length) {
        wordEndMsCalc = _getTimeAtPosition(charTimeMap, wordEnd);
      }
    } else {
      // Fallback: 字符位置比例插值
      var lineLen = end - start;
      var wordStartRatio = lineLen > 0 ? (wordStart - start) / lineLen : 0;
      var wordEndRatio = lineLen > 0 ? (wordEnd - start) / lineLen : 1;
      var wordDuration = lineEndMs - lineStartMs;
      wordStartMs = Math.round(lineStartMs + wordDuration * wordStartRatio);
      wordEndMsCalc = Math.round(lineStartMs + wordDuration * wordEndRatio);
    }

    var isPunct = !w.isWordLike;

    // 标点符号合并到前一词（与 kuromoji 路径行为一致）
    // 开括号作为前缀附加到下一词，闭括号/一般标点追加到前一词
    var isOpenBracket = isPunct && /^[「『（(【[<〈]/.test(wordText);
    var isCloseBracket = isPunct && /^[」』）)】]>〉]/.test(wordText);

    if (isPunct && words.length > 0 && !isOpenBracket) {
      // 闭括号或一般标点：合并到前一词
      var prevWord = words[words.length - 1];
      prevWord.surface += wordText;
      prevWord.tEndMs = wordEndMsCalc;
      // 句末标点标记
      if (/[。！？!?…]+$/.test(wordText)) {
        prevWord.isSentenceEnd = true;
      }
      // 更新 dictionaryForm（去掉尾随标点）
      prevWord.dictionaryForm = prevWord.surface.toLowerCase().replace(/[.,!?;:'"()\[\]{}\-–—…「」『』（）】【〕〔<>〈〉]+$/, '');
    } else if (isOpenBracket) {
      // 开括号：暂存为 pendingPrefix，附加到下一个非标点词
      // 先作为独立词推入，后续合并到下一词
      words.push({
        surface: wordText,
        dictionaryForm: '',
        readingForm: '',
        partOfSpeech: ['記号', '*', '*', '*'],
        isOov: false,
        tStartMs: wordStartMs,
        tEndMs: wordEndMsCalc,
        _pendingPrefix: true,
      });
    } else {
      // 正常词
      var newWord = {
        surface: wordText,
        dictionaryForm: wordText.toLowerCase().replace(/[.,!?;:'"()\[\]{}\-–—…]+$/, ''),
        readingForm: '',
        partOfSpeech: isPunct ? ['記号', '*', '*', '*'] : [lang === 'ja' ? 'その他' : 'EN', '*', '*', '*'],
        isOov: false,
        tStartMs: wordStartMs,
        tEndMs: wordEndMsCalc,
      };

      // 合并之前的 pendingPrefix（开括号）
      while (words.length > 0 && words[words.length - 1]._pendingPrefix) {
        var prefix = words.pop();
        newWord.surface = prefix.surface + newWord.surface;
        newWord.tStartMs = prefix.tStartMs;
      }

      words.push(newWord);
    }
  }

  // 清理：移除 _pendingPrefix 标记
  for (var j = 0; j < words.length; j++) {
    delete words[j]._pendingPrefix;
  }

  return words;
}

/**
 * 统一短行合并（用于 BudouX 断句后的行）
 */
function _mergeShortLinesUnified(lines, maxChars) {
  var shortThreshold = SEGMENT_CONFIG.shortLineThreshold;
  var maxTimeGap = SEGMENT_CONFIG.shortLineTimeGap;
  var merged = [];
  var i = 0;

  while (i < lines.length) {
    var current = lines[i];
    var currentLen = current.text.replace(/\s/g, '').length;
    var isShort = currentLen < shortThreshold;

    if (isShort && i + 1 < lines.length) {
      var next = lines[i + 1];
      var nextLen = next.text.replace(/\s/g, '').length;
      var nextIsShort = nextLen < shortThreshold;
      var combinedLen = currentLen + nextLen;
      var timeGap = next.tStartMs - current.tStartMs;
      var isClose = timeGap < maxTimeGap;

      // 两个短行且时间接近，且合并后不超过 maxChars
      if (nextIsShort && isClose && combinedLen <= maxChars) {
        var mergedDurationMs = (next.durationMs || 0) + (current.durationMs || 0);
        if (next.tStartMs > current.tStartMs) {
          mergedDurationMs = Math.max(mergedDurationMs, (next.tStartMs - current.tStartMs) + (next.durationMs || 0));
        }
        merged.push({
          text: current.text + next.text,
          tStartMs: current.tStartMs,
          durationMs: mergedDurationMs,
          words: current.words.concat(next.words)
        });
        i += 2;
        continue;
      }

      // 当前短行但下一行不短，尝试合并到下一行
      if (!nextIsShort && combinedLen <= maxChars && isClose) {
        var mergedDurationMs2 = (next.durationMs || 0) + (current.durationMs || 0);
        if (next.tStartMs > current.tStartMs) {
          mergedDurationMs2 = Math.max(mergedDurationMs2, (next.tStartMs - current.tStartMs) + (next.durationMs || 0));
        }
        merged.push({
          text: current.text + next.text,
          tStartMs: current.tStartMs,
          durationMs: mergedDurationMs2,
          words: current.words.concat(next.words)
        });
        i += 2;
        continue;
      }
    }

    merged.push(current);
    i++;
  }

  return merged;
}

export function msToLrcTime(ms) {
  var totalSeconds = Math.floor(ms / 1000);
  var minutes = Math.floor(totalSeconds / 60);
  var seconds = totalSeconds % 60;
  var centiseconds = Math.floor((ms % 1000) / 10);
  return String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0') + '.' + String(centiseconds).padStart(2, '0');
}

export function msToSrtTime(ms) {
  var totalSeconds = Math.floor(ms / 1000);
  var hours = Math.floor(totalSeconds / 3600);
  var minutes = Math.floor((totalSeconds % 3600) / 60);
  var seconds = totalSeconds % 60;
  var milliseconds = ms % 1000;
  return String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0') + ',' + String(milliseconds).padStart(3, '0');
}

export function msToVttTime(ms) {
  return msToSrtTime(ms).replace(',', '.');
}

export function exportToLrc(lines) {
  return lines.map(function(line) {
    var time = msToLrcTime(line.tStartMs);
    return '[' + time + ']' + line.text;
  }).join('\n');
}

export function exportToSrt(lines) {
  return lines.map(function(line, idx) {
    var startTime = msToSrtTime(line.tStartMs);
    var endTime = msToSrtTime(line.tStartMs + (line.durationMs || 3000));
    return (idx + 1) + '\n' + startTime + ' --> ' + endTime + '\n' + line.text + '\n';
  }).join('\n');
}

export function exportToVtt(lines) {
  var content = lines.map(function(line) {
    var startTime = msToVttTime(line.tStartMs);
    var endTime = msToVttTime(line.tStartMs + (line.durationMs || 3000));
    return startTime + ' --> ' + endTime + '\n' + line.text;
  }).join('\n\n');
  return 'WEBVTT\n\n' + content;
}
