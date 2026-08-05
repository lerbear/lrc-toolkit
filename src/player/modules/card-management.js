// ============================================================
// card-management.js — 懒加载 / 卡片管理
// ============================================================
// 源自: src/shared/player-app.js
// DOMAIN: Lazy Loading/Card Management(2074-2795)
// 拆分策略: var + window 挂载过渡（Phase 5 保留，Phase 7 删除 shared/ 后改为 ES module export）
// 依赖: state.js (AppState 裸变量), subtitle-render.js (window._renderSubtitleCards), shared/utils.js (formatTime)
// ============================================================

import { formatTime } from '../../shared/utils.js';
import { BATCH_SIZE, MAX_CARDS, SCROLL_LOCK_TIME } from '../../shared/constants.js';
import { _log } from '../../shared/state.js';

// DOMAIN: Lazy Loading / Card Management (懒加载 / 卡片管理)
// ============================================================
function initCards() {
    window.subtitlesContainer = document.getElementById('subtitles-container');
    if (!subtitlesContainer) {
        return;
    }

    let allCards = Array.from(subtitlesContainer.querySelectorAll(".subtitle-card"));

    // Store the original unfiltered cards for reference (only store once)
    if (!window.allOriginalCards) {
        window.allOriginalCards = allCards;
    } else {
        // Use the stored original cards for filtering
        allCards = window.allOriginalCards;
    }

    // Filter cards if in chapter filter mode
    if (filteredChapterIndex >= 0 && allCards.length > 0) {
        // Use the stored original allCards array for end time calculation
        const originalAllCards = window.allOriginalCards;

        allCards = originalAllCards.filter((card, originalIndex) => {
            // Get card start time (in seconds)
            const cardStartTime = parseInt(card.getAttribute('data-timestamp')) / 1000;

            // Calculate card end time (in seconds) using ORIGINAL index
            let cardEndTime;
            if (originalIndex < originalAllCards.length - 1) {
                cardEndTime = parseInt(originalAllCards[originalIndex + 1].getAttribute('data-timestamp')) / 1000;
            } else {
                // Last card: use chapter end time or total duration
                const duration = mediaEngine ? mediaEngine.getDuration() : 0;
                cardEndTime = chapterEndTime > 0 ? chapterEndTime : duration;
            }

            // Check if card overlaps with filtered chapter
            return isInFilteredChapter(cardStartTime, cardEndTime);
        });
    }

    allCardElements = allCards;

    // cachedCards must reference the filtered dataset for display
    cachedCards = allCardElements;

    // 2. Optimization: Populate vocabPrototypeMap from existing elements
    // (Must do this BEFORE detaching, or iterate the array, because querySelectorAll won't find detached nodes)
    vocabPrototypeMap.clear();
    allCardElements.forEach(card => {
        const vocabs = card.querySelectorAll('.word.ai-vocab');
        vocabs.forEach(el => {
            const proto = el.getAttribute('data-prototype');
            if (proto) {
                if (!vocabPrototypeMap.has(proto)) vocabPrototypeMap.set(proto, []);
                vocabPrototypeMap.get(proto).push(el);
            }
        });
    });

    // 3. Clear Container for Progressive Rendering
    if (allCardElements.length > 0) {
        // Keep the container height for a moment? No, we want to rebuild.
        subtitlesContainer.innerHTML = '';
        renderedEndIndex = 0;

        // 4. Initial Render
        renderNextBatch();

        // 5. Setup Intersection Observer
        setupIntersectionObserver();
    }
}

// --- Lazy Loading Helper Functions ---

function renderNextBatch() {
    if (renderedEndIndex >= allCardElements.length) return;

    const fragment = document.createDocumentFragment();
    const endIndex = Math.min(renderedEndIndex + BATCH_SIZE, allCardElements.length);

    for (let i = renderedEndIndex; i < endIndex; i++) {
        fragment.appendChild(allCardElements[i]);
    }
    renderedEndIndex = endIndex;

    // Remove old sentinel if it exists inside container (though we usually append it at end)
    if (scrollSentinel) scrollSentinel.remove();

    // Append new items
    subtitlesContainer.appendChild(fragment);

    // DOM回收：只在元素数量远超过MAX_CARDS时才回收
    // 并且确保不会删除当前播放的卡片
    const currentCards = subtitlesContainer.querySelectorAll('.subtitle-card');
    if (currentCards.length > MAX_CARDS + 50) {
        const toRemove = currentCards.length - MAX_CARDS;
        let removedCount = 0;

        // 只删除最旧的元素，保留最近的200张
        for (let i = 0; i < currentCards.length && removedCount < toRemove; i++) {
            const card = currentCards[i];
            // 不要删除当前播放的卡片
            if (card && !card.classList.contains('scroll-sentinel') && !card.classList.contains('active')) {
                card.remove();
                removedCount++;
            }
        }
    }

    // Add sentinel if more items exist
    if (renderedEndIndex < allCardElements.length) {
        scrollSentinel = document.createElement('div');
        scrollSentinel.className = 'scroll-sentinel';
        scrollSentinel.style.height = '20px'; // Give it some height to hit intersection
        scrollSentinel.style.width = '100%';
        subtitlesContainer.appendChild(scrollSentinel);

        if (observer) observer.observe(scrollSentinel);
    }
}

function setupIntersectionObserver() {
    if (observer) {
        observer.disconnect();
    }

    observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                renderNextBatch();
            }
        });
    }, {
        root: subtitlesContainer,
        rootMargin: '400px' // Preload well in advance
    });

    if (scrollSentinel) observer.observe(scrollSentinel);
}

function renderUntilIndex(index) {
    // Synchronously render until the index is covered
    while (renderedEndIndex <= index && renderedEndIndex < allCardElements.length) {
        renderNextBatch();
    }
}

// 生成字幕卡片
// --- Tooltip & Synced Hover Logic ---
// showTooltip/hideTooltip 定义在 StudyList 区域（增强版，含读音+等级/含义）


// Initialize Subtitles (Event Delegation)
function initSubtitles() {
    initCards(); // Cache cards array

    const container = document.getElementById('subtitles-container');
    if (!container) return;

    // Remove existing listeners if any (to be safe, though usually init runs once)
    // Clone and replace to strip old listeners? No, that might break other things.
    // Just add new ones constants.

    // 1. Click Handling (Delegation)
    container.addEventListener('click', function (e) {
        // Editor protection
        if (e.target.closest('.line-editor') || e.target.classList.contains('line-editor')) return;

        // A. Word Click
        const wordEl = e.target.closest('.word');
        if (wordEl) {
            const sel = window.getSelection();
            if (sel && sel.toString().trim().length > 0) return;

            e.stopPropagation();
            const timestamp = parseInt(wordEl.dataset.timestamp);
            const lineIndex = parseInt(wordEl.dataset.lineIndex);

            if (isRepeatMode) {
                const endTime = (lineIndex < subtitlesData.length - 1) ?
                    subtitlesData[lineIndex + 1].timestamp :
                    (mediaEngine.getDuration() || 0) * 1000;
                setRepeatInterval(timestamp, endTime, lineIndex);
            } else {
                autoScrollEnabled = true;
                userScrolling = false;
                if (mediaEngine && mediaEngine.hasMedia()) {
                    mediaEngine.setCurrentTime(timestamp / 1000);
                    mediaEngine.play();
                }
            }
            return;
        }

        // B. Card Click
        const cardEl = e.target.closest('.subtitle-card');
        if (cardEl) {
            const sel2 = window.getSelection();
            if (sel2 && sel2.toString().trim().length > 0) return;
            const lineIndex = parseInt(cardEl.dataset.lineIndex);
            const timestamp = parseInt(cardEl.dataset.timestamp);
            const line = subtitlesData[lineIndex];
            const speaker = line.speaker || '-';

            if (isRepeatMode) {
                const endTime = (lineIndex < subtitlesData.length - 1) ?
                    subtitlesData[lineIndex + 1].timestamp :
                    (mediaEngine.getDuration() || 0) * 1000;
                setRepeatInterval(timestamp, endTime, lineIndex);
            } else {
                // Check if this card's speaker is filtered out
                if (filterState.selectedSpeakers && !filterState.selectedSpeakers.has(speaker) && !isSpeakerMaskMode) {
                    // Find next visible card in cachedCards (important for chapter filter mode)
                    let foundInCached = false;
                    let currentCardIndex = -1;

                    // First, find the current card's index in cachedCards
                    for (let i = 0; i < cachedCards.length; i++) {
                        if (parseInt(cachedCards[i].getAttribute('data-timestamp')) === timestamp) {
                            currentCardIndex = i;
                            foundInCached = true;
                            break;
                        }
                    }

                    // If current card is not in cachedCards (e.g., outside chapter range), warn and return
                    if (!foundInCached) {
                        console.warn('[说话人筛选] 当前卡片不在筛选范围内，无法跳转:', {
                            cardTimestamp: timestamp,
                            cardTime: (timestamp / 1000).toFixed(2),
                            chapterRange: `${chapterStartTime.toFixed(2)}s - ${chapterEndTime.toFixed(2)}s`,
                            cachedCardsTimestamps: Array.from(cachedCards).map(c => {
                                return {
                                    timestamp: parseInt(c.getAttribute('data-timestamp')),
                                    timeSec: (parseInt(c.getAttribute('data-timestamp')) / 1000).toFixed(2)
                                };
                            })
                        });
                        return;
                    }

                    // Find next visible card in cachedCards
                    let nextCardIndex = currentCardIndex + 1;
                    while (nextCardIndex < cachedCards.length) {
                        const nextCard = cachedCards[nextCardIndex];
                        const nextCardTime = parseInt(nextCard.getAttribute('data-timestamp'));

                        // Find the corresponding line in subtitlesData to get speaker info
                        const nextLine = subtitlesData.find(line => line.timestamp === nextCardTime);
                        if (nextLine) {
                            const nextSpk = nextLine.speaker || '-';
                            if (filterState.selectedSpeakers.has(nextSpk)) {
                                // Found visible card in cachedCards
                                _log(`[说话人筛选] 跳过被筛选的卡片，跳转到cachedCards索引 ${nextCardIndex}`);
                                mediaEngine.setCurrentTime(nextCardTime / 1000);
                                mediaEngine.play();
                                return;
                            }
                        }
                        nextCardIndex++;
                    }

                    // No visible card found in cachedCards
                    _log('[说话人筛选] 没有找到可见的卡片', {
                        currentCardIndex: currentCardIndex,
                        foundInCached: foundInCached,
                        cachedCardsLength: cachedCards.length,
                        allCachedCards: Array.from(cachedCards).map(c => {
                            const cardTime = parseInt(c.getAttribute('data-timestamp'));
                            const cardLine = subtitlesData.find(line => line.timestamp === cardTime);
                            return {
                                timestamp: cardTime,
                                timeSec: (cardTime / 1000).toFixed(2),
                                speaker: cardLine ? cardLine.speaker : 'N/A',
                                isVisible: cardLine && filterState.selectedSpeakers ? filterState.selectedSpeakers.has(cardLine.speaker) : 'N/A'
                            };
                        })
                    });
                    return;
                }

                // Ordinary mode: scroll and play
                autoScrollEnabled = true;
                userScrolling = false;

                // In filter mode, find the correct index in filtered cards
                let scrollIndex = lineIndex;
                if (filteredChapterIndex >= 0) {
                    // Find the card in cachedCards that matches the timestamp
                    for (let i = 0; i < cachedCards.length; i++) {
                        const cardTime = parseInt(cachedCards[i].getAttribute('data-timestamp'));
                        if (cardTime === timestamp) {
                            scrollIndex = i;
                            break;
                        }
                    }
                }

                scrollToCard(scrollIndex, true);
                if (mediaEngine && mediaEngine.hasMedia()) {
                    mediaEngine.setCurrentTime(timestamp / 1000);
                    mediaEngine.play();
                }
            }
        }
    });

    // 2. Hover Handling (Tooltip & Highlight)
    container.addEventListener('mouseover', function (e) {
        const vocabEl = e.target.closest('.ai-vocab');
        if (vocabEl) {
            showTooltip(vocabEl);
            highlightSameWords(vocabEl, true);
        }
    });

    container.addEventListener('mouseout', function (e) {
        const vocabEl = e.target.closest('.ai-vocab');
        if (vocabEl) {
            hideTooltip();
            highlightSameWords(vocabEl, false);
        }
    });

    // 3. Double Click (Edit)
    container.addEventListener('dblclick', function (e) {
        const cardEl = e.target.closest('.subtitle-card');
        if (cardEl) {
            toggleEditMode(cardEl);
        }
    });

    // 4. Context Menu
    container.addEventListener('contextmenu', function (e) {
        const wordEl = e.target.closest('.word');
        if (wordEl) {
            // Allow default context menu but maybe select text?
            // The original code selected text range.
            // Let's replicate that.
            // e.preventDefault(); // Don't prevent default, just select.
            const range = document.createRange();
            const selection = window.getSelection();
            range.selectNode(wordEl);
            selection.removeAllRanges();
            selection.addRange(range);
        }
    });
}

// Update a single card DOM (Client-side render for edits)
function updateCardDOM(lineIndex) {
    const card = document.querySelector(`.subtitle-card[data-line-index="${lineIndex}"]`);
    if (!card) return;

    const line = subtitlesData[lineIndex];

    // 1. Update Subtitle Words (Re-render words)
    let wordsEl = card.querySelector('.subtitle-words');
    if (!wordsEl) {
        wordsEl = document.createElement('div');
        wordsEl.className = 'subtitle-words';
        card.prepend(wordsEl); // Should be before translation
    }
    wordsEl.innerHTML = ''; // Clear old

    if (!line.words || line.words.length === 0) {
        const textEl = document.createElement("span");
        textEl.className = "word";
        textEl.textContent = line.text;
        textEl.style.padding = "2px 4px";
        wordsEl.appendChild(textEl);
    } else {
        const posColors = {
            "名詞": "#D1F2EB", "動詞": "#D6EAF8", "形容詞": "#FCF3CF",
            "形容動詞": "#EBDEF0", "助詞": "#FAE5D3", "助動詞": "#D6EAF8",
            "副詞": "#E6D6D0", "連体詞": "#EBEDEF", "接続詞": "#FFF0D0",
            "感動詞": "#E8F8F5", "補助記号": "#F2F3F4", "記号": "#F2F3F4",
            "接頭詞": "#E8DAEF", "接尾詞": "#D2B4DE", "その他": "#FAFAFA"
        };

        line.words.forEach((word, wordIndex) => {
            const wordEl = document.createElement("span");
            wordEl.className = "word";
            if (word.surface && word.surface.length === 1) wordEl.classList.add("single-char");

            const timestamp = word.timestamp || line.timestamp;
            wordEl.dataset.timestamp = timestamp;
            wordEl.dataset.lineIndex = lineIndex;
            wordEl.dataset.wordIndex = wordIndex;

            if (word.is_vocab) {
                wordEl.classList.add('ai-vocab');
                if (word.vocab_meaning) wordEl.setAttribute('data-meaning', word.vocab_meaning);
                if (word.vocab_prototype) wordEl.setAttribute('data-prototype', word.vocab_prototype);
                if (word.vocab_level) wordEl.setAttribute('data-level', word.vocab_level);
            }
            if (word.jlpt && word.jlpt !== '0' && word.jlpt !== 'Unknown') wordEl.classList.add('jlpt-' + word.jlpt.toLowerCase());
            if (word.is_grammar) wordEl.classList.add('grammar-tag');

            // 注音显示：日语显示，英文不显示
            // 英文的音标存储在 vocab_reading 中，作为知识点显示，不作为注音
            if (word.reading && (window.currentLanguage === 'ja' || window.currentLanguage === undefined)) {
                const readingEl = document.createElement("span");
                readingEl.className = "reading";
                readingEl.textContent = word.reading;
                wordEl.appendChild(readingEl);
            }

            const posBgEl = document.createElement("span");
            posBgEl.className = "pos-bg";
            // 英文的词性底色透明
            if (window.currentLanguage === 'en' || word.pos === 'EN' || word.pos === 'Punctuation') {
                posBgEl.style.backgroundColor = 'transparent';
            } else {
                posBgEl.style.backgroundColor = posColors[word.pos] || posColors["その他"];
            }

            const surfaceEl = document.createElement("span");
            surfaceEl.className = "surface";
            surfaceEl.textContent = word.surface;
            posBgEl.appendChild(surfaceEl);

            wordEl.appendChild(posBgEl);
            wordsEl.appendChild(wordEl);
        });
    }

    // 2. Update Translation and Notes (Match Python structure)

        // Simple markdown parser for JS side (client-side matching Python)

        function simpleMarkdown(text) {
            if (!text) return "";
            let html = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
            // 先处理代码和标记，避免符号冲突
            html = html.replace(/`(.*?)`/g, '<span class="md-code">$1</span>');
            html = html.replace(/==(.*?)==/g, '<span class="md-highlight">$1</span>');
            html = html.replace(/\*\*(.*?)\*\*/g, '<span class="md-bold">$1</span>');
            html = html.replace(/\*(.*?)\*/g, '<span class="md-italic">$1</span>');
            html = html.replace(/__(.*?)__/g, '<u>$1</u>');
            return html;
        }

    

        // 查找或创建翻译笔记容器

        let translationBox = card.querySelector('.subtitle-translation-box');

    

        // 移除旧的单独translation元素（如果存在）

        const oldTranslationEl = card.querySelector('.subtitle-translation:not(.subtitle-translation-box .subtitle-translation)');

        if (oldTranslationEl && !translationBox) {

            oldTranslationEl.remove();

        }

    

        // 如果没有容器，创建它

        if (!translationBox) {

            translationBox = document.createElement('div');

            translationBox.className = 'subtitle-translation-box';

            card.appendChild(translationBox);

        }

    

        // 更新翻译

        let translationEl = translationBox.querySelector('.subtitle-translation');

        if (!translationEl) {

            translationEl = document.createElement('div');

            translationEl.className = 'subtitle-translation';

            translationBox.appendChild(translationEl);

        }

        if (line.translation) {

            translationEl.innerHTML = simpleMarkdown(line.translation);

        } else {

            translationEl.innerHTML = '';

        }

    

        // 更新笔记

        let notesEl = translationBox.querySelector('.subtitle-notes');

        if (line.notes) {

            if (!notesEl) {

                notesEl = document.createElement('div');

                notesEl.className = 'subtitle-notes';

                translationBox.appendChild(notesEl);

            }

            // 清空并重新生成笔记行

            notesEl.innerHTML = '';

            const noteLines = line.notes.split('\n');

            noteLines.forEach(noteLine => {

                if (noteLine.trim()) {

                    const noteLineEl = document.createElement('div');

                    noteLineEl.className = 'note-line';

                    noteLineEl.innerHTML = simpleMarkdown(noteLine);

                    notesEl.appendChild(noteLineEl);

                }

            });

        } else {

            // 如果没有笔记，移除notes元素

            if (notesEl) {

                notesEl.remove();

            }

        }

    

        // 如果翻译和笔记都没有，移除整个容器

        if (!line.translation && !line.notes) {

            if (translationBox) {

                translationBox.remove();

            }

        }
}



// 检测用户滚动
const handleUserScroll = () => {
    if (ignoreNextScroll) return; // 如果是程序触发的滚动，忽略

    if (autoScrollEnabled) {
        autoScrollEnabled = false;
        userScrolling = true;

        // 清除之前的超时
        clearTimeout(scrollTimeout);

        // 1秒后恢复自动滚动
        scrollTimeout = setTimeout(() => {
            autoScrollEnabled = true;
            userScrolling = false;
        }, SCROLL_LOCK_TIME);
    }
};

// 各种滚动事件监听
function initGlobalScrollListeners() {
    if (!subtitlesContainer) return;

    subtitlesContainer.addEventListener("scroll", () => {
        handleUserScroll();
    }, { passive: true });

    subtitlesContainer.addEventListener("wheel", () => {
        handleUserScroll();
    }, { passive: true });

    subtitlesContainer.addEventListener("touchmove", () => {
        handleUserScroll();
    }, { passive: true });

    subtitlesContainer.addEventListener("touchend", () => {
        handleUserScroll();
    }, { passive: true });
}

// Sidebar Scroll Listener - Manual Resume Logic
if (drawerPanel) {
    drawerPanel.addEventListener('scroll', () => {
        if (activeOutline) {
            userScrollingSidebar = true;
        }
    }, { passive: true });
}

// Toggle Focus Mode (Resume Auto-scroll)
function updateCachedCards() {
    cachedCards = Array.from(document.querySelectorAll(".subtitle-card"));
}

// 切换复读模式
function toggleRepeatMode() {
    isRepeatMode = !isRepeatMode;
    repeatBtn.classList.toggle('active', isRepeatMode);

    const repeatBadge = document.getElementById('repeat-timer-badge');

    if (isRepeatMode) {
        // 开启复读模式
        if (repeatBadge) repeatBadge.style.display = 'block';

        // 默认将当前播放时间设置为开始点
        const hasMedia = mediaEngine.hasMedia();
        repeatStart = hasMedia ? mediaEngine.getCurrentTime() * 1000 : 0;
        repeatEnd = hasMedia ? mediaEngine.getDuration() * 1000 : 0;
        updateRepeatInfo();
    } else {
        // 关闭复读模式
        if (repeatBadge) repeatBadge.style.display = 'none';

        // 清除所有卡片的repeat-mode类
        cachedCards.forEach(card => card.classList.remove('repeat-mode'));
    }
}

// 更新复读信息
function updateRepeatInfo() {
    // 使用新版 Footer 中的 Badge 元素
    const repeatBadge = document.getElementById('repeat-timer-badge');
    // 因为HTML结构变化，直接在Badge内查找span
    const repeatStartEl = repeatBadge ? repeatBadge.querySelector('#repeat-start') : null;
    const repeatEndEl = repeatBadge ? repeatBadge.querySelector('#repeat-end') : null;

    if (repeatBadge && repeatStartEl && repeatEndEl) {
        // 格式化时间
        const formatTime = (seconds) => {
            const mins = Math.floor(seconds / 60);
            const secs = Math.floor(seconds % 60);
            return mins.toString().padStart(2, "0") + ":" + secs.toString().padStart(2, "0");
        };

        repeatStartEl.textContent = formatTime(repeatStart / 1000);
        repeatEndEl.textContent = formatTime(repeatEnd / 1000);
    }
}

// 设置复读区间
function setRepeatInterval(start, end, cardIndex) {
    // 1. 设定区间
    repeatStart = start;
    repeatEnd = end;
    repeatCardIndex = cardIndex;

    _log(`[复读模式] 设置AB点: A=${(start/1000).toFixed(2)}s, B=${(end/1000).toFixed(2)}s, 卡片索引=${cardIndex}`);
    _log(`[复读模式] 时长: ${((end-start)/1000).toFixed(2)}s`);

    updateRepeatInfo();

    // 2.【关键】立即改变当前媒体的进度 (不要等待！)
    if (mediaEngine.hasMedia()) {
        // 转换为秒
        mediaEngine.setCurrentTime(start / 1000);

        // 3.【关键】立即强制开始播放 (接管播放状态)
        mediaEngine.play();

        // 4.【关键】清除之前的高亮状态
        if (lastActiveLineIndex !== -1 && cachedCards[lastActiveLineIndex]) {
            cachedCards[lastActiveLineIndex].classList.remove("active");
            const activeWords = cachedCards[lastActiveLineIndex].querySelectorAll(".word.active");
            activeWords.forEach(w => w.classList.remove("active"));
        }

        // 5.【优化】不立即调用updateSubtitleHighlight，避免重复滚动
        // 让自然的媒体更新流程来处理高亮和滚动，这样更平滑
        // 媒体引擎会在时间更新时自动触发高亮更新
    }

    // 6. 添加repeat-mode类到对应卡片
    cachedCards.forEach((card, index) => {
        if (index === cardIndex) {
            card.classList.add('repeat-mode');
        } else {
            card.classList.remove('repeat-mode');
        }
    });
}

// 智能滚动逻辑封装
// ============================================================

// === 过渡期 window 挂载（Phase 5 保留，Phase 7 删除 shared/ 后移除）===
// window.allOriginalCards 已在上方声明处挂载（对应原行 2086）
window.initCards = initCards;
window.initSubtitles = initSubtitles;
window.updateCardDOM = updateCardDOM;
window.formatTime = formatTime;
window.initGlobalScrollListeners = initGlobalScrollListeners;
window.toggleRepeatMode = toggleRepeatMode;
window.setRepeatInterval = setRepeatInterval;
