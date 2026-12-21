/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatInviteCode,
  isValidInviteCode,
  normalizeInviteCode,
  rankScoreboard,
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
