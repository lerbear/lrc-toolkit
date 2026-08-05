import { AppState, _log } from '../../shared/state.js';
// ============================================================
// card-management.js — 懒加载 / 卡片管理
// ============================================================
// 源自: src/shared/player-app.js
// DOMAIN: Lazy Loading/Card Management(2074-2795)
// 拆分策略: var + window 挂载过渡（Phase 5 保留，Phase 7 删除 shared/ 后改为 ES module export）
// 依赖: state.js (AppState 裸变量), subtitle-render.js (window._renderSubtitleCards), shared/utils.js (formatTime)
// ============================================================

import { formatTime } from '../../shared/utils.js';
import { BATCH_SIZE, MAX_CARDS, SCROLL_LOCK_TIME, posColors } from '../../shared/constants.js';


// DOMAIN: Lazy Loading / Card Management (懒加载 / 卡片管理)
// ============================================================
function initCards() {
    window.subtitlesContainer = document.getElementById('subtitles-container');
    if (!window.subtitlesContainer) {
        return;
    }

    let allCards = Array.from(window.subtitlesContainer.querySelectorAll(".subtitle-card"));

    // Store the original unfiltered cards for reference (only store once)
    if (!window.allOriginalCards) {
        window.allOriginalCards = allCards;
    } else {
        // Use the stored original cards for filtering
        allCards = window.allOriginalCards;
    }

    // Filter cards if in chapter filter mode
    if (AppState.filteredChapterIndex >= 0 && allCards.length > 0) {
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
                const duration = window.mediaEngine ? window.mediaEngine.getDuration() : 0;
                cardEndTime = AppState.chapterEndTime > 0 ? AppState.chapterEndTime : duration;
            }

            // Check if card overlaps with filtered chapter
            return window.isInFilteredChapter(cardStartTime, cardEndTime);
        });
    }

    AppState.allCardElements = allCards;

    // cachedCards must reference the filtered dataset for display
    AppState.cachedCards = AppState.allCardElements;

    // 2. Optimization: Populate vocabPrototypeMap from existing elements
    // (Must do this BEFORE detaching, or iterate the array, because querySelectorAll won't find detached nodes)
    AppState.vocabPrototypeMap.clear();
    AppState.allCardElements.forEach(card => {
        const vocabs = card.querySelectorAll('.word.ai-vocab');
        vocabs.forEach(el => {
            const proto = el.getAttribute('data-prototype');
            if (proto) {
                if (!AppState.vocabPrototypeMap.has(proto)) AppState.vocabPrototypeMap.set(proto, []);
                AppState.vocabPrototypeMap.get(proto).push(el);
            }
        });
    });

    // 3. Clear Container for Progressive Rendering
    if (AppState.allCardElements.length > 0) {
        // Keep the container height for a moment? No, we want to rebuild.
        window.subtitlesContainer.innerHTML = '';
        AppState.renderedEndIndex = 0;

        // 4. Initial Render
        renderNextBatch();

        // 5. Setup Intersection Observer
        setupIntersectionObserver();
    }
}

// --- Lazy Loading Helper Functions ---

function renderNextBatch() {
    if (AppState.renderedEndIndex >= AppState.allCardElements.length) return;

    const fragment = document.createDocumentFragment();
    const endIndex = Math.min(AppState.renderedEndIndex + BATCH_SIZE, AppState.allCardElements.length);

    for (let i = AppState.renderedEndIndex; i < endIndex; i++) {
        fragment.appendChild(AppState.allCardElements[i]);
    }
    AppState.renderedEndIndex = endIndex;

    // Remove old sentinel if it exists inside container (though we usually append it at end)
    if (AppState.scrollSentinel) AppState.scrollSentinel.remove();

    // Append new items
    window.subtitlesContainer.appendChild(fragment);

    // DOM回收：只在元素数量远超过MAX_CARDS时才回收
    // 并且确保不会删除当前播放的卡片
    const currentCards = window.subtitlesContainer.querySelectorAll('.subtitle-card');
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
    if (AppState.renderedEndIndex < AppState.allCardElements.length) {
        AppState.scrollSentinel = document.createElement('div');
        AppState.scrollSentinel.className = 'scroll-sentinel';
        AppState.scrollSentinel.style.height = '20px'; // Give it some height to hit intersection
        AppState.scrollSentinel.style.width = '100%';
        window.subtitlesContainer.appendChild(AppState.scrollSentinel);

        if (AppState.observer) AppState.observer.observe(AppState.scrollSentinel);
    }
}

function setupIntersectionObserver() {
    if (AppState.observer) {
        AppState.observer.disconnect();
    }

    AppState.observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                renderNextBatch();
            }
        });
    }, {
        root: window.subtitlesContainer,
        rootMargin: '400px' // Preload well in advance
    });

    if (AppState.scrollSentinel) AppState.observer.observe(AppState.scrollSentinel);
}

function renderUntilIndex(index) {
    // Synchronously render until the index is covered
    while (AppState.renderedEndIndex <= index && AppState.renderedEndIndex < AppState.allCardElements.length) {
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

            if (AppState.isRepeatMode) {
                const endTime = (lineIndex < AppState.subtitlesData.length - 1) ?
                    AppState.subtitlesData[lineIndex + 1].timestamp :
                    (window.mediaEngine.getDuration() || 0) * 1000;
                setRepeatInterval(timestamp, endTime, lineIndex);
            } else {
                AppState.autoScrollEnabled = true;
                AppState.userScrolling = false;
                if (window.mediaEngine && window.mediaEngine.hasMedia()) {
                    window.mediaEngine.setCurrentTime(timestamp / 1000);
                    window.mediaEngine.play();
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
            const line = AppState.subtitlesData[lineIndex];
            const speaker = line.speaker || '-';

            if (AppState.isRepeatMode) {
                const endTime = (lineIndex < AppState.subtitlesData.length - 1) ?
                    AppState.subtitlesData[lineIndex + 1].timestamp :
                    (window.mediaEngine.getDuration() || 0) * 1000;
                setRepeatInterval(timestamp, endTime, lineIndex);
            } else {
                // Check if this card's speaker is filtered out
                if (AppState.filterState.selectedSpeakers && !AppState.filterState.selectedSpeakers.has(speaker) && !AppState.isSpeakerMaskMode) {
                    // Find next visible card in cachedCards (important for chapter filter mode)
                    let foundInCached = false;
                    let currentCardIndex = -1;

                    // First, find the current card's index in cachedCards
                    for (let i = 0; i < AppState.cachedCards.length; i++) {
                        if (parseInt(AppState.cachedCards[i].getAttribute('data-timestamp')) === timestamp) {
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
                            chapterRange: `${AppState.chapterStartTime.toFixed(2)}s - ${AppState.chapterEndTime.toFixed(2)}s`,
                            cachedCardsTimestamps: Array.from(AppState.cachedCards).map(c => {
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
                    while (nextCardIndex < AppState.cachedCards.length) {
                        const nextCard = AppState.cachedCards[nextCardIndex];
                        const nextCardTime = parseInt(nextCard.getAttribute('data-timestamp'));

                        // Find the corresponding line in subtitlesData to get speaker info
                        const nextLine = AppState.subtitlesData.find(line => line.timestamp === nextCardTime);
                        if (nextLine) {
                            const nextSpk = nextLine.speaker || '-';
                            if (AppState.filterState.selectedSpeakers.has(nextSpk)) {
                                // Found visible card in cachedCards
                                _log(`[说话人筛选] 跳过被筛选的卡片，跳转到cachedCards索引 ${nextCardIndex}`);
                                window.mediaEngine.setCurrentTime(nextCardTime / 1000);
                                window.mediaEngine.play();
                                return;
                            }
                        }
                        nextCardIndex++;
                    }

                    // No visible card found in cachedCards
                    _log('[说话人筛选] 没有找到可见的卡片', {
                        currentCardIndex: currentCardIndex,
                        foundInCached: foundInCached,
                        cachedCardsLength: AppState.cachedCards.length,
                        allCachedCards: Array.from(AppState.cachedCards).map(c => {
                            const cardTime = parseInt(c.getAttribute('data-timestamp'));
                            const cardLine = AppState.subtitlesData.find(line => line.timestamp === cardTime);
                            return {
                                timestamp: cardTime,
                                timeSec: (cardTime / 1000).toFixed(2),
                                speaker: cardLine ? cardLine.speaker : 'N/A',
                                isVisible: cardLine && AppState.filterState.selectedSpeakers ? AppState.filterState.selectedSpeakers.has(cardLine.speaker) : 'N/A'
                            };
                        })
                    });
                    return;
                }

                // Ordinary mode: scroll and play
                AppState.autoScrollEnabled = true;
                AppState.userScrolling = false;

                // In filter mode, find the correct index in filtered cards
                let scrollIndex = lineIndex;
                if (AppState.filteredChapterIndex >= 0) {
                    // Find the card in cachedCards that matches the timestamp
                    for (let i = 0; i < AppState.cachedCards.length; i++) {
                        const cardTime = parseInt(AppState.cachedCards[i].getAttribute('data-timestamp'));
                        if (cardTime === timestamp) {
                            scrollIndex = i;
                            break;
                        }
                    }
                }

                window.scrollToCard(scrollIndex, true);
                if (window.mediaEngine && window.mediaEngine.hasMedia()) {
                    window.mediaEngine.setCurrentTime(timestamp / 1000);
                    window.mediaEngine.play();
                }
            }
        }
    });

    // 2. Hover Handling (Tooltip & Highlight)
    container.addEventListener('mouseover', function (e) {
        const vocabEl = e.target.closest('.ai-vocab');
        if (vocabEl) {
            window.showTooltip(vocabEl);
            window.highlightSameWords(vocabEl, true);
        }
    });

    container.addEventListener('mouseout', function (e) {
        const vocabEl = e.target.closest('.ai-vocab');
        if (vocabEl) {
            window.hideTooltip();
            window.highlightSameWords(vocabEl, false);
        }
    });

    // 3. Double Click (Edit)
    container.addEventListener('dblclick', function (e) {
        const cardEl = e.target.closest('.subtitle-card');
        if (cardEl) {
            window.toggleEditMode(cardEl);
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

    const line = AppState.subtitlesData[lineIndex];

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
    if (AppState.ignoreNextScroll) return; // 如果是程序触发的滚动，忽略

    if (AppState.autoScrollEnabled) {
        AppState.autoScrollEnabled = false;
        AppState.userScrolling = true;

        // 清除之前的超时
        clearTimeout(AppState.scrollTimeout);

        // 1秒后恢复自动滚动
        AppState.scrollTimeout = setTimeout(() => {
            AppState.autoScrollEnabled = true;
            AppState.userScrolling = false;
        }, SCROLL_LOCK_TIME);
    }
};

// 各种滚动事件监听
function initGlobalScrollListeners() {
    if (!window.subtitlesContainer) return;

    window.subtitlesContainer.addEventListener("scroll", () => {
        handleUserScroll();
    }, { passive: true });

    window.subtitlesContainer.addEventListener("wheel", () => {
        handleUserScroll();
    }, { passive: true });

    window.subtitlesContainer.addEventListener("touchmove", () => {
        handleUserScroll();
    }, { passive: true });

    window.subtitlesContainer.addEventListener("touchend", () => {
        handleUserScroll();
    }, { passive: true });
}

// Sidebar Scroll Listener - Manual Resume Logic
if (window.drawerPanel) {
    window.drawerPanel.addEventListener('scroll', () => {
        if (window.activeOutline) {
            AppState.userScrollingSidebar = true;
        }
    }, { passive: true });
}

// Toggle Focus Mode (Resume Auto-scroll)
function updateCachedCards() {
    AppState.cachedCards = Array.from(document.querySelectorAll(".subtitle-card"));
}

// 切换复读模式
function toggleRepeatMode() {
    AppState.isRepeatMode = !AppState.isRepeatMode;
    window.repeatBtn.classList.toggle('active', AppState.isRepeatMode);

    const repeatBadge = document.getElementById('repeat-timer-badge');

    if (AppState.isRepeatMode) {
        // 开启复读模式
        if (repeatBadge) repeatBadge.style.display = 'block';

        // 默认将当前播放时间设置为开始点
        const hasMedia = window.mediaEngine.hasMedia();
        AppState.repeatStart = hasMedia ? window.mediaEngine.getCurrentTime() * 1000 : 0;
        AppState.repeatEnd = hasMedia ? window.mediaEngine.getDuration() * 1000 : 0;
        updateRepeatInfo();
    } else {
        // 关闭复读模式
        if (repeatBadge) repeatBadge.style.display = 'none';

        // 清除所有卡片的repeat-mode类
        AppState.cachedCards.forEach(card => card.classList.remove('repeat-mode'));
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

        repeatStartEl.textContent = formatTime(AppState.repeatStart / 1000);
        repeatEndEl.textContent = formatTime(AppState.repeatEnd / 1000);
    }
}

// 设置复读区间
function setRepeatInterval(start, end, cardIndex) {
    // 1. 设定区间
    AppState.repeatStart = start;
    AppState.repeatEnd = end;
    AppState.repeatCardIndex = cardIndex;

    _log(`[复读模式] 设置AB点: A=${(start/1000).toFixed(2)}s, B=${(end/1000).toFixed(2)}s, 卡片索引=${cardIndex}`);
    _log(`[复读模式] 时长: ${((end-start)/1000).toFixed(2)}s`);

    updateRepeatInfo();

    // 2.【关键】立即改变当前媒体的进度 (不要等待！)
    if (window.mediaEngine.hasMedia()) {
        // 转换为秒
        window.mediaEngine.setCurrentTime(start / 1000);

        // 3.【关键】立即强制开始播放 (接管播放状态)
        window.mediaEngine.play();

        // 4.【关键】清除之前的高亮状态
        if (AppState.lastActiveLineIndex !== -1 && AppState.cachedCards[AppState.lastActiveLineIndex]) {
            AppState.cachedCards[AppState.lastActiveLineIndex].classList.remove("active");
            const activeWords = AppState.cachedCards[AppState.lastActiveLineIndex].querySelectorAll(".word.active");
            activeWords.forEach(w => w.classList.remove("active"));
        }

        // 5.【优化】不立即调用updateSubtitleHighlight，避免重复滚动
        // 让自然的媒体更新流程来处理高亮和滚动，这样更平滑
        // 媒体引擎会在时间更新时自动触发高亮更新
    }

    // 6. 添加repeat-mode类到对应卡片
    AppState.cachedCards.forEach((card, index) => {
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
