import * as acorn from 'acorn';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');
const APP_JS = join(ROOT, 'src', 'app.js');
const MODULES_DIR = join(ROOT, 'src', 'modules');

const stepArg = process.argv[2];
if (!stepArg) {
  console.error('Usage: node scripts/phase6-extract.js <step1|step2|step3|step4|step5|step6>');
  process.exit(1);
}

const STEPS = {
  step1: {
    module: 'sidepanel-chrome-bridge.js',
    functions: [
      'downloadDict','clearDictCache','updateDictUI','lookupWord','setStatus',
      'syncToggleToStorage','loadAndApplyOptionsSettings','setupPopupManagement',
      '_escapeHtml','renderRecentWatchList','openRecentItem','initWordbookUI',
      'toggleStudyBookmark','_syncStudylistBookmarkState','getCurrentSourceId',
      'getSidepanelOpenListSettings','isOpenListSubtitleFile','openSidepanelOpenListBrowser',
      'navigateSidepanelOpenList','formatFileSizeSidepanel','loadSidepanelOpenListFile',
      'getOpenListSettings','saveOpenListSettings','initOpenListClient',
      'createOpenListBrowserModal','openListNavigate','updateOpenListSelectionInfo',
      'loadOpenListSelectedFiles','openOpenListBrowser','initLocalViewUI',
    ],
    description: 'Chrome 通信桥与设置',
  },
  step2: {
    module: 'sidepanel-media-engine.js',
    functions: [
      'mediaEngine','localMediaEngine','switchToLocalEngine','switchToYouTubeEngine',
      'executeInMainWorld','sendToTab','setupTimePolling','updatePlayState',
      'updateMediaInfo','handleMediaEnded','updateVolumeIcon','setPlaybackRate',
      'updateSliderBackground','updateUI',
    ],
    description: '远程播放引擎',
  },
  step3: {
    module: 'sidepanel-subtitle-fetch.js',
    functions: [
      'getCaptionTracks','fetchJson3','processSubtitles','processXmlSubtitles',
      'processBilibiliSubtitles','segmentWithTokenizer','annotateVocab',
      'convertLinesToSubtitlesData','_initAfterDataLoaded','showTrackSelector',
      '_trackLabel','_normalizeLang','_isChineseLang','loadWebSubtitles',
      'loadYouTubeSubtitles','handleFileUpload','handleLocalFileImport','openFileStore',
      'parseSubtitleText','parseSrtOrVtt','parseLrc','parseAss','parseTimeString',
      'parseAssTime','_detectLangSimple','_tokenizeSubtitleLines','_kataToHira',
      '_applyVerbatimLinesInSidepanel','_buildCharToVerbatimMap','_applyTranslationContent',
      'loadSubtitleFromLrcText','fetchBilibiliSubtitleTracksFromApi',
      'performSidepanelMusicSearch','escapeHtmlSidepanel','loadMusicLyricOnlyInSidepanel',
      'getFileExt','isMediaFile','isSubtitleFile','isVideoFile',
    ],
    description: '字幕抓取与解析',
  },
  step4: {
    module: 'sidepanel-tab-migration.js',
    functions: [
      'detectCompanionPlatform','isVideoUrlForPlatform','findCompanionVideoTab',
      'findYouTubeVideoTab','serializeCurrentState','deserializeAndApplyState',
      'migrateToTab','restoreOpenlistPairing',
    ],
    description: 'tab 发现与状态迁移',
  },
  step5: {
    module: 'sidepanel-cc-inject.js',
    functions: [
      'activateCC','deactivateCC','toggleCC','updateCCSettings',
      'updateCCOverlayContent','bindGlobalCCSettings',
    ],
    description: 'CC 覆盖注入主页面',
  },
  step6: {
    module: 'sidepanel-translate.js',
    functions: [
      '_showTranslationStatus','translateAllSubtitles','_initTranslation',
    ],
    description: '字幕翻译',
  },
};

const step = STEPS[stepArg];
if (!step) {
  console.error(`Unknown step: ${stepArg}. Available: ${Object.keys(STEPS).join(', ')}`);
  process.exit(1);
}

console.log(`=== Phase 6 Step: ${stepArg} -> ${step.module} (${step.description}) ===\n`);

const source = readFileSync(APP_JS, 'utf8');
const ast = acorn.parse(source, {
  ecmaVersion: 'latest',
  sourceType: 'module',
  locations: true,
  ranges: true,
  allowAwaitOutsideFunction: true,
  allowHashBang: true,
  allowReturnOutsideFunction: true,
});

function findFunctionNodes(ast, names) {
  const wanted = new Set(names);
  const found = new Map();
  for (const node of ast.body) {
    if (node.type === 'FunctionDeclaration' && node.id && wanted.has(node.id.name)) {
      found.set(node.id.name, { node, kind: 'FunctionDeclaration' });
    } else if (node.type === 'VariableDeclaration') {
      for (const decl of node.declarations) {
        if (decl.id && decl.id.type === 'Identifier' && decl.init) {
          if (decl.init.type === 'ArrowFunctionExpression' || decl.init.type === 'FunctionExpression') {
            if (wanted.has(decl.id.name)) {
              found.set(decl.id.name, { node, kind: 'VarAssign' });
            }
          } else if (decl.init.type === 'ObjectExpression' && wanted.has(decl.id.name)) {
            found.set(decl.id.name, { node, kind: 'ObjectAssign' });
          }
        }
      }
    } else if (
      node.type === 'ExpressionStatement' &&
      node.expression.type === 'AssignmentExpression' &&
      node.expression.left.type === 'MemberExpression'
    ) {
      const left = node.expression.left;
      let root = left.object;
      while (root && root.type === 'MemberExpression') root = root.object;
      if (root && root.type === 'Identifier' && root.name === 'window') {
        const propName = left.property.name || left.property.value;
        const right = node.expression.right;
        if (wanted.has(propName) && (right.type === 'ArrowFunctionExpression' || right.type === 'FunctionExpression')) {
          found.set(propName, { node, kind: 'WindowMount' });
        }
      }
    }
  }
  return found;
}

const found = findFunctionNodes(ast, step.functions);
console.log(`Found ${found.size}/${step.functions.length} functions in app.js`);

const missing = step.functions.filter((n) => !found.has(n));
if (missing.length > 0) {
  console.log(`Missing (already extracted or not found): ${missing.join(', ')}`);
}

if (found.size === 0) {
  console.log('Nothing to extract. Exiting.');
  process.exit(0);
}

const sortedFuncs = Array.from(found.entries()).sort((a, b) => a[1].node.start - b[1].node.start);

const extractedCode = [];
const windowMounts = [];
for (const [name, { node, kind }] of sortedFuncs) {
  const code = source.slice(node.start, node.end);
  extractedCode.push(code);
  if (kind !== 'WindowMount') {
    windowMounts.push(`window.${name} = ${name};`);
  }
  console.log(`  ${name} (${kind}, lines ${node.loc.start.line}-${node.loc.end.line})`);
}

const header = `// === ${step.module} — ${step.description} ===
// Phase 6 拆分自 src/app.js（sidepanel 入口）
// 源函数: ${step.functions.join(', ')}
// 策略: var + window 挂载过渡（Phase 7 删除 shared/ 后改 ES module export）

`;

const footer = `
// === window 挂载（过渡期，Phase 7 删除 shared/ 后移除）===
${windowMounts.join('\n')}
`;

const modulePath = join(MODULES_DIR, step.module);
let moduleContent;
if (existsSync(modulePath)) {
  const existing = readFileSync(modulePath, 'utf8');
  const insertPos = existing.lastIndexOf('// === window 挂载');
  if (insertPos > 0) {
    const newCode = extractedCode.join('\n\n') + '\n\n';
    moduleContent = existing.slice(0, insertPos) + newCode + existing.slice(insertPos);
  } else {
    moduleContent = existing + '\n\n' + extractedCode.join('\n\n');
  }
  const mountSection = windowMounts.join('\n');
  if (!moduleContent.includes(mountSection)) {
    moduleContent += '\n' + mountSection + '\n';
  }
} else {
  moduleContent = header + extractedCode.join('\n\n') + '\n' + footer;
}
writeFileSync(modulePath, moduleContent, 'utf8');
console.log(`\nUpdated: ${modulePath} (${moduleContent.split('\n').length} lines)`);

const linesToDelete = new Set();
for (const [name, { node }] of found) {
  const startLine = node.loc.start.line;
  const endLine = node.loc.end.line;
  for (let l = startLine; l <= endLine; l++) linesToDelete.add(l);
}

const lines = source.split('\n');
const newLines = [];
for (let i = 1; i <= lines.length; i++) {
  if (!linesToDelete.has(i)) newLines.push(lines[i - 1]);
}

let hasImport = false;
for (const line of newLines) {
  if (line.includes(`import './modules/${step.module}';`)) {
    hasImport = true;
    break;
  }
}
if (!hasImport) {
  let insertIdx = 0;
  for (let i = 0; i < newLines.length; i++) {
    if (newLines[i].includes("import './modules/tooltip-bookmark.js';")) {
      insertIdx = i + 1;
      break;
    }
  }
  if (insertIdx === 0) {
    for (let i = 0; i < newLines.length; i++) {
      if (newLines[i].startsWith('import ')) insertIdx = i + 1;
    }
  }
  newLines.splice(insertIdx, 0, `import './modules/${step.module}';`);
}

const result = newLines.join('\n');
writeFileSync(APP_JS, result, 'utf8');
console.log(`Updated app.js: ${result.split('\n').length} lines (deleted ${lines.length - newLines.length} lines)`);