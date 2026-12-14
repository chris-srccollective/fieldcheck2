// Marks the current rule pack as reviewed so phones will accept it.
//   npm run pack:approve -- --by "Your Name"
import { readFileSync, writeFileSync } from 'node:fs';
const i = process.argv.indexOf('--by');
const by = i > 0 ? process.argv[i + 1] : '';
if (!by) { console.error('Usage: npm run pack:approve -- --by "Your Name"'); process.exit(1); }
const today = new Date().toISOString().slice(0, 10);
for (const rel of ['rulepacks/tx-whitetail.json', 'src/data/rulepack-tx-whitetail-2026-27.json']) {
  const url = new URL('../../' + rel, import.meta.url);
  const p = JSON.parse(readFileSync(url, 'utf8'));
  Object.assign(p, { reviewStatus: 'reviewed', reviewedBy: by, reviewedAt: today, reviewNote: `Built from TPWD county pages on ${p.builtAt}; reviewed by ${by} on ${today}.` });
  writeFileSync(url, JSON.stringify(p, null, 1) + '\n');
}
console.log(`Approved by ${by} on ${today}.`);
