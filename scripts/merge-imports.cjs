#!/usr/bin/env node
/**
 * merge-imports.cjs — 合并同一模块的多个 import 语句
 */
const fs = require('fs');
const acorn = require('acorn');
const MagicString = require('magic-string');

const files = [
  'src/player/modules/app-state.js',
  'src/player/modules/card-management.js',
  'src/player/modules/cc-overlay.js',
  'src/player/modules/media-engine.js',
  'src/player/modules/search-outline.js',
  'src/player/modules/speaker-filter.js',
  'src/player/modules/subtitle-navigate.js',
  'src/player/modules/subtitle-render.js',
  'src/player/modules/tooltip-bookmark.js',
  'src/shared/study-list.js',
];

for (const f of files) {
  const src = fs.readFileSync(f, 'utf-8');
  const ast = acorn.parse(src, { ecmaVersion: 2022, sourceType: 'module', locations: true, ranges: true });

  const byModule = {};
  for (const node of ast.body) {
    if (node.type === 'ImportDeclaration') {
      const mod = node.source.value;
      if (!byModule[mod]) byModule[mod] = [];
      byModule[mod].push(node);
    }
  }

  let hasChanges = false;
  const ms = new MagicString(src);

  for (const [mod, nodes] of Object.entries(byModule)) {
    if (nodes.length < 2) continue;
    hasChanges = true;

    const allSpecifiers = [];
    for (const node of nodes) {
      for (const spec of node.specifiers) {
        if (spec.type === 'ImportSpecifier') {
          allSpecifiers.push(spec.imported.name);
        }
      }
    }

    const uniqueSpecifiers = [...new Set(allSpecifiers)].sort();
    const mergedImport = `import { ${uniqueSpecifiers.join(', ')} } from '${mod}';`;

    ms.overwrite(nodes[0].start, nodes[0].end, mergedImport);

    for (let i = 1; i < nodes.length; i++) {
      const start = nodes[i].start;
      let end = nodes[i].end;
      if (src[end] === '\n') end++;
      if (src[end] === '\n') end++;
      ms.remove(start, end);
    }
  }

  if (hasChanges) {
    const out = ms.toString();
    fs.writeFileSync(f, out, 'utf-8');
    console.log(`合并 import: ${f}`);
  }
}
console.log('完成');