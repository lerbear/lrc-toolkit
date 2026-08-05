import { AppConstants, AppState, _log } from './state.js';
// ============================================================
// study-list.js - 生词列表模块（从 shared/study-list.js 迁移）
// ============================================================
// 依赖: shared/state.js (AppConstants, _log)
// 依赖: app.js (scrollToCard, escapeRegExp, applySearchFilter, mediaEngine, etc.)
// ============================================================



const MAX_STUDYLIST_ITEMS = AppConstants.MAX_STUDYLIST_ITEMS;
const STUDYLIST_BATCH_SIZE = AppConstants.STUDYLIST_BATCH_SIZE;

function generateStudyList() {
    const container = document.getElementById('study-list');
    if (!container || !AppState.subtitlesData) return;
    container.innerHTML = '';

    let allItems = [];
    AppState.subtitlesData.forEach((line, lineIdx) => {
        if (line.words) {
            line.words.forEach(word => {
                if (word.is_vocab) {
                    allItems.push({
                        ...word,
                        lineIdx: lineIdx,
                        lineText: line.text,
                        lineTranslation: line.translation,
                        timestamp: line.timestamp
                    });
                }
            });
        }
    });

    const seenKeys = new Set();
    AppState.studylistFilteredItems = [];
    allItems.forEach(item => {
        const key = `${item.vocab_prototype || item.surface}_${item.lineIdx}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);

        const typeMatch = AppState.filterState.type.size === 0 || AppState.filterState.type.has(item.vocab_type);
        const levelMatch = AppState.filterState.level.size === 0 || AppState.filterState.level.has(item.vocab_level);
        const bookmarkMatch = !AppState.filterState.bookmarked || (window.Wordbook && window.Wordbook.isBookmarked(item.vocab_prototype || item.surface));

        if (!typeMatch || !levelMatch) {
            _log(`词汇被过滤: ${item.vocab_prototype || item.surface}, type=${item.vocab_type}, level=${item.vocab_level}, typeMatch=${typeMatch}, levelMatch=${levelMatch}`);
        }

        if (typeMatch && levelMatch && bookmarkMatch) AppState.studylistFilteredItems.push(item);
    });

    _log(`Studylist数据收集完成: 总共${allItems.length}个词汇, 去重后${AppState.studylistFilteredItems.length}个词汇`);

    const stats = { global: {}, byLevel: {}, byType: {} };
    const seenStatsKeys = new Set();
    allItems.forEach(item => {
        const key = `${item.vocab_prototype || item.surface}_${item.lineIdx}`;
        if (seenStatsKeys.has(key)) return;
        seenStatsKeys.add(key);

        const proto = item.vocab_prototype || item.surface;
        if (!proto) return;

        const vType = item.vocab_type || 'word';
        const vLevel = item.vocab_level || 'unknown';

        stats.global[proto] = (stats.global[proto] || 0) + 1;

        if (!stats.byLevel[vLevel]) stats.byLevel[vLevel] = {};
        stats.byLevel[vLevel][proto] = (stats.byLevel[vLevel][proto] || 0) + 1;

        if (!stats.byType[vType]) stats.byType[vType] = {};
        stats.byType[vType][proto] = (stats.byType[vType][proto] || 0) + 1;
    });
    window.studylistStats = stats;

    if (AppState.studylistFilteredItems.length === 0) {
        container.innerHTML = '<div style="padding:40px 20px; text-align:center; color:#9ca3af; font-size:13px;">没有找到符合条件的知识点</div>';
        return;
    }

    AppState.studylistRenderedCount = 0;
    renderStudyListBatch(container);

    setupStudylistObserver(container);

    if (!window.searchSuggestionsInitialized) {
        initSearchSuggestions();
        window.searchSuggestionsInitialized = true;
    }
}

function renderStudyListBatch(container) {
    _log(`renderStudyListBatch被调用: studylistRenderedCount=${AppState.studylistRenderedCount}, studylistFilteredItems.length=${AppState.studylistFilteredItems.length}`);

    if (AppState.studylistRenderedCount >= AppState.studylistFilteredItems.length) {
        _log('renderStudyListBatch提前返回：已渲染所有词汇');
        return;
    }

    const endIndex = Math.min(AppState.studylistRenderedCount + STUDYLIST_BATCH_SIZE, AppState.studylistFilteredItems.length);

    for (let i = AppState.studylistRenderedCount; i < endIndex; i++) {
        try {
            const item = AppState.studylistFilteredItems[i];
            const el = createStudyItem(item, i);
            container.appendChild(el);
        } catch (e) {
            console.error(`渲染词汇 ${i} 时出错:`, e);
            console.error('词汇数据:', AppState.studylistFilteredItems[i]);
        }
    }

    const prevCount = AppState.studylistRenderedCount;
    AppState.studylistRenderedCount = endIndex;

    _log(`Studylist本次渲染完成: 本次渲染${endIndex - prevCount}条词汇, 最后渲染的词汇: ${AppState.studylistFilteredItems[endIndex - 1]?.vocab_prototype || AppState.studylistFilteredItems[endIndex - 1]?.surface || '未知'}`);

    const items = container.querySelectorAll('.study-item');
    if (!AppState.isSearching && items.length > MAX_STUDYLIST_ITEMS + 100) {
        const toRemove = items.length - MAX_STUDYLIST_ITEMS;
        for (let i = 0; i < toRemove; i++) {
            if (items[i] && !items[i].classList.contains('studylist-sentinel')) {
                items[i].remove();
            }
        }
    }

    const currentItems = container.querySelectorAll('.study-item');
    _log(`Studylist: 已渲染${AppState.studylistRenderedCount}/${AppState.studylistFilteredItems.length}条, 保留${currentItems.length}个DOM元素, 估计内存占用${(currentItems.length * 0.1).toFixed(1)}MB, 搜索模式=${AppState.isSearching}`);

    if (AppState.studylistSentinel) {
        AppState.studylistSentinel.remove();
    }

    if (AppState.studylistRenderedCount < AppState.studylistFilteredItems.length) {
        AppState.studylistSentinel = document.createElement('div');
        AppState.studylistSentinel.className = 'studylist-sentinel';
        AppState.studylistSentinel.style.height = '20px';
        AppState.studylistSentinel.style.width = '100%';
        AppState.studylistSentinel.style.marginTop = '10px';
        container.appendChild(AppState.studylistSentinel);

        if (AppState.studylistObserver) {
            AppState.studylistObserver.observe(AppState.studylistSentinel);
        }
    }

    if (AppState.currentSearchQuery) {
        window.applySearchFilter(container, AppState.currentSearchQuery);
    }
}

function createStudyItem(item, index) {
    try {
        const el = document.createElement('div');
        el.className = 'outline-item study-item';
        el.setAttribute('data-line-idx', item.lineIdx);

        const displayWord = item.vocab_prototype || item.surface || '未知词汇';
        const reading = item.vocab_reading || item.reading || '';
        const shouldShowReading = reading && reading !== displayWord;
        const displayReading = shouldShowReading ? `<span style="font-weight:normal; color:#666; margin-left:6px; font-size: 0.9em;">${reading}</span>` : '';

        let contextHtml = '';
        if (item.lineText) {
            const targetWord = item.vocab_orig_text || item.surface || '';
            if (targetWord) {
                try {
                    const safeText = item.lineText.replace(/</g, "&lt;").replace(/>/g, "&gt;");
                    const regex = new RegExp(window.escapeRegExp(targetWord), 'gi');
                    contextHtml = safeText.replace(regex, `<b style="color:#2563eb; background:rgba(37,99,235,0.1); padding:0 2px; border-radius:2px;">$&</b>`);
                } catch (e) {
                    console.error('上下文高亮失败:', e);
                    contextHtml = item.lineText.replace(/</g, "&lt;").replace(/>/g, "&gt;");
                }
            } else {
                contextHtml = item.lineText.replace(/</g, "&lt;").replace(/>/g, "&gt;");
            }
        }

        const level = item.vocab_level || '';
        const type = item.vocab_type || 'word';
        const typeLabels = {
            'word': '单词',
            'phrase': '词组',
            'structure': '语法',
            'grammar': '语法'
        };
        const typeLabel = typeLabels[type] || type;
        const meaning = (item.vocab_meaning || '暂无释义').replace(/\r?\n/g, '<br>');

        // 收藏状态
        const isBookmarked = window.Wordbook && window.Wordbook.isBookmarked(displayWord);
        const bookmarkClass = isBookmarked ? 'bookmarked' : '';
        const bookmarkFill = isBookmarked ? 'currentColor' : 'none';

        el.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px;">
                <div style="font-weight: 600; font-size: 15px; color: #1f2937;">
                    ${displayWord}${displayReading}
                </div>
                <div style="display: flex; gap: 4px; align-items: center;">
                    <span style="font-size: 10px; padding: 2px 6px; border-radius: 10px; background-color: #e0e7ff; color: #4f46e5; font-weight: 600;">${typeLabel}</span>
                    ${level ? `<span style="font-size: 10px; padding: 2px 6px; border-radius: 10px; background-color: #f3f4f6; color: #6b7280; font-weight: 600;">${level}</span>` : ''}
                    <button class="study-bookmark-btn ${bookmarkClass}" data-word="${displayWord}" title="${isBookmarked ? '取消收藏' : '收藏'}">
                        <svg viewBox="0 0 24 24" width="16" height="16" stroke="#f59e0b" stroke-width="2" fill="${bookmarkFill}" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
                        </svg>
                    </button>
                </div>
            </div>
            <div style="font-size: 13px; color: #4b5563; margin-bottom: 6px; line-height: 1.4;">
                ${meaning}
            </div>
            <div style="font-size: 11px; color: #9ca3af; display: flex; gap: 8px; align-items: flex-start; padding-top: 6px; border-top: 1px dashed #f3f4f6;">
                <span style="font-family: monospace; opacity: 0.7;">#${item.lineIdx + 1}</span>
                <div style="flex: 1; line-height: 1.4; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;">
                    ${contextHtml}
                </div>
            </div>
        `;

        // 书签按钮事件（CSP 兼容：不使用 onclick）
        const bookmarkBtn = el.querySelector('.study-bookmark-btn');
        if (bookmarkBtn) {
            bookmarkBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleStudyBookmark(bookmarkBtn, displayWord);
            });
        }

        el.addEventListener('click', (e) => {
            // 忽略书签按钮的点击
            if (e.target.closest('.study-bookmark-btn')) return;

            let scrollIndex = item.lineIdx;
            if (AppState.filteredChapterIndex >= 0) {
                for (let i = 0; i < AppState.cachedCards.length; i++) {
                    const cardTime = parseInt(AppState.cachedCards[i].getAttribute('data-timestamp'));
                    if (cardTime === item.timestamp) {
                        scrollIndex = i;
                        break;
                    }
                }
            }

            window.scrollToCard(scrollIndex, true);
            if (window.mediaEngine) {
                window.mediaEngine.setCurrentTime(item.timestamp / 1000);
                window.mediaEngine.play();
            }
        });

        return el;
    } catch (e) {
        console.error(`创建词汇元素失败 (索引${index}):`, e);
        console.error('词汇数据:', item);
        const errorEl = document.createElement('div');
        errorEl.className = 'outline-item study-item';
        errorEl.style.padding = '10px';
        errorEl.style.color = 'red';
        errorEl.textContent = `词汇渲染失败: ${item.vocab_prototype || item.surface || '未知'}`;
        return errorEl;
    }
}

function setupStudylistObserver(container) {
    if (AppState.studylistObserver) {
        AppState.studylistObserver.disconnect();
    }

    const tabContent = container.closest('.tab-content');
    _log(`容器信息: studylist高度=${container.clientHeight}, studylist滚动高度=${container.scrollHeight}, tab-content高度=${tabContent ? tabContent.clientHeight : 'N/A'}`);

    if (container.clientHeight === 0) {
        _log('容器高度为0，使用MutationObserver监听容器尺寸变化');

        const resizeObserver = new MutationObserver((mutations) => {
            const newHeight = container.clientHeight;
            const newScrollHeight = container.scrollHeight;
            _log(`容器尺寸变化: studylist高度=${newHeight}, studylist滚动高度=${newScrollHeight}`);

            if (newHeight > 0 && newScrollHeight > 0) {
                _log('容器有高度了，设置scroll事件监听器');
                resizeObserver.disconnect();
                setupScrollListener(container);
            }
        });

        resizeObserver.observe(container, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['style', 'class']
        });

        if (tabContent) {
            resizeObserver.observe(tabContent, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['style', 'class']
            });
        }

        _log('MutationObserver已设置');
        return;
    }

    setupScrollListener(container);
}

function setupScrollListener(container) {
    _log('设置scroll事件监听器');

    const scrollContainer = container.closest('.tab-content');
    if (!scrollContainer) {
        console.error('找不到滚动容器（tab-content）');
        return;
    }

    _log(`滚动容器: tab-content, 高度=${scrollContainer.clientHeight}, 滚动高度=${scrollContainer.scrollHeight}`);

    if (scrollContainer._scrollHandler) {
        scrollContainer.removeEventListener('scroll', scrollContainer._scrollHandler);
    }

    scrollContainer._scrollHandler = function () {
        const scrollTop = scrollContainer.scrollTop;
        const scrollHeight = scrollContainer.scrollHeight;
        const clientHeight = scrollContainer.clientHeight;

        if (scrollHeight - scrollTop - clientHeight < 200) {
            _log('触发加载更多词汇');
            renderStudyListBatch(container);
        }
    };

    scrollContainer.addEventListener('scroll', scrollContainer._scrollHandler, { passive: true });
    _log('Scroll事件监听器已添加');
}

var toggleSearchBox = function (tabName) {
    const boxId = tabName === 'outline' ? 'outline-search-box' : 'study-search-box';
    const box = document.getElementById(boxId);
    if (box) {
        box.classList.toggle('open');
        if (box.classList.contains('open')) {
            const input = box.querySelector('input');
            if (input) input.focus();
        }
    }
};

var toggleFilterSection = function () {
    const section = document.querySelector('.filter-section');
    if (section) {
        section.classList.toggle('open');
    }
};

var toggleFocusMode = function (btn, tabName) {
    AppState.focusState[tabName] = !AppState.focusState[tabName];
    if (AppState.focusState[tabName]) {
        btn.classList.add('active');
        AppState.userScrollingSidebar = false;

        if (tabName === 'study' && AppState.lastActiveLineIndex !== -1) {
            let studyIndex = -1;
            for (let i = 0; i < AppState.studylistFilteredItems.length; i++) {
                if (AppState.studylistFilteredItems[i].lineIdx === AppState.lastActiveLineIndex) {
                    studyIndex = i;
                    break;
                }
            }

            if (studyIndex >= 0) {
                renderStudyListUntilIndex(studyIndex + 20);

                setTimeout(() => {
                    const studyItems = document.querySelectorAll(`.study-item[data-line-idx="${AppState.lastActiveLineIndex}"]`);
                    if (studyItems.length > 0) {
                        document.querySelectorAll('.study-item.active').forEach(el => el.classList.remove('active'));
                        studyItems.forEach(el => el.classList.add('active'));
                        syncFocusScroll();
                    }
                }, 50);
            }
        } else {
            syncFocusScroll();
        }
    } else {
        btn.classList.remove('active');
    }
};

function renderStudyListUntilIndex(targetIndex) {
    const container = document.getElementById('study-list');
    if (!container) return;

    while (AppState.studylistRenderedCount <= targetIndex && AppState.studylistRenderedCount < AppState.studylistFilteredItems.length) {
        renderStudyListBatch(container);
    }
}

function getFilteredTopWords() {
    if (!window.studylistStats) return [];

    const selectedLevels = Array.from(AppState.filterState.level);
    const selectedTypes = Array.from(AppState.filterState.type);

    let combined = {};

    if (selectedLevels.length === 0 && selectedTypes.length === 0) {
        combined = {...window.studylistStats.global};
    } else {
        if (selectedLevels.length > 0) {
            selectedLevels.forEach(level => {
                const levelData = window.studylistStats.byLevel[level] || {};
                Object.keys(levelData).forEach(word => {
                    combined[word] = (combined[word] || 0) + levelData[word];
                });
            });
        } else {
            Object.values(window.studylistStats.byLevel).forEach(levelData => {
                Object.keys(levelData).forEach(word => {
                    combined[word] = (combined[word] || 0) + levelData[word];
                });
            });
        }

        if (selectedTypes.length > 0) {
            const filtered = {};
            selectedTypes.forEach(type => {
                const typeData = window.studylistStats.byType[type] || {};
                Object.keys(typeData).forEach(word => {
                    if (combined[word]) {
                        filtered[word] = combined[word];
                    }
                });
            });
            combined = filtered;
        }
    }

    return Object.entries(combined)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([word, count]) => ({word, count}));
}

function renderSearchSuggestions(topWords) {
    const container = document.getElementById('study-search-suggestions');
    if (!container) return;

    if (topWords.length === 0) {
        container.innerHTML = '<div class="suggestion-empty">暂无词汇数据</div>';
    } else {
        container.innerHTML = topWords.map(({word, count}) => `
            <div class="suggestion-item" data-suggestion-word="${word}">
                <span class="suggestion-word">${word}</span>
                <span class="suggestion-count">(${count})</span>
            </div>
        `).join('');
    }

    container.classList.remove('hidden');

    // CSP 兼容：事件委托替代 onclick
    container.querySelectorAll('.suggestion-item').forEach(item => {
        item.addEventListener('click', () => {
            const word = item.getAttribute('data-suggestion-word');
            if (word) selectSuggestionWord(word);
        });
    });
}

function showSearchSuggestions() {
    const searchInput = document.getElementById('study-search-input');
    const container = document.getElementById('study-search-suggestions');
    if (!searchInput || !container) return;

    const rect = searchInput.getBoundingClientRect();
    const wrapper = searchInput.closest('.search-input-wrapper');
    if (wrapper) {
        const wrapperRect = wrapper.getBoundingClientRect();
        container.style.top = wrapperRect.bottom + 'px';
        container.style.left = wrapperRect.left + 'px';
        container.style.width = wrapperRect.width + 'px';
    } else {
        container.style.top = rect.bottom + 'px';
        container.style.left = rect.left + 'px';
        container.style.width = rect.width + 'px';
    }

    const topWords = getFilteredTopWords();
    renderSearchSuggestions(topWords);
}

function hideSearchSuggestions() {
    const container = document.getElementById('study-search-suggestions');
    if (container) {
        container.classList.add('hidden');
    }
}

function selectSuggestionWord(word) {
    const searchInput = document.getElementById('study-search-input');
    if (searchInput) {
        searchInput.value = word;
        searchInput.dispatchEvent(new Event('input'));
        hideSearchSuggestions();
    }
}

function initSearchSuggestions() {
    const searchInput = document.getElementById('study-search-input');
    if (!searchInput) return;

    const suggestionsContainer = document.createElement('div');
    suggestionsContainer.id = 'study-search-suggestions';
    suggestionsContainer.className = 'search-suggestions hidden';
    document.body.appendChild(suggestionsContainer);

    searchInput.addEventListener('focus', showSearchSuggestions);

    searchInput.addEventListener('click', (e) => {
        e.stopPropagation();
        showSearchSuggestions();
    });

    searchInput.addEventListener('input', (e) => {
        if (!e.target.value.trim()) {
            showSearchSuggestions();
        } else {
            hideSearchSuggestions();
        }
    });

    document.addEventListener('click', (e) => {
        if (!searchInput.contains(e.target) && !suggestionsContainer.contains(e.target)) {
            hideSearchSuggestions();
        }
    });
}

const originalToggleFilterItem = toggleFilterItem;
window.toggleFilterItem = function(filterType, value) {
    originalToggleFilterItem(filterType, value);
    setTimeout(() => {
        const searchInput = document.getElementById('study-search-input');
        if (searchInput && document.activeElement === searchInput) {
            showSearchSuggestions();
        }
    }, 100);
};

const originalToggleFilterAll = toggleFilterAll;
window.toggleFilterAll = function(filterType) {
    originalToggleFilterAll(filterType);
    setTimeout(() => {
        const searchInput = document.getElementById('study-search-input');
        if (searchInput && document.activeElement === searchInput) {
            showSearchSuggestions();
        }
    }, 100);
};

function renderFilters() {
    const typeContainer = document.getElementById('filter-type-container');
    if (typeContainer) {
        typeContainer.innerHTML = '<span class="filter-label">类型</span>';

        const isAllTypes = AppState.allTypes.every(t => AppState.filterState.type.has(t));
        typeContainer.appendChild(createFilterChip('All', isAllTypes, () => toggleFilterAll('type')));

        const typeLabels = {
            'word': '单词',
            'phrase': '词组',
            'structure': '语法',
            'grammar': '语法'
        };

        AppState.allTypes.forEach(t => {
            const label = typeLabels[t] || t;
            const isActive = AppState.filterState.type.has(t);
            typeContainer.appendChild(createFilterChip(label, isActive, () => toggleFilterItem('type', t)));
        });
    }

    const levelContainer = document.getElementById('filter-level-container');
    if (levelContainer) {
        levelContainer.innerHTML = '<span class="filter-label">等级</span>';

        const isAllLevels = AppState.allLevels.every(l => AppState.filterState.level.has(l));
        levelContainer.appendChild(createFilterChip('All', isAllLevels, () => toggleFilterAll('level')));

        AppState.allLevels.forEach((l, index) => {
            const isActive = AppState.filterState.level.has(l);
            levelContainer.appendChild(createFilterChip(l, isActive, () => toggleFilterItem('level', l)));

            if (isActive) {
                document.body.classList.remove(`unmask-tag-${index}`);
            } else {
                document.body.classList.add(`unmask-tag-${index}`);
            }
        });
    }

    // 收藏筛选
    const bookmarkContainer = document.getElementById('filter-bookmark-container');
    if (bookmarkContainer) {
        bookmarkContainer.innerHTML = '<span class="filter-label">收藏</span>';
        const bookmarkChip = createFilterChip('☆ 已收藏', AppState.filterState.bookmarked, () => toggleBookmarkFilter());
        if (AppState.filterState.bookmarked) bookmarkChip.classList.add('bookmark-active');
        bookmarkContainer.appendChild(bookmarkChip);
    }

    generateStudyList();
}

function createFilterChip(label, isActive, onClick) {
    const chip = document.createElement('div');
    chip.className = `filter-chip ${isActive ? 'active' : ''}`;
    chip.innerHTML = `
        <svg class="check-icon" viewBox="0 0 24 24" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
        ${label}
    `;
    chip.onclick = onClick;
    return chip;
}

function toggleFilterAll(category) {
    const targetSet = AppState.filterState[category];
    const allItems = category === 'type' ? AppState.allTypes : AppState.allLevels;

    const isAllSelected = allItems.every(i => targetSet.has(i));

    if (isAllSelected) {
        targetSet.clear();
    } else {
        allItems.forEach(i => targetSet.add(i));
    }
    renderFilters();
}

function toggleFilterItem(category, item) {
    const targetSet = AppState.filterState[category];
    if (targetSet.has(item)) {
        targetSet.delete(item);
    } else {
        targetSet.add(item);
    }
    renderFilters();
}

var syncFocusScroll = function () {
    if (AppState.userScrollingSidebar) return;

    const activeTab = document.querySelector('.tab-content.active');
    if (!activeTab) return;

    let isEnabled = false;
    if (activeTab.id === 'tab-outline') isEnabled = AppState.focusState.outline;
    if (activeTab.id === 'tab-study') isEnabled = AppState.focusState.study;

    if (!isEnabled) return;

    let container;
    if (activeTab.id === 'tab-outline') {
        container = document.getElementById('outline-container');
    } else if (activeTab.id === 'tab-study') {
        container = document.getElementById('study-list');
    }

    if (container) {
        const activeItem = container.querySelector('.outline-item.active');
        if (activeItem) {
            const scrollParent = activeTab;
            const itemTop = activeItem.offsetTop;
            const parentHeight = scrollParent.clientHeight;
            const scrollTop = scrollParent.scrollTop;

            const itemRelativeTop = itemTop - scrollTop;
            const topThreshold = parentHeight / (activeTab.id === 'tab-outline' ? 3 : 2.5);

            const isNearBottom = scrollTop + parentHeight >= scrollParent.scrollHeight - 20;

            let targetScrollTop;
            if (itemRelativeTop > topThreshold && !isNearBottom) {
                targetScrollTop = itemTop - topThreshold;
            } else {
                targetScrollTop = scrollTop;
            }

            if (targetScrollTop !== scrollTop) {
                AppState.ignoreSidebarScroll = true;
                scrollParent.scrollTo({
                    top: Math.max(0, targetScrollTop),
                    behavior: 'smooth'
                });
                setTimeout(() => { AppState.ignoreSidebarScroll = false; }, 500);
            }
        }
    }
};

window.generateStudyList = generateStudyList;
window.renderFilters = renderFilters;

// ============================================================
// 收藏功能（单词本集成）
// ============================================================

/**
 * 切换知识点列表项的收藏状态
 */
var toggleStudyBookmark = async function(btn, word) {
    if (!window.Wordbook) return;

    const isBookmarked = window.Wordbook.isBookmarked(word);
    const svg = btn.querySelector('svg');

    if (isBookmarked) {
        await window.Wordbook.removeBookmark(word);
        btn.classList.remove('bookmarked');
        svg.setAttribute('fill', 'none');
        btn.title = '收藏';
    } else {
        // 从当前 studylist 数据中查找该词的完整信息
        const item = AppState.studylistFilteredItems.find(i => (i.vocab_prototype || i.surface) === word);
        if (!item) return;

        const mediaTitle = document.getElementById('media-title')?.textContent || '';
        const mediaType = _detectMediaType();

        await window.Wordbook.addBookmark(
            {
                word: item.vocab_prototype || item.surface,
                surface: item.surface || item.vocab_orig_text || '',
                reading: item.vocab_reading || '',
                meaning: item.vocab_meaning || '',
                level: item.vocab_level || '',
                type: item.vocab_type || 'word',
            },
            {
                mediaTitle,
                mediaType,
                timestamp: item.timestamp ?? null,
                contextSentence: item.lineText || '',
                subtitleIndex: item.lineIdx ?? null,
                screenshot: null,
            }
        );
        btn.classList.add('bookmarked');
        svg.setAttribute('fill', 'currentColor');
        btn.title = '取消收藏';
    }

    // 如果当前处于"已收藏"筛选模式，需要重新渲染列表
    if (AppState.filterState.bookmarked) {
        generateStudyList();
    }
};

/**
 * 检测当前媒体类型
 */
function _detectMediaType() {
    const stage = document.getElementById('stage');
    if (!stage) return 'text';
    const video = stage.querySelector('video');
    if (video) return 'video';
    const audio = stage.querySelector('audio');
    if (audio) return 'audio';
    return 'text';
}

/**
 * 切换"已收藏"筛选
 */
var toggleBookmarkFilter = function() {
    AppState.filterState.bookmarked = !AppState.filterState.bookmarked;
    renderFilters();
};

// 监听单词本变更事件，刷新知识点列表中的收藏状态
document.addEventListener('wordbook:changed', () => {
    // 如果当前有渲染的 studylist，刷新收藏按钮状态
    const studyItems = document.querySelectorAll('.study-item .study-bookmark-btn');
    studyItems.forEach(btn => {
        const word = btn.getAttribute('data-word');
        if (!word) return;
        const isNowBookmarked = window.Wordbook && window.Wordbook.isBookmarked(word);
        const svg = btn.querySelector('svg');
        if (isNowBookmarked) {
            btn.classList.add('bookmarked');
            btn.title = '取消收藏';
            if (svg) svg.setAttribute('fill', 'currentColor');
        } else {
            btn.classList.remove('bookmarked');
            btn.title = '收藏';
            if (svg) svg.setAttribute('fill', 'none');
        }
    });
});
// === 过渡期 window 挂载（Phase 4-6 保留，Phase 7 删除 shared/ 后移除）===
window.toggleSearchBox = toggleSearchBox;
window.toggleFilterSection = toggleFilterSection;
window.toggleFocusMode = toggleFocusMode;
window.syncFocusScroll = syncFocusScroll;
window.toggleStudyBookmark = toggleStudyBookmark;
window.toggleBookmarkFilter = toggleBookmarkFilter;
window.renderStudyListBatch = renderStudyListBatch;
