import { AppState, _log } from '../../shared/state.js';
// ============================================================
// subtitle-navigate.js — 跳转 / AB / 滚动高亮 / Drawer / Tab
// ============================================================
// 源自: src/shared/player-app.js
// DOMAIN: Scroll/Highlight(2796-3374) + toggleDrawer/switchTab(3377-3415) + setRepeatFromToolbar(3920-3947) + jumpToSentence(3948-4086) + showKeyboardIndicator(4087-4102) + updateSelectedCard(4103-4231)
// 拆分策略: var + window 挂载过渡（Phase 5 保留，Phase 7 删除 shared/ 后改为 ES module export）
// 依赖: subtitle-render.js (window._renderSubtitleCards), media-engine.js (window.mediaEngine), shared/constants.js (SCROLL_THROTTLE/RERENDER_COOLDOWN)
// ============================================================

import { SCROLL_THROTTLE, RERENDER_COOLDOWN } from '../../shared/constants.js';


// DOMAIN: Scroll / Highlight (滚动 / 高亮)
// ============================================================
function _scrollToCardElement(cardEl) {
    if (!cardEl || !window.subtitlesContainer) return;
    if (!AppState.autoScrollEnabled || AppState.userScrolling) return;

    const now = Date.now();
    if (now - AppState.lastScrollTime < SCROLL_THROTTLE) return;
    AppState.lastScrollTime = now;

    const containerRect = window.subtitlesContainer.getBoundingClientRect();
    const cardRect = cardEl.getBoundingClientRect();
    const relativeTop = cardRect.top - containerRect.top;

    const containerStyle = window.getComputedStyle(window.subtitlesContainer);
    const paddingTop = parseFloat(containerStyle.paddingTop) || 0;
    const visibleHeight = containerRect.height - paddingTop - (parseFloat(containerStyle.paddingBottom) || 0);

    const targetScrollTop = cardEl.offsetTop - (visibleHeight / 3);

    window.subtitlesContainer.scrollTo({
        top: targetScrollTop,
        behavior: 'smooth'
    });
}

function scrollToCard(index, force = false) {
    if (index < 0 || index >= AppState.cachedCards.length) return;

    // 智能重新渲染：如果目标卡片不在DOM中（可能被回收了），或者是尚未渲染的区域
    const targetCard = AppState.cachedCards[index];

    // 检查卡片是否在DOM中
    // 注意：检查 targetCard.parentNode 是否为 subtitlesContainer 可能不够准确，如果它被包裹在 intermediate container 中
    // 但在这个项目中，cards 是 subtitlesContainer 的直接子元素
    
    // 在筛选模式下，跳过智能重新渲染以避免滚动问题
    const shouldSkipReRender = AppState.filteredChapterIndex >= 0;
    
    // 检查冷却时间，避免频繁重新渲染
    const reRenderNow = Date.now();
    if (reRenderNow - AppState.lastReRenderTime < RERENDER_COOLDOWN) {
        // 在冷却期内，跳过重新渲染
    } else if (!shouldSkipReRender && !window.subtitlesContainer.contains(targetCard)) {
        // 重新渲染该卡片及其周围的卡片
        AppState.lastReRenderTime = reRenderNow;
        const startIndex = Math.max(0, index - 20);
        const endIndex = Math.min(AppState.allCardElements.length, index + 30);

        // 清空容器并重新渲染这个范围内的卡片
        window.subtitlesContainer.innerHTML = '';

        const fragment = document.createDocumentFragment();
        for (let i = startIndex; i < endIndex; i++) {
            fragment.appendChild(AppState.allCardElements[i]);
        }
        window.subtitlesContainer.appendChild(fragment);
        AppState.renderedEndIndex = endIndex;

        // 重新设置scrollSentinel
        if (AppState.renderedEndIndex < AppState.allCardElements.length) {
            if (AppState.scrollSentinel) AppState.scrollSentinel.remove();
            AppState.scrollSentinel = document.createElement('div');
            AppState.scrollSentinel.className = 'scroll-sentinel';
            AppState.scrollSentinel.style.height = '20px';
            AppState.scrollSentinel.style.width = '100%';
            window.subtitlesContainer.appendChild(AppState.scrollSentinel);
            if (AppState.observer) AppState.observer.observe(AppState.scrollSentinel);
        }

        _log(`重新渲染卡片 ${index} 及其周围卡片 [${startIndex}, ${endIndex})`);
    }

    // Point 4 & 8: 检测跳转并修复重复调用
    const isJump = Math.abs(index - AppState.lastActiveLineIndex) > 5;
    if (isJump) {
        force = true;
    }

    // 如果强制滚动（用户点击），重置滚动状态
    if (force) {
        AppState.autoScrollEnabled = true;
        AppState.userScrolling = false;
    }

    // 非强制模式下，检查自动滚动状态
    if (!force && (!AppState.autoScrollEnabled || AppState.userScrolling)) return;

    const now = Date.now();
    // 节流 (非强制模式)
    if (!force && now - AppState.lastScrollTime < SCROLL_THROTTLE) return;

    AppState.lastScrollTime = now;

    // 【优化】在复读模式下，如果目标卡片已经在可视区域内，不进行滚动
    // 避免复读循环时的重复滚动
    if (AppState.isRepeatMode) {
        const containerRect = window.subtitlesContainer.getBoundingClientRect();
        const cardRect = targetCard.getBoundingClientRect();
        const relativeTop = cardRect.top - containerRect.top;
        const relativeBottom = cardRect.bottom - containerRect.top;
        
        // 如果卡片已经在可视区域内（留出一些边距），不滚动
        const paddingTop = parseFloat(window.getComputedStyle(window.subtitlesContainer).paddingTop) || 0;
        const paddingBottom = parseFloat(window.getComputedStyle(window.subtitlesContainer).paddingBottom) || 0;
        const visibleHeight = containerRect.height - paddingTop - paddingBottom;
        
        if (relativeTop >= 0 && relativeBottom <= visibleHeight) {
            // 卡片已经在可视区域内，跳过滚动
            return;
        }
    }

    const containerRect = window.subtitlesContainer.getBoundingClientRect();
    const cardRect = targetCard.getBoundingClientRect();
    const relativeTop = cardRect.top - containerRect.top;
    const relativeBottom = cardRect.bottom - containerRect.top;

    // 检查所有卡片是否能完整显示
    let totalHeight = 0;
    for (const card of AppState.cachedCards) {
        totalHeight += card.offsetHeight + 10;
    }
    const allCardsFit = totalHeight <= containerRect.height;

    // 获取容器的 padding 值
    const containerStyle = window.getComputedStyle(window.subtitlesContainer);
    const paddingTop = parseFloat(containerStyle.paddingTop) || 0;
    const paddingBottom = parseFloat(containerStyle.paddingBottom) || 0;

    // 可视高度（不包括 padding）
    const visibleHeight = containerRect.height - paddingTop - paddingBottom;

    let targetScrollTop;

    // 检查所有卡片是否能完整显示
    if (allCardsFit) {
        // 所有卡片都能显示时，居中显示当前卡片
        targetScrollTop = targetCard.offsetTop - (visibleHeight / 3) + (targetCard.offsetHeight / 2) - paddingTop;
    } else {
        // Force "Top 1/3" Strategy
        // If it's the first card, stick to top
        if (index === 0) {
            targetScrollTop = 0;
        }
        // If it's the last few cards, check if already visible before forcing to bottom
        else if (index >= AppState.cachedCards.length - 2) {
            // 检查卡片是否已经在可视区域内
            if (relativeTop >= 0 && relativeBottom <= visibleHeight) {
                // 卡片已经在可视区域内，保持当前滚动位置，不强制贴底
                return;
            }
            // 只有当卡片不完全可见时，才让卡片贴底显示
            targetScrollTop = targetCard.offsetTop + targetCard.offsetHeight - visibleHeight - paddingTop;
        }
        // Otherwise, always put it at 1/3 from top
        else {
            targetScrollTop = targetCard.offsetTop - (visibleHeight / 3);
        }
    }

    // 在筛选模式下，避免多次滚动导致的抖动
    if (AppState.filteredChapterIndex >= 0) {
        // 筛选模式下，只滚动如果目标位置显著不同于当前位置
        const currentScrollTop = window.subtitlesContainer.scrollTop;
        if (Math.abs(targetScrollTop - currentScrollTop) < 10) {
            // 位置变化很小，不需要滚动
            return;
        }
    }

    AppState.ignoreNextScroll = true; // 标记防止触发用户滚动检测
    window.subtitlesContainer.scrollTo({
        top: Math.max(0, targetScrollTop),
        behavior: "smooth"
    });

    // 恢复标志位 (延时确保 smooth scroll 事件已触发)
    setTimeout(() => {
        AppState.ignoreNextScroll = false;
    }, 500);
}

// 清除所有高亮状态
function clearAllHighlights() {
    // Clear all card highlights
    const allCards = document.querySelectorAll('.subtitle-card.active');
    allCards.forEach(card => card.classList.remove('active'));

    // Clear all word highlights
    const allWords = document.querySelectorAll('.word.active');
    allWords.forEach(word => word.classList.remove('active'));

    // Clear PiP window highlights
    if (window.pipWindowLocal && window.pipWindowLocal.document) {
        const pipCards = window.pipWindowLocal.document.querySelectorAll('.subtitle-card.active');
        pipCards.forEach(card => card.classList.remove('active'));
        const pipWords = window.pipWindowLocal.document.querySelectorAll('.word.active');
        pipWords.forEach(word => word.classList.remove('active'));
    }

    // Reset active line indices
    AppState.lastActiveLineIndex = -1;

}

// 更新字幕高亮
function updateSubtitleHighlight() {
    if (!window.mediaEngine.hasMedia()) return;

    const currentTime = window.mediaEngine.getCurrentTime() * 1000;

    if (!window._highlightDebugLogged) {
        _log(`[Highlight] first call: currentTime=${currentTime.toFixed(0)}ms, cachedCards=${AppState.cachedCards.length}, subtitlesData=${AppState.subtitlesData.length}`);
        window._highlightDebugLogged = true;
    }

    let activeLineIndex = -1;
    let activeWordIndex = -1;

    // if (cachedCards.length !== subtitlesData.length) {
    //    updateCachedCards();
    // }

    // --- Speaker Filter & Playback Skipping ---
    // Calculate current theoretical active line
    let foundActive = -1;
    for (let i = 0; i < AppState.subtitlesData.length; i++) {
        if (currentTime >= AppState.subtitlesData[i].timestamp) foundActive = i;
        else break;
    }

    // If active line is hidden by filter, find next visible and skip
    if (foundActive !== -1 && AppState.filterState.selectedSpeakers) {
        const line = AppState.subtitlesData[foundActive];
        const spk = line.speaker || '-';

        // Check if this line is filtered out (not in selected speakers and not in mask mode)
        if (!AppState.filterState.selectedSpeakers.has(spk) && !AppState.isSpeakerMaskMode) {
            // Only skip if playing
            if (!window.mediaEngine.isPaused()) {
                // Add cooldown: only skip if we haven't skipped recently
                if (!window.speakerFilterSkipTime || (currentTime - window.speakerFilterSkipTime) > 500) {
                    // Find the current card in cachedCards
                    let currentCardIndex = -1;
                    for (let i = 0; i < AppState.cachedCards.length; i++) {
                        if (parseInt(AppState.cachedCards[i].getAttribute('data-timestamp')) === line.timestamp) {
                            currentCardIndex = i;
                            break;
                        }
                    }

                    // If current card is not in cachedCards, we need to check the first few cards
                    if (currentCardIndex === -1) {
                        // Try to find a starting point in cachedCards
                        let foundStart = false;
                        for (let i = 0; i < AppState.cachedCards.length; i++) {
                            const cardTime = parseInt(AppState.cachedCards[i].getAttribute('data-timestamp')) / 1000;
                            if (cardTime > currentTime) {
                                currentCardIndex = i;
                                foundStart = true;
                                break;
                            }
                        }
                        if (!foundStart) {
                            currentCardIndex = 0;
                        }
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
                                _log(`[说话人筛选] 跳转: cachedCards索引 ${currentCardIndex} -> ${nextCardIndex} (${nextSpk})`);
                                window.speakerFilterSkipTime = currentTime; // Set cooldown
                                window.mediaEngine.setCurrentTime(nextCardTime / 1000);
                                window.mediaEngine.play();
                                return; // Exit update for this frame
                            }
                        }
                        nextCardIndex++;
                    }

                    // If no next visible line found, pause
                    _log('[说话人筛选] 没有找到可见的卡片，暂停播放');
                    window.mediaEngine.pause();
                }
            }
            // Don't highlight hidden card
            return;
        }
    }

    // Optimization: Clear all active highlights to ensure only current card is active
    const allActiveCards = document.querySelectorAll('.subtitle-card.active');
    allActiveCards.forEach(card => card.classList.remove('active'));
    const allActiveWords = document.querySelectorAll('.word.active');
    allActiveWords.forEach(word => word.classList.remove('active'));

    // Clear PiP window highlights
    if (window.pipWindowLocal && window.pipWindowLocal.document) {
        const pipActiveCards = window.pipWindowLocal.document.querySelectorAll('.subtitle-card.active');
        pipActiveCards.forEach(card => card.classList.remove('active'));
        const pipActiveWords = window.pipWindowLocal.document.querySelectorAll('.word.active');
        pipActiveWords.forEach(word => word.classList.remove('active'));
    }

    // 查找当前活动行和词语
    // In filter mode, we need to find the index in the filtered (cachedCards) array
    let filteredActiveLineIndex = -1;
    for (let i = 0; i < AppState.subtitlesData.length; i++) {
        const line = AppState.subtitlesData[i];

        // Skip lines outside filtered chapter range
        if (AppState.filteredChapterIndex >= 0) {
            const lineTime = line.timestamp / 1000;
            const lineEndTime = i < AppState.subtitlesData.length - 1 ?
                AppState.subtitlesData[i + 1].timestamp / 1000 :
                AppState.chapterEndTime;

            if (!window.isInFilteredChapter(lineTime, lineEndTime)) {
                continue; // Skip lines outside chapter range
            }
        }

        if (currentTime >= line.timestamp) {
            activeLineIndex = i;

            // Find the corresponding index in cachedCards (filtered array)
            for (let j = 0; j < AppState.cachedCards.length; j++) {
                const cardTime = parseInt(AppState.cachedCards[j].getAttribute('data-timestamp'));
                if (cardTime === line.timestamp) {
                    filteredActiveLineIndex = j;
                    break;
                }
            }

            for (let j = 0; j < line.words.length; j++) {
                const word = line.words[j];
                if (currentTime >= word.timestamp) {
                    activeWordIndex = j;
                } else {
                    break;
                }
            }
        } else {
            break;
        }
    }

    // Save for next frame
    // Save for next frame (Moved to end of function)
    // lastActiveLineIndex = activeLineIndex; 

    // 应用高亮效果
    // Use filteredActiveLineIndex in filter mode, otherwise use activeLineIndex
    const cardIndexToUse = AppState.filteredChapterIndex >= 0 ? filteredActiveLineIndex : activeLineIndex;

    // 先移除所有卡片的active类，确保只有一张卡片有active类
    AppState.cachedCards.forEach(card => {
        card.classList.remove('active');
        const activeWords = card.querySelectorAll('.word.active');
        activeWords.forEach(word => word.classList.remove('active'));
    });

    // 使用 data-line-index 查找对应卡片，而非直接用索引访问 cachedCards
    let activeCard = null;
    if (activeLineIndex >= 0) {
        activeCard = window.subtitlesContainer.querySelector(`.subtitle-card[data-line-index="${activeLineIndex}"]`);
        if (!activeCard) {
            activeCard = AppState.cachedCards.find(c => parseInt(c.getAttribute('data-line-index')) === activeLineIndex);
        }
    }

    if (activeCard) {
        if (!window._highlightCardFound) {
            _log(`[Highlight] card found: lineIndex=${activeLineIndex}, wordIndex=${activeWordIndex}, autoScroll=${AppState.autoScrollEnabled}, userScrolling=${AppState.userScrolling}`);
            window._highlightCardFound = true;
        }
        activeCard.classList.add("active");

        // --- Auto-Mute Logic (New) ---
        // Trigger only when card changes (to avoid repetitive mute/unmute)
        // or if we just entered a masked card from outside
        if (cardIndexToUse !== AppState.lastActiveLineIndex) {
            try {
                // 遮罩时静音：说话人遮罩 或 背诵遮罩 时都静音
                const isSpeakerMasked = activeCard.classList.contains('speaker-masked');
                const isRecitationMode = document.body.classList.contains('recitation-mode');
                const hasVocabWords = activeCard.querySelector('.ai-vocab') !== null;
                const shouldMute = AppState.isMuteOnSpeakerMask && (isSpeakerMasked || (isRecitationMode && hasVocabWords));

                if (shouldMute) {
                    // Entering a masked card, and auto-mute is enabled
                    // Only mute if currently UNMUTED (Sound is ON)
                    // If already muted, assume user wants it muted or we muted it previously?
                    // Wait, if we are moving from Masked -> Masked, we should maintain mute.
                    // But the simplified logic "If Unmuted -> Mute" is safe for "Entered Masked".

                    if (!window.mediaEngine.isMuted()) {
                        window.mediaEngine.setMuted(true);
                        AppState.isMutedByMask = true;
                        // Update Volume Slider UI if needed?
                        // The 'input' listener isn't triggered by setMuted, but icon update is handled?
                        // mediaEngine.setMuted handles UI update usually? 
                        // Let's check mediaEngine.setMuted implementation or listeners.
                        // Usually we need to sync slider if volume changes, but mute is separate.
                        if (window.muteBtn) {
                            // muteBtn listener toggles, but we are setting state directly.
                            // We should probably rely on mediaEngine internal state or update UI manually?
                            // Let's check updateVolumeIcon call.
                            typeof window.updateVolumeIcon === 'function' && window.updateVolumeIcon(window.mediaEngine.getVolume(), true);
                            if (window.volumeSlider) window.volumeSlider.value = 0; // Visual feedback? Or keep value?
                            // If we set value to 0, we lose the previous volume level for restoration!
                            // Better to keep slider at volume level, just show mute icon.
                            // But native mute often sets slider to 0? 
                            // Existing muteBtn logic:
                            // if (isMuted) mediaEngine.setMuted(false); setVolume(lastVolume);
                            // else mediaEngine.setMuted(true); setVolume(0); 
                            // It seems existing logic zeroes the slider. 
                            // If we want to restore, we need 'lastVolume'.
                            // 'lastVolume' is global. safely accessible.
                            if (window.volumeSlider) window.volumeSlider.value = 0;
                        }
                    }
                } else {
                    // Entering a Normal (Unmasked) Card OR Auto-Mute Disabled
                    // If we were muted BY MASK, we should unmute.
                    if (AppState.isMutedByMask) {
                        window.mediaEngine.setMuted(false);
                        AppState.isMutedByMask = false;

                        // Restore UI
                        if (AppState.lastVolume > 0) {
                            window.mediaEngine.setVolume(AppState.lastVolume);
                            if (window.volumeSlider) window.volumeSlider.value = AppState.lastVolume;
                            typeof window.updateVolumeIcon === 'function' && window.updateVolumeIcon(AppState.lastVolume, false);
                        } else {
                            // Fallback
                            window.mediaEngine.setVolume(0.5);
                            if (window.volumeSlider) window.volumeSlider.value = 0.5;
                            typeof window.updateVolumeIcon === 'function' && window.updateVolumeIcon(0.5, false);
                        }
                    }
                }
            } catch (e) {
                console.warn("Auto-mute error:", e);
            }
        }

        // Sync Minimap Outline
        const activeOutline = document.getElementById(`outline-line-${activeLineIndex}`);
        if (activeOutline && !activeOutline.classList.contains('active')) {
            // This is still global, but usually few items. 
            // Can optimization later if needed.
            document.querySelectorAll('.outline-item.active').forEach(el => el.classList.remove('active'));
            activeOutline.classList.add('active');
        }

        // Sync Study List Items
        document.querySelectorAll('.study-item.active').forEach(el => el.classList.remove('active'));
        const studyItems = document.querySelectorAll(`.study-item[data-line-idx="${activeLineIndex}"]`);
        studyItems.forEach(el => el.classList.add('active'));

        // Auto-scroll subtitle card
        if (activeCard) {
            const cardIdx = AppState.cachedCards.indexOf(activeCard);
            if (cardIdx >= 0) {
                scrollToCard(cardIdx);
            } else {
                _scrollToCardElement(activeCard);
            }
        }

        // Auto-scroll sidebar if enabled
        const isDrawerOpen = window.drawerPanel && window.drawerPanel.classList.contains('open');
        const activeTab = document.querySelector('.tab-btn.active');
        const isSettingsTab = activeTab && activeTab.id === 'tab-btn-settings'; // Assuming settings tab has this ID or we check content

        if (isDrawerOpen && !isSettingsTab && !AppState.userScrollingSidebar) {
            if (activeOutline) {
                activeOutline.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }

            // Auto-scroll study list item if active
            const activeStudyItem = document.querySelector(`.study-item.active`);
            if (activeStudyItem) {
                activeStudyItem.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }

        // Update state for next frame
        AppState.lastActiveLineIndex = activeLineIndex;

        if (activeWordIndex >= 0) {
            const words = activeCard.querySelectorAll(".word");
            const activeWord = words[activeWordIndex];
            if (activeWord) {
                activeWord.classList.add("active");

                // Check if PiP mode (optional restoration if needed, keeping simple for now)
                if (document.body.classList.contains('pip-mode')) {
                    activeWord.scrollIntoView({
                        behavior: 'smooth',
                        block: 'center',
                        inline: 'nearest'
                    });
                }
            }
        }
    }


    // 复读模式逻辑：如果到达复读结束时间，跳回复读开始时间
    if (AppState.isRepeatMode && currentTime >= AppState.repeatEnd) {
        let lastCard = window.subtitlesContainer.querySelector(`.subtitle-card[data-line-index="${AppState.lastActiveLineIndex}"]`);
        if (!lastCard && AppState.lastActiveLineIndex >= 0 && AppState.lastActiveLineIndex < AppState.cachedCards.length) {
            lastCard = AppState.cachedCards[AppState.lastActiveLineIndex];
        }
        if (lastCard) {
            lastCard.classList.remove("active");
            const activeWords = lastCard.querySelectorAll(".word.active");
            activeWords.forEach(w => w.classList.remove("active"));
        }

        _log(`[复读模式] 跳转: ${(currentTime/1000).toFixed(2)}s -> ${(AppState.repeatStart/1000).toFixed(2)}s (结束点: ${(AppState.repeatEnd/1000).toFixed(2)}s)`);

        window.mediaEngine.setCurrentTime(AppState.repeatStart / 1000);

        // 确保跳转后继续播放
        if (window.mediaEngine.isPaused()) {
            window.mediaEngine.play();
        }

        // 延迟更新高亮状态到A点，确保媒体时间已更新
        setTimeout(() => updateSubtitleHighlight(), 150);
    }
}

// 更新媒体信息
function updateMediaInfo() {
    // 媒体加载完成后，更新相关信息
    if (!window.mediaEngine.hasMedia()) return;
    const duration = window.mediaEngine.getDuration();

    // 更新总时间显示 - 支持筛选模式
    if (AppState.filteredChapterIndex >= 0 && AppState.chapterEndTime > 0) {
        document.getElementById('total-time').textContent = window.formatTime(AppState.chapterEndTime);
    } else if (duration) {
        document.getElementById('total-time').textContent = window.formatTime(duration);
    }

    // 移除这里的逻辑，避免覆盖用户设置的repeatEnd
    // 用户通过setRepeatInterval设置的AB区间不应该被覆盖
}

// 处理媒体结束
function handleMediaEnded() {
    // 媒体播放结束时的处理
}

// 更多按钮点击事件
// 更多按钮点击事件 - Toggle Drawer
if (window.moreBtn) {
    window.moreBtn.addEventListener("click", function () {
        window.toggleDrawer(true);
    });
}

// Drawer Functions
// ============================================================

window.toggleDrawer = function (show) {
    // Point 6: 重置用户滚动状态
    if (show) {
        AppState.userScrollingSidebar = false;
    }

    if (show) {
        window.drawerPanel.classList.add("open");
        window.drawerOverlay.classList.add("open");

        // Scroll to current active item in outline
        setTimeout(() => {
            const activeItem = document.querySelector('#outline-container .outline-item.active');
            if (activeItem) {
                activeItem.scrollIntoView({ block: 'center', behavior: 'instant' });
            }
        }, 320); // Wait for transition (0.3s) to finish
    } else {
        window.drawerPanel.classList.remove("open");
        window.drawerOverlay.classList.remove("open");
    }
}
// Init Point 6 listeners
typeof window.setupSidebarScrollListeners === 'function' && window.setupSidebarScrollListeners();

// Tab Switching Logic
window.switchTab = function (tabName, btnElement) {
    // Remove active from all tabs
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    // Add active to clicked button
    btnElement.classList.add('active');

    // Hide all content
    document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));
    // Show target content
    document.getElementById('tab-' + tabName).classList.add('active');
}

// Generate Outline List

window.setRepeatFromToolbar = function(startTimestampMs, endTimestampMs, lineIndex) {
    if (!AppState.isRepeatMode) {
        AppState.isRepeatMode = true;
        if (window.repeatBtn) window.repeatBtn.classList.add('active');
        const repeatBadge = document.getElementById('repeat-timer-badge');
        if (repeatBadge) repeatBadge.style.display = 'block';
    }

    let endTime;
    if (endTimestampMs != null) {
        endTime = endTimestampMs;
    } else {
        const li = lineIndex || 0;
        endTime = (li < AppState.subtitlesData.length - 1) ?
            AppState.subtitlesData[li + 1].timestamp :
            (window.mediaEngine.getDuration() || 0) * 1000;
    }

    window.setRepeatInterval(startTimestampMs, endTime, lineIndex || 0);
};



// --- 自定义播放器控制逻辑 ---



// 辅助函数：根据时间跳转句子
function jumpToSentence(direction) {
    if (!window.mediaEngine.hasMedia()) return;
    const duration = window.mediaEngine.getDuration();
    if (!duration || !AppState.subtitlesData) return;

    const currentTime = window.mediaEngine.getCurrentTime() * 1000; // ms
    let currentIndex = -1;

    // 查找当前所在的句子索引
    for (let i = 0; i < AppState.subtitlesData.length; i++) {
        if (currentTime >= AppState.subtitlesData[i].timestamp) {
            if (i === AppState.subtitlesData.length - 1 || currentTime < AppState.subtitlesData[i + 1].timestamp) {
                currentIndex = i;
                break;
            }
        }
    }

    // 在筛选模式下，只跳转到可见的卡片
    if (AppState.filteredChapterIndex >= 0 || (AppState.filterState.selectedSpeakers && !AppState.isSpeakerMaskMode)) {
        // 获取所有可见的卡片索引
        const visibleIndices = [];
        for (let i = 0; i < AppState.subtitlesData.length; i++) {
            const line = AppState.subtitlesData[i];

            // 检查是否在筛选的章节范围内
            if (AppState.filteredChapterIndex >= 0) {
                const lineTime = line.timestamp / 1000;
                const lineEndTime = i < AppState.subtitlesData.length - 1 ?
                    AppState.subtitlesData[i + 1].timestamp / 1000 :
                    AppState.chapterEndTime;

                if (!window.isInFilteredChapter(lineTime, lineEndTime)) {
                    continue;
                }
            }

            // 检查说话人筛选
            if (AppState.filterState.selectedSpeakers) {
                const spk = line.speaker || '-';
                if (!AppState.filterState.selectedSpeakers.has(spk) && !AppState.isSpeakerMaskMode) {
                    continue;
                }
            }

            visibleIndices.push(i);
        }

        // 找到当前索引在可见索引中的位置
        let visiblePosition = -1;
        for (let i = 0; i < visibleIndices.length; i++) {
            if (visibleIndices[i] === currentIndex) {
                visiblePosition = i;
                break;
            }
        }

        // 如果当前卡片不在可见列表中，找到最近的可见卡片
        if (visiblePosition === -1) {
            if (direction === -1) {
                // 向前查找
                for (let i = currentIndex - 1; i >= 0; i--) {
                    if (visibleIndices.includes(i)) {
                        visiblePosition = visibleIndices.indexOf(i);
                        break;
                    }
                }
            } else {
                // 向后查找
                for (let i = currentIndex + 1; i < AppState.subtitlesData.length; i++) {
                    if (visibleIndices.includes(i)) {
                        visiblePosition = visibleIndices.indexOf(i);
                        break;
                    }
                }
            }
        }

        // 计算目标位置
        let targetPosition = visiblePosition + direction;

        // 边界处理
        if (targetPosition < 0) targetPosition = 0;
        if (targetPosition >= visibleIndices.length) targetPosition = visibleIndices.length - 1;

        // 跳转
        const targetIndex = visibleIndices[targetPosition];
        const targetTime = AppState.subtitlesData[targetIndex].timestamp / 1000;
        window.mediaEngine.setCurrentTime(targetTime);

        // 在筛选模式下，使用cachedCards的索引来更新选中状态
        const cardIndexToUse = AppState.filteredChapterIndex >= 0 ? targetPosition : targetIndex;
        updateSelectedCard(cardIndexToUse);

        _log(`[跳转] ${direction === 1 ? '下一句' : '上一句'}: ${currentIndex} -> ${targetIndex} (可见位置: ${visiblePosition} -> ${targetPosition})`);
    } else {
        // 非筛选模式，原有逻辑
        let targetIndex = currentIndex + direction;

        // 边界处理
        if (targetIndex < 0) targetIndex = 0;
        if (targetIndex >= AppState.subtitlesData.length) targetIndex = AppState.subtitlesData.length - 1;

        // 跳转
        const targetTime = AppState.subtitlesData[targetIndex].timestamp / 1000;
        window.mediaEngine.setCurrentTime(targetTime);

        // 更新高亮
        updateSelectedCard(targetIndex);
    }
}

// 2. 上一句/下一句
const prevSentenceBtn = document.getElementById('prev-sentence-btn');
if (prevSentenceBtn) {
    prevSentenceBtn.addEventListener('click', function () {
        jumpToSentence(-1);
    });
}

const nextSentenceBtn = document.getElementById('next-sentence-btn');
if (nextSentenceBtn) {
    nextSentenceBtn.addEventListener('click', function () {
        jumpToSentence(1);
    });
}

// 3. 麦克风/跟读
const micBtn = document.getElementById('mic-btn');
if (micBtn) {
    micBtn.addEventListener('click', function () {
        alert('跟读录音功能即将上线！');
    });
}

// 键盘控制功能
const keyboardIndicator = document.getElementById("keyboard-indicator");

// 显示键盘控制指示器
function showKeyboardIndicator() {
    AppState.keyboardControlActive = true;
    keyboardIndicator.classList.remove("hidden");

    // 清除之前的计时器
    if (AppState.keyboardIndicatorTimeout) {
        clearTimeout(AppState.keyboardIndicatorTimeout);
    }

    // 3秒后自动隐藏
    AppState.keyboardIndicatorTimeout = setTimeout(() => {
        keyboardIndicator.classList.add("hidden");
    }, 3000);
}

// 更新当前选中的卡片
function updateSelectedCard(index) {
    if (index < 0) index = 0;
    // 使用cachedCards以支持筛选模式
    const targetCards = AppState.cachedCards && AppState.cachedCards.length > 0 ? AppState.cachedCards : AppState.cards;
    if (index >= targetCards.length) index = targetCards.length - 1;

    AppState.currentCardIndex = index;
    const currentCard = targetCards[AppState.currentCardIndex];
    if (currentCard) {
        // 滚动字幕容器内部到当前选中的卡片，而不是整个页面
        const containerRect = window.subtitlesContainer.getBoundingClientRect();
        const targetScrollTop = currentCard.offsetTop - (containerRect.height / 2) + (currentCard.offsetHeight / 2);
        window.subtitlesContainer.scrollTo({
            top: Math.max(0, targetScrollTop),
            behavior: "smooth"
        });
    }
}

// 键盘事件监听
document.addEventListener("keydown", function (e) {
    // 检查当前焦点是否在输入框内
    const isInputFocused = e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA';

    // Ctrl+E: 切换编辑模式
    if (e.ctrlKey && e.key === 'e') {
        e.preventDefault();
        window.toggleEditMode();
        return;
    }

    // 空格键：如果焦点在输入框内，允许输入空格；否则播放/暂停
    if (e.key === ' ') {
        if (isInputFocused) {
            // 焦点在输入框内，允许输入空格，不阻止默认行为
            return;
        } else {
            // 焦点不在输入框内，播放/暂停
            e.preventDefault();
            window.mediaEngine.togglePlay();
            return;
        }
    }

    // 确保卡片列表已初始化
    if (AppState.cards.length === 0) {
        window.initCards();
        if (AppState.cards.length === 0) return;
    }

    // 显示键盘控制指示器
    if (!isInputFocused) showKeyboardIndicator();

    // 如果焦点在输入框内，这之后的快捷键（方向键等）全部交给输入框默认处理
    if (isInputFocused) return;

    switch (e.key) {
        // 方向键导航
        case "ArrowUp":
            if (e.ctrlKey) {
                // Ctrl+Up: 跳转到上一行
                e.preventDefault();
                // 恢复自动滚动
                AppState.autoScrollEnabled = true;
                AppState.userScrolling = false;
                if (window.mediaEngine.hasMedia()) {
                    const currentTime = window.mediaEngine.getCurrentTime() * 1000;
                    for (let i = AppState.subtitlesData.length - 1; i >= 0; i--) {
                        if (AppState.subtitlesData[i].timestamp < currentTime - 1000) {
                            window.mediaEngine.setCurrentTime(AppState.subtitlesData[i].timestamp / 1000);
                            break;
                        }
                    }
                }
            } else {
                // Up: 选择上一张卡片
                e.preventDefault();
                updateSelectedCard(AppState.currentCardIndex - 1);
            }
            break;
        case "ArrowDown":
            if (e.ctrlKey) {
                // Ctrl+Down: 跳转到下一行
                e.preventDefault();
                // 恢复自动滚动
                AppState.autoScrollEnabled = true;
                AppState.userScrolling = false;
                if (window.mediaEngine.hasMedia()) {
                    const currentTime = window.mediaEngine.getCurrentTime() * 1000;
                    for (let i = 0; i < AppState.subtitlesData.length; i++) {
                        if (AppState.subtitlesData[i].timestamp > currentTime + 1000) {
                            window.mediaEngine.setCurrentTime(AppState.subtitlesData[i].timestamp / 1000);
                            break;
                        }
                    }
                }
            } else {
                // Down: 选择下一张卡片
                e.preventDefault();
                updateSelectedCard(AppState.currentCardIndex + 1);
            }
            break;
        case "ArrowLeft":
            // Left: 快退5秒
            e.preventDefault();
            // 恢复自动滚动
            AppState.autoScrollEnabled = true;
            AppState.userScrolling = false;
            if (window.mediaEngine.hasMedia()) {
                const currentTime = window.mediaEngine.getCurrentTime();
                window.mediaEngine.setCurrentTime(Math.max(0, currentTime - 5));
            }
            break;
        case "ArrowRight":
            // Right: 快进5秒
            e.preventDefault();
            // 恢复自动滚动
            AppState.autoScrollEnabled = true;
            AppState.userScrolling = false;
            if (window.mediaEngine.hasMedia()) {
                const currentTime = window.mediaEngine.getCurrentTime();
                const duration = window.mediaEngine.getDuration();
                window.mediaEngine.setCurrentTime(Math.min(duration, currentTime + 5));
            }
            break;
    }
});



// === 过渡期 window 挂载（Phase 5 保留，Phase 7 删除 shared/ 后移除）===
// window.toggleDrawer / window.switchTab / window.setRepeatFromToolbar / window.scrollToCard 已在上方声明处挂载
window.clearAllHighlights = clearAllHighlights;
window.updateMediaInfo = updateMediaInfo;
window.handleMediaEnded = handleMediaEnded;
window.updateSubtitleHighlight = updateSubtitleHighlight;
window.scrollToCard = scrollToCard;
