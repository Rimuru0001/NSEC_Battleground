import { defaultLanguage, draftLanguage, draftSource, languageChoices, updateDraft } from './languages.js';
import { localDay } from './practice-days.js';

export const storageKey = 'nsec-battleground-v1';

export async function requestJson(path, { method = 'GET', body, keepalive = false, signal } = {}) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const response = await fetch(path, {
    method, signal, credentials: 'same-origin',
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
          memory = { practice: data.practice ?? memory.practice, grades: data.grades ?? {}, preferredLanguage: data.preferredLanguage };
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
    const progress = {
      ...current, ...entry, drafts: { ...current.drafts }, draftLanguages: { ...current.draftLanguages },
      alternateDrafts: Object.fromEntries(Object.entries(current.alternateDrafts ?? {}).map(([id, drafts]) => [id, { ...drafts }]))
    };
    for (const draft of [...pending.values()].sort((a, b) => a.editVersion - b.editVersion)) {
      if (draft.attemptId === current.id) updateDraft(progress, draft);
    }
    return progress;
  }

  function takeResponse(data, eventId) {
    if (selected !== eventId) return;
    adjustClock(data.serverTime);
    if (data.attempt && (!attempt || attempt.id !== data.attempt.id || attempt.version <= data.attempt.version)) attempt = data.attempt;
  }

  function adjustClock(time) {
    if (Number.isFinite(time)) serverDifference = time - Date.now();
  }

  function stageDraft(attemptId, problemId, source, language = defaultLanguage, force = false) {
    if (!attemptId || attempt?.id !== attemptId || attempt.finishedAt !== null) return null;
    const key = problemId + ':' + language;
    const existing = pending.get(key);
    if (!force && existing?.attemptId === attemptId && existing.source === source) return existing;
    if (!force && !existing && draftSource(attempt, problemId, language) === source) return null;
    lastEdit = Math.max(lastEdit + 1, Date.now() * 1000);
    const draft = { attemptId, problemId, language, source, editVersion: lastEdit };
    pending.set(key, draft);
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
    if (draft) {
      const key = draft.problemId + ':' + draft.language;
      if (pending.get(key) === draft &&
          (draftSource(data.attempt, draft.problemId, draft.language) === draft.source || data.attempt?.finishedAt !== null)) {
        pending.delete(key);
      }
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

    getLanguagePreference() {
      const { preferredLanguage } = read();
      return Object.hasOwn(languageChoices, preferredLanguage) ? preferredLanguage : defaultLanguage;
    },

    setLanguagePreference(language) {
      const state = read();
      state.preferredLanguage = language;
      write(state);
    },

    stageDraft,
    async saveDraft({ attemptId, problemId, source, language = defaultLanguage }) {
      if (!attemptId) {
        const state = read();
        updateDraft(state.practice, { problemId, language, source });
        write(state);
        return true;
      }
      const draft = stageDraft(attemptId, problemId, source, language);
      if (!draft) return attempt?.id === attemptId && attempt.finishedAt === null;
      const saved = await commit('draft', {}, draft);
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

    recordAccepted({ attemptId, problemId, source, language = defaultLanguage }) {
      const state = read();
      if (!attemptId) {
        const now = Date.now();
        const days = new Set(Array.isArray(state.practice.activeDays) ? state.practice.activeDays : []);
        // Preserve dates from older drafts before a new acceptance replaces the solution.
        const previous = state.practice.accepted[problemId]?.acceptedAt;
        if (Number.isFinite(previous)) days.add(localDay(new Date(previous)));
        days.add(localDay(new Date(now)));
        state.practice.activeDays = [...days];
        state.practice.accepted[problemId] = { source, language, acceptedAt: now };
      }
      else {
        const submission = attempt?.submissions[problemId];
        if (attempt?.id !== attemptId || submission?.source !== source || (submission.language ?? defaultLanguage) !== language) return false;
        const grades = state.grades[attemptId] ??= { accepted: {}, finalGrades: {} };
        grades.accepted[problemId] = { source, language, acceptedAt: Date.now() };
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
      if (verdict === 'accepted') grades.accepted[problemId] = {
        source: attempt.drafts[problemId], language: draftLanguage(attempt, problemId), acceptedAt: attempt.finishedAt
      };
      write(state);
      return progressFor(attempt);
    },

    async loadStandings(eventId, { publish = true } = {}) {
      const path = '/api/leaderboard?event=' + encodeURIComponent(eventId);
      if (publish && attempt?.contestId === eventId) {
        const { accepted } = progressFor(attempt);
        const { standings } = await requestJson(path, {
          method: 'POST', body: { attemptId: attempt.id, accepted: Object.keys(accepted) }
        });
        return standings;
      }
      const { standings } = await requestJson(path);
      return standings;
    }
  };
}
