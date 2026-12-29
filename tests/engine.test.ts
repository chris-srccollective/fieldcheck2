/// <reference types="node" />
// Run: npm test   (uses Node's built-in test runner with TypeScript type stripping)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluate, activeSeasons, findUnit } from '../src/engine/rules.ts';
import { locateCounty, type CountyShape } from '../src/engine/geo.ts';
import { estimateSpread } from '../src/engine/spread.ts';
import type { BagStatus, HunterContext, RulePack } from '../src/engine/types.ts';

const pack: RulePack = JSON.parse(readFileSync(new URL('../src/data/rulepack-tx-whitetail-2026-27.json', import.meta.url), 'utf8'));
const counties: CountyShape[] = JSON.parse(readFileSync(new URL('../src/data/tx-counties.json', import.meta.url), 'utf8'));

const empty: BagStatus = { totalStatewide: 0, bucksStatewide: 0, totalInUnit: 0, bucksInUnit: 0, antlerlessInUnit: 0, branchedBucksInUnit: 0 };
const hunter = (o: Partial<HunterContext> = {}): HunterContext => ({
  date: '2026-12-13', weapon: 'rifle', isYouth: false, onMldpProperty: false, hasArcheryEndorsement: true, ...o,
});
const FIPS = { travis: '48453', webb: '48479', llano: '48299', brazos: '48041', collin: '48085', jack: '48237', newton: '48351' };

// ---------- geo ----------
test('GPS resolves known towns to the right county', () => {
  assert.equal(locateCounty(counties, -97.7431, 30.2672)?.name, 'Travis');
  assert.equal(locateCounty(counties, -99.4803, 27.5306)?.name, 'Webb');
  assert.equal(locateCounty(counties, -98.675, 30.7594)?.name, 'Llano');
  assert.equal(locateCounty(counties, -96.37, 30.6744)?.name, 'Brazos');
  assert.equal(locateCounty(counties, -90.0, 35.0), null); // Memphis, outside Texas
});
test('every pack county exists in the boundary layer', () => {
  for (const fips of Object.keys(pack.counties)) {
    const shape = counties.find((c) => c.fips === fips);
    assert.ok(shape, fips);
    assert.equal(shape!.name, pack.counties[fips].name);
  }
});
test('edge distance is reported', () => {
  const hit = locateCounty(counties, -97.7431, 30.2672)!;
  assert.ok(hit.edgeMeters > 0 && hit.edgeMeters < 60000);
});

// ---------- seasons ----------
test('season windows and zone end dates', () => {
  const llano = findUnit(pack, FIPS.llano)!;
  const webb = findUnit(pack, FIPS.webb)!;
  assert.deepEqual(activeSeasons(llano, '2027-01-03').map((s) => s.type), ['general']);
  assert.deepEqual(activeSeasons(llano, '2027-01-10').map((s) => s.type).sort(), ['specialLate', 'youth']);
  assert.deepEqual(activeSeasons(webb, '2027-01-10').map((s) => s.type), ['general']); // South runs to Jan 17
  assert.deepEqual(activeSeasons(webb, '2027-01-20').map((s) => s.type), ['specialLate']);
  assert.equal(activeSeasons(webb, '2027-02-01').length, 0);
});
test('closed season is a conflict', () => {
  const e = evaluate(pack, FIPS.llano, undefined, hunter({ date: '2026-09-15' }), { kind: 'buck' }, empty);
  assert.equal(e.verdict, 'conflict');
});

// ---------- antler restrictions ----------
test('antler-restricted county: 13+ or unbranched is fine, small 8-point is a conflict', () => {
  const ok1 = evaluate(pack, FIPS.jack, undefined, hunter(), { kind: 'buck', unbranched: 'no', spread13: 'yes' }, empty);
  const ok2 = evaluate(pack, FIPS.jack, undefined, hunter(), { kind: 'buck', unbranched: 'yes', spread13: 'no' }, empty);
  const bad = evaluate(pack, FIPS.jack, undefined, hunter(), { kind: 'buck', unbranched: 'no', spread13: 'no' }, empty);
  const unsure = evaluate(pack, FIPS.jack, undefined, hunter(), { kind: 'buck', unbranched: 'no', spread13: 'unsure' }, empty);
  assert.equal(ok1.verdict, 'no_conflict');
  assert.equal(ok2.verdict, 'no_conflict');
  assert.equal(bad.verdict, 'conflict');
  assert.equal(unsure.verdict, 'uncertain');
});
test('only one 13-inch-class buck per AR county', () => {
  const bag = { ...empty, totalStatewide: 1, bucksStatewide: 1, totalInUnit: 1, bucksInUnit: 1, branchedBucksInUnit: 1 };
  assert.equal(evaluate(pack, FIPS.jack, undefined, hunter(), { kind: 'buck', unbranched: 'no', spread13: 'yes' }, bag).verdict, 'conflict');
  assert.equal(evaluate(pack, FIPS.jack, undefined, hunter(), { kind: 'buck', unbranched: 'yes' }, bag).verdict, 'no_conflict');
});
test('non-AR county takes any buck', () => {
  assert.equal(evaluate(pack, FIPS.llano, undefined, hunter(), { kind: 'buck', unbranched: 'no', spread13: 'no' }, empty).verdict, 'no_conflict');
});
test('special late: unbranched bucks only', () => {
  const d = hunter({ date: '2027-01-10' });
  assert.equal(evaluate(pack, FIPS.llano, undefined, d, { kind: 'buck', unbranched: 'no' }, empty).verdict, 'conflict');
  assert.equal(evaluate(pack, FIPS.llano, undefined, d, { kind: 'buck', unbranched: 'yes' }, empty).verdict, 'no_conflict');
  assert.equal(evaluate(pack, FIPS.llano, undefined, d, { kind: 'antlerless' }, empty).verdict, 'no_conflict');
});

// ---------- antlerless ----------
test('antlerless windows (Brazos Nov 7-29, Travis east Nov 14-29)', () => {
  assert.equal(evaluate(pack, FIPS.brazos, undefined, hunter({ date: '2026-11-20' }), { kind: 'antlerless' }, empty).verdict, 'no_conflict');
  assert.equal(evaluate(pack, FIPS.brazos, undefined, hunter({ date: '2026-12-13' }), { kind: 'antlerless' }, empty).verdict, 'conflict');
  assert.equal(evaluate(pack, FIPS.travis, 'east-of-ih-35', hunter({ date: '2026-11-10' }), { kind: 'antlerless' }, empty).verdict, 'conflict');
  assert.equal(evaluate(pack, FIPS.travis, 'east-of-ih-35', hunter({ date: '2026-11-14' }), { kind: 'antlerless' }, empty).verdict, 'no_conflict');
  // muzzleloader season allows antlerless with a muzzleloader
  assert.equal(evaluate(pack, FIPS.brazos, undefined, hunter({ date: '2027-01-05', weapon: 'muzzleloader' }), { kind: 'antlerless' }, empty).verdict, 'no_conflict');
});
test('unknown antlerless rules are uncertain, not permitted', () => {
  assert.equal(evaluate(pack, FIPS.webb, undefined, hunter(), { kind: 'antlerless' }, empty).verdict, 'uncertain');
});
test('split county needs a unit', () => {
  assert.equal(evaluate(pack, FIPS.travis, undefined, hunter(), { kind: 'buck' }, empty).verdict, 'uncertain');
});

// ---------- means, youth, bags ----------
test('Collin: archery/crossbow only outside archery season; crossbow barred in archery season', () => {
  assert.equal(evaluate(pack, FIPS.collin, undefined, hunter({ weapon: 'rifle' }), { kind: 'antlerless' }, empty).verdict, 'conflict');
  assert.equal(evaluate(pack, FIPS.collin, undefined, hunter({ weapon: 'crossbow' }), { kind: 'antlerless' }, empty).verdict, 'no_conflict');
  assert.equal(evaluate(pack, FIPS.collin, undefined, hunter({ date: '2026-10-10', weapon: 'crossbow' }), { kind: 'antlerless' }, empty).verdict, 'conflict');
});
test('archery season needs bow and endorsement', () => {
  const d = '2026-10-10';
  assert.equal(evaluate(pack, FIPS.llano, undefined, hunter({ date: d }), { kind: 'buck' }, empty).verdict, 'conflict');
  assert.equal(evaluate(pack, FIPS.llano, undefined, hunter({ date: d, weapon: 'archery' }), { kind: 'buck' }, empty).verdict, 'no_conflict');
  assert.equal(evaluate(pack, FIPS.llano, undefined, hunter({ date: d, weapon: 'archery', hasArcheryEndorsement: false }), { kind: 'buck' }, empty).verdict, 'conflict');
});
test('youth-only season', () => {
  const d = '2026-10-31';
  assert.equal(evaluate(pack, FIPS.llano, undefined, hunter({ date: d }), { kind: 'buck' }, empty).verdict, 'conflict');
  assert.equal(evaluate(pack, FIPS.llano, undefined, hunter({ date: d, isYouth: true }), { kind: 'buck' }, empty).verdict, 'no_conflict');
});
test('statewide and county bag limits', () => {
  assert.equal(evaluate(pack, FIPS.webb, undefined, hunter(), { kind: 'buck' }, { ...empty, totalStatewide: 5 }).verdict, 'conflict');
  assert.equal(evaluate(pack, FIPS.webb, undefined, hunter(), { kind: 'buck' }, { ...empty, bucksStatewide: 3 }).verdict, 'conflict');
  assert.equal(evaluate(pack, FIPS.llano, undefined, hunter(), { kind: 'buck' }, { ...empty, bucksInUnit: 2, bucksStatewide: 2 }).verdict, 'conflict');
  assert.equal(evaluate(pack, FIPS.webb, undefined, hunter(), { kind: 'buck' }, { ...empty, bucksInUnit: 2, bucksStatewide: 2 }).verdict, 'no_conflict');
});
test('MLDP is never reported as clear', () => {
  assert.equal(evaluate(pack, FIPS.llano, undefined, hunter({ onMldpProperty: true }), { kind: 'buck' }, empty).verdict, 'uncertain');
});
test('county not in pack is no_data; county with no season is a conflict', () => {
  assert.equal(evaluate(pack, '48999', undefined, hunter(), { kind: 'buck' }, empty).verdict, 'no_data');
  assert.equal(evaluate(pack, '48141', undefined, hunter(), { kind: 'buck' }, empty).verdict, 'conflict'); // El Paso
});
test('full pack covers every county', () => {
  assert.equal(Object.keys(pack.counties).length + (pack.noWhitetailSeason?.length ?? 0), 254);
});

// ---------- spread aid ----------
test('spread aid bands', () => {
  const e = (w: number) => estimateSpread({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 10 }, { x: w, y: 10 })!.call;
  assert.equal(e(125), 'likely_13_plus');
  assert.equal(e(100), 'too_close');
  assert.equal(e(80), 'likely_under_13');
  assert.equal(estimateSpread({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0 }, { x: 5, y: 0 }), null);
});

// ---------- downloaded pack checks ----------
import { validatePack, isNewer } from '../src/lib/packValidate.ts';
test('validatePack accepts only reviewed, complete packs', () => {
  const reviewed = { ...pack, reviewStatus: 'reviewed' as const };
  const expect = { state: 'TX', species: pack.species };
  assert.equal(validatePack(reviewed, expect), null);
  assert.equal(validatePack({ ...pack, reviewStatus: 'draft' as const }, expect), 'not reviewed yet');
  assert.equal(validatePack({ ...reviewed, state: 'OK' }, expect), 'wrong state or species');
  assert.equal(validatePack({ ...reviewed, schema: 99 }, expect), 'needs a newer app version');
  assert.match(validatePack({ ...reviewed, counties: { '48001': pack.counties['48001'] } }, expect)!, /only 1 counties/);
  assert.equal(validatePack('<html>', expect), 'not a rule pack');
});
test('isNewer', () => {
  assert.equal(isNewer({ ...pack, builtAt: '2027-01-01', contentHash: 'x' }, pack), true);
  assert.equal(isNewer({ ...pack, builtAt: '2026-01-01', contentHash: 'x' }, pack), false);
  assert.equal(isNewer({ ...pack }, pack), false);
});

test('GitHub page links become raw file links', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../src/lib/packStore.ts', import.meta.url), 'utf8');
  const body = src.match(/export function rawUrl[\s\S]*?\n}\n/)![0].replace('export ', '').replace('(u: string): string', '(u)');
  const rawUrl = new Function(`${body}; return rawUrl;`)();
  assert.equal(rawUrl('https://github.com/me/brush/blob/main/rulepacks/tx-whitetail.json'), 'https://raw.githubusercontent.com/me/brush/main/rulepacks/tx-whitetail.json');
  assert.equal(rawUrl('https://raw.githubusercontent.com/me/brush/main/rulepacks/tx-whitetail.json'), 'https://raw.githubusercontent.com/me/brush/main/rulepacks/tx-whitetail.json');
});

// ---------- Batch B: MLDP bag, photo filenames ----------
import { bagStatusFromRows, type BagRow } from '../src/engine/bag.ts';
import { uniquePhotoFilename } from '../src/engine/photoName.ts';

test('MLDP harvests are excluded from county and statewide bag totals', () => {
  const row = (o: Partial<BagRow>): BagRow => ({ onMldp: 0, fips: FIPS.llano, unitId: 'all', deerKind: 'buck', unbranched: 'no', ...o });
  const bag = bagStatusFromRows([
    row({ onMldp: 1 }),                                  // MLDP buck here: counts nowhere
    row({ onMldp: 1, deerKind: 'antlerless', unbranched: null }),
    row({}),                                             // license buck here
    row({ deerKind: 'antlerless', unbranched: null }),   // license antlerless here
    row({ fips: FIPS.webb }),                            // license buck elsewhere
  ], FIPS.llano, 'all');
  assert.deepEqual(bag, {
    totalStatewide: 3, bucksStatewide: 2,
    totalInUnit: 2, bucksInUnit: 1, antlerlessInUnit: 1, branchedBucksInUnit: 1,
  });
});

test('MLDP property: county bag limits do not block, warning stays', () => {
  const full = { totalStatewide: 99, bucksStatewide: 99, totalInUnit: 99, bucksInUnit: 99, antlerlessInUnit: 99, branchedBucksInUnit: 1 };
  const mldp = evaluate(pack, FIPS.jack, undefined, hunter({ onMldpProperty: true }), { kind: 'buck', unbranched: 'no', spread13: 'yes' }, full);
  assert.equal(mldp.verdict, 'uncertain');
  assert.ok(mldp.findings.some((f) => f.level === 'warn' && /MLDP/.test(f.text)));
  assert.ok(!mldp.findings.some((f) => /limit reached|already logged/.test(f.text)));
  const plain = evaluate(pack, FIPS.jack, undefined, hunter(), { kind: 'buck', unbranched: 'no', spread13: 'yes' }, full);
  assert.equal(plain.verdict, 'conflict');
});

test('photo filenames are unique within the same millisecond', () => {
  const a = uniquePhotoFilename('file:///x/photo.jpg', 1700000000000, 1, 'abc123');
  const b = uniquePhotoFilename('file:///x/photo.jpg', 1700000000000, 2, 'abc123');
  assert.notEqual(a, b);
  assert.match(a, /^1700000000000-1-abc123\.jpg$/);
  assert.equal(uniquePhotoFilename('file:///x/photo.PNG?ts=1', 5, 1, 'r'), '5-1-r.png');
  assert.equal(uniquePhotoFilename('file:///x/photo.verylongext', 5, 1, ''), '5-1-x.jpg');
});
