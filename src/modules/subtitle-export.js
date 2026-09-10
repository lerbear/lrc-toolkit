// ============================================================
// subtitle-export.js - 导出功能模块（从 shared/export.js 迁移）
// ============================================================
import { AppState } from './state.js';
import { translateForExport } from './translate-batch.js';

let translateStateProvider = null;
let translateSettingsProvider = null;

export function setTranslateStateProvider(provider) {
    translateStateProvider = provider;
}

export function setTranslateSettingsProvider(provider) {
    translateSettingsProvider = provider;
}

export function millisecondsToASS(milliseconds) {
    const totalSeconds = milliseconds / 1000;
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = Math.floor(totalSeconds % 60);
    const cs = Math.floor((milliseconds % 1000) / 10);
    return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
}

export function millisecondsToSRT(milliseconds) {
    const totalSeconds = milliseconds / 1000;
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = Math.floor(totalSeconds % 60);
    const ms = Math.floor(milliseconds % 1000);
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')},${ms.toString().padStart(3, '0')}`;
}

export function millisecondsToLRC(milliseconds) {
    const totalSeconds = milliseconds / 1000;
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = Math.floor(totalSeconds % 60);
    const cs = Math.floor((totalSeconds % 1) * 100);
    return `[${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}]`;
}

export function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
}

function showSubtitleExportMenu() {
    const existingMenu = document.getElementById('export-modal-dialog');
    const existingOverlay = document.getElementById('export-modal-overlay');
    if (existingMenu) existingMenu.remove();
    if (existingOverlay) existingOverlay.remove();

    const menuContent = `
                    <h3 class="export-menu-header">导出字幕</h3>
                    
                    <div class="export-section-title">1. 选择格式</div>
                    <div class="export-format-grid" style="grid-template-columns: repeat(4, 1fr);">
                        <label class="format-option">
                            <input type="radio" name="sub-format" value="srt" checked>
                            <div class="format-card">SRT</div>
                        </label>
                        <label class="format-option">
                            <input type="radio" name="sub-format" value="ass">
                            <div class="format-card">ASS</div>
                        </label>
                        <label class="format-option">
                            <input type="radio" name="sub-format" value="lrc">
                            <div class="format-card">LRC</div>
                        </label>
                        <label class="format-option">
                            <input type="radio" name="sub-format" value="txt">
                            <div class="format-card">TXT</div>
                        </label>
                    </div>

                    <div class="export-section-title">2. 内容选项</div>
                    <div class="export-content-options">
                        <label class="checkbox-label">
                            <input type="checkbox" id="opt-original" checked> 包含原文
                        </label>
                        <label class="checkbox-label">
                            <input type="checkbox" id="opt-translation" checked> 包含翻译
                        </label>
                    </div>

                    <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 20px;">
                        <button id="export-cancel" style="padding: 8px 16px; border: 1px solid #ddd; border-radius: 6px; background: transparent; cursor: pointer; color: inherit;">取消</button>
                        <button id="export-confirm-btn" style="padding: 8px 20px; border: none; border-radius: 6px; background: #5E5A56; color: white; cursor: pointer; font-weight: 500;">导出</button>
                    </div>
                `;

    const html = `
                    <div id="export-modal-overlay" class="modal-overlay"></div>
                    <div id="export-modal-dialog" class="modal-dialog">
                        ${menuContent}
                    </div>
                `;
    document.body.insertAdjacentHTML('beforeend', html);

    document.getElementById('export-cancel').addEventListener('click', closeSubtitleMenu);
    document.getElementById('export-modal-overlay').addEventListener('click', closeSubtitleMenu);

    document.getElementById('export-confirm-btn').addEventListener('click', async () => {
        const format = document.querySelector('input[name="sub-format"]:checked').value;
        const incOriginal = document.getElementById('opt-original').checked;
        const incTrans = document.getElementById('opt-translation').checked;

        if (!incOriginal && !incTrans) {
            alert("请至少选择一项内容");
            return;
        }
        await exportGenericSubtitles(format, incOriginal, incTrans);
        closeSubtitleMenu();
    });
}

function closeSubtitleMenu() {
    const menu = document.getElementById('export-modal-dialog');
    const overlay = document.getElementById('export-modal-overlay');
    if (menu) menu.remove();
    if (overlay) overlay.remove();
}

function showQuickExportMenu() {
    const existingMenu = document.getElementById('quick-export-modal-dialog');
    const existingOverlay = document.getElementById('quick-export-modal-overlay');
    if (existingMenu) existingMenu.remove();
    if (existingOverlay) existingOverlay.remove();

    const exportOptions = [
        { id: 'html', label: 'HTML 项目', description: '保存修改后的 Ruby 和笔记' },
        { id: 'ruby', label: '假名标注', description: 'Ruby 格式：单词[读音]' },
        { id: 'studylist', label: 'Studylist', description: '完整生词列表，每行一个词' },
        { id: 'notes', label: '学习笔记', description: '包含时间戳、原文和翻译笔记' }
    ];

    const checkboxesHtml = exportOptions.map(opt => `
        <label class="csv-checkbox-label" title="${opt.description}">
            <input type="checkbox" class="quick-export-checkbox" value="${opt.id}" checked>
            <div class="csv-checkbox-text">
                <span class="csv-column-name">${opt.label}</span>
                <span class="csv-column-desc">${opt.description}</span>
            </div>
        </label>
    `).join('');

    const menuContent = `
        <h3 class="export-menu-header">快速导出</h3>

        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;">
            <div class="export-section-title" style="margin-bottom: 0;">选择导出内容</div>
            <button id="quick-export-select-all" style="padding: 4px 12px; border: 1px solid #ddd; border-radius: 4px; background: white; cursor: pointer; font-size: 12px; color: #5E5A56;">全选</button>
        </div>
        <div class="csv-columns-grid">
            ${checkboxesHtml}
        </div>

        <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 20px;">
            <button id="quick-export-cancel" style="padding: 8px 16px; border: 1px solid #ddd; border-radius: 6px; background: transparent; cursor: pointer; color: inherit;">取消</button>
            <button id="quick-export-confirm" style="padding: 8px 20px; border: none; border-radius: 6px; background: #5E5A56; color: white; cursor: pointer; font-weight: 500;">导出</button>
        </div>
    `;

    const html = `
        <div id="quick-export-modal-overlay" class="modal-overlay"></div>
        <div id="quick-export-modal-dialog" class="modal-dialog" style="max-width: 420px;">
            ${menuContent}
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);

    document.getElementById('quick-export-cancel').addEventListener('click', closeQuickExportMenu);
    document.getElementById('quick-export-modal-overlay').addEventListener('click', closeQuickExportMenu);

    const selectAllBtn = document.getElementById('quick-export-select-all');
    let allSelected = true;
    selectAllBtn.addEventListener('click', () => {
        allSelected = !allSelected;
        const checkboxes = document.querySelectorAll('.quick-export-checkbox');
        checkboxes.forEach(cb => cb.checked = allSelected);
        selectAllBtn.textContent = allSelected ? '全不选' : '全选';
    });

    document.getElementById('quick-export-confirm').addEventListener('click', () => {
        const selectedTypes = Array.from(document.querySelectorAll('.quick-export-checkbox:checked'))
            .map(cb => cb.value);
        
        closeQuickExportMenu();
        
        selectedTypes.forEach(type => {
            switch (type) {
                case 'html':
                    saveProjectHTML();
                    break;
                case 'ruby':
                    exportRubyTxt();
                    break;
                case 'studylist':
                    exportStudylist();
                    break;
                case 'notes':
                    exportAsMarkdownNotes();
                    break;
            }
        });
    });
}

function closeQuickExportMenu() {
    const menu = document.getElementById('quick-export-modal-dialog');
    const overlay = document.getElementById('quick-export-modal-overlay');
    if (menu) menu.remove();
    if (overlay) overlay.remove();
}

function showCSVExportMenu() {
    const existingMenu = document.getElementById('csv-export-modal-dialog');
    const existingOverlay = document.getElementById('csv-export-modal-overlay');
    if (existingMenu) existingMenu.remove();
    if (existingOverlay) existingOverlay.remove();

    const availableColumns = [
        { id: 'index', label: '序号', description: '行号' },
        { id: 'timestamp', label: '时间戳', description: '毫秒数' },
        { id: 'time_str', label: '时间', description: '格式化时间 (00:00:00)' },
        { id: 'text', label: '原文', description: '日文原文' },
        { id: 'reading', label: '假名', description: 'Ruby注音标注' },
        { id: 'translation', label: '翻译', description: '中文翻译' },
        { id: 'notes', label: '笔记', description: '学习笔记' },
        { id: 'chapter', label: '章节', description: '章节名称' },
        { id: 'speaker', label: '说话人', description: '说话人名称' },
        { id: 'vocab', label: '生词', description: '生词列表' }
    ];

    const defaultColumns = ['index', 'text', 'reading', 'translation', 'notes'];

    const checkboxesHtml = availableColumns.map(col => `
        <label class="csv-checkbox-label" title="${col.description}">
            <input type="checkbox" class="csv-column-checkbox" value="${col.id}" ${defaultColumns.includes(col.id) ? 'checked' : ''}>
            <div class="csv-checkbox-text">
                <span class="csv-column-name">${col.label}</span>
                <span class="csv-column-desc">${col.description}</span>
            </div>
        </label>
    `).join('');

    const menuContent = `
        <h3 class="export-menu-header">导出 CSV 数据</h3>

        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;">
            <div class="export-section-title" style="margin-bottom: 0;">选择列</div>
            <button id="csv-export-select-all" style="padding: 4px 12px; border: 1px solid #ddd; border-radius: 4px; background: white; cursor: pointer; font-size: 12px; color: #5E5A56;">全选</button>
        </div>
        <div class="csv-columns-grid">
            ${checkboxesHtml}
        </div>

        <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 20px;">
            <button id="csv-export-cancel" style="padding: 8px 16px; border: 1px solid #ddd; border-radius: 6px; background: transparent; cursor: pointer; color: inherit;">取消</button>
            <button id="csv-export-confirm" style="padding: 8px 20px; border: none; border-radius: 6px; background: #5E5A56; color: white; cursor: pointer; font-weight: 500;">导出 CSV</button>
        </div>
    `;

    const html = `
        <div id="csv-export-modal-overlay" class="modal-overlay"></div>
        <div id="csv-export-modal-dialog" class="modal-dialog" style="max-width: 500px;">
            ${menuContent}
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);

    document.getElementById('csv-export-cancel').addEventListener('click', closeCSVExportMenu);
    document.getElementById('csv-export-modal-overlay').addEventListener('click', closeCSVExportMenu);

    const selectAllBtn = document.getElementById('csv-export-select-all');
    let allSelected = true;
    selectAllBtn.addEventListener('click', () => {
        allSelected = !allSelected;
        const checkboxes = document.querySelectorAll('.csv-column-checkbox');
        checkboxes.forEach(cb => cb.checked = allSelected);
        selectAllBtn.textContent = allSelected ? '全不选' : '全选';
    });

    document.getElementById('csv-export-confirm').addEventListener('click', () => {
        const checkboxes = document.querySelectorAll('.csv-column-checkbox:checked');
        const selectedColumns = Array.from(checkboxes).map(cb => cb.value);

        if (selectedColumns.length === 0) {
            alert("请至少选择一列");
            return;
        }

        exportCSV(selectedColumns);
        closeCSVExportMenu();
    });
}

function closeCSVExportMenu() {
    const menu = document.getElementById('csv-export-modal-dialog');
    const overlay = document.getElementById('csv-export-modal-overlay');
    if (menu) menu.remove();
    if (overlay) overlay.remove();
}

function exportCSV(selectedColumns) {
    if (!AppState.subtitlesData || AppState.subtitlesData.length === 0) {
        alert('没有可导出的数据');
        return;
    }

    let csv = '\uFEFF';

    const columnLabels = {
        'index': '序号',
        'timestamp': '时间戳(ms)',
        'time_str': '时间',
        'text': '原文',
        'reading': '假名',
        'translation': '翻译',
        'notes': '笔记',
        'chapter': '章节',
        'speaker': '说话人',
        'vocab': '生词'
    };

    csv += selectedColumns.map(col => columnLabels[col] || col).join(',') + '\n';

    AppState.subtitlesData.forEach((line, index) => {
        const rowData = [];

        selectedColumns.forEach(col => {
            let value = '';

            switch (col) {
                case 'index':
                    value = (index + 1).toString();
                    break;
                case 'timestamp':
                    value = line.timestamp ? line.timestamp.toString() : '';
                    break;
                case 'time_str':
                    value = line.timestamp ? millisecondsToSRT(line.timestamp).split(',')[0] : '';
                    break;
                case 'text':
                    value = line.text || '';
                    break;
                case 'reading':
                    if (line.words && line.words.length > 0) {
                        value = line.words.map(w => {
                            if (w.reading && w.reading.trim() !== '') {
                                return `${w.surface}[${w.reading}]`;
                            }
                            return w.surface;
                        }).join('');
                    }
                    break;
                case 'translation':
                    value = line.translation || '';
                    break;
                case 'notes':
                    value = line.notes || '';
                    break;
                case 'chapter':
                    if (line.chapterIndex !== undefined && line.chapterIndex >= 0 && AppState.chaptersData && AppState.chaptersData.length > 0) {
                        value = AppState.chaptersData[line.chapterIndex].title || '';
                    } else {
                        value = '';
                    }
                    break;
                case 'speaker':
                    value = line.speaker || '';
                    break;
                case 'vocab':
                    if (line.words) {
                        const vocabSet = new Set();
                        line.words.forEach(w => {
                            if (w.is_vocab) {
                                const vocabText = w.vocab_orig_text || w.surface;
                                vocabSet.add(vocabText);
                            }
                        });
                        value = Array.from(vocabSet).join('; ');
                    }
                    break;
            }

            if (value.includes(',') || value.includes('"') || value.includes('\n')) {
                value = '"' + value.replace(/"/g, '""') + '"';
            }

            rowData.push(value);
        });

        csv += rowData.join(',') + '\n';
    });

    const filename = 'subtitle_data.csv';
    downloadFile(csv, filename, 'text/csv;charset=utf-8');
}

async function exportGenericSubtitles(format, includeOriginal, includeTranslation) {
    if (!AppState.subtitlesData || AppState.subtitlesData.length === 0) {
        alert('无字幕可导出');
        return;
    }

    if (includeTranslation) {
        const state = translateStateProvider?.();
        const settings = translateSettingsProvider?.();
        if (state && settings) {
            console.log('[Export] 导出前翻译未翻译条目...');
            try {
                await translateForExport({
                    subtitlesData: AppState.subtitlesData,
                    state,
                    settings,
                    onProgress: (done, total) => {
                        console.debug(`[Export] 翻译进度: ${done}/${total}`);
                    },
                });
            } catch (e) {
                console.warn('[Export] 导出前翻译失败，继续导出已有译文:', e?.message || e);
            }
        }
    }

    let content = '';

    if (format === 'ass') {
        const textColor = '&H00333333';
        const outlineColor = '&H00FFFFFF';

        content += `[Script Info]
; Script generated by LRC Player
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
Timer: 100.0000

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,60,${textColor},&H000000FF,${outlineColor},&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,20,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
    }

    AppState.subtitlesData.forEach((line, index) => {
        let lineContent = '';

        if (format === 'ass') {
            if (includeOriginal) lineContent += line.text;
            if (includeOriginal && includeTranslation && line.translation) lineContent += '\\N';
            if (includeTranslation && line.translation) lineContent += line.translation;
        } else {
            if (includeOriginal) lineContent += line.text;
            if (includeOriginal && includeTranslation && line.translation) lineContent += '\n';
            if (includeTranslation && line.translation) lineContent += line.translation;
        }

        if (!lineContent.trim()) return;

        const nextTimestamp = (index < AppState.subtitlesData.length - 1) ? AppState.subtitlesData[index + 1].timestamp : (line.timestamp + 2000);

        if (format === 'srt') {
            content += `${index + 1}\n`;
            content += `${millisecondsToSRT(line.timestamp)} --> ${millisecondsToSRT(nextTimestamp)}\n`;
            content += `${lineContent}\n\n`;

        } else if (format === 'ass') {
            const start = millisecondsToASS(line.timestamp);
            const end = millisecondsToASS(nextTimestamp);
            const styleName = line.speaker ? line.speaker : 'Default';
            content += `Dialogue: 0,${start},${end},${styleName},,0,0,0,,${lineContent}\n`;

        } else if (format === 'lrc') {
            const lrcLineContent = lineContent.replace(/\n/g, '  ').replace(/\\N/g, '  ');
            content += `${millisecondsToLRC(line.timestamp)}${lrcLineContent}\n`;

        } else if (format === 'txt') {
            content += lineContent.replace(/\\N/g, '\n') + '\n';
        }
    });

    const filename = `subtitle.${format}`;
    downloadFile(content, filename, 'text/plain;charset=utf-8');
}

function saveProjectHTML() {
    const clone = document.documentElement.cloneNode(true);

    clone.querySelectorAll('script[src*="vflset"], script[src*="www-widgetapi"], [id*="www-widgetapi"]').forEach(el => el.remove());

    const freshData = JSON.stringify(AppState.subtitlesData);
    const dataScript = clone.querySelector('#subtitles-data');
    if (dataScript) dataScript.textContent = freshData;

    const idsToClear = ['#outline-container', '#study-list', '#stage'];
    idsToClear.forEach(id => {
        const el = clone.querySelector(id);
        if (el) {
            if (id === '#stage') { el.innerHTML = ''; el.className = 'stage'; }
            else el.innerHTML = '';
        }
    });

    clone.querySelectorAll('.open, .active, .show').forEach(el => el.classList.remove('open', 'active', 'show'));

    const htmlContent = '<!DOCTYPE html>' + clone.outerHTML;
    let fileName = 'StudyPlayer_Project.html';
    const mediaInfoEl = document.getElementById("media-info");
    if (mediaInfoEl) {
        try {
            const info = JSON.parse(mediaInfoEl.textContent);
            if (info.subtitle_filename) fileName = info.subtitle_filename.replace(/\.[^/.]+$/, "") + "_saved.html";
        } catch (e) { }
    }
    downloadFile(htmlContent, fileName, 'text/html;charset=utf-8');
}

function showExportMenu(type) {
    const existingMenu = document.getElementById('export-format-menu');
    const existingOverlay = document.getElementById('export-overlay');
    if (existingMenu) existingMenu.remove();
    if (existingOverlay) existingOverlay.remove();

    let menuContent = '';
    let confirmCallback = null;

    if (type === 'data') {
        menuContent = `
                        <h3 class="export-menu-header">导出数据 (Export Data)</h3>
                        <div style="display: flex; flex-direction: column; gap: 10px; margin-bottom: 20px;">
                            <button class="panel-btn" data-export-action="ruby-txt" style="text-align:left; justify-content: flex-start;">
                                📝 导出假名标注 (.txt)
                            </button>
                            <button class="panel-btn" data-export-action="markdown-notes" style="text-align:left; justify-content: flex-start;">
                                📒 导出学习笔记 (.md)
                            </button>
                        </div>
                        <div style="text-align: right;">
                            <button id="export-cancel" style="padding: 6px 12px; border: 1px solid #ddd; background: #fff; border-radius: 4px; cursor: pointer;">关闭</button>
                        </div>
                    `;
    } else if (type === 'subtitles') {
        menuContent = `
                        <h3 class="export-menu-header">导出字幕 (Export Subtitles)</h3>
                        
                        <div class="export-section-title">1. 选择格式 (Format)</div>
                        <div class="export-format-grid">
                            <label class="format-option">
                                <input type="radio" name="sub-format" value="srt" checked>
                                <div class="format-card">SRT</div>
                            </label>
                            <label class="format-option">
                                <input type="radio" name="sub-format" value="lrc">
                                <div class="format-card">LRC</div>
                            </label>
                            <label class="format-option">
                                <input type="radio" name="sub-format" value="txt">
                                <div class="format-card">TXT</div>
                            </label>
                        </div>

                        <div class="export-section-title">2. 内容选项 (Content)</div>
                        <div class="export-content-options">
                            <label class="checkbox-label">
                                <input type="checkbox" id="opt-original" checked> 包含原文
                            </label>
                            <label class="checkbox-label">
                                <input type="checkbox" id="opt-translation" checked> 包含翻译
                            </label>
                        </div>

                        <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 10px;">
                            <button id="export-cancel" style="padding: 8px 16px; border: 1px solid #e5e7eb; border-radius: 6px; background: white; color: #374151; cursor: pointer; font-size: 13px;">取消</button>
                            <button id="export-confirm-subs" style="padding: 8px 16px; border: none; border-radius: 6px; background: #3b82f6; color: white; cursor: pointer; font-size: 13px; font-weight: 500;">导出</button>
                        </div>
                    `;

        confirmCallback = async () => {
            const format = document.querySelector('input[name="sub-format"]:checked').value;
            const incOriginal = document.getElementById('opt-original').checked;
            const incTrans = document.getElementById('opt-translation').checked;

            if (!incOriginal && !incTrans) {
                alert("请至少选择一项内容（原文或翻译）");
                return;
            }

            await exportGenericSubtitles(format, incOriginal, incTrans);
            closeExportMenu();
        };
    }

    const menuHTML = `
                    <div id="export-format-menu" class="popup-menu show" style="position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 340px; max-width: 90%; z-index: 3000; padding: 20px; cursor: default;">
                        ${menuContent}
                    </div>
                    <div id="export-overlay" style="position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.5); z-index: 2999; backdrop-filter: blur(2px);"></div>
                `;

    document.body.insertAdjacentHTML('beforeend', menuHTML);

    const cancelBtn = document.getElementById('export-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', closeExportMenu);
    document.getElementById('export-overlay').addEventListener('click', closeExportMenu);

    // CSP 兼容：addEventListener 替代 onclick
    const rubyBtn = document.querySelector('[data-export-action="ruby-txt"]');
    if (rubyBtn) rubyBtn.addEventListener('click', () => { exportRubyTxt(); closeExportMenu(); });
    const mdBtn = document.querySelector('[data-export-action="markdown-notes"]');
    if (mdBtn) mdBtn.addEventListener('click', () => { exportAsMarkdownNotes(); closeExportMenu(); });

    const confirmBtn = document.getElementById('export-confirm-subs');
    if (confirmBtn && confirmCallback) {
        confirmBtn.addEventListener('click', confirmCallback);
    }
}

function closeExportMenu() {
    const menu = document.getElementById('export-format-menu');
    const overlay = document.getElementById('export-overlay');
    if (menu) menu.remove();
    if (overlay) overlay.remove();
}

function exportRubyTxt() {
    let text = '';
    AppState.subtitlesData.forEach(line => {
        line.words.forEach(word => {
            if (word.reading && word.reading.trim() !== '') {
                text += `${word.surface}[${word.reading}]`;
            } else {
                text += word.surface;
            }
        });
        text += '\n';
    });
    downloadFile(text, 'ruby.txt', 'text/plain;charset=utf-8');
}

function exportStudylist() {
    const vocabMap = new Map();

    AppState.subtitlesData.forEach(line => {
        if (line.words) {
            line.words.forEach(word => {
                if (word.is_vocab) {
                    const vocabKey = word.vocab_orig_text || word.surface;

                    if (!vocabMap.has(vocabKey)) {
                        vocabMap.set(vocabKey, {
                            surface: vocabKey,
                            prototype: word.vocab_prototype || '',
                            reading: word.vocab_reading || word.reading || '',
                            level: word.vocab_level || '',
                            type: word.vocab_type || 'word',
                            meaning: word.vocab_meaning || ''
                        });
                    }
                }
            });
        }
    });

    let text = '';
    vocabMap.forEach(vocab => {
        text += `${vocab.surface}|${vocab.prototype}|${vocab.reading}|${vocab.level}|${vocab.type}|${vocab.meaning}\n`;
    });

    downloadFile(text, 'studylist.txt', 'text/plain;charset=utf-8');
}

function exportAsMarkdownNotes() {
    let md = '# 学习笔记\n\n';
    AppState.subtitlesData.forEach(line => {
        if (!line.translation) return;
        const time = millisecondsToSRT(line.timestamp).split(',')[0];
        md += `## [${time}] ${line.text}\n`;
        md += `> ${line.translation}\n\n`;
    });
    downloadFile(md, 'notes.md', 'text/markdown;charset=utf-8');
}

function setupPopup(btnId, popupId) {
    const btn = document.getElementById(btnId);
    const popup = document.getElementById(popupId);

    if (!btn || !popup) return;

    btn.addEventListener('click', function (e) {
        e.stopPropagation();
        const wasVisible = popup.classList.contains('show');

        document.querySelectorAll('.popup-menu').forEach(p => p.classList.remove('show'));

        if (!wasVisible) {
            popup.classList.add('show');
        }
    });

    popup.addEventListener('click', function (e) {
        e.stopPropagation();
    });
}

export function initExportBindings() {
    const btnQuickExport = document.getElementById('quick-export-btn');
    if (btnQuickExport) {
        btnQuickExport.addEventListener('click', showQuickExportMenu);
    }

    const btnCSV = document.getElementById('export-csv-btn');
    if (btnCSV) {
        btnCSV.addEventListener('click', showCSVExportMenu);
    }

    const btnSubs = document.getElementById('export-subs-group-btn');
    if (btnSubs) {
        btnSubs.addEventListener('click', showSubtitleExportMenu);
    }

    const btnSave = document.getElementById('save-project-btn');
    if (btnSave) {
        btnSave.addEventListener('click', saveProjectHTML);
    }

    setupPopup('text-size-btn', 'text-size-popup');
    setupPopup('display-settings-btn', 'display-settings-popup');
    setupPopup('speed-btn', 'speed-popup');

    document.addEventListener('click', function () {
        document.querySelectorAll('.popup-menu').forEach(p => p.classList.remove('show'));
    });
}

