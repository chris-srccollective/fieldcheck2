// Deterministic rule evaluator. Pure functions: no React, no I/O, so it can be unit-tested
// and audited line by line. It never says a shot is "legal"; it reports whether the
// rule pack shows a conflict, and why.
import type {
  BagStatus, DateRange, DeerSubject, Evaluation, Finding, HunterContext, RulePack, RuleUnit, Season, SeasonType, Verdict,
} from './types';

export const inRange = (date: string, r: DateRange) => date >= r.start && date <= r.end;

const SEASON_NAMES: Record<SeasonType, string> = {
  archery: 'Archery Only',
  youth: 'Youth-Only',
  general: 'General Season',
  muzzleloader: 'Muzzleloader-Only',
  specialLate: 'Special Late',
};
export const seasonName = (t: SeasonType) => SEASON_NAMES[t];

export function fmtDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const mon = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'][m - 1];
  return `${mon} ${d}, ${y}`;
}
export const fmtRange = (r: DateRange) => `${fmtDate(r.start)} – ${fmtDate(r.end)}`;

export function countySourceUrl(pack: RulePack, fips: string): string {
  const c = pack.counties[fips];
  return c ? pack.countyPageBase + c.slug : pack.officialHome;
}

export function findUnit(pack: RulePack, fips: string, unitId?: string): RuleUnit | undefined {
  const c = pack.counties[fips];
  if (!c) return undefined;
  return c.units.find((u) => u.id === unitId) ?? (c.units.length === 1 ? c.units[0] : undefined);
}

export function activeSeasons(unit: RuleUnit, date: string): Season[] {
  return unit.seasons.filter((s) => inRange(date, s));
}

export function nextSeason(unit: RuleUnit, date: string): Season | undefined {
  return unit.seasons.filter((s) => s.start > date).sort((a, b) => a.start.localeCompare(b.start))[0];
}

type Status = 'ok' | 'uncertain' | 'block';

/** Checks one open season against the hunter, weapon and animal. */
function checkSeason(season: Season, unit: RuleUnit, h: HunterContext, deer: DeerSubject, defs: Record<string, string>): { status: Status; findings: Finding[] } {
  const f: Finding[] = [];
  let status: Status = 'ok';
  const block = (text: string, cite?: string) => { f.push({ level: 'block', text, cite }); status = 'block'; };
  const warn = (text: string, cite?: string) => { f.push({ level: 'warn', text, cite }); if (status === 'ok') status = 'uncertain'; };
  const ok = (text: string, cite?: string) => f.push({ level: 'ok', text, cite });
  const name = seasonName(season.type);
  const bowish = h.weapon === 'archery' || h.weapon === 'crossbow';

  // Who may hunt
  if (season.type === 'youth' && !h.isYouth) block(`${name} season is open only to hunters under 17.`);

  // Means and methods
  if (season.type === 'archery') {
    if (!bowish) block(`${name}: only archery equipment (or crossbow where allowed) may be used.`);
    else if (h.weapon === 'crossbow' && unit.means?.crossbowInArcherySeason === false)
      block('Crossbows are unlawful in this county during Archery Only season unless you have a physician-certified upper-limb disability.');
    if (bowish && !h.hasArcheryEndorsement) block('An Archery Endorsement is required to hunt during Archery Only season.');
  } else if (season.type === 'muzzleloader') {
    if (h.weapon !== 'muzzleloader') block(`${name}: only muzzleloaders may be used.`);
  } else if (unit.means?.archeryOnlyOutsideArcherySeason && !bowish) {
    block('In this county only archery equipment and crossbows are lawful during youth and general seasons.');
  }

  // The animal
  if (deer.kind === 'antlerless') {
    if (season.type === 'specialLate') ok('Antlerless deer may be taken during Special Late.');
    else switch (unit.antlerless.mode) {
      case 'anyOpenSeason':
        ok('Antlerless deer may be taken by hunting license tag in open seasons.');
        break;
      case 'windows': {
        const also = unit.antlerless.alsoDuring ?? [];
        const win = (unit.antlerless.generalWindows ?? []).find((w) => inRange(h.date, w));
        if (also.includes(season.type)) ok(`Antlerless deer may be taken by hunting license tag during ${name}.`);
        else if (season.type === 'general' && win) ok(`Antlerless days: ${fmtRange(win)} (hunting license tag).`);
        else if (unit.antlerless.outsideWindows === 'unknown') {
          const wins = (unit.antlerless.generalWindows ?? []).map(fmtRange).join('; ');
          warn(`The county page lists antlerless days only for the General Season (${wins || 'designated days'}). It does not say whether antlerless deer may be taken now; check the official page or MLDP tags.`);
        } else {
          const wins = (unit.antlerless.generalWindows ?? []).map(fmtRange).join('; ');
          block(`Antlerless deer by hunting license tag are allowed in General Season only on ${wins || 'designated days'}.`);
        }
        break;
      }
      case 'mldpOnly':
        block('Antlerless deer in this unit may be taken only with MLDP antlerless tags.');
        break;
      default:
        warn('The county page does not spell out antlerless take by hunting license tag outside Special Late. Check the official county page or MLDP tags before taking an antlerless deer.');
    }
  } else {
    const un = deer.unbranched ?? 'unsure';
    const sp = deer.spread13 ?? 'unsure';
    if (season.type === 'specialLate') {
      if (un === 'yes') ok('Special Late allows unbranched-antlered bucks (an antler with no more than one point).', defs.unbranched);
      else if (un === 'no') block('Special Late allows only antlerless deer and unbranched-antlered bucks. This buck has branched antlers on both sides.');
      else warn('Special Late allows only unbranched-antlered bucks. Confirm that at least one antler has no more than one point.', defs.point);
    } else if (unit.antlerRestricted) {
      if (un === 'yes') ok('Meets the antler restriction: at least one unbranched antler.', defs.legalBuckAR);
      else if (sp === 'yes') ok('Meets the antler restriction: inside spread of 13 inches or more.', defs.legalBuckAR);
      else if (un === 'no' && sp === 'no') block('Not a legal buck here: both antlers branched and inside spread under 13 inches.', defs.legalBuckAR);
      else warn('Antler-restricted county. Confirm at least one unbranched antler OR an inside spread of 13 inches or more.', defs.spreadTip);
    } else {
      ok('No antler restriction listed for this county.');
    }
  }
  return { status: status as Status, findings: f };
}

/** Bag-limit checks that apply whatever the season. */
function checkBag(pack: RulePack, unit: RuleUnit, h: HunterContext, deer: DeerSubject, bag: BagStatus): { status: Status; findings: Finding[] } {
  const f: Finding[] = [];
  let status: Status = 'ok';
  const block = (text: string) => { f.push({ level: 'block', text }); status = 'block'; };
  const warn = (text: string) => { f.push({ level: 'warn', text }); if (status === 'ok') status = 'uncertain'; };
  const sw = pack.statewide;
  const isBuck = deer.kind === 'buck';

  // On an MLDP property deer are taken by MLDP tag: neither the statewide annual
  // limit nor the county bag limits (including the one-branched-buck AR rule)
  // apply. evaluate() keeps the uncertain MLDP warning instead of a false block.
  if (!h.onMldpProperty) {
    if (bag.totalStatewide >= sw.annualLimit) block(`Your log shows ${bag.totalStatewide} deer this license year; the statewide limit is ${sw.annualLimit}.`);
    if (isBuck && bag.bucksStatewide >= sw.annualBuckLimit) block(`Your log shows ${bag.bucksStatewide} bucks this license year; the statewide limit is ${sw.annualBuckLimit} bucks.`);
    if (bag.totalInUnit >= unit.bag.total) block(`County limit reached: ${bag.totalInUnit} of ${unit.bag.total} deer logged here.`);
    if (isBuck && bag.bucksInUnit >= unit.bag.bucks) block(`County buck limit reached: ${bag.bucksInUnit} of ${unit.bag.bucks} bucks logged here.`);
    if (!isBuck && unit.bag.antlerless !== undefined && bag.antlerlessInUnit >= unit.bag.antlerless)
      block(`County antlerless limit reached: ${bag.antlerlessInUnit} of ${unit.bag.antlerless} logged here.`);
    if (isBuck && unit.antlerRestricted && bag.branchedBucksInUnit >= 1) {
      if (deer.unbranched === 'no') block('You already logged a 13-inch-class buck (both antlers branched) in this county. Only one is allowed here; the second buck must have an unbranched antler.');
      else if (deer.unbranched !== 'yes') warn('You already logged a 13-inch-class buck in this county. A second buck here must have at least one unbranched antler.');
    }
  }
  if (status === 'ok' && !h.onMldpProperty) {
    const left = Math.min(unit.bag.total - bag.totalInUnit, sw.annualLimit - bag.totalStatewide);
    f.push({ level: 'ok', text: `Bag: ${left} deer left by your log (${unit.bag.total} total${unit.bag.bucks ? `, ${unit.bag.bucks} bucks` : ''}${unit.bag.antlerless ? `, ${unit.bag.antlerless} antlerless` : ''} in this county).` });
  }
  return { status: status as Status, findings: f };
}

const HEADLINES: Record<Verdict, string> = {
  no_conflict: 'No conflict found in the rule pack',
  conflict: 'The rule pack shows a conflict',
  uncertain: "Can't confirm — check before you shoot",
  no_data: 'This county is not in the rule pack yet',
};

export function evaluate(
  pack: RulePack, fips: string, unitId: string | undefined, h: HunterContext, deer: DeerSubject, bag: BagStatus,
): Evaluation {
  const sourceUrl = countySourceUrl(pack, fips);
  const base = { packId: pack.packId, sourceUrl };
  const county = pack.counties[fips];
  const unit = findUnit(pack, fips, unitId);

  if (!county && pack.noWhitetailSeason?.includes(fips)) {
    return {
      ...base, verdict: 'conflict', headline: HEADLINES.conflict, activeSeasons: [],
      findings: [{ level: 'block', text: 'TPWD lists no white-tailed deer season in this county.' }],
    };
  }
  if (!county) {
    return {
      ...base, verdict: 'no_data', headline: HEADLINES.no_data, activeSeasons: [],
      findings: [{ level: 'info', text: 'County-specific rules (zone, bag limit, antler restriction, antlerless days) have not been entered and reviewed for this county. Use the official TPWD county page.' }],
    };
  }
  if (!unit) {
    return {
      ...base, verdict: 'uncertain', headline: 'Pick the part of the county you are in', activeSeasons: [],
      findings: [{ level: 'warn', text: `${county.name} County has different rules by area: ${county.units.map((u) => u.label).join(' / ')}.` }],
    };
  }

  const active = activeSeasons(unit, h.date);
  const findings: Finding[] = [];
  if (active.length === 0) {
    const nx = nextSeason(unit, h.date);
    findings.push({ level: 'block', text: `No white-tailed deer season is open in ${county.name} County (${unit.label.toLowerCase()}) on ${fmtDate(h.date)}.` });
    if (nx) findings.push({ level: 'info', text: `Next: ${seasonName(nx.type)}, ${fmtRange(nx)}.` });
    return { ...base, verdict: 'conflict', headline: HEADLINES.conflict, activeSeasons: [], findings };
  }

  if (h.onMldpProperty) {
    findings.push({ level: 'warn', text: 'MLDP property: where MLDP tags were issued, deer are taken by MLDP tag only, and the statewide annual limit does not apply. This app does not evaluate MLDP permits; follow the tags your landowner or agent issued.' });
  }

  // Choose the most permissive open season (e.g. Late Youth + Muzzleloader + Special Late can overlap).
  const rank: Record<Status, number> = { ok: 0, uncertain: 1, block: 2 };
  const checks = active.map((s) => ({ s, ...checkSeason(s, unit, h, deer, pack.statewide.definitions) }))
    .sort((a, b) => rank[a.status] - rank[b.status]);
  const best = checks[0];
  findings.push({ level: 'info', text: `Open now: ${active.map((s) => `${seasonName(s.type)} (${fmtRange(s)})`).join('; ')}.` });
  findings.push(...best.findings);

  const bagCheck = checkBag(pack, unit, h, deer, bag);
  findings.push(...bagCheck.findings);

  if (unit.reporting === 'all' || (unit.reporting === 'antlerless' && deer.kind === 'antlerless'))
    findings.push({ level: 'info', text: 'Mandatory harvest reporting: report within 24 hours in the Texas Hunt & Fish app or online.' });
  for (const n of unit.notes ?? []) findings.push({ level: 'info', text: n });

  let status: Status = rank[best.status] >= rank[bagCheck.status] ? best.status : bagCheck.status;
  if (h.onMldpProperty && status === 'ok') status = 'uncertain';
  const verdict: Verdict = status === 'ok' ? 'no_conflict' : status === 'block' ? 'conflict' : 'uncertain';
  return { ...base, verdict, headline: HEADLINES[verdict], activeSeasons: active, findings };
}

/** Statewide summary used when a county is not in the pack. */
export function statewideOpenSeasons(pack: RulePack, date: string) {
  return Object.values(pack.statewide.seasons).filter((s) => inRange(date, s));
}
