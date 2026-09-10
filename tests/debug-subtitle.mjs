import { createRequire } from 'module';
const require = createRequire('F:\\Nodejs\\node_global\\node_modules\\playwright\\package.json');
const { chromium } = require('playwright');

const EXTENSION_PATH = 'E:\\MyProjects\\lrc-HTML\\Myproject\\player\\lrc-toolkit-extension';

(async () => {
  console.log('=== Bilibili Subtitle Debug Test ===\n');

  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });

  await new Promise((r) => setTimeout(r, 2000));
  const extensionId = await getExtensionId(context);

  const page = await context.newPage();

  const subtitleLogs = [];
  page.on('console', (msg) => {
    const text = msg.text();
    if (text.includes('[Player]') || text.includes('subtitle') || text.includes('Subtitle') || text.includes('transcript') || text.includes('Transcript')) {
      subtitleLogs.push(`[${msg.type()}] ${text}`);
    }
  });

  const playerUrl = `chrome-extension://${extensionId}/src/player.html?mode=remote&platform=bilibili&videoRef=BV1VntN6GEEa`;
  console.log(`Navigating to: ${playerUrl}\n`);

  await page.goto(playerUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await new Promise((r) => setTimeout(r, 5000));

  console.log('--- Checking wbi/v2 API response directly ---');
  const wbiResult = await page.evaluate(async () => {
    try {
      const params = new URLSearchParams();
      params.set('bvid', 'BV1VntN6GEEa');
      params.set('cid', '41368487398');
      params.set('aid', '117173553005148');
      const resp = await fetch('https://api.bilibili.com/x/player/wbi/v2?' + params.toString(), { credentials: 'include' });
      const json = await resp.json();
      const subtitles = json?.data?.subtitle?.subtitles || json?.data?.subtitle?.list || [];
      return {
        code: json?.code,
        message: json?.message,
        subtitleCount: subtitles.length,
        subtitles: subtitles.map(s => ({ lan: s.lan, lan_doc: s.lan_doc, subtitle_url: s.subtitle_url, type: s.type })),
      };
    } catch (err) {
      return { error: err.message };
    }
  });
  console.log('wbi/v2 result:', JSON.stringify(wbiResult, null, 2));

  if (wbiResult.subtitleCount > 0 && wbiResult.subtitles[0]?.subtitle_url) {
    console.log('\n--- Fetching first subtitle JSON ---');
    const subtitleUrl = wbiResult.subtitles[0].subtitle_url;
    const normalizedUrl = subtitleUrl.startsWith('//') ? 'https:' + subtitleUrl : subtitleUrl;
    const subResult = await page.evaluate(async (url) => {
      try {
        const resp = await fetch(url);
        const json = await resp.json();
        return {
          bodyLength: json?.body?.length || 0,
          firstCue: json?.body?.[0] || null,
        };
      } catch (err) {
        return { error: err.message };
      }
    }, normalizedUrl);
    console.log('Subtitle JSON result:', JSON.stringify(subResult, null, 2));
  }

  console.log('\n--- Player Logs ---');
  subtitleLogs.forEach((l) => console.log(`  ${l}`));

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