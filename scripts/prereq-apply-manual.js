import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const result = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/prereq-dep-graph-result.json'), 'utf8'));

const manualAttribution = {
  '_log': { attribution: 'shared', reason: '日志工具，player 和 sidepanel 共用，应迁入 shared/state.js' },
  'renderMarkdown': { attribution: 'shared', reason: 'Markdown 渲染工具，两入口共用，应迁入 shared/utils.js' },
  'insertMarkdownSyntax': { attribution: 'shared', reason: 'Markdown 插入工具，应迁入 shared/utils.js' },
  'simpleMarkdown': { attribution: 'shared', reason: '简单 Markdown 工具，应迁入 shared/utils.js' },
  'escapeRegExp': { attribution: 'shared', reason: '正则转义工具，应迁入 shared/utils.js' },
  'debounce': { attribution: 'shared', reason: '防抖工具，应迁入 shared/utils.js' },
  'millisecondsToASS': { attribution: 'shared', reason: '字幕导出工具，应迁入 shared/subtitle-export.js' },
  'millisecondsToSRT': { attribution: 'shared', reason: '字幕导出工具，应迁入 shared/subtitle-export.js' },
  'millisecondsToLRC': { attribution: 'shared', reason: '字幕导出工具，应迁入 shared/subtitle-export.js' },
  'showSubtitleExportMenu': { attribution: 'shared', reason: '字幕导出菜单，应迁入 shared/subtitle-export.js' },
  'closeSubtitleMenu': { attribution: 'shared', reason: '字幕导出菜单关闭，应迁入 shared/subtitle-export.js' },
  'showQuickExportMenu': { attribution: 'shared', reason: '快速导出菜单，应迁入 shared/subtitle-export.js' },
  'closeQuickExportMenu': { attribution: 'shared', reason: '快速导出菜单关闭，应迁入 shared/subtitle-export.js' },
  'showCSVExportMenu': { attribution: 'shared', reason: 'CSV 导出菜单，应迁入 shared/subtitle-export.js' },
  'closeCSVExportMenu': { attribution: 'shared', reason: 'CSV 导出菜单关闭，应迁入 shared/subtitle-export.js' },
  'exportGenericSubtitles': { attribution: 'shared', reason: '通用字幕导出，应迁入 shared/subtitle-export.js' },
  'exportCSV': { attribution: 'shared', reason: 'CSV 导出，应迁入 shared/subtitle-export.js' },
  'exportRubyTxt': { attribution: 'shared', reason: 'Ruby 文本导出，应迁入 shared/subtitle-export.js' },
  'exportStudylist': { attribution: 'shared', reason: '学习列表导出，应迁入 shared/subtitle-export.js' },
  'exportAsMarkdownNotes': { attribution: 'shared', reason: 'Markdown 笔记导出，应迁入 shared/subtitle-export.js' },
  'renderStudyList': { attribution: 'shared', reason: '学习列表渲染，应迁入 shared/study-list.js' },
  'renderStudyListBatch': { attribution: 'shared', reason: '学习列表批量渲染，应迁入 shared/study-list.js' },
  'setupStudyListObserver': { attribution: 'shared', reason: '学习列表观察器，应迁入 shared/study-list.js' },
  'initChapters': { attribution: 'shared', reason: '章节初始化，应迁入 shared/study-list.js' },
  'syncPiPBodyClasses': { attribution: 'player-only', reason: 'PiP 画中画功能，player 专用' },
  'handleUserScroll': { attribution: 'player-only', reason: '用户滚动处理，player 专用' },
  'initGlobalScrollListeners': { attribution: 'player-only', reason: '全局滚动监听初始化，player 专用' },
  'findActiveLineIndex': { attribution: 'player-only', reason: '查找活动行索引，player 专用' },
  'updateCachedCards': { attribution: 'player-only', reason: '更新缓存卡片，player 专用' },
  'toggleRepeatMode': { attribution: 'player-only', reason: '重复模式切换，player 专用' },
  'updateRepeatInfo': { attribution: 'player-only', reason: '重复信息更新，player 专用' },
  'setRepeatInterval': { attribution: 'player-only', reason: '重复间隔设置，player 专用' },
  'showPlayer': { attribution: 'sidepanel-only', reason: '显示播放器，sidepanel UI 专用' },
  'initDynamicTags': { attribution: 'sidepanel-only', reason: '动态标签初始化，sidepanel UI 专用' },
  'renderFilters': { attribution: 'sidepanel-only', reason: '筛选器渲染，sidepanel UI 专用' },
  'toggleEditMode': { attribution: 'sidepanel-only', reason: '编辑模式切换，sidepanel UI 专用' },
  'saveEdit': { attribution: 'sidepanel-only', reason: '保存编辑，sidepanel UI 专用' },
  'parseAndSaveRubyText': { attribution: 'sidepanel-only', reason: '解析保存 Ruby 文本，sidepanel 专用' },
  'toggleDrawer': { attribution: 'sidepanel-only', reason: '抽屉切换，sidepanel onclick key' },
  'switchTab': { attribution: 'sidepanel-only', reason: 'tab 切换，sidepanel onclick key' },
  'setupSidebarScrollListeners': { attribution: 'sidepanel-only', reason: '侧边栏滚动监听，sidepanel 专用' },
  'toggleSearchBox': { attribution: 'sidepanel-only', reason: '搜索框切换，sidepanel onclick key' },
  'toggleFocusMode': { attribution: 'sidepanel-only', reason: '专注模式切换，sidepanel onclick key' },
  'toggleFilterSection': { attribution: 'sidepanel-only', reason: '筛选区切换，sidepanel onclick key' },
};

let updated = 0;
const stillUnknown = [];
for (const f of result.functions) {
  if (f.attribution === 'unknown' && manualAttribution[f.name]) {
    f.attribution = manualAttribution[f.name].attribution;
    f.reason = manualAttribution[f.name].reason + '（人工裁决）';
    updated++;
  } else if (f.attribution === 'unknown') {
    stillUnknown.push(f.name);
  }
}

result.classificationSummary = {
  shared: result.functions.filter(f => f.attribution === 'shared').length,
  'player-only': result.functions.filter(f => f.attribution === 'player-only').length,
  'sidepanel-only': result.functions.filter(f => f.attribution === 'sidepanel-only').length,
  unknown: result.functions.filter(f => f.attribution === 'unknown').length
};
result.unknownFunctions = stillUnknown;

fs.writeFileSync(
  path.join(ROOT, 'scripts/prereq-dep-graph-result.json'),
  JSON.stringify(result, null, 2),
  'utf8'
);

console.log(`人工裁决完成：更新 ${updated} 个函数`);
console.log(`仍为 unknown: ${stillUnknown.length}`);
if (stillUnknown.length > 0) console.log(stillUnknown);
console.log('最终分类:', result.classificationSummary);