import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const distDir = join(__dirname, '..', 'dist');

const bundles = [
  'sidepanel-bundle.js',
  'player-bundle.js',
  'options-bundle.js',
];

for (const bundle of bundles) {
  const path = join(distDir, bundle);
  if (!existsSync(path)) {
    console.log(`✗ ${bundle}: NOT FOUND`);
    continue;
  }
  const content = readFileSync(path, 'utf8');
  const lines = content.split('\n');
  console.log(`\n=== ${bundle} (${lines.length} lines, ${content.length} bytes) ===`);
  
  const checks = [
    ['setupSidebarScrollListeners defined', /\bfunction\s+setupSidebarScrollListeners\b/.test(content) || /\bsetupSidebarScrollListeners\s*=\s*function/.test(content)],
    ['window.setupSidebarScrollListeners mount', /window\.setupSidebarScrollListeners\s*=/.test(content)],
    ['OPTIONS_STORAGE_KEY defined', /OPTIONS_STORAGE_KEY\s*=/.test(content)],
    ['isTranslating defined', /\bisTranslating\s*=/.test(content)],
    ['translationSettings defined', /\btranslationSettings\s*=/.test(content)],
    ['dictManager defined', /\bdictManager\s*=/.test(content)],
    ['performSidepanelMusicSearch defined', /\bfunction\s+performSidepanelMusicSearch\b/.test(content) || /\bperformSidepanelMusicSearch\s*=\s*function/.test(content) || /\bperformSidepanelMusicSearch\s*=\s*async/.test(content)],
    ['restoreOpenlistPairing defined', /\bfunction\s+restoreOpenlistPairing\b/.test(content) || /\brestoreOpenlistPairing\s*=\s*function/.test(content) || /\brestoreOpenlistPairing\s*=\s*async/.test(content)],
  ];
  
  for (const [name, result] of checks) {
    console.log(`  ${result ? '✓' : '✗'} ${name}`);
  }
}