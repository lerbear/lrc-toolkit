import { createRequire } from 'module';
const require = createRequire('F:\\Nodejs\\node_global\\node_modules\\playwright\\package.json');
const { chromium } = require('playwright');

const TEST_VIDEO_ID = 'dQw4w9WgXcQ';

(async () => {
  console.log('=== YouTube Subtitle Extraction Logic Test ===\n');

  for (const proxy of ['http://127.0.0.1:7890', 'socks5://127.0.0.1:7890', undefined]) {
    const label = proxy || 'no-proxy';
    console.log(`\n--- Trying proxy: ${label} ---`);
    const context = await chromium.launchPersistentContext('', {
      headless: false,
      ...(proxy ? { proxy: { server: proxy } } : {}),
      args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'],
    });

    const page = await context.newPage();
    try {
      await page.goto(`https://www.youtube.com/watch?v=${TEST_VIDEO_ID}`, { waitUntil: 'domcontentloaded', timeout: 15000 });
      console.log('Page loaded. Extracting caption tracks...');

      const tracks = await page.evaluate(() => {
        let captionTracks = [];
        if (typeof ytInitialPlayerResponse !== 'undefined') {
          captionTracks = ytInitialPlayerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
        }
        if (captionTracks.length === 0) {
          for (const script of document.querySelectorAll('script')) {
            const text = script.textContent;
            if (!text || !text.includes('captionTracks')) continue;
            const match = text.match(/"captionTracks"\s*:\s*(\[[\s\S]*?\])/);
            if (match) {
              try { captionTracks = JSON.parse(match[1]); break; } catch {}
            }
          }
        }
        return captionTracks.map(t => ({
          languageCode: t.languageCode,
          kind: t.kind || '',
          baseUrl: t.baseUrl?.substring(0, 80),
        }));
      });

      console.log(`Caption tracks found: ${tracks.length}`);
      tracks.forEach(t => console.log(`  ${t.languageCode} (${t.kind}) → ${t.baseUrl}...`));

      if (tracks.length > 0) {
        const baseUrl = await page.evaluate((idx) => {
          let tracks = [];
          if (typeof ytInitialPlayerResponse !== 'undefined') {
            tracks = ytInitialPlayerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
          }
          return tracks[idx]?.baseUrl || null;
        }, 0);

        if (baseUrl) {
          const json3Url = baseUrl.includes('fmt=') ? baseUrl : baseUrl + '&fmt=json3';
          console.log(`\nFetching json3 from: ${json3Url.substring(0, 100)}...`);
          const resp = await page.evaluate(async (url) => {
            const r = await fetch(url);
            const data = await r.json();
            return { status: r.status, events: data.events?.length || 0, firstEvent: data.events?.[0] };
          }, json3Url);
          console.log(`Response: status=${resp.status}, events=${resp.events}`);
          if (resp.firstEvent) console.log(`First event:`, JSON.stringify(resp.firstEvent).substring(0, 200));
        }
      }

      await context.close();
      console.log(`\n${label}: SUCCESS`);
      break;
    } catch (err) {
      console.log(`Error: ${err.message}`);
      await context.close();
    }
  }
  console.log('\nDone.');
})();