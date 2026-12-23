/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeFromMarks, spreadEstimateText } from '../src/engine/analyze.ts';
import type { MarksResult } from '../src/engine/trailcam.ts';

const mark = { x: 0.5, y: 0.5, visible: true };
const marks = (over: Partial<MarksResult> = {}): MarksResult => ({
  found: true, headOn: true, earsAlert: true,
  earTipLeft: mark, earTipRight: mark, antlerLeft: mark, antlerRight: mark,
  pointsLeft: 4, pointsRight: 4, pointsConfidence: 'counted', ...over,
});

test('analyze: head-on counted buck gets spread inches, points, score', () => {
  const r = analyzeFromMarks(marks(), { ratio: 1.1, call: 'likely_13_plus', text: '' });
  assert.equal(r.confidence, 'high');
  assert.ok(Math.abs(r.spreadIn! - 14.3) < 0.01);
  assert.ok(Math.abs(r.spreadLowIn! - 13.3) < 0.01);
  assert.ok(Math.abs(r.spreadHighIn! - 15.3) < 0.01);
  assert.equal(r.totalPoints, 8);
  assert.ok(r.score && r.score.classScore >= 100 && r.score.classScore <= 130, String(r.score?.classScore));
  assert.ok(r.score!.confidencePct >= 85, String(r.score!.confidencePct));
  assert.equal(r.score!.basis, 'photo');
  assert.match(spreadEstimateText(r), /~14\.3" inside spread \(est\. 13\.3–15\.3", high confidence\)/);
});

test('analyze: angled head drops to low confidence with a wider spread range', () => {
  const r = analyzeFromMarks(marks({ headOn: false }), { ratio: 1.1, call: 'too_close', text: '' });
  assert.equal(r.confidence, 'low');
  assert.ok(r.spreadHighIn! - r.spreadLowIn! >= 7);
  assert.ok(r.score!.confidencePct <= 64, String(r.score!.confidencePct));
  assert.ok(r.score!.high - r.score!.low >= 16);
});

test('analyze: estimated points are medium confidence; missing dots means no spread', () => {
  const r = analyzeFromMarks(marks({ pointsConfidence: 'estimated' }), null);
  assert.equal(r.confidence, 'medium');
  assert.equal(r.spreadIn, null);
  assert.match(spreadEstimateText(r), /could not estimate/);
  assert.ok(r.score, 'score still computed from points alone');
});

test('analyze: no points counted means no score, spread still reported', () => {
  const r = analyzeFromMarks(
    marks({ pointsLeft: null, pointsRight: null, pointsConfidence: 'unclear' }),
    { ratio: 0.9, call: 'likely_under_13', text: '' },
  );
  assert.equal(r.totalPoints, null);
  assert.equal(r.score, null);
  assert.ok(Math.abs(r.spreadIn! - 11.7) < 0.01);
});
