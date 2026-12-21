/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore plain JS module
import { truthOf, score } from '../scripts/trailcam/score.mjs';

const res = (deer: Record<string, unknown>, quality = 'good') => ({
  imageQuality: quality, empty: false, notes: '',
  animals: [{ species: 'white-tailed deer', count: 1, deer: { deerClass: 'buck', antlers: 'hard', pointsLeft: 4, pointsRight: 4, unbranchedAntler: 'no', spreadVsEars: 'wider', headOn: true, earsAlert: true, ...deer } }],
});

test('truth from measurements', () => {
  const t = truthOf({ species: 'white-tailed deer', class: 'buck', points_left: '4', points_right: '1', spread_in: '12.5' });
  assert.equal(t.spread13, 'no');
  assert.equal(t.unbranched, 'yes');
  assert.equal(t.legalAR, true);
  assert.equal(truthOf({ class: 'buck', points_left: '4', points_right: '4', spread_in: '11' }).legalAR, false);
});

test('false legal is caught and fails readiness', () => {
  const rows = [
    // measured 11" 8-point, model says wider than ears -> "may meet" -> dangerous
    { file: 'a.jpg', truth: truthOf({ species: 'white-tailed deer', class: 'buck', points_left: '4', points_right: '4', spread_in: '11' }), result: res({}) },
    // measured 15" 8-point, correct
    { file: 'b.jpg', truth: truthOf({ species: 'white-tailed deer', class: 'buck', points_left: '4', points_right: '4', spread_in: '15' }), result: res({}) },
    // angled: low-confidence estimate still counts as answered in the scorer
    { file: 'c.jpg', truth: truthOf({ species: 'white-tailed deer', class: 'buck', points_left: '4', points_right: '4', spread_in: '15' }), result: res({ headOn: false }) },
  ];
  const s = score(rows);
  assert.equal(s.metrics.falseLegal, 1);
  assert.deepEqual(s.metrics.falseLegalFiles, ['a.jpg']);
  assert.equal(s.metrics.spreadAnsweredRate, 100);
  assert.equal(s.metrics.spreadAccuracyWhenAnswered, 66.7);
  assert.equal(s.ready, false);
});

test('a clean run is ready', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    file: `${i}.jpg`,
    truth: truthOf({ species: 'white-tailed deer', class: 'buck', points_left: '4', points_right: '4', spread_in: i < 5 ? '15' : '11' }),
    result: res({ spreadVsEars: i < 5 ? 'wider' : 'narrower' }),
  }));
  const s = score(rows);
  assert.equal(s.metrics.falseLegal, 0);
  assert.equal(s.metrics.spreadAccuracyWhenAnswered, 100);
  assert.equal(s.ready, true);
});
