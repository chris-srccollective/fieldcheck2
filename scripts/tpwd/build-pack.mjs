// Builds the Texas whitetail rule pack from TPWD's county pages.
//
//   node scripts/tpwd/build-pack.mjs                 fetch all county pages live, then build
//   node scripts/tpwd/build-pack.mjs --parsed f.json build from already-parsed county results
//
// Writes:
//   rulepacks/tx-whitetail.json   the pack the app downloads (also copied into src/data)
//   rulepacks/REPORT.md           what changed since the last pack, and anything needing review
//
// The new pack is always marked "draft". A person reviews REPORT.md and runs
// `npm run pack:approve -- --by "Name"` before it is published to phones.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildCounties } from './parse.mjs';

const ROOT = new URL('../../', import.meta.url);
const PACK_PATH = new URL('rulepacks/tx-whitetail.json', ROOT);
const BUNDLED_PATH = new URL('src/data/rulepack-tx-whitetail-2026-27.json', ROOT);
const REPORT_PATH = new URL('rulepacks/REPORT.md', ROOT);
const BASE = process.env.TPWD_BASE || 'https://tpwd.texas.gov/regulations/outdoor-annual/regs/counties/';
const MIN_COUNTIES = Number(process.env.MIN_COUNTIES || 240);

const shapes = JSON.parse(readFileSync(new URL('src/data/tx-counties.json', ROOT), 'utf8'));
const today = new Date().toISOString().slice(0, 10);
const prev = JSON.parse(readFileSync(existsSync(PACK_PATH) ? PACK_PATH : BUNDLED_PATH, 'utf8'));

async function fetchText(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'Brushline rule-pack builder (weekly; contact in repo README)' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${e.message}`);
      await new Promise((res) => setTimeout(res, 2000 * i));
    }
  }
}

async function fetchAndParse() {
  const { parseHTML } = await import('linkedom');
  const index = await fetchText(BASE);
  const slugs = [...new Set([...index.matchAll(/regs\/counties\/([a-z0-9-]+)/g)].map((m) => m[1]))];
  if (slugs.length < Math.min(250, MIN_COUNTIES)) throw new Error(`County index lists only ${slugs.length} counties; TPWD's site may have changed.`);
  const docs = {};
  const queue = [...slugs];
  // Four at a time with a short pause: polite to TPWD's server.
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const s = queue.shift();
      docs[s] = parseHTML(await fetchText(BASE + s)).document;
      await new Promise((res) => setTimeout(res, 250));
    }
  }));
  return docs;
}

function seasonStartYearFrom(docs) {
  // Pages name the year on the H1 ("2026-2027 Hunting Seasons"); fall back to the calendar.
  for (const d of Object.values(docs)) {
    const m = (d.querySelector?.('h1')?.textContent || '').match(/(20\d\d)-20\d\d Hunting Seasons/);
    if (m) return Number(m[1]);
  }
  const now = new Date();
  return now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
}

let counties, report, startYear;
const parsedArg = process.argv.indexOf('--parsed');
if (parsedArg > 0) {
  // Pre-parsed results: { slug: { units, issues, noDeer } }
  const parsed = JSON.parse(readFileSync(process.argv[parsedArg + 1], 'utf8'));
  startYear = Number(process.argv[process.argv.indexOf('--year') + 1]) || 2026;
  ({ counties, report } = buildCounties(parsed, shapes, startYear, today, (r) => r));
} else {
  const docs = await fetchAndParse();
  startYear = seasonStartYearFrom(docs);
  ({ counties, report } = buildCounties(docs, shapes, startYear, today));
}

const seasonYear = `${startYear}-${startYear + 1}`;
// Hash the rules only, not retrieval dates: county entries carry a `retrieved`
// date that changes every build, which made every weekly run look like a rule
// change and try to open a pull request even when nothing changed.
const stripRetrieved = (v) => Array.isArray(v)
  ? v.map(stripRetrieved)
  : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'retrieved').map(([k, x]) => [k, stripRetrieved(x)]))
    : v;
const body = JSON.stringify(stripRetrieved(counties));
const contentHash = createHash('sha256').update(body).digest('hex').slice(0, 16);

const pack = {
  ...prev,
  packId: `tx-whitetail-${seasonYear.replace('-20', '-')}-${today.replace(/-/g, '')}`,
  schema: 2,
  seasonYear,
  licenseYear: { start: `${startYear}-09-01`, end: `${startYear + 1}-08-31` },
  builtAt: today,
  contentHash,
  reviewStatus: 'draft',
  reviewedBy: undefined,
  reviewedAt: undefined,
  reviewNote: `Generated automatically from TPWD county pages on ${today}. Review rulepacks/REPORT.md, then approve.`,
  counties,
  noWhitetailSeason: report.noDeer.map((n) => shapes.find((s) => s.name === n)?.fips).filter(Boolean),
};
if (pack.statewide?.sources) {
  pack.statewide.sources = pack.statewide.sources.map((s) => ({ ...s, retrieved: today }));
}

// ----- change report -----
const lines = [`# Rule pack build ${today}`, '', `Season ${seasonYear} · ${report.ok.length} counties built · ${report.noDeer.length} with no whitetail season · ${report.review.length} need review · ${report.unmatched.length} unmatched`, ''];
const unchanged = prev.contentHash === contentHash;
if (unchanged) lines.push('**No rule changes since the last pack.**', '');
if (report.review.length) {
  lines.push('## Needs review (left out of the pack)', '');
  for (const r of report.review) lines.push(`- **${r.county}** (${BASE}${r.slug}): ${r.issues.join('; ')}`);
  lines.push('');
}
if (report.unmatched.length) lines.push('## TPWD pages with no matching county', '', ...report.unmatched.map((s) => `- ${s}`), '');
if (!unchanged) {
  const changes = [];
  const keys = new Set([...Object.keys(prev.counties || {}), ...Object.keys(counties)]);
  for (const k of [...keys].sort((a, b) => (counties[a]?.name || prev.counties[a]?.name).localeCompare(counties[b]?.name || prev.counties[b]?.name))) {
    const a = prev.counties?.[k], b = counties[k];
    if (!a) { changes.push(`- **${b.name}**: added`); continue; }
    if (!b) { changes.push(`- **${a.name}**: removed`); continue; }
    const norm = (u) => ({ ...u, seasons: [...u.seasons].sort((x, y) => `${x.start}${x.type}`.localeCompare(`${y.start}${y.type}`)) });
    const strip = (c) => JSON.stringify(c.units.map(norm));
    if (strip(a) !== strip(b)) {
      const diffs = [];
      for (const u of b.units) {
        const o = a.units.find((x) => x.id === u.id) || a.units.find((x) => x.label === u.label) || (a.units.length === 1 && b.units.length === 1 ? a.units[0] : null);
        if (!o) { diffs.push(`new area "${u.label}"`); continue; }
        const [no, nu] = [norm(o), norm(u)];
        for (const f of ['id', 'zone', 'bag', 'antlerRestricted', 'seasons', 'antlerless', 'reporting', 'means', 'notes'])
          if (JSON.stringify(no[f]) !== JSON.stringify(nu[f])) diffs.push(`${u.label}: ${f} ${JSON.stringify(no[f])} → ${JSON.stringify(nu[f])}`);
      }
      changes.push(`- **${b.name}**: ${diffs.join('; ') || 'area order changed'}`);
    }
  }
  lines.push(`## Changes (${changes.length})`, '', ...(changes.length ? changes : ['None']), '');
}
lines.push('## Before approving', '', '- Spot-check at least 5 changed counties against the official TPWD page.', '- Check statewide season dates and limits in the pack (they are not scraped).', '- Then run `npm run pack:approve -- --by "Your Name"` and merge.');

mkdirSync(new URL('rulepacks/', ROOT), { recursive: true });
writeFileSync(PACK_PATH, JSON.stringify(pack, null, 1) + '\n');
writeFileSync(BUNDLED_PATH, JSON.stringify(pack, null, 1) + '\n');
writeFileSync(REPORT_PATH, lines.join('\n') + '\n');
console.log(lines.slice(0, 3).join('\n'));
if (report.ok.length < MIN_COUNTIES) { console.error('Too few counties parsed; not safe to publish.'); process.exit(1); }
