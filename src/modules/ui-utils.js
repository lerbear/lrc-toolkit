export const POS_COLORS = {
  '名詞': '#D1F2EB', '固有名詞': '#D4E6F1', '代名詞': '#D5F5E3',
  '動詞': '#D6EAF8', '形容詞': '#FCF3CF', '形容動詞': '#EBDEF0',
  '副詞': '#E6D6D0', '助詞': '#FAE5D3', '助動詞': '#D6EAF8',
  '接続詞': '#D5F5E3', '感動詞': '#E8F8F5', '補助記号': '#F2F3F4',
  '記号': '#F2F3F4', '接頭詞': '#E8DAEF', '接尾詞': '#D2B4DE',
  'その他': '#FAFAFA',
  'EN': 'transparent', 'Punctuation': 'transparent',
  'Unknown': 'transparent'
};

export const JLPT_COLORS = {
  'N1': '#FF1744', 'N2': '#FF9100', 'N3': '#FFD600',
  'N4': '#00C853', 'N5': '#00B0FF'
};

export function createSubtitleCard(line, lineIndex) {
  const card = document.createElement('div');
  card.className = 'subtitle-card';
  card.dataset.lineIndex = lineIndex;
  card.dataset.timestamp = line.tStartMs;
  card.dataset.lang = window.currentLanguage || 'ja';

  const wordsContainer = document.createElement('div');
  wordsContainer.className = 'subtitle-words';

  const isEnglish = (line.words && line.words.length > 0 &&
    (line.words[0].partOfSpeech?.[0] === 'EN' || line.words[0].partOfSpeech?.[0] === 'Punctuation'));

  for (let wIdx = 0; wIdx < (line.words || []).length; wIdx++) {
    const word = line.words[wIdx];
    const wordEl = document.createElement('span');
    wordEl.className = 'word';

    const pos0 = Array.isArray(word.partOfSpeech) ? word.partOfSpeech[0] : word.partOfSpeech;
    const posColor = POS_COLORS[pos0] || POS_COLORS['Unknown'];
    const hasKanji = /[\u4E00-\u9FAF]/.test(word.surface);

    wordEl.dataset.pos = pos0;
    wordEl.dataset.surface = word.surface;
    wordEl.dataset.wordIndex = wIdx;
    if (word.dictionaryForm !== word.surface) {
      wordEl.dataset.prototype = word.dictionaryForm;
    }

    if (word.isVocab) {
      wordEl.classList.add('ai-vocab');
      if (word.vocabLevel) {
        const level = word.vocabLevel.toUpperCase();
        wordEl.dataset.level = level;
        if (JLPT_COLORS[level]) {
          wordEl.classList.add(`jlpt-${level.toLowerCase()}`);
        }
      }
    }

    if (word.surface.length === 1 && !isEnglish) {
      wordEl.classList.add('single-char');
    }

    if (isEnglish || pos0 === 'EN' || pos0 === 'Punctuation') {
      const posBg = document.createElement('span');
      posBg.className = 'pos-bg';
      posBg.style.backgroundColor = 'transparent';

      const surfaceSpan = document.createElement('span');
      surfaceSpan.className = 'surface';
      surfaceSpan.textContent = word.surface;
      posBg.appendChild(surfaceSpan);
      wordEl.appendChild(posBg);
    } else if (hasKanji && word.readingForm && word.readingForm !== word.surface) {
      const readingSpan = document.createElement('span');
      readingSpan.className = 'reading';
      readingSpan.textContent = word.readingForm;
      wordEl.appendChild(readingSpan);

      const posBg = document.createElement('span');
      posBg.className = 'pos-bg';
      posBg.style.backgroundColor = posColor;

      const surfaceSpan = document.createElement('span');
      surfaceSpan.className = 'surface';
      surfaceSpan.textContent = word.surface;
      posBg.appendChild(surfaceSpan);
      wordEl.appendChild(posBg);
    } else {
      const posBg = document.createElement('span');
      posBg.className = 'pos-bg';
      posBg.style.backgroundColor = posColor;

      const surfaceSpan = document.createElement('span');
      surfaceSpan.className = 'surface';
      surfaceSpan.textContent = word.surface;
      posBg.appendChild(surfaceSpan);
      wordEl.appendChild(posBg);
    }

    wordsContainer.appendChild(wordEl);

    if (wIdx < line.words.length - 1) {
      const space = document.createElement('span');
      space.className = 'word-space';
      space.textContent = ' ';
      wordsContainer.appendChild(space);
    }
  }

  card.appendChild(wordsContainer);

  if (line.translation) {
    const transBox = document.createElement('div');
    transBox.className = 'subtitle-translation-box';
    const trans = document.createElement('div');
    trans.className = 'subtitle-translation';
    trans.textContent = line.translation;
    transBox.appendChild(trans);
    card.appendChild(transBox);
  }

  return card;
}

export function formatTime(seconds) {
  const totalSeconds = Math.floor(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  const sec = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function downloadFile(content, filename, mimeType = 'text/plain') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
