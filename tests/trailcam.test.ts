/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateResult, summarize, type TrailcamResult } from '../src/engine/trailcam.ts';

const buck = (over: Record<string, unknown> = {}, quality = 'good') => ({
  imageQuality: quality, empty: false, notes: '',
  animals: [{ species: 'white-tailed deer', count: 1, deer: { deerClass: 'buck', antlers: 'hard', pointsLeft: 4, pointsRight: 4, unbranchedAntler: 'no', spreadVsEars: 'wider', headOn: true, earsAlert: true, ...over } }],
});

test('validator rejects junk and clamps bad values', () => {
  assert.equal(validateResult(null), null);
  assert.equal(validateResult({ animals: 'x' }), null);
  const r = validateResult({ imageQuality: 'amazing', animals: [{ species: 'unicorn', count: -3, deer: { deerClass: 'stag', pointsLeft: 99, unbranchedAntler: 'definitely' } }] })!;
  assert.equal(r.imageQuality, 'poor');
  assert.equal(r.animals[0].species, 'other');
  assert.equal(r.animals[0].count, 1);
  assert.equal(r.animals[0].deer!.deerClass, 'unknown');
  assert.equal(r.animals[0].deer!.pointsLeft, null);
  assert.equal(r.animals[0].deer!.unbranchedAntler, 'unsure');
  assert.equal(r.animals[0].deer!.headOn, false);
});

test('head-on alert buck wider than ears: may meet AR', () => {
  const s = summarize(validateResult(buck())!);
  assert.equal(s.isBuck, true);
  assert.equal(s.spreadCall, 'likely_13_plus');
  assert.equal(s.antlerRestriction, 'may_meet');
  assert.match(s.lines[0], /8 pts \(4\+4\)/);
});

test('angled head or poor photo never gives a spread call', () => {
  assert.equal(summarize(validateResult(buck({ headOn: false }))!).spreadCall, 'cant_judge');
  assert.equal(summarize(validateResult(buck({ earsAlert: false }))!).spreadCall, 'cant_judge');
  const poor = summarize(validateResult(buck({}, 'poor'))!);
  assert.equal(poor.spreadCall, 'cant_judge');
  assert.equal(poor.antlerRestriction, 'unclear');
});

test('small branched buck: likely not legal in AR counties', () => {
  const s = summarize(validateResult(buck({ spreadVsEars: 'narrower' }))!);
  assert.equal(s.antlerRestriction, 'likely_not');
});

test('spike side counts as unbranched', () => {
  const s = summarize(validateResult(buck({ unbranchedAntler: 'yes', spreadVsEars: 'narrower', pointsLeft: 1 }))!);
  assert.equal(s.antlerRestriction, 'may_meet');
});

test('a person\'s correction wins over the model', () => {
  const r = validateResult(buck({ spreadVsEars: 'wider' }))!;
  const s = summarize(r, { spread13: 'no', unbranchedAntler: 'no' });
  assert.equal(s.spreadCall, 'likely_under_13');
  assert.equal(s.antlerRestriction, 'likely_not');
  const doe = summarize(r, { deerClass: 'doe' });
  assert.equal(doe.isBuck, false);
});

test('empty and non-deer photos', () => {
  assert.equal(summarize(validateResult({ imageQuality: 'good', empty: true, animals: [], notes: '' })!).headline, 'Nothing detected');
  const hog: TrailcamResult = validateResult({ imageQuality: 'good', empty: false, notes: '', animals: [{ species: 'feral hog', count: 6 }] })!;
  assert.equal(summarize(hog).headline, 'Feral hog');
  const axis = summarize(validateResult({ imageQuality: 'good', empty: false, notes: '', animals: [{ species: 'axis deer', count: 1, deer: { deerClass: 'buck', antlers: 'hard', pointsLeft: 3, pointsRight: 3, unbranchedAntler: 'no', spreadVsEars: 'wider', headOn: true, earsAlert: true } }] })!);
  assert.equal(axis.headline, 'Axis deer buck');
});

test('enum values match regardless of capitalization', () => {
  const r = validateResult({ imageQuality: 'Good', empty: false, notes: '', animals: [{ species: 'White-tailed Deer', count: 1, deer: { deerClass: 'Buck', antlers: 'Hard', pointsLeft: 4, pointsRight: 4, unbranchedAntler: 'No', spreadVsEars: 'Wider', headOn: true, earsAlert: true } }] })!;
  assert.equal(r.imageQuality, 'good');
  assert.equal(r.animals[0].species, 'white-tailed deer');
  assert.equal(r.animals[0].deer!.spreadVsEars, 'wider');
});

test('schema follows structured-output rules', async () => {
  const { RESULT_JSON_SCHEMA } = await import('../src/engine/trailcam.ts');
  const walk = (o: any): void => {
    if (o && typeof o === 'object') {
      if (o.type === 'object') assert.equal(o.additionalProperties, false);
      for (const k of ['minimum', 'maximum', 'minLength', 'maxLength', 'maxItems']) assert.equal(k in o, false, k);
      Object.values(o).forEach(walk);
    }
  };
  walk(RESULT_JSON_SCHEMA);
});
