// ============================================================
// sidepanel-cc-inject.js - Phase 6 extracted module
// ============================================================

import { AppState, AppConstants, _log, _warn } from '../../modules/state.js';

import { updateSubtitleHighlight } from '../../player/modules/subtitle-navigate.js';

import { mediaEngine, executeInMainWorld } from './sidepanel-media-engine.js';
import { state } from './sidepanel-shared.js';;

export let ccActive = false;

export function setCcActive(value) {
    ccActive = value;
    const ccBtn = document.getElementById('cc-btn');
    if (ccBtn) {
        if (ccActive) ccBtn.classList.add('active');
        else ccBtn.classList.remove('active');
    }
}

export let ccFontSize = 18;

export function setCcFontSize(value) {
    ccFontSize = value;
}

export async function activateCC() {
    if (!mediaEngine._tabId) return;

    try {
        await chrome.scripting.executeScript({
            target: { tabId: mediaEngine._tabId },
            files: ['src/pageScript.js'],
            world: 'MAIN'
        });
        await new Promise(r => setTimeout(r, 200));
    } catch (e) {
        console.warn('[LRC Toolkit] Page script injection skipped:', e.message);
    }

    if (AppState.subtitlesData.length > 0) {
        const ccData = AppState.subtitlesData.map((line, lineIdx) => {
            const nextLine = AppState.subtitlesData[lineIdx + 1];
            const lineEndMs = nextLine ? nextLine.timestamp : (line.timestamp + 5000);
            return {
                tStartMs: line.timestamp,
                durationMs: line.durationMs || (lineEndMs - line.timestamp),
                text: line.text,
                translation: line.translation || '',
                words: (line.words || []).map((w, wIdx) => {
                    const nextWord = line.words[wIdx + 1];
                    return {
                        surface: w.surface,
                        readingForm: w.reading || '',
                        dictionaryForm: w.vocab_prototype || w.surface,
                        partOfSpeech: [w.pos || 'その他'],
                        isVocab: w.is_vocab || false,
                        vocabLevel: w.vocab_level || '',
                        vocabMeaning: w.vocab_meaning || '',
                        tStartMs: w.timestamp,
                        tEndMs: nextWord ? nextWord.timestamp : lineEndMs,
                    };
                })
            };
        });

        try {
            await chrome.scripting.executeScript({
                target: { tabId: mediaEngine._tabId },
                world: 'MAIN',
                func: (data) => {
                    window.__lrcCCSubtitleData = { lines: data };
                    window.postMessage({ type: 'LRC_CC_ACTIVATE' }, '*');
                },
                args: [ccData]
            });
        } catch (e) {
            console.error('[LRC Toolkit] CC activate script failed:', e.message);
        }
    } else {
        try {
            await chrome.scripting.executeScript({
                target: { tabId: mediaEngine._tabId },
                world: 'MAIN',
                func: () => {
                    window.postMessage({ type: 'LRC_CC_ACTIVATE' }, '*');
                }
            });
        } catch (e) {
            console.error('[LRC Toolkit] CC activate script failed:', e.message);
        }
    }

    ccActive = true;
    const ccBtn = document.getElementById('cc-btn');
    if (ccBtn) ccBtn.classList.add('active');
}

export function deactivateCC() {
    if (!mediaEngine._tabId) return;
    console.log('[LRC Toolkit] deactivateCC called, ccActive was:', ccActive);
    executeInMainWorld(mediaEngine._tabId, () => {
        window.postMessage({ type: 'LRC_CC_DEACTIVATE' }, '*');
    });
    ccActive = false;
    const ccBtn = document.getElementById('cc-btn');
    if (ccBtn) ccBtn.classList.remove('active');
}

export function toggleCC() {
    if (ccActive) deactivateCC();
    else activateCC();
}

export function updateCCSettings() {
    if (!mediaEngine._tabId) return;
    const showRubyCheckbox = document.getElementById('show-ruby-checkbox');
    const showPosColorCheckbox = document.getElementById('show-pos-color-checkbox');
    const settings = {
        showReading: showRubyCheckbox?.checked ?? true,
        showPosColor: showPosColorCheckbox?.checked ?? true,
        fontSize: ccFontSize,
    };
    executeInMainWorld(mediaEngine._tabId, (s) => {
        window.postMessage({ type: 'LRC_CC_UPDATE_SETTINGS', settings: s }, '*');
    }, [settings]);
}

export function updateCCOverlayContent(time) {
    if (!ccActive || !mediaEngine._tabId) return;
}

export function bindGlobalCCSettings() {
    const ccSizeValue = document.getElementById('cc-font-size-value');
    if (ccSizeValue) {
        const min = parseInt(ccSizeValue.dataset.min) || 12;
        const max = parseInt(ccSizeValue.dataset.max) || 36;
        const step = parseInt(ccSizeValue.dataset.step) || 1;
        const unit = ccSizeValue.dataset.unit || 'px';

        const updateValue = (value) => {
            ccSizeValue.textContent = `[${value}${unit}]`;
            ccFontSize = value;
            updateCCSettings();
        };

        ccSizeValue.addEventListener('wheel', (e) => {
            if (ccSizeValue.querySelector('.cc-value-menu')) return;
            e.preventDefault();
            const delta = e.deltaY > 0 ? -step : step;
            let newValue = ccFontSize + delta;
            newValue = Math.max(min, Math.min(max, newValue));
            if (newValue !== ccFontSize) updateValue(newValue);
        });

        ccSizeValue.addEventListener('click', (e) => {
            e.stopPropagation();
            const existingMenu = ccSizeValue.querySelector('.cc-value-menu');
            if (existingMenu) { existingMenu.remove(); return; }

            const menu = document.createElement('div');
            menu.className = 'cc-value-menu';
            menu.style.cssText = 'position: absolute; right: 0; top: 100%; margin-top: 4px; background: white; border: 1px solid #ddd; border-radius: 6px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); max-height: 200px; overflow-y: auto; z-index: 1000;';
            menu.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });

            for (let i = min; i <= max; i += step) {
                const item = document.createElement('div');
                item.textContent = `${i}${unit}`;
                item.style.cssText = `padding: 8px 16px; cursor: pointer; font-family: monospace; font-size: 14px; ${i === ccFontSize ? 'background: #F5F2EB; color: #5E5A56;' : ''} ${i !== max ? 'border-bottom: 1px solid #f0f0f0;' : ''}`;
                item.addEventListener('click', (e) => { e.stopPropagation(); ccFontSize = i; updateValue(ccFontSize); menu.remove(); });
                item.addEventListener('mouseenter', () => { item.style.background = '#F5F2EB'; item.style.color = '#5E5A56'; });
                item.addEventListener('mouseleave', () => { if (i !== ccFontSize) { item.style.background = ''; item.style.color = ''; } });
                menu.appendChild(item);
            }

            ccSizeValue.style.position = 'relative';
            ccSizeValue.appendChild(menu);

            setTimeout(() => {
                const currentItem = Array.from(menu.children).find(item => item.textContent === `${ccFontSize}${unit}`);
                if (currentItem) currentItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }, 0);

            const closeMenu = (e) => { if (!ccSizeValue.contains(e.target)) { menu.remove(); document.removeEventListener('click', closeMenu); } };
            setTimeout(() => document.addEventListener('click', closeMenu), 0);
        });

        updateValue(ccFontSize);
    }

    const ccFsSizeValue = document.getElementById('cc-fs-font-size-value');
    if (ccFsSizeValue) {
        let ccFullscreenSize = 36;
        const min = parseInt(ccFsSizeValue.dataset.min) || 24;
        const max = parseInt(ccFsSizeValue.dataset.max) || 72;
        const step = parseInt(ccFsSizeValue.dataset.step) || 2;
        const unit = ccFsSizeValue.dataset.unit || 'px';

        const updateValue = (value) => {
            ccFsSizeValue.textContent = `[${value}${unit}]`;
            document.documentElement.style.setProperty('--cc-fullscreen-size', value + unit);
        };

        ccFsSizeValue.addEventListener('wheel', (e) => {
            if (ccFsSizeValue.querySelector('.cc-value-menu')) return;
            e.preventDefault();
            const delta = e.deltaY > 0 ? -step : step;
            let newValue = ccFullscreenSize + delta;
            newValue = Math.max(min, Math.min(max, newValue));
            if (newValue !== ccFullscreenSize) { ccFullscreenSize = newValue; updateValue(ccFullscreenSize); }
        });

        ccFsSizeValue.addEventListener('click', (e) => {
            e.stopPropagation();
            const existingMenu = ccFsSizeValue.querySelector('.cc-value-menu');
            if (existingMenu) { existingMenu.remove(); return; }

            const menu = document.createElement('div');
            menu.className = 'cc-value-menu';
            menu.style.cssText = 'position: absolute; right: 0; top: 100%; margin-top: 4px; background: white; border: 1px solid #ddd; border-radius: 6px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); max-height: 200px; overflow-y: auto; z-index: 1000;';
            menu.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });

            for (let i = min; i <= max; i += step) {
                const item = document.createElement('div');
                item.textContent = `${i}${unit}`;
                item.style.cssText = `padding: 8px 16px; cursor: pointer; font-family: monospace; font-size: 14px; ${i === ccFullscreenSize ? 'background: #F5F2EB; color: #5E5A56;' : ''} ${i !== max ? 'border-bottom: 1px solid #f0f0f0;' : ''}`;
                item.addEventListener('click', (e) => { e.stopPropagation(); ccFullscreenSize = i; updateValue(ccFullscreenSize); menu.remove(); });
                item.addEventListener('mouseenter', () => { item.style.background = '#F5F2EB'; item.style.color = '#5E5A56'; });
                item.addEventListener('mouseleave', () => { if (i !== ccFullscreenSize) { item.style.background = ''; item.style.color = ''; } });
                menu.appendChild(item);
            }

            ccFsSizeValue.style.position = 'relative';
            ccFsSizeValue.appendChild(menu);

            setTimeout(() => {
                const currentItem = Array.from(menu.children).find(item => item.textContent === `${ccFullscreenSize}${unit}`);
                if (currentItem) currentItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }, 0);

            const closeMenu = (e) => { if (!ccFsSizeValue.contains(e.target)) { menu.remove(); document.removeEventListener('click', closeMenu); } };
            setTimeout(() => document.addEventListener('click', closeMenu), 0);
        });

        updateValue(ccFullscreenSize);
    }
}
