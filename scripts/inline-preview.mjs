// Inlines the exported JS bundle into index.html so the preview is one self-contained file.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2];
let html = readFileSync(join(dir, 'index.html'), 'utf8');
html = html.replace(/<script src="\/?([^"]+)"[^>]*><\/script>/g, (_, src) => {
  const js = readFileSync(join(dir, src), 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script>${js}</script>`;
});
html = html.replace(/<link rel="icon"[^>]*>/g, '');
// Images and fonts the screens use become data URLs, so the page needs no other files.
const MIME = { png: 'image/png', jpg: 'image/jpeg', ttf: 'font/ttf', otf: 'font/otf' };
html = html.replace(/"\/(assets\/[^"]+?\.(png|jpg|ttf|otf))"/g, (whole, rel, ext) => {
  try { return `"data:${MIME[ext]};base64,${readFileSync(join(dir, rel)).toString('base64')}"`; } catch { return whole; }
});
html = html.replace('<title>Brushline</title>', '<title>Brushline preview</title><meta name="claude:search" content="A browser preview of Brushline, a hunting app. Pick a county or step through sample GPS spots, enter the weapon and deer, and get a color-coded result on whether a rule pack shows a conflict. Includes a photo spread aid, a scouting and harvest log, and season reference. Dark, high-contrast phone layout.">');
html = html.replace('<body>', '<body style="margin:0;background:#050705">');
writeFileSync(join(dir, 'preview.html'), html);
console.log('preview.html', (html.length / 1024).toFixed(0), 'KB');
