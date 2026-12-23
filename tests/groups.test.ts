/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  entryScoreLine,
  formatEntryDate,
  formatInviteCode,
  inviteShareMessage,
  isValidInviteCode,
  makeUuid,
  needsDisplayName,
  normalizeInviteCode,
  rankScoreboard,
  spreadInchesFromVsEars,
  type ScoreboardEntry,
} from '../src/engine/groups.ts';

test('invite codes normalize, format, and validate', () => {
  assert.equal(normalizeInviteCode('ab3d-ef7h'), 'AB3DEF7H');
  assert.equal(normalizeInviteCode(' AB3D EF7H '), 'AB3DEF7H');
  assert.equal(formatInviteCode('ab3def7h'), 'AB3D-EF7H');
  assert.equal(formatInviteCode('AB3D'), 'AB3D');
  assert.equal(formatInviteCode('ab3de'), 'AB3D-E');
  assert.ok(isValidInviteCode('AB3D-EF7H'));
  assert.ok(isValidInviteCode('ab3def7h'));
  assert.ok(!isValidInviteCode('AB3D-EF7')); // too short
  assert.ok(!isValidInviteCode('AB3D-EF7HH')); // too long
  assert.ok(!isValidInviteCode('AB0D-EF7H')); // 0 not in alphabet
  assert.ok(!isValidInviteCode('ABOD-EF7H')); // O not in alphabet
  assert.ok(!isValidInviteCode(''));
});

const e = (id: string, userId: string, score: number | null, status: ScoreboardEntry['status'] = 'approved', submittedAt = '2026-12-01'): ScoreboardEntry =>
  ({ id, userId, brushlineScore: score, status, submittedAt });

test('scoreboard ranks best per user, approved and scored only', () => {
  const board = rankScoreboard([
    e('a1', 'amy', 80), e('a2', 'amy', 92), // amy's best is 92
    e('b1', 'bob', 85),
    e('c1', 'cat', 99, 'pending'), // not approved: excluded
    e('d1', 'dan', null), // unscored: excluded
    e('f1', 'fay', 70, 'removed'),
  ]);
  assert.deepEqual(board.map((r) => [r.rank, r.entry.id]), [[1, 'a2'], [2, 'b1']]);
});

test('scoreboard ties share a rank; perUser off keeps every entry', () => {
  const entries = [e('a1', 'amy', 90, 'approved', '2026-12-02'), e('b1', 'bob', 90, 'approved', '2026-12-01'), e('c1', 'cat', 80)];
  const board = rankScoreboard(entries);
  assert.deepEqual(board.map((r) => r.rank), [1, 1, 3]);
  assert.equal(board[0].entry.id, 'b1'); // earlier submission first on tie

  const all = rankScoreboard([e('a1', 'amy', 92), e('a2', 'amy', 80), e('b1', 'bob', 85)], { perUser: false });
  assert.deepEqual(all.map((r) => r.entry.id), ['a1', 'b1', 'a2']);

  assert.equal(rankScoreboard(entries, { limit: 2 }).length, 2);
  assert.deepEqual(rankScoreboard([]), []);
});


test('invite share message carries the formatted code and join steps', () => {
  const msg = inviteShareMessage("Rob's Lease", 'ab3def7h');
  assert.match(msg, /Rob's Lease/);
  assert.match(msg, /AB3D-EF7H/);
  assert.match(msg, /Groups tab/);
});

test('display name prompt only for placeholder/empty names', () => {
  assert.ok(needsDisplayName('Hunter'));
  assert.ok(needsDisplayName(' hunter '));
  assert.ok(needsDisplayName(''));
  assert.ok(needsDisplayName(null));
  assert.ok(!needsDisplayName('Chris'));
  assert.ok(!needsDisplayName('Hunter J'));
});

test('entry score line summarizes what is known', () => {
  assert.equal(
    entryScoreLine({ brushlineScore: null, classScore: 114, confidenceScore: 55, scoreConfidence: 'low', pointsLeft: 4, pointsRight: 4, spreadIn: 15, weightLb: null }),
    'Class 114 · Confidence 55% · 8 pts (4+4) · 15.0" spread',
  );
  assert.equal(
    entryScoreLine({ brushlineScore: null, scoreConfidence: null, pointsLeft: null, pointsRight: null, spreadIn: null, weightLb: 132.6 }),
    '133 lb',
  );
  assert.equal(
    entryScoreLine({ brushlineScore: null, scoreConfidence: null, pointsLeft: null, pointsRight: null, spreadIn: null, weightLb: null }),
    '',
  );
});

test('legacy entries rank and display by converted Class', () => {
  const board = rankScoreboard([
    { id: 'old', userId: 'amy', brushlineScore: 71, status: 'approved', submittedAt: '2026-12-01' },
    { id: 'new', userId: 'bob', brushlineScore: null, classScore: 120, confidenceScore: 90, status: 'approved', submittedAt: '2026-12-02' },
  ]);
  assert.deepEqual(board.map((r) => r.entry.id), ['new', 'old']); // 120 beats converted 114
  assert.match(
    entryScoreLine({ brushlineScore: 71, scoreConfidence: 'low', pointsLeft: null, pointsRight: null, spreadIn: null, weightLb: null }),
    /^Class 114 · Confidence 55%$/,
  );
});

test('entry date formatting and spread category mapping', () => {
  assert.equal(formatEntryDate('2026-12-21T12:00:00.000Z'), 'Dec 21, 2026');
  assert.equal(formatEntryDate(null), '');
  assert.equal(formatEntryDate('garbage'), '');
  assert.equal(spreadInchesFromVsEars('wider'), 15);
  assert.equal(spreadInchesFromVsEars('about equal'), 13);
  assert.equal(spreadInchesFromVsEars('narrower'), 11.5);
  assert.equal(spreadInchesFromVsEars('unclear'), null);
  assert.equal(spreadInchesFromVsEars(null), null);
});

test('makeUuid produces v4-shaped unique ids', () => {
  const a = makeUuid();
  const b = makeUuid();
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(a, b);
});
