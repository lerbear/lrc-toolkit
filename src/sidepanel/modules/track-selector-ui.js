// ============================================================
// track-selector-ui.js - sidepanel 轨道选择器 UI 包装
// 纯逻辑走共享层 track-selector-logic，UI/DOM/主题由入口层自管
// ============================================================

import { buildTrackSelectorState, trackLabel } from '../../modules/track-selector-logic.js';

export function showTrackSelector(tracks, site) {
    return new Promise((resolve) => {
        const { sorted, defaultMain, defaultTransValue } = buildTrackSelectorState(tracks);

        // Build modal with dropdown selects
        const overlay = document.createElement('div');
        overlay.id = 'track-selector-overlay';
        overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:10000;display:flex;align-items:center;justify-content:center;';

        const isDark = document.body.classList.contains('dark-mode');
        const bg = isDark ? '#1e1e2e' : '#fff';
        const fg = isDark ? '#cdd6f4' : '#1e1e2e';
        const border = isDark ? '#45475a' : '#e5e7eb';
        const mutedFg = isDark ? '#a6adc8' : '#6b7280';
        const accentBorder = '#4f86f7';
        const selectBg = isDark ? '#313244' : '#f3f4f6';

        const modal = document.createElement('div');
        modal.style.cssText = `background:${bg};color:${fg};border-radius:12px;padding:20px;min-width:260px;max-width:360px;box-shadow:0 8px 32px rgba(0,0,0,0.3);`;

        // Main track select
        let html = `<div style="font-size:15px;font-weight:600;margin-bottom:14px;">选择字幕轨道</div>`;

        html += `<div style="font-size:12px;font-weight:500;color:${mutedFg};margin-bottom:4px;">原文轨道</div>`;
        html += `<select id="track-selector-main" style="width:100%;padding:8px 10px;border-radius:8px;border:1px solid ${border};background:${selectBg};color:${fg};font-size:13px;cursor:pointer;margin-bottom:12px;appearance:auto;">`;
        for (let i = 0; i < sorted.length; i++) {
            html += `<option value="${i}"${i === defaultMain ? ' selected' : ''}>${trackLabel(sorted[i])}</option>`;
        }
        html += `</select>`;

        // Translation select: track options + special options (none, machine)
        html += `<div style="font-size:12px;font-weight:500;color:${mutedFg};margin-bottom:4px;">翻译轨道</div>`;
        html += `<select id="track-selector-trans" style="width:100%;padding:8px 10px;border-radius:8px;border:1px solid ${border};background:${selectBg};color:${fg};font-size:13px;cursor:pointer;margin-bottom:14px;appearance:auto;">`;
        html += `<option value="none"${defaultTransValue === 'none' ? ' selected' : ''}>无</option>`;
        html += `<option value="machine">机翻（Google / 微软）</option>`;
        html += `<optgroup label="字幕轨道">`;
        for (let i = 0; i < sorted.length; i++) {
            const v = 'track:' + i;
            html += `<option value="${v}"${defaultTransValue === v ? ' selected' : ''}>${trackLabel(sorted[i])}</option>`;
        }
        html += `</optgroup>`;
        html += `</select>`;

        html += `<div style="display:flex;gap:8px;justify-content:flex-end;">`;
        html += `<button id="track-selector-cancel" style="padding:6px 16px;border-radius:6px;border:1px solid ${border};background:transparent;color:${fg};font-size:13px;cursor:pointer;">取消</button>`;
        html += `<button id="track-selector-ok" style="padding:6px 16px;border-radius:6px;border:none;background:${accentBorder};color:#fff;font-size:13px;cursor:pointer;font-weight:500;">加载</button>`;
        html += `</div>`;

        modal.innerHTML = html;
        overlay.appendChild(modal);
        document.body.appendChild(overlay);

        modal.querySelector('#track-selector-ok').addEventListener('click', () => {
            const mainIdx = parseInt(modal.querySelector('#track-selector-main').value);
            const transVal = modal.querySelector('#track-selector-trans').value;
            overlay.remove();

            const result = { trackIndex: sorted[mainIdx]._origIndex };
            if (transVal === 'machine') {
                result.useMachineTranslation = true;
            } else if (transVal.startsWith('track:')) {
                result.translationTrackIndex = sorted[parseInt(transVal.split(':')[1])]._origIndex;
            }
            // else: 'none' → no translation
            resolve(result);
        });

        const cancel = () => { overlay.remove(); resolve(null); };
        modal.querySelector('#track-selector-cancel').addEventListener('click', cancel);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) cancel(); });
    });
}