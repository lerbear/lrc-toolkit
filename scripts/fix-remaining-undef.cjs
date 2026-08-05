#!/usr/bin/env node
/**
 * fix-remaining-undef.cjs — 修复剩余的 no-undef 错误
 */
const fs = require('fs');

// 1. app-state.js: 移除 initExportBindings 调用
let f = 'src/player/modules/app-state.js';
let src = fs.readFileSync(f, 'utf-8');
src = src.replace(/if\s*\(\s*typeof\s+initExportBindings\s*===\s*['"]function['"]\s*\)\s*initExportBindings\(\);?\n?/g, '');
fs.writeFileSync(f, src, 'utf-8');
console.log('Fixed app-state.js: initExportBindings');

// 2. card-management.js: activeOutline → window.activeOutline
f = 'src/player/modules/card-management.js';
src = fs.readFileSync(f, 'utf-8');
src = src.replace(/\bactiveOutline\b/g, 'window.activeOutline');
fs.writeFileSync(f, src, 'utf-8');
console.log('Fixed card-management.js: activeOutline');

// 3. search-outline.js: renderStudyListBatch → window.renderStudyListBatch
f = 'src/player/modules/search-outline.js';
src = fs.readFileSync(f, 'utf-8');
src = src.replace(/\brenderStudyListBatch\b/g, 'window.renderStudyListBatch');
fs.writeFileSync(f, src, 'utf-8');
console.log('Fixed search-outline.js: renderStudyListBatch');

// 4. subtitle-navigate.js: 添加 filteredActiveLineIndex 声明
f = 'src/player/modules/subtitle-navigate.js';
src = fs.readFileSync(f, 'utf-8');
if (!src.includes('let filteredActiveLineIndex')) {
  const lastImportMatch = src.match(/(import[^\n]*;\n)+/);
  if (lastImportMatch) {
    const insertPos = lastImportMatch.index + lastImportMatch[0].length;
    src = src.slice(0, insertPos) + '\nlet filteredActiveLineIndex = -1;\n' + src.slice(insertPos);
  }
}
fs.writeFileSync(f, src, 'utf-8');
console.log('Fixed subtitle-navigate.js: filteredActiveLineIndex');

// 5. subtitle-render.js: renderFilters → window.renderFilters
f = 'src/player/modules/subtitle-render.js';
src = fs.readFileSync(f, 'utf-8');
src = src.replace(/\brenderFilters\b/g, 'window.renderFilters');
fs.writeFileSync(f, src, 'utf-8');
console.log('Fixed subtitle-render.js: renderFilters');

// 6. tooltip-bookmark.js: 添加 _tooltipVocabData 和 _tooltipHideTimer 声明
f = 'src/player/modules/tooltip-bookmark.js';
src = fs.readFileSync(f, 'utf-8');
if (!src.includes('let _tooltipVocabData')) {
  const lastImportMatch = src.match(/(import[^\n]*;\n)+/);
  if (lastImportMatch) {
    const insertPos = lastImportMatch.index + lastImportMatch[0].length;
    src = src.slice(0, insertPos) + '\nlet _tooltipVocabData = null;\nlet _tooltipHideTimer = null;\n' + src.slice(insertPos);
  }
}
fs.writeFileSync(f, src, 'utf-8');
console.log('Fixed tooltip-bookmark.js: _tooltipVocabData, _tooltipHideTimer');

console.log('Done');