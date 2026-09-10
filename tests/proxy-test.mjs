import { createRequire } from 'module';
const require = createRequire('F:\\Nodejs\\node_global\\node_modules\\playwright\\package.json');
const { chromium } = require('playwright');

(async () => {
  console.log('=== Proxy Connectivity Test ===\n');

  const configs = [
    { label: 'http-explicit', args: ['--proxy-server=http://127.0.0.1:7890'] },
    { label: 'no-scheme', args: ['--proxy-server=127.0.0.1:7890'] },
    { label: 'no-proxy', args: ['--no-proxy-server'] },
    { label: 'system-proxy', args: [] },
  ];

  for (const config of configs) {
    console.log(`\n--- ${config.label} ---`);
    const context = await chromium.launchPersistentContext('', {
      headless: true,
      args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions', ...config.args],
    });
    const page = await context.newPage();
    try {
      const resp = await page.goto('https://www.youtube.com', { timeout: 10000 });
      console.log(`  Status: ${resp?.status()}`);
      console.log(`  URL: ${page.url()}`);
    } catch (err) {
      console.log(`  Error: ${err.message.substring(0, 100)}`);
    }
    await context.close();
  }
  console.log('\nDone.');
})();