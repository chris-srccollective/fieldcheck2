// Measures how accurate the photo check is on photos you have verified yourself.
//
//   node scripts/trailcam/eval.mjs --dir path/to/photos --labels labels.csv --url https://YOUR-WORKER.workers.dev --key APP_KEY
//
// labels.csv columns (header row required; leave cells blank when unknown):
//   file,species,class,points_left,points_right,spread_in,unbranched,spread13
//   buck01.jpg,white-tailed deer,buck,4,5,15.25,,
//   doe03.jpg,white-tailed deer,doe,,,,,
//   empty07.jpg,none,,,,,,
// species: one of the app's species names, or "none" for an empty photo.
// class: buck, doe, button buck, fawn. spread_in: tape-measured inside spread in inches.
//
// Writes eval-results-<date>.json next to labels.csv so runs (e.g. two models) can be compared.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { truthOf, score } from './score.mjs';
import { validateResult } from '../../src/engine/trailcam.ts';

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const dir = arg('--dir'), labels = arg('--labels'), url = arg('--url'), key = arg('--key') ?? process.env.FIELDCHECK_APP_KEY;
if (!dir || !labels || !url) {
  console.error('Usage: node scripts/trailcam/eval.mjs --dir PHOTOS --labels labels.csv --url ANALYZER_URL --key APP_KEY');
  process.exit(1);
}

export function parseCsv(text) {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  const head = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).map((l) => Object.fromEntries(l.split(',').map((v, i) => [head[i], v.trim()])));
}

const rows = parseCsv(readFileSync(labels, 'utf8'));
const out = [];
for (const [i, row] of rows.entries()) {
  const path = join(dir, row.file);
  if (!existsSync(path)) { console.warn(`missing ${row.file}`); continue; }
  const buf = readFileSync(path);
  if (buf.length > 4_400_000) { console.warn(`${row.file}: over 4.4 MB, shrink it first`); continue; }
  const mediaType = extname(path).toLowerCase() === '.png' ? 'image/png' : 'image/jpeg';
  let result = null, error;
  try {
    const r = await fetch(url.replace(/\/$/, '') + '/v1/analyze', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-fieldcheck-key': key ?? '' },
      body: JSON.stringify({ image: buf.toString('base64'), mediaType }),
    });
    const body = await r.json();
    if (!r.ok) throw new Error(body.error || r.status);
    result = validateResult(body.result);
  } catch (e) { error = String(e.message || e); }
  out.push({ file: row.file, truth: truthOf(row), result, error });
  process.stdout.write(`\r${i + 1}/${rows.length} ${error ? 'error: ' + error : ''}`.padEnd(60));
}
console.log('');
const s = score(out);
for (const c of s.checks) console.log(`${c.pass === null ? '  -  ' : c.pass ? ' PASS' : ' FAIL'}  ${c.name}: ${c.value ?? 'n/a'}% (target ${c.name.startsWith('False') ? '≤' : '≥'}${c.target}%)`);
console.log(`Points exact ${s.metrics.pointsExact ?? 'n/a'}% · within 1 ${s.metrics.pointsWithin1 ?? 'n/a'}% · spread answered ${s.metrics.spreadAnsweredRate ?? 'n/a'}% · failed ${s.metrics.failed}`);
if (s.metrics.falseLegalFiles.length) console.log('False "may meet AR":', s.metrics.falseLegalFiles.join(', '));
console.log(s.ready ? 'READY by these targets.' : 'NOT READY by these targets.');
const file = join(dirname(labels), `eval-results-${new Date().toISOString().slice(0, 10)}.json`);
writeFileSync(file, JSON.stringify({ url, ...s, rows: out }, null, 1));
console.log('Saved', file);
