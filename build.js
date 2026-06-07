import esbuild from 'esbuild';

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
  entryPoints: ['src/app.js'],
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

console.log('Build complete!');
