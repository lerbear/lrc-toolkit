const videoId = process.argv[2] || 'dP-3O4iZeg0';

async function fetchSubtitle(url, label) {
  try {
    const resp = await fetch(url);
    const text = await resp.text();
    console.log(`\n${'='.repeat(60)}`);
    console.log(`格式: ${label}`);
    console.log(`URL: ${url.substring(0, 80)}...`);
    console.log(`大小: ${text.length} bytes`);
    console.log(`前500字符:\n${text.substring(0, 500)}`);
  } catch (e) {
    console.error(`${label} failed:`, e.message);
  }
}

async function main() {
  const baseUrl = `https://www.youtube.com/api/timedtext?v=${videoId}&lang=ja`;

  await fetchSubtitle(baseUrl + '&fmt=srv1', 'srv1 (默认XML)');
  await fetchSubtitle(baseUrl + '&fmt=srv3', 'srv3 (增强XML)');
  await fetchSubtitle(baseUrl + '&fmt=json3', 'json3 (JSON)');
}

main();
