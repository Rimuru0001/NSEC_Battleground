import { expect, it } from 'vitest';
import { liveRows } from '../../src/dashboard/live-rankings';
import { rankKeys } from '../../src/dashboard/Leaderboard';

const ada = { key: 'rank-1', name: 'Student', score: 10, solved: 1, totalProblems: 2, personal: true };
const grace = { key: 'rank-2', name: 'Student', score: 0, solved: 0, totalProblems: 2, personal: false };

it('accepts empty snapshots and preserves stable row keys even when competitors share the same name', () => {
  expect(liveRows([])).toEqual([]);
  expect(rankKeys(liveRows([ada, grace])!)).toEqual(['rank-1', 'rank-2']);
  expect(rankKeys(liveRows([grace, ada])!)).toEqual(['rank-2', 'rank-1']);
});

it('discards malformed live snapshots', () => {
  expect(liveRows([null])).toBeUndefined();
  expect(liveRows([{ ...ada, score: '10' }])).toBeUndefined();
  expect(liveRows([{ ...ada, solved: -1 }])).toBeUndefined();
  expect(new Set(rankKeys([{ ...ada, key: undefined }, { ...grace, key: undefined }])).size).toBe(2);
});
