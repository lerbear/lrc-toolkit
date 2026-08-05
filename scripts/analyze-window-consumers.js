#!/usr/bin/env node
/**
 * analyze-window-consumers.js — window 挂载生产-消费映射分析
 *
 * CLI:
 *   node scripts/analyze-window-consumers.js
 *     --target-dir <dir>
 *     --mount-keys <json|comma-list>
 *     --output <json>
 */

import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'fs';
import { join, relative, dirname } from 'path';
import { fileURLToPath } from 'url';
import * as acorn from 'acorn';
import { analyze } from 'eslint-scope';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, '..');

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) { args[key] = next; i++; }
      else args[key] = true;
    }
  }
  return args;
}

function listJsFiles(dir) {
  const out = [];
  function walk(d) {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (name.endsWith('.js')) out.push(full);
    }
  }
  walk(dir);
  return out;
}

function loadMountKeys(p) {
  if (!p) return new Set();
  if (existsSync(p)) {
    const data = JSON.parse(readFileSync(p, 'utf-8'));
    return new Set(data.keys || data || []);
  }
  return new Set(p.split(',').map(s => s.trim()).filter(Boolean));
}

function attachParents(ast) {
  function walk(node) {
    if (!node || typeof node.type !== 'string') return;
    for (const k of Object.keys(node)) {
      if (k.startsWith('__')) continue;
      const v = node[k];
      if (Array.isArray(v)) {
        for (const c of v) { if (c && typeof c.type === 'string') { c.__parent = node; walk(c); } }
      } else if (v && typeof v.type === 'string') { v.__parent = node; walk(v); }
    }
  }
  walk(ast);
}

function walkScopes(scope, cb) { cb(scope); for (const c of scope.childScopes) walkScopes(c, cb); }

function main() {
  const args = parseArgs(process.argv);
  const targetDir = args['target-dir'];
  const mountKeys = loadMountKeys(args['mount-keys']);
  const outputPath = args['output'];
  if (!targetDir || !outputPath) { console.error('缺少参数'); process.exit(1); }

  const files = listJsFiles(join(projectRoot, targetDir));
  const producers = {};
  const consumers = {};

  for (const f of files) {
    const source = readFileSync(f, 'utf-8');
    const rel = relative(projectRoot, f);
    const lines = source.split('\n');

    lines.forEach((line, i) => {
      const m = line.match(/window\.([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=/);
      if (m && mountKeys.has(m[1])) {
        if (!producers[m[1]]) producers[m[1]] = [];
        producers[m[1]].push({ file: rel, line: i + 1, code: line.trim() });
      }
    });

    let ast;
    try {
      ast = acorn.parse(source, { ecmaVersion: 2022, sourceType: 'module', locations: true });
      attachParents(ast);
      const sm = analyze(ast, { ecmaVersion: 2022, sourceType: 'module', nodejsScope: false });
      walkScopes(sm.globalScope, (scope) => {
        for (const ref of scope.references) {
          const node = ref.identifier;
          if (!node || !node.name) continue;
          const parent = node.__parent;
          if (!parent) continue;
          if (parent.type === 'MemberExpression' && parent.object === node && node.name === 'window' && parent.property.type === 'Identifier' && mountKeys.has(parent.property.name)) {
            const key = parent.property.name;
            if (!consumers[key]) consumers[key] = [];
            consumers[key].push({ file: rel, line: node.loc.start.line, code: lines[node.loc.start.line - 1].trim() });
          }
        }
      });
    } catch (e) { /* ignore parse errors */ }
  }

  const result = {
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    targetDir,
    mountKeys: Array.from(mountKeys),
    producers,
    consumers,
    summary: Array.from(mountKeys).map(k => ({
      key: k,
      producerCount: (producers[k] || []).length,
      consumerCount: (consumers[k] || []).length,
    })),
  };

  writeFileSync(outputPath, JSON.stringify(result, null, 2), 'utf-8');
  console.log(`生产-消费映射: ${Object.keys(producers).length} 生产方, ${Object.keys(consumers).length} 消费方`);
  console.log(`输出: ${relative(projectRoot, outputPath)}`);
}

main();