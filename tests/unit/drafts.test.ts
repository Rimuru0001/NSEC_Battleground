import { afterEach, expect, it, vi } from 'vitest';
import { draftLanguage, draftSource } from '../../js/languages.js';
import { createArenaService } from '../../js/service.js';

afterEach(() => vi.unstubAllGlobals());

function delayedSave() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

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

it('keeps a newer local edit while confirming a save and uses the saved version on the next poll', async () => {
  const attempt = { id: 'test', contestId: 'event', version: 2, finishedAt: null, problems: [{ id: 'sum' }],
    drafts: { sum: 'first' }, draftVersions: { sum: 10 } };
  const saved = delayedSave();
  let reads = 0;
  vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
    if (!options.body) {
      if (++reads === 1) return Response.json({ attempt });
      expect(path).toContain('knownVersion=3');
      return Response.json({ unchanged: true });
    }
    const { action, draft, baseVersion } = JSON.parse(String(options.body));
    expect(action).toBe('draft');
    if (draft.source === 'newer') throw new Error('offline');
    expect(baseVersion).toBe(2);
    await saved.promise;
    return Response.json({ savedDraft: { id: 'test', version: 3, draftVersions: {
      sum: draft.editVersion, 'sum:javascript': 10, 'sum:python': draft.editVersion
    } } });
  });
  const service = createArenaService(undefined);
  await service.selectContest('event', true);
  const pending = service.saveDraft({ attemptId: 'test', problemId: 'sum', source: 'second', language: 'python' });
  service.stageDraft('test', 'sum', 'newer', 'python');
  saved.resolve();
  await pending;
  const current = await service.selectContest('event', true, { knownVersion: 2 });
  expect(current.version).toBe(3);
  expect(draftSource(current, 'sum', 'javascript')).toBe('first');
  expect(draftSource(current, 'sum', 'python')).toBe('newer');
  expect(service.hasPendingDraft('test', 'sum', 'python')).toBe(true);
});

it('does not finish another event when the selected contest changes during autosave', async () => {
  const saved = delayedSave();
  const actions: string[] = [];
  vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
    const body = options.body && JSON.parse(String(options.body));
    const id = body ? body.eventId : new URL(path, 'https://arena.test').searchParams.get('event');
    if (body) {
      actions.push(body.action);
      await saved.promise;
    }
    return Response.json({ attempt: { id, contestId: id, version: 1, finishedAt: null, drafts: {}, problems: [{ id: 'sum' }] } });
  });
  const service = createArenaService(undefined);
  await service.selectContest('first', true);
  service.stageDraft('first', 'sum', 'first version');
  service.stageDraft('first', 'sum', 'another version', 'python');
  const finishing = service.finishContest('manual');
  await service.selectContest('second', true);
  saved.resolve();
  expect(await finishing).toBeNull();
  expect(actions).toEqual(['draft']);
});
