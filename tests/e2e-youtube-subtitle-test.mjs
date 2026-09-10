import { createRequire } from 'module';
const require = createRequire('F:\\Nodejs\\node_global\\node_modules\\playwright\\package.json');
const { chromium } = require('playwright');

const EXTENSION_PATH = 'E:\\MyProjects\\lrc-HTML\\Myproject\\player\\lrc-toolkit-extension';
const PLAYER_HTML = 'src/player.html';
const TEST_VIDEO_ID = 'dQw4w9WgXcQ';

(async () => {
  console.log('=== E2E YouTube Subtitle Test ===\n');

  const context = await chromium.launchPersistentContext('', {
    headless: false,
    proxy: { server: 'http://127.0.0.1:47890' },
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });

  const playerLogs = [];
  const allConsoleMsgs = [];
  const networkFailures = [];

  await new Promise((r) => setTimeout(r, 2000));
  const extensionId = await getExtensionId(context);
  console.log(`Extension ID: ${extensionId}`);

  const page = await context.newPage();

  page.on('console', (msg) => {
    const text = msg.text();
    allConsoleMsgs.push(`[${msg.type()}] ${text}`);
    if (text.includes('[Player]') || text.includes('[LRC') || text.includes('Remote') || text.includes('remote')) {
      playerLogs.push(`[${msg.type()}] ${text}`);
    }
  });

  page.on('requestfailed', (req) => {
    const url = req.url();
    const f = req.failure();
    networkFailures.push(`${url.substring(0, 120)} → ${f ? f.errorText : 'unknown'}`);
  });

  const playerUrl = `chrome-extension://${extensionId}/${PLAYER_HTML}?mode=remote&platform=youtube&videoRef=${TEST_VIDEO_ID}`;
  console.log(`Navigating to: ${playerUrl}\n`);

  try {
    await page.goto(playerUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
    console.log('Page loaded. Waiting 25s for iframe + subtitle extraction...\n');
    await new Promise((r) => setTimeout(r, 25000));
  } catch (err) {
    console.log(`Navigation error: ${err.message}\n`);
  }

  console.log('--- Player/Remote Logs ---');
  playerLogs.forEach((l) => console.log(`  ${l}`));

  console.log('\n--- Subtitle DOM Check ---');
  const subtitleInfo = await page.evaluate(() => {
    const cards = document.querySelectorAll('.subtitle-card, .lrc-line, .subtitle-line');
    const subtitleText = document.querySelector('#subtitles-container, .subtitles-container');
    return {
      cardCount: cards.length,
      containerExists: !!subtitleText,
      containerChildCount: subtitleText ? subtitleText.children.length : 0,
      containerInnerHTML: subtitleText ? subtitleText.innerHTML.substring(0, 500) : 'N/A',
      windowSubtitlesData: window.subtitlesData ? window.subtitlesData.length : 0,
    };
  });
  console.log(`  Subtitle cards: ${subtitleInfo.cardCount}`);
  console.log(`  Container exists: ${subtitleInfo.containerExists}`);
  console.log(`  Container children: ${subtitleInfo.containerChildCount}`);
  console.log(`  Window.subtitlesData length: ${subtitleInfo.windowSubtitlesData}`);
  console.log(`  Container HTML (first 500 chars): ${subtitleInfo.containerInnerHTML}`);

  console.log('\n--- Network Failures (youtube/extension only) ---');
  networkFailures
    .filter((f) => f.includes('youtube') || f.includes('chrome-extension'))
    .forEach((f) => console.log(`  ${f}`));

  console.log('\n--- All Console Messages (last 40) ---');
  allConsoleMsgs.slice(-40).forEach((m) => console.log(`  ${m}`));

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