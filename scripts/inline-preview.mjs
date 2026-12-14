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
html = html.replace('<title>FieldCheck</title>', '<title>FieldCheck preview</title><meta name="claude:search" content="A browser preview of a hunting field-check app. Pick a county or step through sample GPS spots, enter the weapon and deer, and get a color-coded result on whether a rule pack shows a conflict. Includes a photo spread aid, a scouting and harvest log, and season reference. Dark, high-contrast phone layout.">');
html = html.replace('<body>', '<body style="margin:0;background:#050705">');
writeFileSync(join(dir, 'preview.html'), html);
console.log('preview.html', (html.length / 1024).toFixed(0), 'KB');
