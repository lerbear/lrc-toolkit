import { createRequire } from 'module';
const require = createRequire('F:\\Nodejs\\node_global\\node_modules\\playwright\\package.json');
const { chromium } = require('playwright');

const EXTENSION_PATH = 'E:\\MyProjects\\lrc-HTML\\Myproject\\player\\lrc-toolkit-extension';
const PLAYER_HTML = 'src/player.html';
const TEST_BVID = 'BV1VntN6GEEa';

(async () => {
  console.log('=== E2E Bilibili Test (proxy stopped) ===\n');

  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });

  const playerLogs = [];
  const allConsoleErrors = [];
  const apiResponses = [];
  const networkFailures = [];

  await new Promise((r) => setTimeout(r, 2000));
  const extensionId = await getExtensionId(context);
  console.log(`Extension ID: ${extensionId}`);

  const page = await context.newPage();

  page.on('console', (msg) => {
    const text = msg.text();
    if (text.includes('[Player]')) playerLogs.push(`[${msg.type()}] ${text}`);
    if (msg.type() === 'error') allConsoleErrors.push(text);
  });

  page.on('requestfailed', (req) => {
    const url = req.url();
    const f = req.failure();
    networkFailures.push(`${url.substring(0, 120)} → ${f ? f.errorText : 'unknown'}`);
  });

  page.on('response', (resp) => {
    const url = resp.url();
    if (url.includes('api.bilibili.com')) {
      apiResponses.push(`[${resp.status()}] ${url.substring(0, 100)}`);
    }
  });

  const playerUrl = `chrome-extension://${extensionId}/${PLAYER_HTML}?mode=remote&platform=bilibili&videoRef=${TEST_BVID}`;
  console.log(`Navigating to: ${playerUrl}\n`);

  try {
    await page.goto(playerUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
    console.log('Page loaded. Waiting 15s...\n');
    await new Promise((r) => setTimeout(r, 15000));
  } catch (err) {
    console.log(`Navigation error: ${err.message}\n`);
  }

  console.log('--- Player Logs ---');
  playerLogs.forEach((l) => console.log(`  ${l}`));

  console.log('\n--- API Responses ---');
  apiResponses.forEach((r) => console.log(`  ${r}`));

  console.log('\n--- Network Failures (bilibili/extension only) ---');
  networkFailures
    .filter((f) => f.includes('bilibili') || f.includes('hdslb') || f.includes('chrome-extension'))
    .forEach((f) => console.log(`  ${f}`));

  console.log('\n--- Console Errors ---');
  allConsoleErrors.slice(0, 20).forEach((e) => console.log(`  ${e}`));

  await context.close();
  console.log('\nDone.');
})();

async function getExtensionId(context) {
  let page;
  try {
    page = await context.newPage();
    await page.goto('chrome://extensions');
    await page.waitForLoadState('domcontentloaded');
    const id = await page.evaluate(() => {
      const manager = document.querySelector('extensions-manager');
      const items = manager?.shadowRoot
        ?.querySelector('extensions-item-list')
        ?.shadowRoot?.querySelectorAll('extensions-item');
      if (items && items.length > 0) return items[0].id;
      return null;
    });
    if (id) return id;
  } catch {}
  finally { if (page) await page.close().catch(() => {}); }
  for (const p of context.pages()) {
    const m = p.url().match(/chrome-extension:\/\/([a-z]+)\//);
    if (m) return m[1];
  }
  throw new Error('Could not determine extension ID');
}
