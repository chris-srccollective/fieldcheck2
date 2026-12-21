/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brushlineScore, measuredScore, photoScore, scoreLabel } from '../src/engine/score.ts';
import type { DeerDetail } from '../src/engine/trailcam.ts';

const deer = (over: Partial<DeerDetail> = {}): DeerDetail => ({
  deerClass: 'buck', antlers: 'hard', pointsLeft: 4, pointsRight: 4, pointsConfidence: 'counted',
  unbranchedAntler: 'no', spreadVsEars: 'wider', spreadConfidence: 'high', headOn: true, earsAlert: true, ...over,
});

test('solid 8-point wider than ears scores in the 65-75 band', () => {
  const s = photoScore(deer())!;
  assert.ok(s.score >= 65 && s.score <= 75, String(s.score));
  assert.equal(s.confidence, 'high');
  assert.ok(s.high - s.low <= 8);
});

test('bigger rack scores higher; spike scores low; doe not scored', () => {
  const big = measuredScore(6, 6, 19)!;
  const spike = photoScore(deer({ pointsLeft: 1, pointsRight: 1, spreadVsEars: 'narrower', unbranchedAntler: 'yes' }))!;
  assert.ok(big.score > 85, String(big.score));
  assert.ok(spike.score < 45, String(spike.score));
  assert.equal(photoScore(deer({ deerClass: 'doe', antlers: 'none', pointsLeft: null, pointsRight: null })), null);
});

test('low confidence widens the range, symmetry is a bonus not a deduction', () => {
  const low = photoScore(deer({ pointsConfidence: 'estimated', spreadConfidence: 'low' }))!;
  assert.equal(low.confidence, 'low');
  assert.ok(low.high - low.low >= 20);
  const sym = brushlineScore({ pointsLeft: 5, pointsRight: 5, measuredSpreadIn: 15, confidence: 'high', basis: 'measured' })!;
  const asym = brushlineScore({ pointsLeft: 7, pointsRight: 3, measuredSpreadIn: 15, confidence: 'high', basis: 'measured' })!;
  assert.ok(sym.score > asym.score);
  assert.ok(asym.score > 50); // funky rack still gets credit for total points
});

test('labels', () => {
  assert.equal(scoreLabel(90), 'Trophy class');
  assert.equal(scoreLabel(40), 'Starter buck');
});

import { weightFromGirth, liveFromDressed } from '../src/engine/weight.ts';
test('weight from girth matches chart and interpolates', () => {
  assert.equal(weightFromGirth(38)!.liveLb, 157);
  assert.equal(weightFromGirth(38)!.dressedLb, 126);
  const mid = weightFromGirth(35)!;
  assert.ok(mid.liveLb > 118 && mid.liveLb < 135);
  assert.equal(weightFromGirth(10), null);
  assert.ok(liveFromDressed(126, 'buck')! > 150);
});
