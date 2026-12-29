/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateResult, summarize, type TrailcamResult } from '../src/engine/trailcam.ts';

const buck = (over: Record<string, unknown> = {}, quality = 'good') => ({
  imageQuality: quality, empty: false, notes: '',
  animals: [{ species: 'white-tailed deer', count: 1, deer: { deerClass: 'buck', antlers: 'hard', pointsLeft: 4, pointsRight: 4, pointsConfidence: 'counted', unbranchedAntler: 'no', spreadVsEars: 'wider', headOn: true, earsAlert: true, ...over } }],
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

test('angled head or poor photo downgrades confidence, not the estimate', () => {
  const angled = summarize(validateResult(buck({ headOn: false }))!);
  assert.equal(angled.spreadCall, 'likely_13_plus');
  assert.match(angled.lines[0], /confidence estimate/);
  assert.equal(summarize(validateResult(buck({ earsAlert: false }))!).spreadCall, 'likely_13_plus');
  const poor = summarize(validateResult(buck({}, 'poor'))!);
  assert.equal(poor.spreadCall, 'likely_13_plus');
  assert.match(poor.lines[0], /low confidence/);
  // Only a genuinely unseen spread is can't-judge.
  assert.equal(summarize(validateResult(buck({ spreadVsEars: 'unclear' }))!).spreadCall, 'cant_judge');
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

// ---------------- two-look check ----------------
import { mergeDetail, validateDetail, validateBox, cropRect, pointsText } from '../src/engine/trailcam.ts';
import { analyzeTwoPass } from '../src/engine/twoPass.ts';

test('box validation accepts 0-1, rescales 0-100, rejects junk', () => {
  assert.deepEqual(validateBox({ x: 0.4, y: 0.2, width: 0.1, height: 0.15 }), { x: 0.4, y: 0.2, width: 0.1, height: 0.15 });
  assert.deepEqual(validateBox({ x: 40, y: 20, width: 10, height: 15 }), { x: 0.4, y: 0.2, width: 0.1, height: 0.15 });
  assert.equal(validateBox({ x: -1, y: 0, width: 0.1, height: 0.1 }), null);
  assert.equal(validateBox('x'), null);
});

test('crop is padded, at least minSide, and inside the image', () => {
  const r = cropRect({ x: 0.45, y: 0.3, width: 0.05, height: 0.06 }, 4000, 3000);
  assert.ok(r.width >= 320 && r.height >= 320);
  assert.ok(r.originX >= 0 && r.originY >= 0 && r.originX + r.width <= 4000 && r.originY + r.height <= 3000);
  const edge = cropRect({ x: 0.95, y: 0.9, width: 0.05, height: 0.1 }, 1000, 1000);
  assert.ok(edge.originX + edge.width <= 1000 && edge.originY + edge.height <= 1000);
});

test('points wording', () => {
  assert.equal(pointsText({ pointsLeft: 4, pointsRight: 4, pointsConfidence: 'counted' }), '8 pts (4+4)');
  assert.equal(pointsText({ pointsLeft: 4, pointsRight: 3, pointsConfidence: 'estimated' }), 'about 7 pts (4+3, estimate)');
  assert.equal(pointsText({ pointsLeft: 5, pointsRight: null, pointsConfidence: 'estimated' }), 'one side 5 pts, other side hidden');
});

const overview = (deer: Record<string, unknown>, box: unknown = { x: 0.45, y: 0.3, width: 0.08, height: 0.1 }) => ({
  imageQuality: 'fair', empty: false, notes: '', focusBox: box,
  animals: [{ species: 'white-tailed deer', count: 1, deer: { deerClass: 'buck', antlers: 'hard', pointsLeft: null, pointsRight: null, pointsConfidence: 'unclear', unbranchedAntler: 'unsure', spreadVsEars: 'wider', headOn: true, earsAlert: true, ...deer } }],
});
const detail = (deer: Record<string, unknown>) => ({ found: true, imageQuality: 'good', deer: { deerClass: 'buck', antlers: 'hard', pointsLeft: 5, pointsRight: 4, pointsConfidence: 'counted', unbranchedAntler: 'no', spreadVsEars: 'unclear', headOn: true, earsAlert: true, ...deer } });

test('close-up fills in points but keeps the overview spread call', () => {
  const m = mergeDetail(validateResult(overview({}))!, validateDetail(detail({})));
  assert.equal(m.closeUp, true);
  const d = m.animals[0].deer!;
  assert.equal(d.pointsLeft, 5);
  assert.equal(d.pointsConfidence, 'counted');
  assert.equal(d.spreadVsEars, 'wider');
  assert.equal(d.unbranchedAntler, 'no');
});

test('a poor close-up still merges at low confidence; empty changes nothing', () => {
  const o = validateResult(overview({}))!;
  const poor = mergeDetail(o, validateDetail({ ...detail({ spreadVsEars: 'narrower' }), imageQuality: 'poor' }));
  assert.equal(poor.closeUp, true);
  assert.equal(poor.animals[0].deer!.pointsLeft, 5);
  assert.equal(poor.animals[0].deer!.spreadVsEars, 'narrower');
  assert.equal(poor.animals[0].deer!.spreadConfidence, 'low');
  assert.equal(mergeDetail(o, validateDetail({ ...detail({}), found: false })).closeUp, false);
});

test('two-look flow: detail pass runs for every buck', async () => {
  const calls: string[] = [];
  const run = (ov: unknown) => analyzeTwoPass({
    overviewImage: async () => 'O', cropImage: async () => 'C',
    call: async (mode) => { calls.push(mode); return mode === 'overview' ? { result: ov, model: 'm1' } : { detail: detail({}), model: 'm2' }; },
  });
  const a = await run(overview({}));
  assert.deepEqual(calls, ['overview', 'detail']);
  assert.equal(a.result.animals[0].deer!.pointsLeft, 5);
  assert.equal(a.model, 'm1 + m2');
  calls.length = 0;
  await run(overview({}, { x: 0.1, y: 0.1, width: 0.7, height: 0.7 }));   // head fills frame: detail re-reads whole photo
  await run({ ...overview({}), focusBox: undefined, imageQuality: 'poor' }); // no box, poor overview: detail still runs
  await run({ ...overview({ deerClass: 'doe', antlers: 'none' }), focusBox: undefined }); // doe: no detail
  assert.deepEqual(calls, ['overview', 'detail', 'overview', 'detail', 'overview']);
});

test('a failed close-up keeps the overview', async () => {
  const r = await analyzeTwoPass({
    overviewImage: async () => 'O', cropImage: async () => 'C',
    call: async (mode) => { if (mode === 'detail') throw new Error('boom'); return { result: overview({ pointsLeft: 4, pointsRight: 4, pointsConfidence: 'estimated' }) }; },
  });
  assert.equal(r.result.closeUp, false);
  assert.equal(r.result.animals[0].deer!.pointsLeft, 4);
});

// ---------------- spread-aid marks ----------------
import { validateMarks } from '../src/engine/trailcam.ts';
import { nearestDot } from '../src/engine/spread.ts';
test('marks: validated, rescaled, missing ones flagged', () => {
  const m = validateMarks({ found: true, headOn: true, earsAlert: true, earTipLeft: { x: 30, y: 50, visible: true }, earTipRight: { x: 0.7, y: 0.5, visible: true }, antlerLeft: { x: 'a', y: 0.2, visible: true }, antlerRight: { x: 0.8, y: 0.2, visible: false }, pointsLeft: 4, pointsRight: null, pointsConfidence: 'estimated' })!;
  assert.deepEqual(m.earTipLeft, { x: 0.3, y: 0.5, visible: true });
  assert.equal(m.antlerLeft.visible, false);
  assert.equal(m.antlerRight.visible, false);
  assert.equal(m.pointsRight, null);
  assert.equal(validateMarks(null), null);
  // 0-1000 grid coordinates (what the marks prompt now asks for) rescale to fractions.
  const g = validateMarks({ found: true, headOn: true, earsAlert: true, earTipLeft: { x: 310, y: 420, visible: true }, earTipRight: { x: 695, y: 430, visible: true }, antlerLeft: { x: 305, y: 260, visible: true }, antlerRight: { x: 685, y: 255, visible: true }, pointsLeft: 4, pointsRight: 4, pointsConfidence: 'estimated' })!;
  assert.deepEqual(g.earTipLeft, { x: 0.31, y: 0.42, visible: true });
  assert.deepEqual(g.antlerRight, { x: 0.685, y: 0.255, visible: true });
});
test('nearest dot grabs within reach only', () => {
  const dots = [{ x: 10, y: 10 }, null, { x: 100, y: 100 }, null];
  assert.equal(nearestDot(dots, { x: 20, y: 15 }, 36), 0);
  assert.equal(nearestDot(dots, { x: 95, y: 90 }, 36), 2);
  assert.equal(nearestDot(dots, { x: 50, y: 50 }, 36), -1);
});

// ---------------- Batch B: per-field legal trust, corrections, L/R ----------------
import { correctionClassOf, correctionLabel, isCantJudge, mainDeer, MARKS_JSON_SCHEMA, MARKS_PROMPT } from '../src/engine/trailcam.ts';
import { photoScore } from '../src/engine/score.ts';

const lowConf = { spreadConfidence: 'low', headOn: false, earsAlert: false };

test('per-field trust: correcting one field does not bless the other low-confidence guess', () => {
  // Old bug: correcting unbranched promoted a low-confidence wider spread to may_meet.
  const widerLow = validateResult(buck({ unbranchedAntler: 'no', spreadVsEars: 'wider', ...lowConf }))!;
  assert.equal(summarize(widerLow).antlerRestriction, 'unclear');
  assert.equal(summarize(widerLow, { unbranchedAntler: 'no' }).antlerRestriction, 'unclear');
  assert.equal(summarize(widerLow, { spread13: 'unsure' }).antlerRestriction, 'unclear');
  // Mirrored: correcting spread to under-13 must not bless a low-confidence unbranched guess.
  const spikeLow = validateResult(buck({ unbranchedAntler: 'yes', spreadVsEars: 'narrower', pointsLeft: 1, ...lowConf }))!;
  assert.equal(summarize(spikeLow, { spread13: 'no' }).antlerRestriction, 'unclear');
});

test('per-field trust: a corrected field itself moves the legal line', () => {
  const widerLow = validateResult(buck({ unbranchedAntler: 'no', spreadVsEars: 'wider', ...lowConf }))!;
  assert.equal(summarize(widerLow, { spread13: 'yes' }).antlerRestriction, 'may_meet');
  assert.equal(summarize(widerLow, { spread13: 'no', unbranchedAntler: 'no' }).antlerRestriction, 'likely_not');
  const spikeLow = validateResult(buck({ unbranchedAntler: 'yes', spreadVsEars: 'narrower', pointsLeft: 1, ...lowConf }))!;
  assert.equal(summarize(spikeLow, { unbranchedAntler: 'yes' }).antlerRestriction, 'may_meet');
  // Medium-confidence model estimate still counts without a correction.
  const widerMed = validateResult(buck({ spreadVsEars: 'wider', spreadConfidence: 'medium' }))!;
  assert.equal(summarize(widerMed).antlerRestriction, 'may_meet');
});

test('spread13 correction is reflected in mainDeer so scoreboard/share see it', () => {
  const r = validateResult(buck({ spreadVsEars: 'narrower', ...lowConf }))!;
  const yes = mainDeer(r, { spread13: 'yes' })!.deer!;
  assert.equal(yes.spreadVsEars, 'wider');
  assert.equal(yes.spreadConfidence, 'high');
  const no = mainDeer(r, { spread13: 'no' })!.deer!;
  assert.equal(no.spreadVsEars, 'narrower');
  assert.equal(no.spreadConfidence, 'high');
  assert.ok(photoScore(yes)!.classScore > photoScore(no)!.classScore);
  // A corrected spread does not read as a low-confidence estimate, even on a poor photo.
  const poor = validateResult(buck({ spreadVsEars: 'narrower', ...lowConf }, 'poor'))!;
  assert.doesNotMatch(summarize(poor, { spread13: 'yes' }).lines[0], /confidence estimate/);
});

test('mergeDetail: close-up does not inflate headOn/earsAlert', () => {
  const angled = mergeDetail(
    validateResult(overview({ headOn: false, earsAlert: false }))!,
    validateDetail(detail({ headOn: true, earsAlert: true })),
  );
  assert.equal(angled.animals[0].deer!.headOn, false);
  assert.equal(angled.animals[0].deer!.earsAlert, false);
  const headOn = mergeDetail(
    validateResult(overview({ headOn: true, earsAlert: true }))!,
    validateDetail(detail({ headOn: false, earsAlert: false })),
  );
  assert.equal(headOn.animals[0].deer!.headOn, true);
  assert.equal(headOn.animals[0].deer!.earsAlert, true);
});

test('correction defaults: non-deer is none, species is preserved', () => {
  const hog = validateResult({ imageQuality: 'good', empty: false, notes: '', animals: [{ species: 'feral hog', count: 2 }] })!;
  assert.equal(correctionClassOf(hog), 'none');
  const empty = validateResult({ imageQuality: 'good', empty: true, animals: [], notes: '' })!;
  assert.equal(correctionClassOf(empty), 'none');
  const axis = validateResult({ imageQuality: 'good', empty: false, notes: '', animals: [{ species: 'axis deer', count: 1, deer: { deerClass: 'buck', antlers: 'hard', pointsLeft: 3, pointsRight: 3, unbranchedAntler: 'no', spreadVsEars: 'wider', headOn: true, earsAlert: true } }] })!;
  assert.equal(correctionClassOf(axis), 'buck');
  assert.equal(correctionClassOf(axis, { species: 'other' }), 'none');
  const fields = { unbranchedAntler: 'no' as const, spread13: 'yes' as const, pointsLeft: 3, pointsRight: 3 };
  assert.equal(correctionLabel('buck', 'axis deer', fields).species, 'axis deer');
  assert.equal(correctionLabel('doe', 'mule deer').species, 'mule deer');
  assert.equal(correctionLabel('buck', 'feral hog', fields).species, 'white-tailed deer');
  assert.deepEqual(correctionLabel('none', 'axis deer'), { species: 'other' });
});

test("can't-judge includes unclear antler-restriction bucks", () => {
  const lowWider = summarize(validateResult(buck({ spreadVsEars: 'wider', ...lowConf }))!);
  assert.equal(lowWider.antlerRestriction, 'unclear');
  assert.equal(isCantJudge(lowWider), true);
  assert.equal(isCantJudge(summarize(validateResult(buck({ spreadVsEars: 'unclear' }))!)), true);
  assert.equal(isCantJudge(summarize(validateResult(buck())!)), false); // may_meet
  assert.equal(isCantJudge(summarize(validateResult(buck({ deerClass: 'doe' }))!)), false);
});

test("marks use the deer's own left/right, like the deer schema", () => {
  const schema = JSON.stringify(MARKS_JSON_SCHEMA);
  assert.match(schema, /deer's left ear/);
  assert.match(schema, /deer's left antler/);
  assert.doesNotMatch(schema, /image's left/);
  assert.match(MARKS_PROMPT, /deer's own left and right/);
});
