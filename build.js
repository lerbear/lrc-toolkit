import esbuild from 'esbuild';
import { copyFileSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync, statSync, mkdirSync } from 'fs';
import { resolve, dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Build offscreen bundle (kuromoji tokenizer)
await esbuild.build({
  entryPoints: ['src/offscreen-entry.js'],
  bundle: true,
  outfile: 'dist/offscreen-bundle.js',
  format: 'esm',
  platform: 'browser',
  target: 'chrome120',
  define: {
    'process.env.NODE_ENV': '"production"'
  },
  alias: {
    'node:fs': './src/shims/node-fs.js',
    'node:fs/promises': './src/shims/node-fs-promises.js',
    'node:path': './src/shims/node-path.js',
    'node:url': './src/shims/node-url.js',
    'node:util': './src/shims/node-util.js',
  },
  logLevel: 'info',
});

// Build sidepanel bundle (BudouX + Intl.Segmenter)
await esbuild.build({
  entryPoints: ['src/sidepanel/app.js'],
  bundle: true,
  outfile: 'dist/sidepanel-bundle.js',
  format: 'esm',
  platform: 'browser',
  target: 'chrome120',
  define: {
    'process.env.NODE_ENV': '"production"'
  },
  alias: {
    'node:fs': './src/shims/node-fs.js',
    'node:fs/promises': './src/shims/node-fs-promises.js',
    'node:path': './src/shims/node-path.js',
    'node:url': './src/shims/node-url.js',
    'node:util': './src/shims/node-util.js',
  },
  logLevel: 'info',
});

// Build player bundle (独立全屏播放页 - 复用非插件版完整功能)
// format: 'esm' — player.html 用 <script type="module" src> 加载
await esbuild.build({
  entryPoints: ['src/player/player.js'],
  bundle: true,
  outfile: 'dist/player-bundle.js',
  format: 'esm',
  platform: 'browser',
  target: 'chrome120',
  define: {
    'process.env.NODE_ENV': '"production"'
  },
  alias: {
    'node:fs': './src/shims/node-fs.js',
    'node:fs/promises': './src/shims/node-fs-promises.js',
    'node:path': './src/shims/node-path.js',
    'node:url': './src/shims/node-url.js',
    'node:util': './src/shims/node-util.js',
  },
  logLevel: 'info',
});

// Build options bundle (设置页面 - 含单词本)
await esbuild.build({
  entryPoints: ['src/options.js'],
  bundle: true,
  outfile: 'dist/options-bundle.js',
  format: 'esm',
  platform: 'browser',
  target: 'chrome120',
  define: {
    'process.env.NODE_ENV': '"production"'
  },
  alias: {
    'node:fs': './src/shims/node-fs.js',
    'node:fs/promises': './src/shims/node-fs-promises.js',
    'node:path': './src/shims/node-path.js',
    'node:url': './src/shims/node-url.js',
    'node:util': './src/shims/node-util.js',
  },
  logLevel: 'info',
});


// Copy shared base styles (player-base.css) as player-styles.css and merge with extension styles
const srcStyles = resolve(__dirname, 'src/player-base.css');
const extStyles = resolve(__dirname, 'src/extension-styles.css');
const dstStyles = resolve(__dirname, 'src/player-styles.css');

try {
  // Read base styles from non-extension version
  let baseStyles = '';
  if (existsSync(srcStyles)) {
    baseStyles = readFileSync(srcStyles, 'utf-8');
  }

  // Read extension-specific styles
  let extensionStyles = '';
  if (existsSync(extStyles)) {
    extensionStyles = readFileSync(extStyles, 'utf-8');
  }

  // Merge styles (extension styles appended to base styles)
  const mergedStyles = baseStyles + '\n\n' + extensionStyles;
  writeFileSync(dstStyles, mergedStyles);
  console.log('Merged player-styles.css with extension styles');
} catch (e) {
  console.warn('Warning: Could not merge player-styles.css:', e.message);
  console.warn('Player page may not have correct styles.');
}


// ========== kuromoji 词典维护 ==========

function cleanupOrphanDic() {
  const targets = [
    resolve(__dirname, 'dict'),
    resolve(__dirname, 'dict/kuromoji'),
  ];
  let removed = 0;
  for (const dir of targets) {
    if (!existsSync(dir)) continue;
    let entries;
    try {
      entries = readdirSync(dir);
    } catch (e) {
      throw new Error(`扫描目录失败: ${dir} ${e.message}`);
    }
    for (const name of entries) {
      if (!name.endsWith('.dic')) continue;
      const file = join(dir, name);
      let stat;
      try {
        stat = statSync(file);
      } catch (e) {
        continue;
      }
      if (!stat.isFile()) continue;
      const sizeMB = Math.round(stat.size / 1024 / 1024);
      if (Math.abs(sizeMB - 212) > 50) {
        console.warn(`警告: ${file} 体积 ${sizeMB}MB 与预期 212MB 不符，已删除`);
      }
      try {
        rmSync(file, { force: false });
        removed++;
      } catch (e) {
        throw new Error(`清理孤儿文件失败: ${file} ${e.message}`);
      }
    }
  }
  if (removed === 0) {
    console.log('无孤儿文件可清理');
  } else {
    console.log(`已清理 ${removed} 个孤儿文件`);
  }
}

function syncKuromojiDict() {
  const srcDir = resolve(__dirname, 'node_modules/@patdx/kuromoji/dict');
  const dstDir = resolve(__dirname, 'dict/kuromoji');
  if (!existsSync(srcDir)) {
    throw new Error('源词典目录不存在: node_modules/@patdx/kuromoji/dict/，请先执行 npm install');
  }
  const datFiles = readdirSync(srcDir).filter(f => f.endsWith('.dat.gz'));
  if (datFiles.length !== 12) {
    throw new Error(`源词典文件数量异常: 期望 12, 实际 ${datFiles.length}，请检查 @patdx/kuromoji 依赖完整性`);
  }
  mkdirSync(dstDir, { recursive: true });
  for (const f of datFiles) {
    try {
      copyFileSync(join(srcDir, f), join(dstDir, f));
    } catch (e) {
      throw new Error(`词典同步失败: ${f} ${e.message}`);
    }
  }
  console.log(`Copied ${datFiles.length} dict files`);
}

cleanupOrphanDic();
syncKuromojiDict();

console.log('Build complete!');
