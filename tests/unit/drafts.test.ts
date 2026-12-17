import { afterEach, expect, it, vi } from 'vitest';
import { draftLanguage, draftSource } from '../../js/languages.js';
import { createArenaService } from '../../js/service.js';

afterEach(() => vi.unstubAllGlobals());

it('makes a new language the latest draft even when the previous device clock was ahead', async () => {
  const serverVersion = (Date.now() + 60_000) * 1000;
  const attempt = {
    id: 'test', contestId: 'event', version: 1, finishedAt: null, problems: [{ id: 'sum' }],
    drafts: { sum: 'previous solution' }, draftVersions: { sum: serverVersion }
  };
  vi.stubGlobal('fetch', async () => Response.json({ attempt }));
  const service = createArenaService(undefined);
  await service.selectContest('event', true);
  const edited = service.stageDraft('test', 'sum', 'new solution', 'python');
  expect(edited?.editVersion).toBeGreaterThan(serverVersion);
  const progress = service.getAttempt();
  expect(draftLanguage(progress, 'sum')).toBe('python');
  expect(draftSource(progress, 'sum', 'javascript')).toBe('previous solution');
  expect(draftSource(progress, 'sum', 'python')).toBe('new solution');
});

it.each(['{"practice":', '{"practice":{"accepted":{}}}'])('recovers practice autosave after a damaged cache (%s)', async cached => {
  let data = cached;
  const storage = {
    getItem: () => data,
    setItem: (_key: string, value: string) => { data = value; }
  };
  const service = createArenaService(storage);
  await service.saveDraft({ attemptId: undefined, problemId: 'sum', source: 'restored' });
  expect(service.isPersistent()).toBe(true);
  expect(createArenaService(storage).getProgress(undefined).drafts.sum).toBe('restored');
});

it('separates practice drafts and custom tests on a shared browser', async () => {
  const items = new Map<string, string>();
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value)
  };
  const first = createArenaService(storage, 'first');
  await first.saveDraft({ attemptId: undefined, problemId: 'sum', source: 'only mine' });
  first.savePracticeTest('sum', { stdin: 'private test' });
  const second = createArenaService(storage, 'second');
  expect(second.getProgress(undefined).drafts).toEqual({});
  expect(second.getPracticeTest('sum')).toBeNull();
  const returning = createArenaService(storage, 'first');
  expect(returning.getProgress(undefined).drafts.sum).toBe('only mine');
  expect(returning.getPracticeTest('sum')).toEqual({ stdin: 'private test' });
});
