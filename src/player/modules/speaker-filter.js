import { AppState } from '../../shared/state.js';
// ============================================================
// speaker-filter.js — 说话人筛选 / 遮罩
// ============================================================
// 源自: src/shared/player-app.js
// DOMAIN: Speaker Filter(5610-6035)
// 拆分策略: var + window 挂载过渡（Phase 5 保留，Phase 7 删除 shared/ 后改为 ES module export）
// 依赖: shared/constants.js (filterState), media-engine.js (window.mediaEngine)
// ============================================================

import { filterState } from '../../shared/constants.js';

// DOMAIN: Speaker Filter (说话人筛选)
// ============================================================
function toggleSpeakerFilter(speaker) {
    const container = document.getElementById('speaker-filter-dropdown');
    if (!container) return;

    if (speaker === '__ALL__') {
        const allCheckbox = container.querySelector('.speaker-filter-item[data-speaker="__ALL__"] input');
        // Check current state of "All"
        // If "All" was effectively checked (meaning everything is selected), we clear.
        // If not, we select all.

        // Simplified logic: If we click All, we just toggle everything on or off based on All's current visual state?
        // Or strictly: If all are selected -> deselect all. Otherwise -> select all.

        // Let's look at how initSpeakerFilter sets it up.
        // It initializes `filterState.selectedSpeakers` with everything.

        const allSpeakers = new Set();
        AppState.subtitlesData.forEach(line => {
            if (line.speaker && line.speaker !== '-') allSpeakers.add(line.speaker);
        });
        allSpeakers.add('-');

        // Check if currently full
        let isFull = true;
        allSpeakers.forEach(s => {
            if (!filterState.selectedSpeakers.has(s)) isFull = false;
        });

        if (isFull) {
            // Deselect All
            filterState.selectedSpeakers.clear();
        } else {
            // Select All
            allSpeakers.forEach(s => filterState.selectedSpeakers.add(s));
        }

    } else {
        // Toggle individual
        if (filterState.selectedSpeakers.has(speaker)) {
            filterState.selectedSpeakers.delete(speaker);
        } else {
            filterState.selectedSpeakers.add(speaker);
        }
    }

    // Update UI Checkboxes
    const items = container.querySelectorAll('.speaker-filter-item');
    let allSelected = true;

    // We need to re-verify "All" status based on individual items
    // But first update individuals
    const allSpeakersCheck = new Set();
    AppState.subtitlesData.forEach(line => {
        if (line.speaker && line.speaker !== '-') allSpeakersCheck.add(line.speaker);
    });
    allSpeakersCheck.add('-');

    let countSelected = 0;

    items.forEach(item => {
        const spk = item.dataset.speaker;
        const cb = item.querySelector('input');

        if (spk === '__ALL__') return; // Skip for now

        if (filterState.selectedSpeakers.has(spk)) {
            item.classList.add('active');
            cb.checked = true;
            countSelected++;
        } else {
            item.classList.remove('active');
            cb.checked = false;
        }
    });

    // Update All Checkbox
    const allItem = container.querySelector('.speaker-filter-item[data-speaker="__ALL__"]');
    const allCb = allItem.querySelector('input');

    if (countSelected === allSpeakersCheck.size) {
        allItem.classList.add('active');
        allCb.checked = true;
        allCb.indeterminate = false;
    } else if (countSelected === 0) {
        allItem.classList.remove('active');
        allCb.checked = false;
        allCb.indeterminate = false;
    } else {
        // Partial
        allItem.classList.remove('active'); // Start with inactive style? Or maybe partial style?
        allCb.checked = false;
        allCb.indeterminate = true;
    }

    // Apply Filter
    updateSpeakerVisibility();
}

function initSpeakerFilter() {
    // 1. Extract speakers
    const speakers = new Set();
    AppState.subtitlesData.forEach(line => {
        if (line.speaker) speakers.add(line.speaker);
    });

    const container = document.getElementById('speaker-filter-dropdown');
    if (!container) return;
    container.innerHTML = '';

    filterState.selectedSpeakers = new Set();
    // Default: Add all speakers + '-'
    filterState.selectedSpeakers.add('-');
    speakers.forEach(s => filterState.selectedSpeakers.add(s));

    // Bind Dropdown Toggle
    const toggleBtn = document.getElementById('speaker-filter-toggle');
    if (toggleBtn) {
        toggleBtn.onclick = () => {
            const isHidden = container.style.display === 'none';
            container.style.display = isHidden ? 'flex' : 'none';
            // Rotate Icon
            const icon = toggleBtn.querySelector('svg');
            if (icon) {
                icon.style.transform = isHidden ? 'rotate(180deg)' : 'rotate(0deg)';
            }
        };
    }

    if (speakers.size === 0) {
        container.innerHTML = '<div style="font-size: 13px; color: #666; text-align: center; padding: 10px;">暂无说话人数据</div>';
        // Ensure visibility is correct even if no speakers
        updateSpeakerVisibility();
        return;
    }

    // 2. Add "All" option
    const allRow = document.createElement('div');
    allRow.className = 'speaker-filter-item active'; // Default active
    allRow.dataset.speaker = '__ALL__';
    allRow.innerHTML = `<span class="speaker-name-label">全部 (All)</span>
                        <input type="checkbox" checked class="speaker-filter-checkbox">`;
    allRow.onclick = () => toggleSpeakerFilter('__ALL__');
    container.appendChild(allRow);

    // 3. Add individual speakers
    const sortedSpeakers = Array.from(speakers).sort();

    // Create Speaker Filter Items (No Colors)
    sortedSpeakers.forEach((spk) => {
        const row = document.createElement('div');
        row.className = 'speaker-filter-item active';
        row.dataset.speaker = spk;
        row.innerHTML = `<span class="speaker-name-label">${spk}</span>
                         <input type="checkbox" checked class="speaker-filter-checkbox">`;
        row.onclick = () => toggleSpeakerFilter(spk);
        container.appendChild(row);
    });

    // 4. Bind Toggle Speaker Checkbox (Display Settings)
    const showSpeakerCheckbox = document.getElementById('show-speaker-checkbox');
    if (showSpeakerCheckbox) {
        // Initialize state from checkbox
        AppState.showSpeakerTags = showSpeakerCheckbox.checked;

        showSpeakerCheckbox.addEventListener('change', (e) => {
            AppState.showSpeakerTags = e.target.checked;
            updateSpeakerVisibility();
        });
    }

    // 5. Bind Speaker Mask Toggles
    const maskModeCheckbox = document.getElementById('speaker-mask-mode-checkbox');
    const maskMuteCheckbox = document.getElementById('speaker-mask-mute-checkbox');

    if (maskModeCheckbox) {
        maskModeCheckbox.addEventListener('change', (e) => {
            AppState.isSpeakerMaskMode = e.target.checked;
            updateSpeakerVisibility(); // Re-render visibility/masking
        });
    }

    if (maskMuteCheckbox) {
        maskMuteCheckbox.addEventListener('change', (e) => {
            AppState.isMuteOnSpeakerMask = e.target.checked;
        });
    }

    // 6. Bind Reading Visibility Toggle (Shared)
    const maskReadingCheckbox = document.getElementById('mask-show-reading-checkbox');
    if (maskReadingCheckbox) {
        // Init
        if (maskReadingCheckbox.checked) document.body.classList.add('mask-show-reading');
        else document.body.classList.remove('mask-show-reading');

        maskReadingCheckbox.addEventListener('change', (e) => {
            if (e.target.checked) document.body.classList.add('mask-show-reading');
            else document.body.classList.remove('mask-show-reading');
        });
    }

    // Apply initial visibility
    updateSpeakerVisibility();
}

function updateSpeakerVisibility() {
    if (!AppState.subtitlesData || !AppState.cachedCards.length) return;

    let lastSpeaker = null;

    AppState.cachedCards.forEach((card, index) => {
        // 使用时间戳来查找对应的字幕行，而不是直接使用索引
        // 这样可以避免在章节筛选模式下的索引不匹配问题
        const cardTimestamp = parseInt(card.getAttribute('data-timestamp'));
        const line = AppState.subtitlesData.find(line => line.timestamp === cardTimestamp);
        if (!line) {
            console.warn(`[updateSpeakerVisibility] 找不到时间戳为 ${cardTimestamp} 的字幕行`);
            return;
        }
        const spk = line.speaker || '-';

        // 1. Visibility Check
        const isSelected = filterState.selectedSpeakers.has(spk);

        // Logic: 
        // If Selected -> Show Normal
        // If Not Selected -> 
        //      If Mask Mode -> Show Masked
        //      If Normal Mode -> Hide

        if (isSelected) {
            // Selected: Always Visible
            card.classList.remove('hidden-by-filter');
            card.classList.remove('speaker-masked');
            card.style.display = '';

            // Tag Logic
            const existingTag = card.querySelector('.speaker-tag');
            if (existingTag) existingTag.remove();
            card.classList.remove('has-tag');

            if (AppState.showSpeakerTags && spk !== '-' && spk !== lastSpeaker) {
                const tag = document.createElement('div');
                tag.className = 'speaker-tag';
                tag.textContent = spk;
                card.appendChild(tag);
                card.classList.add('has-tag');
                lastSpeaker = spk;
            } else if (spk === '-') {
                lastSpeaker = '-';
            } else {
                lastSpeaker = spk;
            }

        } else {
            // Not Selected
            if (AppState.isSpeakerMaskMode) {
                // Mask Mode: Show but Mask
                card.classList.remove('hidden-by-filter');
                card.style.display = '';

                // Add Mask Class
                card.classList.add('speaker-masked');

                // Tag Logic (Should masked speakers have tags? Yes, to identify who they are)
                const existingTag = card.querySelector('.speaker-tag');
                if (existingTag) existingTag.remove();
                card.classList.remove('has-tag');

                if (AppState.showSpeakerTags && spk !== '-' && spk !== lastSpeaker) {
                    const tag = document.createElement('div');
                    tag.className = 'speaker-tag';
                    tag.textContent = spk;
                    card.appendChild(tag);
                    card.classList.add('has-tag');
                    lastSpeaker = spk;
                } else if (spk === '-') {
                    lastSpeaker = '-';
                } else {
                    lastSpeaker = spk;
                }

            } else {
                // Normal Mode: Hide
                card.classList.add('hidden-by-filter');
                card.style.display = 'none';
                card.classList.remove('speaker-masked');
                card.classList.remove('has-tag');
            }
        }
    });
}

// --- Chapter Functionality (Global Init) ---
// --- Chapter Functionality (Global Init) ---
(function () {
    // Parse Data
    try {
        const chaptersScript = document.getElementById('chapters-data');
        if (chaptersScript) {
            const rawData = chaptersScript.textContent.trim();
            if (rawData) {
                AppState.chaptersData = JSON.parse(rawData);
            }
        }
    } catch (e) {
        console.error("Failed to parse chapters data:", e);
        AppState.chaptersData = [];
    }

    const chapterBtn = document.getElementById('chapter-btn');
    const chapterPopup = document.getElementById('chapter-popup');
    const chapterList = document.getElementById('chapter-list-container');
    const chapterStatusText = document.getElementById('chapter-status-text');

    // Populate List
    if (AppState.chaptersData && AppState.chaptersData.length > 0 && chapterList) {
        chapterList.innerHTML = '';
        AppState.chaptersData.forEach((chapter, index) => {
            const title = chapter.title || "Chapter";
            let timeSec = 0;
            if (typeof chapter.time === 'number') {
                timeSec = chapter.time;
            } else if (typeof chapter.time === 'string') {
                const parts = chapter.time.split(':');
                if (parts.length === 2) {
                    timeSec = parseInt(parts[0]) * 60 + parseFloat(parts[1]);
                } else if (parts.length === 3) {
                    timeSec = parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseFloat(parts[2]);
                } else {
                    timeSec = parseFloat(chapter.time);
                }
            }
            // Store parsed time back to object for faster lookup
            chapter._parsedTime = timeSec;

            const item = document.createElement('div');
            item.className = 'popup-item chapter-item';
            item.setAttribute('data-index', index);
            item.style.cursor = 'pointer';
            item.style.justifyContent = 'flex-start';
            item.style.padding = '8px 10px';
            item.innerHTML = `
                <span class="chapter-title" style="font-size: 13px; color: #333; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${title}</span>
            `;

            item.addEventListener('click', (e) => {
                e.stopPropagation();

                // If in filter mode, toggle filter for this chapter
                if (AppState.isChapterFilterMode) {
                    window.toggleChapterFilter(index);
                } else {
                    // Normal mode: seek to chapter
                    if (window.mediaEngine) {
                        window.mediaEngine.seekTo(timeSec);
                        window.mediaEngine.play();
                    }
                }
                chapterPopup.classList.remove('show');
            });

            item.addEventListener('mouseenter', () => {
                if (!item.classList.contains('active-chapter')) {
                    item.style.backgroundColor = '#f5f5f5';
                }
            });
            item.addEventListener('mouseleave', () => {
                if (!item.classList.contains('active-chapter')) {
                    item.style.backgroundColor = 'transparent';
                }
            });

            chapterList.appendChild(item);
        });

        // Init status
        if (chapterStatusText) {
            chapterStatusText.textContent = `1/${AppState.chaptersData.length}`;
        }
    }

    // Bind Button Click & Close
    if (chapterBtn && chapterPopup) {
        chapterBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const wasVisible = chapterPopup.classList.contains('show');

            // Hide other popups (using class remove, NOT display:none)
            document.querySelectorAll('.popup-menu').forEach(p => {
                p.classList.remove('show');
                // Ensure we clean up any potential inline styles added previously if we messed up
                p.style.display = '';
            });

            if (!wasVisible) {
                chapterPopup.classList.add('show');
                // Scroll to active chapter?
                const activeItem = chapterList.querySelector('.active-chapter');
                if (activeItem) {
                    setTimeout(() => {
                        activeItem.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }, 100);
                }
            }
        });

        // Use same logic for clicking outside
        document.addEventListener('click', (e) => {
            if (chapterPopup.classList.contains('show') &&
                !chapterPopup.contains(e.target) &&
                !chapterBtn.contains(e.target)) {
                chapterPopup.classList.remove('show');
            }
        });

        // Prevent closing when clicking inside popup
        chapterPopup.addEventListener('click', (e) => {
            e.stopPropagation();
        });
    }
})();

// Global Chapter Update Function
// ============================================================

// === 过渡期 window 挂载（Phase 5 保留，Phase 7 删除 shared/ 后移除）===
// window.speakerFilterSkipTime 已在上方声明处挂载（对应原行 3078）
window.initSpeakerFilter = initSpeakerFilter;
