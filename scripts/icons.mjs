// Zeichnet die PNG-Symbole für den Home-Bildschirm aus apps/web/public/icon.svg.
// Nur nötig, wenn sich das Logo ändert:  node scripts/icons.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const folder = new URL('../apps/web/public/', import.meta.url);
const rounded = await readFile(new URL('icon.svg', folder), 'utf8');
// Handys schneiden sich die Ecken selbst zu. Durchsichtige Ecken wären dort schwarz.
const square = rounded.replace(/ rx="\d+"/, '');

const icons = [
  { file: 'icon-192.png', size: 192, svg: rounded },
  { file: 'icon-512.png', size: 512, svg: rounded },
  { file: 'icon-maskable.png', size: 512, svg: square },
  { file: 'apple-touch-icon.png', size: 180, svg: square },
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const { file, size, svg } of icons) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw}</style>${svg}`);
  await writeFile(new URL(file, folder), await page.screenshot({ omitBackground: true }));
}
await browser.close();
