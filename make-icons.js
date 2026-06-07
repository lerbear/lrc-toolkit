const fs = require('fs');
const path = require('path');

const sizes = [16, 48, 128];
const outDir = path.join(__dirname, 'icons');

sizes.forEach(s => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}">
    <rect width="${s}" height="${s}" fill="#1a1a2e" rx="${Math.round(s*0.15)}"/>
    <text x="50%" y="55%" text-anchor="middle" dominant-baseline="middle"
          font-family="Arial" font-weight="bold" font-size="${Math.round(s*0.55)}" fill="#00d4ff">L</text>
  </svg>`;
  fs.writeFileSync(path.join(outDir, `icon${s}.png`), svg);
  console.log(`Created icon${s}.png`);
});

console.log('Done! Note: These are SVG files saved with .png extension.');
console.log('Chrome will accept them for development. For production, convert to real PNG.');
