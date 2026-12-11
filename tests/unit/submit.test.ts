import { afterEach, expect, it, vi } from 'vitest';
import { createArenaService, requestJson } from '../../js/service.js';

afterEach(() => vi.unstubAllGlobals());

it('reads contest verdicts from the server and sends only the attempt ID to the leaderboard', async () => {
  const attempt = {
    id: 'attempt-1', contestId: 'event-1', version: 1, finishedAt: null,
    accepted: {} as Record<string, { source: string; language: string }>,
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
    if (body?.action === 'grade') {
      expect(body).not.toHaveProperty('source');
      attempt.accepted[body.problemId] = attempt.submissions[body.problemId];
      attempt.version++;
      return Response.json({ attempt, judgment: { passed: 1, total: 1, samples: [] }, serverTime: Date.now() });
    }
    return Response.json({ attempt, serverTime: Date.now() });
  });
  vi.stubGlobal('fetch', fetch);
  const service = createArenaService(undefined);
  await service.selectContest('event-1', true);
  const answer = { attemptId: 'attempt-1', problemId: 'problem-1', source: 'function solve() { return 1 }', language: 'javascript' };
  expect(await service.submitCode(answer)).toBe(true);
  expect(service.getAttempt()?.accepted).toEqual({});
  const result = await service.gradeCode({ attemptId: answer.attemptId, problemId: answer.problemId });
  expect(result.attempt?.accepted[answer.problemId].source).toBe(answer.source);
  expect(result.judgment?.passed).toBe(1);
  await service.loadStandings('event-1', { publish: true });
  expect(JSON.parse(String(fetch.mock.calls.at(-1)?.[1].body))).toEqual({ attemptId: 'attempt-1' });
});

it('preserves the HTTP status and provides a readable error when a proxy sends HTML', async () => {
  vi.stubGlobal('fetch', async () => new Response('<html>Gateway error</html>', { status: 502 }));
  await expect(requestJson('/api/catalog')).rejects.toMatchObject({ status: 502, message: expect.stringContaining('temporarily unavailable') });
  vi.stubGlobal('fetch', async () => new Response('<html>Sign in</html>', { status: 401 }));
  await expect(requestJson('/api/admin/catalog')).rejects.toMatchObject({ status: 401 });
});
