import esbuild from 'esbuild';
import { copyFileSync, readFileSync, writeFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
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
// format: 'iife' — player.html 用 <script src> 加载（非 type="module"），
// IIFE 将所有模块放入同一函数作用域，避免 esbuild ESM 模式下跨模块裸引用重命名失效
await esbuild.build({
  entryPoints: ['src/player/player.js'],
  bundle: true,
  outfile: 'dist/player-bundle.js',
  format: 'iife',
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
const srcStyles = resolve(__dirname, 'src/shared/player-base.css');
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


console.log('Build complete!');
