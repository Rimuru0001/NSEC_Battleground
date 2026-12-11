import { afterEach, expect, it, vi } from 'vitest';
import { createArenaService } from '../../js/service.js';

afterEach(() => vi.unstubAllGlobals());

it('accepts and reports only the source saved to the current contest submission', async () => {
  const attempt = {
    id: 'attempt-1', contestId: 'event-1', version: 1, finishedAt: null,
    drafts: {} as Record<string, string>, submissions: {} as Record<string, { source: string; language: string }>
  };
  const fetch = vi.fn(async (path: string, init: RequestInit) => {
    const body = init.body ? JSON.parse(String(init.body)) : null;
    if (path.startsWith('/api/leaderboard')) return Response.json({ standings: [] });
    if (body?.action === 'submit') {
      const { problemId, source, language } = body.draft;
      attempt.drafts[problemId] = source;
      attempt.submissions[problemId] = { source, language };
      attempt.version++;
    }
    return Response.json({ attempt, serverTime: Date.now() });
  });
  vi.stubGlobal('fetch', fetch);
  const service = createArenaService(undefined);
  await service.selectContest('event-1', true);
  const answer = { attemptId: 'attempt-1', problemId: 'problem-1', source: 'function solve() { return 1 }', language: 'javascript' };
  expect(await service.submitCode(answer)).toBe(true);
  expect(service.recordAccepted({ ...answer, source: 'an unsaved edit' })).toBe(false);
  expect(service.recordAccepted(answer)).toBe(true);
  await service.loadStandings('event-1', { publish: true });
  expect(JSON.parse(String(fetch.mock.calls.at(-1)?.[1].body)).accepted).toEqual(['problem-1']);
});
