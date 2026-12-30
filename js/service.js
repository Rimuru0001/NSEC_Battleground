import { localDay } from './practice-days.js';
import { defaultLanguage, draftLanguage, draftSource, languageChoices, updateDraft } from './languages.js';

export const storageKey = 'nsec-battleground-v1';

export async function requestJson(path, { method = 'GET', body, keepalive = false, signal } = {}) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const response = await fetch(path, {
    method, signal, credentials: 'same-origin',
    headers: payload ? { 'content-type': 'application/json' } : undefined,
    body: payload, keepalive: keepalive && (!payload || new TextEncoder().encode(payload).length < 60_000)
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const fallback = response.status >= 500 ? 'The service is temporarily unavailable. Try again.'
      : 'The request could not be completed.';
    const error = new Error(typeof data?.error === 'string' ? data.error : fallback);
    error.status = response.status;
    throw error;
  }
  try {
    return await response.json();
  } catch {
    const error = new Error('The server returned an unexpected response. Try again.');
    error.status = response.status;
    throw error;
  }
}

export function createArenaService(browserStorage, accountKey = '') {
  const practiceKey = accountKey ? storageKey + ':' + accountKey : storageKey;
  const progressKey = practiceKey + ':progress';
  const oldTestPrefix = 'nsec-practice-test:';
  const testPrefix = accountKey ? practiceKey + ':test:' : oldTestPrefix;
  const restoredKey = storageKey + ':restored';
  let memory = { practice: { drafts: {}, accepted: {} } };
  let lastStored = null;
  let persistent = Boolean(browserStorage);
  let selected;
  let attempt;
  let serverDifference = 0;
  let lastEdit = 0;
  let practiceAccepted = {};
  const practiceTests = new Map();
  const pending = new Map();
  const draftWrites = new Map();
  const attemptStoragePrefix = id => 'nsec-contest:' + id + ':';
  const draftKey = (id, problemId, language) => attemptStoragePrefix(id) + 'draft:' + problemId + ':' + language;
  const switchPrefix = id => attemptStoragePrefix(id) + 'switch:';

  function localGet(key) {
    try { return browserStorage?.getItem(key); } catch { return null; }
  }

  function localSet(key, value) {
    try {
      if (!browserStorage) return false;
      browserStorage.setItem(key, value);
      return true;
    } catch { return false; }
  }

  function localRemove(key) {
    try { browserStorage?.removeItem(key); } catch { /* A later sync can clear the backup. */ }
  }

  function localKeys() {
    try { return Array.from({ length: browserStorage?.length ?? 0 }, (_, i) => browserStorage.key(i)); }
    catch { return []; }
  }

  function removeDraft(key, draft) {
    if (pending.get(key)?.editVersion === draft.editVersion) pending.delete(key);
    if (localGet(key) === JSON.stringify(draft)) localRemove(key);
  }

  function draftVersion(current, draft) {
    const versions = current.draftVersions ?? {};
    return versions[draft.problemId + ':' + draft.language] ??
      (draftLanguage(current, draft.problemId) === draft.language ? versions[draft.problemId] : 0) ?? 0;
  }

  function restoreDrafts(current) {
    const prefix = attemptStoragePrefix(current.id) + 'draft:';
    const problemIds = new Set((current.problems ?? []).map(problem => problem.id));
    try {
      for (const key of localKeys()) {
        if (!key?.startsWith(prefix)) continue;
        let draft;
        try { draft = JSON.parse(localGet(key)); } catch { continue; }
        if (draft?.attemptId !== current.id || !problemIds.has(draft.problemId) ||
            !Object.hasOwn(languageChoices, draft.language) || typeof draft.source !== 'string' ||
            !Number.isSafeInteger(draft.editVersion) || key !== draftKey(current.id, draft.problemId, draft.language)) continue;
        if (current.finishedAt !== null || draftVersion(current, draft) >= draft.editVersion) removeDraft(key, draft);
        else if ((pending.get(key)?.editVersion ?? 0) < draft.editVersion) pending.set(key, draft);
        lastEdit = Math.max(lastEdit, draft.editVersion);
      }
    } catch { /* Account autosave remains available. */ }
  }

  function draftMap(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }

  function read() {
    if (persistent) {
      try {
        const saved = browserStorage.getItem(practiceKey);
        // Reuse parsed drafts until this tab or another one changes storage.
        if (saved === lastStored) return memory;
        if (saved) {
          const data = JSON.parse(saved);
          const practice = draftMap(data?.practice);
          for (const field of ['drafts', 'draftLanguages', 'alternateDrafts']) {
            practice[field] = draftMap(practice[field]);
          }
          if (!Array.isArray(practice.recentLinks)) practice.recentLinks = [];
          memory = { practice, preferredLanguage: data?.preferredLanguage };
        } else memory = { practice: { drafts: {}, accepted: {} } };
        lastStored = saved;
      } catch (error) {
        // Corrupt JSON can be replaced on the next save. Storage access failures
        // still fall back to the in-memory copy.
        if (!(error instanceof SyntaxError)) persistent = false;
      }
    }
    return memory;
  }

  function write(data) {
    memory = data;
    if (persistent) {
      try {
        const serialized = JSON.stringify(data);
        browserStorage.setItem(practiceKey, serialized);
        lastStored = serialized;
      }
      catch { persistent = false; }
    }
  }

  function olderPractice() {
    if (!accountKey || !persistent || localGet(restoredKey)) return null;
    let previous;
    try { previous = draftMap(JSON.parse(localGet(storageKey))); }
    catch { previous = {}; }
    const older = draftMap(previous.practice);
    const drafts = Object.entries(draftMap(older.drafts));
    const tests = localKeys().filter(key => key?.startsWith(oldTestPrefix));
    return drafts.length || tests.length ? { previous, older, drafts, tests } : null;
  }

  // Unassigned drafts predate account-specific storage. Only import them on
  // request, keeping the current language and any newer edits for each problem.
  function restoreOlderPractice() {
    const legacy = olderPractice();
    if (!legacy) return false;
    const { previous, older, drafts, tests } = legacy;
    const state = read();
    const practice = state.practice;
    for (const [problemId, source] of drafts) {
      if (!/^[a-z0-9][a-z0-9:_-]{0,159}$/i.test(problemId) || Object.hasOwn(Object.prototype, problemId)) continue;
      const sources = [[draftLanguage(older, problemId), source], ...Object.entries(draftMap(older.alternateDrafts?.[problemId]))];
      for (const [language, code] of sources) {
        if (!Object.hasOwn(languageChoices, language) || typeof code !== 'string' ||
            draftSource(practice, problemId, language) !== undefined) continue;
        updateDraft(practice, { problemId, language, source: code }, !Object.hasOwn(practice.drafts, problemId));
      }
    }
    if (!practice.recentLinks?.length && Array.isArray(older.recentLinks)) practice.recentLinks = older.recentLinks;
    if (!practice.activeDays?.length && Array.isArray(older.activeDays)) practice.activeDays = older.activeDays;
    state.preferredLanguage ??= previous.preferredLanguage;
    if (!localSet(practiceKey, JSON.stringify(state))) return false;
    for (const key of tests) {
      const target = testPrefix + key.slice(oldTestPrefix.length);
      const test = localGet(key);
      if (test != null && localGet(target) == null && !localSet(target, test)) return false;
    }
    return localSet(restoredKey, '1');
  }

  function copyAttempt(current) {
    return {
      ...current, accepted: current.accepted ?? {}, finalGrades: current.finalGrades ?? {},
      drafts: { ...current.drafts }, draftLanguages: { ...current.draftLanguages },
      alternateDrafts: Object.fromEntries(Object.entries(current.alternateDrafts ?? {}).map(([id, drafts]) => [id, { ...drafts }]))
    };
  }

  function progressFor(current) {
    const progress = copyAttempt(current);
    for (const draft of [...pending.values()].sort((a, b) => a.editVersion - b.editVersion)) {
      if (current.finishedAt !== null || draft.attemptId !== current.id || draftVersion(current, draft) >= draft.editVersion) continue;
      updateDraft(progress, draft, draft.editVersion >= (current.draftVersions?.[draft.problemId] ?? 0));
    }
    return progress;
  }

  function takeResponse(data, eventId) {
    if (selected !== eventId) return;
    adjustClock(data.serverTime);
    if (data.attempt && (!attempt || attempt.id !== data.attempt.id || attempt.version <= data.attempt.version)) {
      attempt = data.attempt;
      for (const [key, draft] of pending) {
        if (draft.attemptId === attempt.id && (attempt.finishedAt !== null || draftVersion(attempt, draft) >= draft.editVersion)) removeDraft(key, draft);
      }
    }
  }

  function adjustClock(time) {
    if (Number.isFinite(time)) serverDifference = time - Date.now();
  }

  function stageDraft(attemptId, problemId, source, language = defaultLanguage, force = false) {
    if (!attemptId || attempt?.id !== attemptId || attempt.finishedAt !== null) return null;
    const key = draftKey(attemptId, problemId, language);
    const existing = pending.get(key);
    if (!force && existing?.attemptId === attemptId && existing.source === source) return existing;
    if (!force && !existing && draftSource(attempt, problemId, language) === source) return null;
    // A resumed attempt may have been edited on a device with a faster clock.
    lastEdit = Math.max(lastEdit + 1, (attempt.draftVersions?.[problemId] ?? 0) + 1,
      draftVersion(attempt, { problemId, language }) + 1, Date.now() * 1000);
    const draft = { attemptId, problemId, language, source, editVersion: lastEdit };
    pending.set(key, draft);
    localSet(key, JSON.stringify(draft));
    return draft;
  }

  function latestDraft() {
    return [...pending.values()].filter(draft => draft.attemptId === attempt?.id)
      .reduce((latest, draft) => !latest || draft.editVersion > latest.editVersion ? draft : latest, null);
  }

  async function commit(action, input = {}, draft = null) {
    const eventId = selected;
    const base = action === 'draft' ? attempt : null;
    const data = await requestJson('/api/student/attempt', {
      method: 'POST', body: { eventId, attemptId: attempt?.id, action, ...input, ...(draft && { draft }),
        ...(base && { baseVersion: base.version }) },
      keepalive: action === 'switch' || action === 'finish' || action === 'draft'
    });
    if (data.savedDraft) {
      const { id, version, draftVersions } = data.savedDraft;
      const { problemId, language, editVersion } = draft;
      if (!base || id !== base.id || version !== base.version + 1 ||
          draftVersions?.[problemId + ':' + language] !== editVersion) {
        throw new Error('Could not confirm the draft save. Try again.');
      }
      // Reconstruct from the request's original snapshot, never from newer
      // pending keystrokes or a different event selected during the request.
      data.attempt = { ...copyAttempt(base), version, draftVersions };
      updateDraft(data.attempt, draft, draftVersions[problemId] === editVersion);
    }
    takeResponse(data, eventId);
    if (draft && data.attempt?.id === draft.attemptId &&
        (data.attempt.finishedAt !== null || draftVersion(data.attempt, draft) >= draft.editVersion)) {
      removeDraft(draftKey(draft.attemptId, draft.problemId, draft.language), draft);
    }
    return data.attempt ? progressFor(data.attempt) : null;
  }

  function writeDraft(draft) {
    if (!draftWrites.has(draft)) draftWrites.set(draft, commit('draft', {}, draft).finally(() => draftWrites.delete(draft)));
    return draftWrites.get(draft);
  }

  async function syncDrafts(current, skip) {
    const drafts = [...pending.values()].filter(draft => draft.attemptId === current.id && draft !== skip)
      .sort((first, second) => first.editVersion - second.editVersion);
    for (const draft of drafts) {
      if (attempt?.id !== current.id || attempt.finishedAt !== null) break;
      if (draftVersion(attempt, draft) < draft.editVersion) await writeDraft(draft);
    }
  }

  return {
    adjustClock, practiceKey, progressKey, hasOlderPractice: () => Boolean(olderPractice()), restoreOlderPractice,
    now: () => Date.now() + serverDifference,
    isPersistent: () => persistent,
    getAttempt: () => attempt ? progressFor(attempt) : null,

    async selectContest(eventId, signedIn, { knownVersion } = {}) {
      if (selected !== eventId) attempt = null;
      selected = eventId;
      if (!signedIn) return null;
      const params = new URLSearchParams();
      if (eventId) params.set('event', eventId);
      // An autosave can advance the service ahead of the dashboard timer.
      if (eventId && Number.isSafeInteger(knownVersion) && attempt) params.set('knownVersion', attempt.version);
      const data = await requestJson('/api/student/attempt' + (params.size ? '?' + params : ''));
      if (selected !== eventId) return null;
      if (data.attempt && !eventId) selected = eventId = data.attempt.contestId;
      if (data.unchanged) adjustClock(data.serverTime);
      else takeResponse(data, eventId);
      if (attempt) {
        restoreDrafts(attempt);
        if (attempt.finishedAt === null) void syncDrafts(attempt).catch(() => {});
      }
      if (data.unchanged && knownVersion === attempt?.version) return undefined;
      return selected === eventId && attempt ? progressFor(attempt) : null;
    },

    async startContest(eventId) {
      if (selected !== eventId) attempt = null;
      selected = eventId;
      const current = await commit('start');
      if (!current || selected !== eventId || attempt?.id !== current.id) return null;
      restoreDrafts(current);
      if (current.finishedAt === null) void syncDrafts(current).catch(() => {});
      return progressFor(attempt);
    },

    getProgress(attemptId) {
      return attemptId && attempt?.id === attemptId ? progressFor(attempt) : { ...read().practice, accepted: practiceAccepted };
    },

    getPracticeTest(problemId) {
      if (practiceTests.has(problemId)) return practiceTests.get(problemId);
      try { return JSON.parse(localGet(testPrefix + problemId) ?? 'null'); }
      catch { return null; }
    },

    savePracticeTest(problemId, test) {
      if (localSet(testPrefix + problemId, JSON.stringify(test))) practiceTests.delete(problemId);
      else practiceTests.set(problemId, test);
    },

    recentPracticeLinks(provider) {
      return (read().practice.recentLinks ?? []).filter(link => link?.provider === provider && typeof link.slug === 'string');
    },

    rememberPracticeLink({ provider, slug }) {
      const state = read();
      const links = state.practice.recentLinks ?? [];
      state.practice.recentLinks = [{ provider, slug }, ...links.filter(link => link && (link.provider !== provider || link.slug !== slug))].slice(0, 16);
      write(state);
    },

    getLanguagePreference() {
      const { preferredLanguage } = read();
      return Object.hasOwn(languageChoices, preferredLanguage) ? preferredLanguage : defaultLanguage;
    },

    setLanguagePreference(language) {
      const state = read();
      if (state.preferredLanguage === language) return;
      state.preferredLanguage = language;
      write(state);
    },

    stageDraft,
    hasPendingDraft: (attemptId, problemId, language) => pending.has(draftKey(attemptId, problemId, language)),
    rememberProblem: (attemptId, problemId) => localSet(attemptStoragePrefix(attemptId) + 'problem', problemId),
    lastProblem: attemptId => localGet(attemptStoragePrefix(attemptId) + 'problem'),
    async saveDraft({ attemptId, problemId, source, language = defaultLanguage }) {
      if (!attemptId) {
        const state = read();
        updateDraft(state.practice, { problemId, language, source });
        write(state);
        return true;
      }
      const draft = stageDraft(attemptId, problemId, source, language);
      if (!draft) return attempt?.id === attemptId && attempt.finishedAt === null;
      const saved = await writeDraft(draft);
      return draftSource(saved, problemId, language) === source;
    },

    async submitCode({ attemptId, problemId, source, language = defaultLanguage }) {
      if (!attemptId) return true;
      if (attempt?.id !== attemptId || attempt.finishedAt !== null) return false;
      const draft = stageDraft(attemptId, problemId, source, language, true);
      const saved = await commit('submit', {}, draft);
      const submission = saved?.submissions[problemId];
      return submission?.source === source && (submission.language ?? defaultLanguage) === language;
    },

    /** @param {{ attemptId: string, problemId: string, final?: boolean, signal?: AbortSignal }} options */
    async gradeCode({ attemptId, problemId, final = false, signal }) {
      if (attempt?.id !== attemptId) return {};
      const eventId = selected;
      const result = await requestJson('/api/student/attempt', {
        method: 'POST', signal, body: { action: 'grade', eventId, attemptId, problemId, final }
      });
      takeResponse(result, eventId);
      return { attempt: attempt?.id === attemptId ? progressFor(attempt) : null, judgment: result.judgment };
    },

    getPracticeAccepted: () => practiceAccepted,
    setPracticeAccepted: accepted => { practiceAccepted = accepted ?? {}; },
    async refreshPracticeAccepted() {
      // A storage notification only signals a change. Fetch the verified credit
      // and ignore it if the browser has since switched to another account.
      const session = await requestJson('/api/auth/session');
      if (!session.user || session.practiceKey !== accountKey) return false;
      practiceAccepted = { ...practiceAccepted, ...session.practiceAccepted };
      return true;
    },
    recordPracticeAccepted(problemId, acceptance) {
      // The dashboard memoizes totals by the identity of the last progress snapshot.
      practiceAccepted = { ...practiceAccepted, [problemId]: acceptance };
      const state = read();
      const days = new Set(Array.isArray(state.practice.activeDays) ? state.practice.activeDays : []);
      for (const entry of Object.values(state.practice.accepted ?? {})) {
        if (Number.isFinite(entry?.acceptedAt)) days.add(localDay(new Date(entry.acceptedAt)));
      }
      days.add(localDay(new Date()));
      state.practice.activeDays = [...days];
      write(state);
      if (accountKey) localSet(progressKey, String(Date.now()));
    },

    queueTabSwitch() {
      const operationId = crypto.randomUUID();
      localSet(switchPrefix(attempt.id) + operationId, String(Date.now()));
      return operationId;
    },
    pendingTabSwitches(attemptId) {
      const prefix = switchPrefix(attemptId);
      const keys = localKeys().filter(key => key?.startsWith(prefix));
      if (attempt?.finishedAt !== null) {
        keys.forEach(localRemove);
        return [];
      }
      return keys.sort((left, right) => Number(localGet(left)) - Number(localGet(right)))
        .map(key => key.slice(prefix.length));
    },
    async recordTabSwitch(operationId) {
      const key = switchPrefix(attempt.id) + operationId;
      const updated = await commit('switch', { operationId }, latestDraft());
      localRemove(key);
      return updated;
    },
    acknowledgeWarning: warning => commit('ack', { warning }),
    async finishContest(reason) {
      const current = attempt;
      if (!current || current.finishedAt !== null) return current ? progressFor(current) : null;
      if (reason === 'manual') await syncDrafts(current, latestDraft());
      if (attempt?.id !== current.id) return null;
      return commit('finish', { reason }, latestDraft());
    },

    async loadStandings(eventId, { publish = false } = {}) {
      const path = '/api/leaderboard' + (eventId ? '?event=' + encodeURIComponent(eventId) : '');
      const { standings } = await requestJson(path, publish && eventId && attempt?.contestId === eventId
        ? { method: 'POST', body: { attemptId: attempt.id } } : {});
      return standings;
    }
  };
}
