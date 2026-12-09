import { contest, sampleStandings } from './catalog.js';

export const storageKey = 'nsec-battleground-v1';

export async function requestJson(path, { method = 'GET', body, keepalive = false } = {}) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const response = await fetch(path, {
    method, credentials: 'same-origin',
    headers: payload ? { 'content-type': 'application/json' } : undefined,
    body: payload, keepalive: keepalive && (!payload || new TextEncoder().encode(payload).length < 60_000)
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || 'The request could not be completed.');
    error.status = response.status;
    throw error;
  }
  return data;
}

export function createArenaService(browserStorage) {
  let memory = { practice: { drafts: {}, accepted: {} }, grades: {} };
  let persistent = Boolean(browserStorage);
  let selected;
  let attempt;
  let serverDifference = 0;
  let lastEdit = 0;
  const pending = new Map();

  function read() {
    if (persistent) {
      try {
        const saved = browserStorage.getItem(storageKey);
        if (saved) {
          const data = JSON.parse(saved);
          memory = { practice: data.practice ?? memory.practice, grades: data.grades ?? {} };
        }
      } catch {
        persistent = false;
      }
    }
    return memory;
  }

  function write(data) {
    memory = data;
    if (persistent) {
      try { browserStorage.setItem(storageKey, JSON.stringify(data)); }
      catch { persistent = false; }
    }
  }

  function progressFor(current) {
    const entry = read().grades[current.id] ?? { accepted: {}, finalGrades: {} };
    const drafts = { ...current.drafts };
    for (const draft of pending.values()) {
      if (draft.attemptId === current.id) drafts[draft.problemId] = draft.source;
    }
    return { ...current, drafts, ...entry };
  }

  function takeResponse(data, eventId) {
    if (selected !== eventId) return;
    adjustClock(data.serverTime);
    if (data.attempt && (!attempt || attempt.id !== data.attempt.id || attempt.version <= data.attempt.version)) attempt = data.attempt;
  }

  function adjustClock(time) {
    if (Number.isFinite(time)) serverDifference = time - Date.now();
  }

  function stageDraft(attemptId, problemId, source) {
    if (!attemptId || attempt?.id !== attemptId || attempt.finishedAt !== null) return null;
    const existing = pending.get(problemId);
    if (existing?.attemptId === attemptId && existing.source === source) return existing;
    if (!existing && attempt.drafts[problemId] === source) return null;
    lastEdit = Math.max(lastEdit + 1, Date.now() * 1000);
    const draft = { attemptId, problemId, source, editVersion: lastEdit };
    pending.set(problemId, draft);
    return draft;
  }

  function latestDraft() {
    return [...pending.values()].filter(draft => draft.attemptId === attempt?.id)
      .reduce((latest, draft) => !latest || draft.editVersion > latest.editVersion ? draft : latest, null);
  }

  async function commit(action, input = {}, draft = null) {
    const eventId = selected;
    const data = await requestJson('/api/student/attempt', {
      method: 'POST', body: { eventId, attemptId: attempt?.id, action, ...input, ...(draft && { draft }) },
      keepalive: action === 'switch' || action === 'finish' || action === 'draft'
    });
    takeResponse(data, eventId);
    if (draft && pending.get(draft.problemId) === draft
        && (data.attempt?.drafts[draft.problemId] === draft.source || data.attempt?.finishedAt !== null)) {
      pending.delete(draft.problemId);
    }
    return data.attempt ? progressFor(data.attempt) : null;
  }

  return {
    adjustClock,
    now: () => Date.now() + serverDifference,
    isPersistent: () => persistent,
    getAttempt: () => attempt ? progressFor(attempt) : null,

    async selectContest(eventId, signedIn) {
      if (selected !== eventId) attempt = null;
      selected = eventId;
      if (!eventId || !signedIn) return null;
      const data = await requestJson('/api/student/attempt?event=' + encodeURIComponent(eventId));
      takeResponse(data, eventId);
      return selected === eventId && attempt ? progressFor(attempt) : null;
    },

    async startContest(eventId) {
      if (selected !== eventId) attempt = null;
      selected = eventId;
      return commit('start');
    },

    getProgress(attemptId) {
      return attemptId && attempt?.id === attemptId ? progressFor(attempt) : read().practice;
    },

    stageDraft,
    async saveDraft({ attemptId, problemId, source }) {
      if (!attemptId) {
        const state = read();
        state.practice.drafts[problemId] = source;
        write(state);
        return true;
      }
      const draft = stageDraft(attemptId, problemId, source);
      if (!draft) return attempt?.id === attemptId && attempt.finishedAt === null;
      const saved = await commit('draft', {}, draft);
      return saved?.drafts[problemId] === source;
    },

    async submitCode({ attemptId, problemId, source }) {
      if (!attemptId) return true;
      if (attempt?.id !== attemptId || attempt.finishedAt !== null) return false;
      lastEdit = Math.max(lastEdit + 1, Date.now() * 1000);
      const draft = stageDraft(attemptId, problemId, source) ?? { problemId, source, editVersion: lastEdit };
      const saved = await commit('submit', {}, draft);
      return saved?.submissions[problemId]?.source === source;
    },

    recordAccepted({ attemptId, problemId, source }) {
      const state = read();
      if (!attemptId) state.practice.accepted[problemId] = { source, acceptedAt: Date.now() };
      else {
        if (attempt?.id !== attemptId || attempt.submissions[problemId]?.source !== source) return false;
        const grades = state.grades[attemptId] ??= { accepted: {}, finalGrades: {} };
        grades.accepted[problemId] = { source, acceptedAt: Date.now() };
      }
      write(state);
      return true;
    },

    recordTabSwitch: operationId => commit('switch', { operationId }, latestDraft()),
    acknowledgeWarning: warning => commit('ack', { warning }),
    finishContest: reason => commit('finish', { reason }, latestDraft()),

    recordFinalGrade({ attemptId, problemId, verdict }) {
      if (attempt?.id !== attemptId || attempt.finishedAt === null) return null;
      const state = read();
      const grades = state.grades[attemptId] ??= { accepted: {}, finalGrades: {} };
      grades.finalGrades[problemId] = verdict;
      if (verdict === 'accepted') grades.accepted[problemId] = { source: attempt.drafts[problemId], acceptedAt: attempt.finishedAt };
      write(state);
      return progressFor(attempt);
    },

    getStandings(eventId = contest.id) {
      const standings = eventId === contest.id ? [...sampleStandings] : [];
      if (attempt?.contestId === eventId) {
        const { accepted } = progressFor(attempt);
        const solved = attempt.problems.filter(problem => Object.hasOwn(accepted, problem.id));
        standings.push({ name: 'You', initials: 'YO', color: 'green', personal: true,
          solved: solved.length, score: solved.reduce((sum, problem) => sum + problem.points, 0) });
      }
      return standings.sort((left, right) => right.score - left.score);
    }
  };
}
