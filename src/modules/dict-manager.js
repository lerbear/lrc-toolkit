const DICT_DB_NAME = 'LrcToolkitDictDB';
const DICT_STORE_NAME = 'dictionaries';
const DICT_VERSION = 2;

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DICT_DB_NAME, DICT_VERSION);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(DICT_STORE_NAME)) {
        db.createObjectStore(DICT_STORE_NAME);
      }
    };
    request.onsuccess = (e) => resolve(e.target.result);
    request.onerror = (e) => reject(e.target.error);
  });
}

async function loadDictFromCache(dictKey) {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DICT_STORE_NAME, 'readonly');
      const store = tx.objectStore(DICT_STORE_NAME);
      const request = store.get(dictKey);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  } catch (e) {
    return null;
  }
}

async function saveDictToCache(dictKey, data) {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DICT_STORE_NAME, 'readwrite');
      const store = tx.objectStore(DICT_STORE_NAME);
      const request = store.put(data, dictKey);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  } catch (e) {
    console.warn('Dict save failed:', e);
  }
}

export class DictManager {
  constructor() {
    this.cache = {};
    this.loaded = {};
  }

  async loadDict(lang, dictName) {
    const cacheKey = `${lang}_${dictName}`;
    if (this.loaded[cacheKey]) return this.cache[cacheKey];

    const cached = await loadDictFromCache(cacheKey);
    if (cached) {
      this.cache[cacheKey] = cached;
      this.loaded[cacheKey] = true;
      return cached;
    }

    try {
      const url = chrome.runtime.getURL(`dicts/${lang}/${dictName}.csv`);
      const response = await fetch(url);
      if (!response.ok) {
        this.cache[cacheKey] = {};
        this.loaded[cacheKey] = true;
        return {};
      }
      const text = await response.text();
      const dict = this._parseCsv(text, lang);
      this.cache[cacheKey] = dict;
      this.loaded[cacheKey] = true;
      await saveDictToCache(cacheKey, dict);
      return dict;
    } catch (e) {
      this.cache[cacheKey] = {};
      this.loaded[cacheKey] = true;
      return {};
    }
  }

  _parseCsv(text, lang) {
    const lines = text.split('\n');
    if (lines.length < 2) return {};

    const headers = this._parseCsvLine(lines[0]);
    const wordIdx = headers.findIndex(h => ['word', 'phrase', 'vocabulary'].includes(h.toLowerCase().trim()));
    const meaningIdx = headers.findIndex(h => ['meaning', 'translation'].includes(h.toLowerCase().trim()));
    const readingIdx = headers.findIndex(h => ['reading', 'phonetic'].includes(h.toLowerCase().trim()));
    const levelIdx = headers.findIndex(h => ['level', 'jlpt'].includes(h.toLowerCase().trim()));
    const posIdx = headers.findIndex(h => ['pos', 'tag'].includes(h.toLowerCase().trim()));

    const dict = {};
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const fields = this._parseCsvLine(line);
      let word = wordIdx >= 0 ? fields[wordIdx] || '' : '';
      if (!word) continue;
      if (lang !== 'ja') word = word.toLowerCase();

      dict[word] = {
        meaning: meaningIdx >= 0 ? fields[meaningIdx] || '' : '',
        reading: readingIdx >= 0 ? fields[readingIdx] || '' : '',
        level: levelIdx >= 0 ? fields[levelIdx] || '' : '',
        pos: posIdx >= 0 ? fields[posIdx] || '' : ''
      };
    }
    return dict;
  }

  _parseCsvLine(line) {
    const result = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          current += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          current += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          result.push(current.trim());
          current = '';
        } else {
          current += ch;
        }
      }
    }
    result.push(current.trim());
    return result;
  }

  async lookup(word, lang, prototype = null) {
    const priorities = {
      ja: ['jmdict_with_jlpt', 'jmdict'],
      en: ['phrases', 'gaming_slang', 'ecdict'],
      yue: ['vocab', 'jyutping']
    };

    const dictNames = priorities[lang] || priorities.en;

    for (const dictName of dictNames) {
      const dict = await this.loadDict(lang, dictName);
      if (word in dict) {
        return { ...dict[word], source: dictName };
      }
    }

    if (prototype && prototype !== word) {
      for (const dictName of dictNames) {
        const dict = await this.loadDict(lang, dictName);
        if (prototype in dict) {
          return { ...dict[prototype], source: dictName };
        }
      }
    }

    return null;
  }

  async getCacheInfo() {
    try {
      const db = await openDB();
      return new Promise((resolve) => {
        const tx = db.transaction(DICT_STORE_NAME, 'readonly');
        const store = tx.objectStore(DICT_STORE_NAME);
        const request = store.getAllKeys();
        request.onsuccess = () => {
          resolve({ keys: request.result || [], count: request.result?.length || 0 });
        };
        request.onerror = () => resolve({ keys: [], count: 0 });
      });
    } catch (e) {
      return { keys: [], count: 0 };
    }
  }

  async clearCache() {
    try {
      const db = await openDB();
      return new Promise((resolve) => {
        const tx = db.transaction(DICT_STORE_NAME, 'readwrite');
        const store = tx.objectStore(DICT_STORE_NAME);
        const request = store.clear();
        request.onsuccess = () => {
          this.cache = {};
          this.loaded = {};
          resolve(true);
        };
        request.onerror = () => resolve(false);
      });
    } catch (e) {
      return false;
    }
  }
}
