/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brushlineScore, legacyScoreToClass, measuredScore, photoScore, scoreLabel, scoreText } from '../src/engine/score.ts';
import type { DeerDetail } from '../src/engine/trailcam.ts';
import { weightFromGirth, liveFromDressed } from '../src/engine/weight.ts';

const deer = (over: Partial<DeerDetail> = {}): DeerDetail => ({
  deerClass: 'buck', antlers: 'hard', pointsLeft: 4, pointsRight: 4, pointsConfidence: 'counted',
  unbranchedAntler: 'no', spreadVsEars: 'wider', spreadConfidence: 'high', headOn: true, earsAlert: true, ...over,
});

test('solid 8-point wider than ears: Class ~110-125, Confidence high 80s/low 90s', () => {
  const s = photoScore(deer())!;
  assert.ok(s.classScore >= 110 && s.classScore <= 125, String(s.classScore));
  assert.ok(s.confidencePct >= 85 && s.confidencePct <= 92, String(s.confidencePct));
  assert.equal(s.confidence, 'high');
  assert.ok(s.high - s.low <= 10);
  assert.match(scoreText(s), /^Class \d+ · Confidence \d+% \(\d+–\d+, solid buck\)$/);
});

test('anchors: spike/young small, big 12-point 150+, doe not scored', () => {
  const big = measuredScore(6, 6, 19)!;
  const spike = photoScore(deer({ pointsLeft: 1, pointsRight: 1, spreadVsEars: 'narrower', unbranchedAntler: 'yes' }))!;
  const young = measuredScore(3, 3, 12.5)!;
  assert.ok(big.classScore >= 150, String(big.classScore));
  assert.ok(spike.classScore >= 45 && spike.classScore <= 80, String(spike.classScore));
  assert.ok(young.classScore >= 80 && young.classScore <= 95, String(young.classScore));
  assert.equal(photoScore(deer({ deerClass: 'doe', antlers: 'none', pointsLeft: null, pointsRight: null })), null);
});

test('Class 120 is about 60 gross inches a side', () => {
  const s = measuredScore(4, 4, 17)!; // wider solid 8
  const perSide = (s.breakdown.spreadIn / 2) + (s.breakdown.leftIn + s.breakdown.rightIn) / 2;
  assert.ok(Math.abs(perSide * 2 - s.classScore) <= 1);
  assert.ok(s.classScore >= 112 && s.classScore <= 125, String(s.classScore));
});

test('confidence: tape beats head-on photo beats angled/ears-down; range follows', () => {
  const tape = measuredScore(4, 4, 15)!;
  const headOn = photoScore(deer())!;
  const angled = photoScore(deer({ headOn: false, earsAlert: false, pointsConfidence: 'estimated', spreadConfidence: 'low' }))!;
  assert.ok(tape.confidencePct >= 95, String(tape.confidencePct));
  assert.ok(headOn.confidencePct < tape.confidencePct);
  assert.ok(angled.confidencePct <= 64, String(angled.confidencePct));
  assert.ok(angled.high - angled.low > headOn.high - headOn.low);
  assert.ok(angled.high - angled.low >= 20);
});

test('symmetry earns at least as much as a lopsided rack of the same points', () => {
  const sym = brushlineScore({ pointsLeft: 5, pointsRight: 5, measuredSpreadIn: 15, confidence: 'high', basis: 'measured' })!;
  const asym = brushlineScore({ pointsLeft: 7, pointsRight: 3, measuredSpreadIn: 15, confidence: 'high', basis: 'measured' })!;
  assert.ok(sym.classScore >= asym.classScore);
  assert.ok(asym.classScore > 110); // funky rack still gets credit for total points
});

test('labels are gross-inch bands', () => {
  assert.equal(scoreLabel(165), 'Trophy class');
  assert.equal(scoreLabel(140), 'Mature class');
  assert.equal(scoreLabel(114), 'Solid buck');
  assert.equal(scoreLabel(90), 'Young buck');
  assert.equal(scoreLabel(55), 'Starter buck');
});

test('legacy 0-100 grades convert to Class', () => {
  assert.equal(legacyScoreToClass(71), 114);
  assert.equal(legacyScoreToClass(40), 65);
  assert.equal(legacyScoreToClass(90), 156);
  assert.ok(legacyScoreToClass(0) < legacyScoreToClass(50));
  assert.ok(legacyScoreToClass(50) < legacyScoreToClass(100));
  assert.equal(legacyScoreToClass(150), 185); // clamped
});

test('weight from girth matches chart and interpolates', () => {
  assert.equal(weightFromGirth(38)!.liveLb, 157);
  assert.equal(weightFromGirth(38)!.dressedLb, 126);
  const mid = weightFromGirth(35)!;
  assert.ok(mid.liveLb > 118 && mid.liveLb < 135);
  assert.equal(weightFromGirth(10), null);
  assert.ok(liveFromDressed(126, 'buck')! > 150);
});

test('unclear spread takes the unknown-spread confidence penalty', () => {
  const wider = photoScore(deer())!;
  const unclear = photoScore(deer({ spreadVsEars: 'unclear' }))!;
  assert.equal(unclear.confidencePct, wider.confidencePct - 8);
});

test('image quality caps photo score confidence', () => {
  const good = photoScore(deer(), 'good')!;
  const fair = photoScore(deer(), 'fair')!;
  const poor = photoScore(deer(), 'poor')!;
  assert.ok(poor.confidencePct < fair.confidencePct && fair.confidencePct < good.confidencePct);
  assert.ok(poor.confidencePct <= 64, String(poor.confidencePct));
  assert.equal(photoScore(deer())!.confidencePct, good.confidencePct); // omitted quality = no cap
});
