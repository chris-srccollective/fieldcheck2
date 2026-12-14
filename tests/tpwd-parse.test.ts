/// <reference types="node" />
// Parser tests against real TPWD county page sections captured Dec. 14, 2026.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
// @ts-ignore plain JS module
import { parseCountyDocument, parseRange, parseBag, buildCounties } from '../scripts/tpwd/parse.mjs';
import { evaluate } from '../src/engine/rules.ts';
import type { BagStatus, RulePack } from '../src/engine/types.ts';

const raw: Record<string, { html: string | null }> = JSON.parse(readFileSync(new URL('./fixtures/tpwd-sample.json', import.meta.url), 'utf8'));
const shapes = JSON.parse(readFileSync(new URL('../src/data/tx-counties.json', import.meta.url), 'utf8'));
const doc = (slug: string) => parseHTML(`<html><body>${raw[slug].html ?? ''}</body></html>`).document;
const parse = (slug: string) => parseCountyDocument(doc(slug), 2026);

test('date ranges', () => {
  assert.deepEqual(parseRange('Oct. 3 - Nov. 6, 2026', 2026), { start: '2026-10-03', end: '2026-11-06' });
  assert.deepEqual(parseRange('Nov. 7, 2026 - Jan. 17, 2027', 2026), { start: '2026-11-07', end: '2027-01-17' });
  assert.deepEqual(parseRange('Jan. 4 - 17, 2027', 2026), { start: '2027-01-04', end: '2027-01-17' });
  assert.deepEqual(parseRange('Nov. 14-29', 2026), { start: '2026-11-14', end: '2026-11-29' });
  assert.deepEqual(parseRange('Dec. 1-Jan. 4', 2026), { start: '2026-12-01', end: '2027-01-04' });
  assert.equal(parseRange('sometime', 2026), null);
});

test('bag limits', () => {
  assert.deepEqual(parseBag('4 deer, no more than 2 bucks, and no more than 2 antlerless, all seasons combined.'), { total: 4, bucks: 2, antlerless: 2 });
  assert.deepEqual(parseBag('5 deer, no more than three bucks.'), { total: 5, bucks: 3 });
  assert.deepEqual(parseBag('5 (no more than 2 bucks, all seasons combined).'), { total: 5, bucks: 2 });
  assert.deepEqual(parseBag('4 deer, no more than two antlerless and no more than two bucks.'), { total: 4, bucks: 2, antlerless: 2 });
});

test('every sample county parses without issues', () => {
  for (const slug of Object.keys(raw)) {
    const r = parse(slug);
    assert.deepEqual(r.issues, [], slug);
  }
  assert.equal(parse('el-paso').noDeer, true);
});

test('Travis: split at IH 35 with the right rules on each side', () => {
  const r = parse('travis');
  const east = r.units.find((u: any) => u.label.startsWith('East'));
  const west = r.units.find((u: any) => u.label.startsWith('West'));
  assert.equal(east.zone, 'North');
  assert.deepEqual(east.bag, { total: 4, bucks: 2, antlerless: 2 });
  assert.equal(east.antlerRestricted, true);
  assert.equal(east.reporting, 'antlerless');
  assert.deepEqual(east.antlerless.generalWindows, [{ start: '2026-11-14', end: '2026-11-29' }]);
  assert.ok(east.seasons.some((s: any) => s.type === 'muzzleloader' && s.start === '2027-01-04'));
  assert.equal(west.antlerRestricted, false);
  assert.ok(west.seasons.some((s: any) => s.type === 'specialLate'));
});

test('Bell: two North Zone groups told apart by sub-label', () => {
  const r = parse('bell');
  assert.deepEqual(r.units.map((u: any) => u.id).sort(), ['east-of-ih-35', 'west-of-ih-35']);
});

test('Collin: archery-only means, crossbow barred, all harvest reported', () => {
  const u = parse('collin').units[0];
  assert.equal(u.antlerless.mode, 'windows');
  assert.equal(u.antlerless.outsideWindows, 'unknown');
  assert.deepEqual(u.antlerless.generalWindows, [{ start: '2026-11-07', end: '2027-01-03' }]);
  assert.deepEqual(u.means, { archeryOnlyOutsideArcherySeason: true, crossbowInArcherySeason: false });
  assert.equal(u.reporting, 'all');
});

test('Webb: South Zone dates, no antlerless text means unknown', () => {
  const u = parse('webb').units[0];
  assert.equal(u.zone, 'South');
  assert.equal(u.antlerless.mode, 'unknown');
  assert.ok(u.seasons.some((s: any) => s.type === 'specialLate' && s.start === '2027-01-18' && s.end === '2027-01-31'));
});

test('Wise: USFS note, antlerless in any open season', () => {
  const u = parse('wise').units[0];
  assert.equal(u.antlerless.mode, 'anyOpenSeason');
  assert.ok(u.notes.some((n: string) => /USFS/.test(n)));
});

test('Victoria: Hwy 59 split stays unknown with a note', () => {
  const u = parse('victoria').units[0];
  assert.equal(u.antlerless.mode, 'unknown');
  assert.ok(u.notes.some((n: string) => /Hwy\. 59/.test(n)));
});

test('Crane: antlerless by license tag in archery only', () => {
  const u = parse('crane').units[0];
  assert.deepEqual(u.antlerless, { mode: 'windows', alsoDuring: ['archery'], generalWindows: [] });
});

test('Uvalde: North and South zone units', () => {
  assert.deepEqual(parse('uvalde').units.map((u: any) => u.zone).sort(), ['North', 'South']);
});

test('parsed counties agree with the hand-entered pack', () => {
  const pack: RulePack = JSON.parse(readFileSync(new URL('../src/data/rulepack-tx-whitetail-2026-27.json', import.meta.url), 'utf8'));
  const pages = Object.fromEntries(['brazos', 'newton', 'jack', 'llano', 'webb', 'frio', 'collin'].map((s) => [s, doc(s)]));
  const { counties } = buildCounties(pages, shapes, 2026, '2026-12-14');
  for (const [fips, c] of Object.entries<any>(counties)) {
    const hand = pack.counties[fips].units[0];
    const got = c.units[0];
    assert.deepEqual(got.bag, hand.bag, c.name);
    assert.equal(got.antlerRestricted, hand.antlerRestricted, c.name);
    assert.equal(got.zone, hand.zone, c.name);
    assert.deepEqual(got.seasons.map((s: any) => `${s.type}:${s.start}:${s.end}`).sort(), hand.seasons.map((s) => `${s.type}:${s.start}:${s.end}`).sort(), c.name);
  }
});

test('engine runs on a parsed county', () => {
  const pack: RulePack = JSON.parse(readFileSync(new URL('../src/data/rulepack-tx-whitetail-2026-27.json', import.meta.url), 'utf8'));
  const { counties } = buildCounties({ bell: doc('bell') }, shapes, 2026, '2026-12-14');
  const p: RulePack = { ...pack, counties: counties as RulePack['counties'] };
  const bag: BagStatus = { totalStatewide: 0, bucksStatewide: 0, totalInUnit: 0, bucksInUnit: 0, antlerlessInUnit: 0, branchedBucksInUnit: 0 };
  const h = { date: '2026-11-20', weapon: 'rifle' as const, isYouth: false, onMldpProperty: false, hasArcheryEndorsement: true };
  const fips = Object.keys(counties)[0];
  assert.equal(evaluate(p, fips, 'east-of-ih-35', h, { kind: 'buck', unbranched: 'no', spread13: 'no' }, bag).verdict, 'conflict');
});
