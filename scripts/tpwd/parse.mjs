// Parses the White-tailed Deer section of a TPWD Outdoor Annual county page into
// FieldCheck rule units. Uses only standard DOM calls, so it runs in Node (with linkedom)
// and in a browser. Anything it doesn't recognise is reported as an issue rather than
// guessed: a county with issues is left out of the published pack and goes to review.

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5 };
const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const num = (s) => (s == null ? undefined : /^\d+$/.test(s) ? Number(s) : WORDS[s.toLowerCase()]);
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** "Oct. 3" / "Jan. 4, 2027" / "17, 2027" / "17" → parts */
function datePart(s) {
  const m = s.trim().match(/^(?:([A-Za-z]+)\.?\s+)?(\d{1,2})(?:,\s*(\d{4}))?$/);
  if (!m) return null;
  const month = m[1] ? MONTHS[m[1].toLowerCase()] : undefined;
  if (m[1] && !month) return null;
  return { month, day: Number(m[2]), year: m[3] ? Number(m[3]) : undefined };
}

/**
 * Parses a TPWD date range. seasonStartYear is the first calendar year of the hunting
 * season (e.g. 2026 for 2026-27), used when the text carries no year.
 */
export function parseRange(text, seasonStartYear) {
  const parts = text.split(/\s*[-–]\s*/);
  if (parts.length !== 2) return null;
  const a = datePart(parts[0]);
  const b = datePart(parts[1]);
  if (!a || !b || !a.month) return null;
  if (!b.month) b.month = a.month;
  const yearFor = (m) => (m >= 8 ? seasonStartYear : seasonStartYear + 1);
  if (!b.year) b.year = a.year && b.month >= a.month ? a.year : yearFor(b.month);
  if (!a.year) a.year = a.month > b.month ? b.year - 1 : b.year;
  return { start: iso(a.year, a.month, a.day), end: iso(b.year, b.month, b.day) };
}

export function parseBag(text) {
  const t = text.toLowerCase();
  const total = num((t.match(/^(\d+)/) || [])[1]);
  const bucks = num((t.match(/no more than (\d+|one|two|three|four|five) bucks?/) || [])[1]);
  const antlerless = num((t.match(/no more than (\d+|one|two|three|four|five) antlerless/) || [])[1]);
  if (!total || !bucks) return null;
  return antlerless ? { total, bucks, antlerless } : { total, bucks };
}

const TITLE_TYPES = { 'Archery Only': 'archery', 'General Season': 'general', Muzzleloader: 'muzzleloader', 'Special Late': 'specialLate', 'Youth-Only': 'youth' };
const KNOWN_ZONE_MSGS = new Set(['Bag Limit', 'Antler Restrictions', 'MLDP', 'Means and Methods Restriction', 'CWD Check Stations']);

/** Parses one zone group (<dl class="zonegroup">) into a rule unit. */
function parseGroup(g, seasonStartYear, issues, unitIndex, unitCount) {
  const zoneName = txt(g.querySelector('.zonename'));
  const subName = txt(g.querySelector('.zonesubname'));
  const label = unitCount === 1 ? 'Entire county' : [subName, zoneName].filter(Boolean).join(' · ') || `Area ${unitIndex + 1}`;
  const unit = {
    id: unitCount === 1 ? 'all' : slugify(subName || zoneName) || `area-${unitIndex + 1}`,
    label,
    zone: undefined,
    bag: undefined,
    antlerRestricted: false,
    seasons: [],
    antlerless: { mode: 'unknown' },
    reporting: 'none',
    notes: [],
  };

  // Zone-level messages
  const msgs = [];
  for (const dd of g.querySelectorAll('dd.zone')) msgs.push({ k: txt(dd.querySelector('.baglimit-msg')), v: txt(dd.querySelector('.baglimit-value')) });
  for (const { k, v } of msgs) {
    if (k === 'Bag Limit') {
      unit.bag = parseBag(v);
      if (!unit.bag) issues.push(`${label}: could not read bag limit "${v}"`);
    } else if (k === 'Antler Restrictions') {
      if (/13 inches/.test(v) && /unbranched/.test(v)) unit.antlerRestricted = true;
      else issues.push(`${label}: unfamiliar antler restriction text`);
    } else if (k === 'Means and Methods Restriction') {
      unit.means = {};
      if (/restricted to lawful archery equipment and crossbows/i.test(v)) unit.means.archeryOnlyOutsideArcherySeason = true;
      if (/archery-only season, crossbows are unlawful/i.test(v)) unit.means.crossbowInArcherySeason = false;
      if (!Object.keys(unit.means).length) issues.push(`${label}: unfamiliar means-and-methods text`);
      unit.notes.push(v);
    } else if (k === 'CWD Check Stations') {
      unit.notes.push(v);
    } else if (k.startsWith('Mandatory Harvest Reporting')) {
      const scope = /any buck or antlerless/i.test(v) ? 'all' : /any antlerless/i.test(v) ? 'antlerless' : null;
      if (!scope) issues.push(`${label}: unfamiliar reporting text`);
      else unit.reporting = scope;
      const where = k.match(/\(([^)]+)\)/);
      if (where) unit.notes.push(`Mandatory harvest reporting applies ${where[1].replace(/^North/, 'north').replace(/^South/, 'south')} only.`);
    } else if (!k.startsWith('Antlerless Deer') && !KNOWN_ZONE_MSGS.has(k)) {
      issues.push(`${label}: unknown section "${k}"`);
    }
  }
  if (!unit.bag && !msgs.some((m) => m.k === 'Bag Limit')) issues.push(`${label}: no bag limit`);

  // Seasons
  const generalProps = [];
  for (const dd of g.querySelectorAll('dd.season')) {
    const title = txt(dd.querySelector('.seasontitle'));
    const type = TITLE_TYPES[title];
    if (!type) { issues.push(`${label}: unknown season "${title}"`); continue; }
    const dateEls = type === 'youth' ? dd.querySelectorAll('.seasondatelabel .seasondate') : dd.querySelectorAll('.seasonheader .seasondate');
    for (const de of dateEls) {
      const t = txt(de);
      if (!t) continue; // TPWD leaves an empty row where a zone has no late youth season
      const r = parseRange(t, seasonStartYear);
      if (!r) { issues.push(`${label}: could not read ${title} dates "${t}"`); continue; }
      unit.seasons.push({ type, ...r });
    }
    if (type === 'general') for (const p of dd.querySelectorAll('.properties')) generalProps.push(txt(p));
  }
  unit.seasons.sort((a, b) => a.start.localeCompare(b.start) || a.type.localeCompare(b.type));
  const general = unit.seasons.find((s) => s.type === 'general');
  if (!general) issues.push(`${label}: no General Season`);

  // Zone: TPWD names it, except in IH 35 splits; the General Season end date settles it.
  if (/South Zone/.test(zoneName)) unit.zone = 'South';
  else if (/North Zone/.test(zoneName)) unit.zone = 'North';
  else if (general) unit.zone = general.end.slice(5) >= '01-17' && general.end.slice(5) < '03-01' ? 'South' : 'North';

  // Antlerless rules
  const antlerlessMsgs = msgs.filter((m) => m.k.startsWith('Antlerless Deer'));
  const zoneText = antlerlessMsgs.map((m) => m.v).join(' ');
  const allText = zoneText + ' ' + generalProps.join(' ');
  if (/Hwy\. 59/.test(allText)) {
    unit.antlerless = { mode: 'unknown' };
    unit.notes.push('Antlerless rules differ north and south of Hwy. 59 in this county; check the official page.');
  } else if (/No MLDP tag is required to hunt antlerless deer/i.test(zoneText)) {
    unit.antlerless = { mode: 'anyOpenSeason' };
  } else if (/during archery, muzzleloader, and youth-only seasons/i.test(zoneText)) {
    unit.antlerless = { mode: 'windows', alsoDuring: ['archery', 'muzzleloader', 'youth'], generalWindows: [] };
  } else if (/by hunting license tag during archery season[^.]*\.\s*During all other seasons take of antlerless is by MLDP only/i.test(zoneText)) {
    unit.antlerless = { mode: 'windows', alsoDuring: ['archery'], generalWindows: [] };
  } else if (zoneText) {
    issues.push(`${label}: unfamiliar antlerless text`);
  } else if (/antlerless deer by (?:MLDP tag or )?hunting license tag|Antlerless by MLDP or hunting license tag/i.test(generalProps.join(' '))) {
    // Only the General Season block names antlerless days; other seasons are not stated.
    unit.antlerless = { mode: 'windows', alsoDuring: [], generalWindows: [], outsideWindows: 'unknown' };
  }
  if (unit.antlerless.mode === 'windows' && general) {
    for (const p of generalProps) {
      if (/Antlerless by MLDP or hunting license tag/i.test(p)) { unit.antlerless.generalWindows.push({ start: general.start, end: general.end }); continue; }
      // e.g. "Nov. 7-29, antlerless deer by hunting license tag" or "... by MLDP tag or hunting license tag"
      for (const m of p.matchAll(/([A-Z][a-z]+\.?\s+\d{1,2}\s*-\s*(?:[A-Z][a-z]+\.?\s+)?\d{1,2}),\s*antlerless deer by (?:MLDP tag or )?hunting license tag/g)) {
        const r = parseRange(m[1], Number(general.start.slice(0, 4)));
        if (r) unit.antlerless.generalWindows.push(r);
        else issues.push(`${label}: could not read antlerless dates "${m[1]}"`);
      }
    }
  }
  if (/National Forest Service property/i.test(allText)) unit.notes.push('No antlerless harvest on National Forest Service property during the General Season antlerless days.');
  if (/USFS lands/i.test(zoneText)) unit.notes.push(antlerlessMsgs.find((m) => /USFS/.test(m.v)).v.split(' No MLDP tag')[0]);

  if (unit.bag && (unit.bag.total < 1 || unit.bag.total > 5 || unit.bag.bucks > unit.bag.total)) issues.push(`${label}: bag limit out of range`);
  if (!unit.notes.length) delete unit.notes;
  return unit;
}

/**
 * Parses a county page document. Returns { units, issues, noDeer }.
 * seasonStartYear: first calendar year of the season, e.g. 2026.
 */
export function parseCountyDocument(doc, seasonStartYear) {
  const sec = doc.getElementById('white-tailed-deer');
  if (!sec) return { units: [], issues: [], noDeer: true };
  const issues = [];
  const groups = [...sec.querySelectorAll('dl.zonegroup')];
  if (!groups.length) return { units: [], issues: ['no zone groups found'], noDeer: false };
  const units = normalizeIds(groups.map((g, i) => parseGroup(g, seasonStartYear, issues, i, groups.length)));
  return { units, issues, noDeer: false };
}

/**
 * Unit ids must stay stable between builds, because logged harvests refer to them.
 * Ids come from TPWD's area names (the label); "-N" is added only when two areas share a name.
 */
export function normalizeIds(units) {
  const base = units.map((u, i) => (units.length === 1 ? 'all' : slugify(u.label.split(' · ')[0]) || `area-${i + 1}`));
  const unique = new Set(base).size === base.length;
  return units.map((u, i) => ({ ...u, id: unique ? base[i] : `${base[i]}-${i + 1}` }));
}

/** Matches a TPWD slug ("deaf-smith", "lasalle") to a Census county name ("Deaf Smith", "La Salle"). */
export const nameKey = (s) => s.toLowerCase().replace(/[^a-z]/g, '');

/**
 * Builds the counties map of a rule pack. pages: { slug: html-document }. shapes: [{fips,name}].
 * parse defaults to parsing each document; pass a function to supply pre-parsed results.
 */
export function buildCounties(pages, shapes, seasonStartYear, retrieved, parse = (doc) => parseCountyDocument(doc, seasonStartYear)) {
  const byKey = new Map(shapes.map((s) => [nameKey(s.name), s]));
  const counties = {};
  const report = { ok: [], noDeer: [], review: [], unmatched: [] };
  for (const [slug, doc] of Object.entries(pages)) {
    const shape = byKey.get(nameKey(slug));
    if (!shape) { report.unmatched.push(slug); continue; }
    const r = parse(doc);
    r.units = normalizeIds(r.units);
    if (r.noDeer) { report.noDeer.push(shape.name); continue; }
    if (r.issues.length) { report.review.push({ county: shape.name, slug, issues: r.issues }); continue; }
    counties[shape.fips] = { name: shape.name, slug, retrieved, units: r.units };
    report.ok.push(shape.name);
  }
  return { counties, report };
}
