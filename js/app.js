import { contest as demoContest, starter } from './catalog.js';
import { eventProblems } from './event-problems.js';
import { defaultLanguage, draftLanguage } from './languages.js';
import { bindProfile, renderAvatar } from './profile.js';
import { createArenaService, requestJson, storageKey } from './service.js';
import { difficulty, escapeHtml as html, icon } from './ui.js';
import { arenaActions, updateDashboard } from '../src/dashboard/state';
import { createLiveRankings } from '../src/dashboard/live-rankings';

const find = selector => document.querySelector(selector);
const main = find('#main');
const arena = find('#arena-view');
const problemView = find('#problem-view');
const leaderboard = find('#leaderboard-view');
const workspace = find('#workspace-view');
const resultsView = find('#results-view');
const dialog = find('#arena-dialog');
const menu = find('#site-menu');

let storage;
try {
  storage = window.localStorage;
} catch {
  // The arena still works for the lifetime of this page.
}
const service = createArenaService(storage);
let attempt = null;
let user;
let selecting = false;
let selectionVersion = 0;
let finishing = false;
let switching = false;
const switchQueue = [];
let activeWorkspace;
let routeSequence = 0;
let timer;
let checkingAttempt = false;
let nextAttemptCheck = 0;
let filter = 'all';
let search = '';
let wasHidden = document.hidden;
let pendingFinishNotice = false;
let judgingFinalDrafts = false;
let catalog = { events: [], sets: [], problems: [] };
let contest;
let problems = [];
let eventId = new URL(window.location.href).searchParams.get('event');
let archiveSet;
let catalogStatus = 'loading';
let standings = { rows: [] };
let standingsSequence = 0;
let nextBattleStart = Infinity;
let previousPhase = '';
let toastId = 0;
let focusPracticeSearch = false;
const codeforcesOption = 'external:codeforces';
const problemsPerPage = 30;
let problemPage = 0;
let codeforces = { problems: [], status: 'idle' };
const battleDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const standingsPicker = find('#standings-picker');
const standingsPickerField = find('#standings-picker-field');
const setPicker = find('#set-picker');
const practiceSearch = find('#problem-search');

function numberChallenges(list, groupBySet = true) {
  const setPositions = new Map();
  return list.map((problem, position) => {
    const index = groupBySet ? (setPositions.get(problem.setId) ?? 0) : position;
    if (groupBySet) setPositions.set(problem.setId, index + 1);
    return { ...problem, letter: problem.letter ?? (index < 26 ? String.fromCharCode(65 + index) : String(index + 1)) };
  });
}

function attemptEvent(entry) {
  return entry?.event ?? (entry?.contestId === demoContest.id ? demoContest : null);
}

function syncSelection() {
  const published = catalog.events.find(event => event.id === (eventId ?? attempt?.contestId))
    ?? catalog.events.find(event => eventPhase(event) === 'Live') ?? catalog.events[0];
  contest = isActive() ? attemptEvent(attempt) : published && { ...published, name: published.title };
  eventId = contest?.id;
  problems = isActive() ? numberChallenges(attempt.problems ?? [], false)
    : contest ? numberChallenges(eventProblems(contest, catalog.problems), false) : [];

  const canPickEvent = !isActive() && catalog.events.length > 1;
  standingsPickerField.hidden = !canPickEvent;
  standingsPicker.innerHTML = catalog.events.map(event =>
    '<option value="' + html(event.id) + '">' + html(event.title) + '</option>').join('');
  if (eventId) standingsPicker.value = eventId;

  find('[data-action="rules"]').disabled = !contest;
  setPicker.innerHTML = '<option value="">All problem sets</option>' + catalog.sets.filter(set => set.practiceAvailable !== false).map(set =>
    '<option value="' + html(set.id) + '">' + html(set.title) + '</option>').join('') +
    `<option value="${codeforcesOption}">Codeforces</option>`;
  setPicker.value = archiveSet ?? '';
  renderBattleSchedule();
}

function showMessage(message) {
  const banner = find('#arena-message');
  banner.textContent = message;
  banner.hidden = !message;
}

function eventPhase(event) {
  if (!event) return '';
  const now = service.now();
  if (event.startsAt != null && now < event.startsAt) return 'Upcoming';
  if (event.endsAt != null && now >= event.endsAt) return 'Ended';
  return event.startsAt == null ? 'Open' : 'Live';
}

function dateRange(event) {
  if (!event?.startsAt) return '';
  return battleDate.formatRange(event.startsAt, event.endsAt);
}

function upcomingBattles() {
  return catalog.events.filter(event => eventPhase(event) === 'Upcoming')
    .sort((left, right) => left.startsAt - right.startsAt);
}

function renderBattleSchedule() {
  const upcoming = upcomingBattles();
  nextBattleStart = upcoming[0]?.startsAt ?? Infinity;
  updateDashboard({
    status: catalogStatus,
    events: catalog.events,
    event: contest && { ...contest, title: contest.name, problemCount: contest.problemCount ?? problems.length },
    phase: eventPhase(contest),
    upcoming,
    problems: catalog.problems,
    searchProblems: isActive() ? problems : catalog.problems
  });
}

function renderPracticeProgress() {
  const { accepted, activeDays } = service.getProgress();
  updateDashboard({ solved: accepted, activeDays: Array.isArray(activeDays) ? activeDays : [] });
}

function browsableProblems() {
  if (isActive()) return problems;
  if (route()[0] === 'arena' && contest) return problems;
  const items = route()[0] === 'problems' && archiveSet
    ? catalog.problems.filter(problem => problem.setId === archiveSet) : catalog.problems;
  return numberChallenges(items);
}

function selectedAttempt() {
  return attempt && attempt.contestId === contest?.id ? attempt : null;
}


const isActive = () => attempt && attempt.finishedAt === null;

function route() {
  const hash = window.location.hash.slice(1);
  if (hash.startsWith('solve/')) return ['solve', hash.slice(6)];
  if (['problems', 'leaderboard', 'results'].includes(hash)) return [hash];
  return ['arena'];
}

function navigate(hash) {
  if (window.location.hash === hash) return;
  window.location.hash = hash;
}

function announce(text) {
  updateDashboard({ toast: { id: ++toastId, message: text } });
}

function inCodeforcesArchive() {
  return !isActive() && route()[0] === 'problems' && archiveSet === codeforcesOption;
}

async function loadCodeforces() {
  codeforces.status = 'loading';
  try {
    const { problems } = await requestJson('/api/codeforces');
    codeforces = { status: 'ready', problems: problems.filter(problem =>
      Number.isSafeInteger(problem?.contestId) && problem.contestId > 0 && typeof problem.index === 'string' &&
      /^[A-Z0-9]+$/.test(problem.index)
    ).map(problem => ({
      ...problem, letter: problem.contestId + problem.index,
      difficulty: problem.rating == null ? 'Unrated' : problem.rating < 1400 ? 'Easy' : problem.rating < 1900 ? 'Medium' : 'Hard'
    })) };
  } catch {
    codeforces.status = 'error';
  }
  if (inCodeforcesArchive()) renderProblems();
}

function renderProblems() {
  const external = inCodeforcesArchive();
  if (external && codeforces.status === 'idle') void loadCodeforces();
  const progress = service.getProgress(isActive() ? attempt.id : undefined);
  const options = external ? codeforces.problems : browsableProblems();
  const visible = options.filter(problem => {
    const matchesDifficulty = filter === 'all' || problem.difficulty.toLowerCase() === filter;
    const words = [problem.title, problem.letter, ...problem.tags].join(' ').toLowerCase();
    return matchesDifficulty && words.includes(search);
  });
  const lastPage = Math.max(0, Math.ceil(visible.length / problemsPerPage) - 1);
  problemPage = Math.min(problemPage, lastPage);
  const start = problemPage * problemsPerPage;
  const page = visible.slice(start, start + problemsPerPage);

  find('#codeforces-link').hidden = !external;
  find('#problem-status-heading').hidden = external;
  find('#problem-points-heading').textContent = external ? 'Rating' : 'Points';

  find('#problem-rows').innerHTML = page.map(problem => {
    const solved = progress?.accepted[problem.id];
    const href = external ? `https://codeforces.com/problemset/problem/${problem.contestId}/${problem.index}` : '#solve/' + encodeURIComponent(problem.id);
    const tags = external ? [problem.letter, ...problem.tags] : problem.tags;
    return `
      <tr>
        ${external ? '' : `<td class="problem-status">
          <span class="problem-state ${solved ? 'solved' : 'unsolved'}" aria-hidden="true">${solved ? icon('check') : ''}</span>
          <span class="sr-only">${solved ? 'Solved' : 'Unsolved'}</span>
        </td>`}
        <td><a class="challenge-link" href="${html(href)}" ${external ? 'target="_blank" rel="noopener noreferrer"' : ''}>${html(problem.title)}</a><span class="problem-tags">${html(tags.join(' · '))}</span></td>
        <td>${difficulty(problem)}</td>
        <td class="points">${external ? problem.rating ?? '—' : problem.points}</td>
      </tr>
    `;
  }).join('') || `<tr><td class="empty" colspan="${external ? 3 : 4}">` +
    (external && codeforces.status === 'loading' ? 'Loading Codeforces problems…'
      : external && codeforces.status === 'error' ? 'The Codeforces catalog is unavailable. <button class="button subtle" type="button" data-action="retry-codeforces">Retry</button>'
      : options.length ? 'No problems match your filters.'
      : catalogStatus === 'error' ? 'Could not load the catalog. Refresh to try again.'
      : route()[0] === 'arena' && contest?.problemCount && eventPhase(contest) !== 'Ended' ? 'Challenges are available inside the contest workspace when you join.'
      : 'No challenges are available.') + '</td></tr>';

  find('#problem-count').textContent = external && codeforces.status !== 'ready' ? ''
    : lastPage ? `Showing ${start + 1}–${start + page.length} of ${visible.length} matching problems`
    : `Showing ${visible.length} of ${options.length} problems`;
  find('#problem-pages').hidden = lastPage === 0;
  find('#previous-problems').disabled = problemPage === 0;
  find('#next-problems').disabled = problemPage === lastPage;
}

function renderStandings() {
  const current = standings.eventId === contest?.id ? standings : { rows: [], loading: true };
  const status = catalogStatus !== 'ready' ? catalogStatus
    : current.loading ? 'loading' : current.failed || (contest && !user) ? 'error' : 'ready';
  const sidebar = find('#sidebar-standings-label');
  sidebar.textContent = contest?.name ?? '';
  sidebar.hidden = !contest;
  const title = find('#standings-event');
  title.textContent = contest?.name ?? '';
  title.hidden = !contest || !standingsPickerField.hidden;
  for (const region of [find('#rank-preview'), find('#leaderboard-rows')]) {
    region.setAttribute('aria-busy', String(status === 'loading'));
  }
  updateDashboard({ ranks: { status, rows: status === 'ready' ? current.rows : [], eventId: contest?.id } });
}

function setStandings(eventId, rows) {
  if (standings.eventId === eventId && !standings.loading && !standings.failed) {
    const before = standings.rows;
    if (JSON.stringify(before) === JSON.stringify(rows)) return;
    const leader = rows[0];
    const previousLeader = before[0];
    if (leader && (leader.key !== previousLeader?.key || leader.name !== previousLeader?.name || leader.score !== previousLeader?.score)) {
      updateDashboard({ wireUpdate: leader.name + ' leads with ' + leader.score + ' pts' });
    }
  }
  standings = { eventId, rows };
  renderStandings();
}

async function refreshStandings(publish = true) {
  const id = contest?.id;
  const sequence = ++standingsSequence;
  if (!id || !user) {
    standings = { eventId: id, rows: [] };
    renderStandings();
    return;
  }
  if (standings.eventId !== id || standings.failed) {
    standings = { eventId: id, rows: [], loading: true };
    renderStandings();
  }
  try {
    const rows = await service.loadStandings(id, { publish });
    if (sequence === standingsSequence && id === contest?.id) setStandings(id, rows);
  } catch {
    if (sequence !== standingsSequence || id !== contest?.id || (!standings.loading && !standings.failed)) return;
    standings = { eventId: id, rows: [], failed: true };
    renderStandings();
  }
}

const liveRankings = createLiveRankings({
  receive(id, rows) {
    if (id === contest?.id && user) setStandings(id, rows);
  },
  fallback() {
    if (contest && !document.hidden) void refreshStandings(false);
  }
});

function syncLiveRankings() {
  const visible = !arena.hidden || !leaderboard.hidden || (!problemView.hidden && isActive());
  liveRankings.follow(!document.hidden && visible && user ? contest?.id : undefined);
}

const reasons = {
  'tab-limit': 'Your contest was automatically submitted after the third tab switch.',
  'time-limit': 'Your contest was automatically submitted when time ran out.',
  manual: 'Your contest was submitted.'
};

function renderResults() {
  if (!attempt || isActive()) {
    resultsView.innerHTML = `
      <div class="page-heading"><h1 id="results-heading">Contest results</h1><p>Results are available after you finish the contest.</p></div>
      <button class="button primary" data-action="contest">${isActive() ? 'Resume Contest' : 'Enter Contest'}</button>
    `;
    return;
  }
  const problems = attempt.problems ?? [];
  const event = attemptEvent(attempt);
  const verdicts = { accepted: 'Accepted', failed: 'Tests failed', error: 'Execution error' };
  const total = problems.reduce((sum, problem) => sum + problem.points, 0);
  const solved = problems.filter(problem => Object.hasOwn(attempt.accepted, problem.id));
  const score = solved.reduce((sum, problem) => sum + problem.points, 0);
  resultsView.innerHTML = `
    <div class="page-heading"><p class="eyebrow">${html(event?.name ?? 'Contest')}</p>
      <h1 id="results-heading">Contest submitted</h1><p>${html(Object.hasOwn(reasons, attempt.reason) ? reasons[attempt.reason] : reasons.manual)}</p></div>
    <div class="results-stats">
      <div><span>Score</span><strong>${score} / ${total}</strong></div>
      <div><span>Challenges solved</span><strong>${solved.length} / ${problems.length}</strong></div>
      <div><span>Tab switches</span><strong>${attempt.tabSwitches}</strong></div>
    </div>
    <div class="leaderboard-card table-scroll">
      <table class="leaderboard-table">
        <thead><tr><th scope="col">Challenge</th><th scope="col">Result</th><th scope="col">Points</th></tr></thead>
        <tbody>${problems.map(problem => {
          const accepted = attempt.accepted[problem.id];
          const code = attempt.drafts[problem.id];
          const hasDraft = Boolean(code?.trim()) && code !== starter(problem, draftLanguage(attempt, problem.id));
          const verdict = attempt.finalGrades?.[problem.id];
          const result = accepted ? 'Accepted' : Object.hasOwn(verdicts, verdict) ? verdicts[verdict] : hasDraft ? 'Judging submitted draft…' : 'No submission';
          return `<tr><td>${html(problem.title)}</td><td>${result}</td><td>${accepted ? problem.points : 0}</td></tr>`;
        }).join('')}</tbody>
      </table>
    </div>
    <p class="results-note">Your submitted code is saved to your account. Your score reflects the checks it passed.</p>
    <div class="results-actions"><a class="button primary" href="#leaderboard">View Leaderboard</a><a class="button secondary" href="#problems">Practice Problems</a></div>
  `;
}

async function renderRoute(focus = false) {
  const sequence = ++routeSequence;
  activeWorkspace?.destroy();
  activeWorkspace = undefined;

  const [view, problemId] = route();
  let problem;
  const challengeList = isActive() ? problems : numberChallenges(catalog.problems);
  if (view === 'solve') problem = challengeList.find(item => item.id === problemId);

  arena.hidden = view !== 'arena';
  problemView.hidden = view !== 'problems' && !(view === 'arena' && isActive());
  find('.catalog-picker').hidden = isActive() || view !== 'problems';
  problemView.classList.toggle('archive-only', view === 'problems');
  leaderboard.hidden = view !== 'leaderboard';
  workspace.hidden = view !== 'solve';
  resultsView.hidden = view !== 'results';
  find('#problems-heading').textContent = isActive() ? 'Contest Problems' : 'Problem Archive';

  const section = ['#divisions', '#club', '#featured-battle'].includes(window.location.hash) ? find(window.location.hash) : null;
  const nav = view === 'solve' ? 'problems' : view === 'results' ? 'arena'
    : section && section.id !== 'featured-battle' ? section.id : view;
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === nav) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  updateDashboard({ view: nav });
  if (view === 'arena') renderPracticeProgress();
  if (!problemView.hidden) renderProblems();
  if (view !== 'solve') void refreshStandings();
  syncLiveRankings();
  if (view === 'results') renderResults();

  if (view === 'solve') {
    if (!problem) {
      workspace.innerHTML = '<div class="page-heading"><h1>Problem not found</h1></div><a class="button secondary" href="#problems">Browse Problems</a>';
    } else {
      workspace.innerHTML = '<p class="notice" role="status">Loading challenge…</p>';
      try {
        const { mountWorkspace } = await import('./workspace.js');
        if (sequence !== routeSequence) return;
        const neighbors = isActive() ? challengeList : challengeList.filter(item => item.setId === problem.setId);
        activeWorkspace = mountWorkspace(workspace, problem, neighbors, isActive() ? attempt : null, service, accepted => {
          announce(accepted.title + ' accepted.');
          if (isActive()) void refreshStandings();
          else renderPracticeProgress();
        });
      } catch {
        if (sequence !== routeSequence) return;
        workspace.innerHTML = '<p class="notice" role="alert">The workspace could not load. Refresh to try again.</p>';
      }
    }
  }

  document.title = (problem?.title ? problem.title + ' · ' : '') + 'NSEC Battleground';
  if (focusPracticeSearch && view === 'problems') {
    focusPracticeSearch = false;
    window.scrollTo(0, 0);
    practiceSearch.focus({ preventScroll: true });
  } else if (section && !dialog.open) {
    section.scrollIntoView({ block: 'start' });
    if (focus) section.focus({ preventScroll: true });
  } else if (focus && !dialog.open) {
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }
}

function refreshSession() {
  const active = Boolean(isActive());
  const now = service.now();
  updateDashboard({
    active,
    selecting,
    signedIn: Boolean(user),
    hasResult: !active && Boolean(selectedAttempt() || (!contest && attempt)),
    phase: eventPhase(contest),
    remaining: active ? Math.max(0, Math.ceil((attempt.endsAt - now) / 1000)) : undefined,
    now
  });
  if (active) activeWorkspace?.updateSwitchUsage(attempt);
}

function openDialog(type, heading, body, buttons) {
  if (menu.open) menu.close();
  dialog.dataset.type = type;
  dialog.innerHTML = `
    <span class="section-icon">${icon(type === 'rules' || type === 'warning' ? 'shield' : 'flag')}</span>
    <h2 id="dialog-title">${heading}</h2>${body}<div class="dialog-actions">${buttons}</div>
  `;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('[autofocus]')?.focus();
}

const dismiss = '<button class="button secondary" data-action="dismiss">Close</button>';
const ruleText = () => `<p>${contest.problemCount ?? problems.length} challenges · Up to ${contest.durationMinutes} minutes per attempt.</p>
  ${contest.startsAt ? '<p>Contest window ' + html(dateRange(contest)) + '. Attempts close when the event ends.</p>' : ''}
  <p>The first two times you switch away from the contest tab, you’ll receive a warning. The third switch automatically submits the contest and saves your drafts.</p>`;

function showPendingDialog() {
  if (document.hidden) return;
  if (pendingFinishNotice && attempt) {
    pendingFinishNotice = false;
    openDialog('submitted', 'Contest submitted', `<p>${html(Object.hasOwn(reasons, attempt.reason) ? reasons[attempt.reason] : reasons.manual)}</p>`,
      '<button class="button primary" data-action="dismiss" autofocus>View Results</button>');
    return;
  }
  if (isActive() && attempt.tabSwitches > (attempt.warningsSeen ?? 0) && dialog.dataset.type !== 'warning') {
    const remaining = demoContest.warningsAllowed - attempt.tabSwitches;
    const note = remaining === 0 ? 'The next tab switch will automatically submit your contest.' : 'You have one warning left. Your contest submits automatically on the third switch.';
    openDialog('warning', `Tab switch warning ${attempt.tabSwitches} of ${demoContest.warningsAllowed}`,
      `<p>You switched away from the contest tab. ${note}</p>`,
      '<button class="button primary" data-action="acknowledge" autofocus>Back to Contest</button>');
  }
}

async function judgeFinalDrafts() {
  if (!attempt || isActive() || document.hidden || judgingFinalDrafts) return;
  const submitted = attempt;
  const pending = (submitted.problems ?? []).filter(problem => {
    const source = submitted.drafts[problem.id];
    const language = draftLanguage(submitted, problem.id);
    const accepted = submitted.accepted[problem.id];
    const sameSolution = source === accepted?.source && language === (accepted?.language ?? defaultLanguage);
    return source?.trim() && source !== starter(problem, language) && !sameSolution && !submitted.finalGrades?.[problem.id];
  });
  if (!pending.length) return;

  judgingFinalDrafts = true;
  let scoreChanged = false;
  try {
    for (const problem of pending) {
      if (document.hidden || attempt?.id !== submitted.id) break;
      const graded = await service.gradeCode({ attemptId: submitted.id, problemId: problem.id, final: true });
      if (!graded.attempt) break;
      attempt = graded.attempt;
      if (attempt.accepted[problem.id]) scoreChanged = true;
      if (!resultsView.hidden) renderResults();
    }
  } catch (error) {
    announce(error.message || 'Submitted drafts are saved. Reload this page to retry judging.');
  } finally {
    judgingFinalDrafts = false;
    if (scoreChanged) void refreshStandings();
  }
}

function settleAttempt() {
  pendingFinishNotice = true;
  syncSelection();
  refreshSession();
  if (route()[0] === 'results') void renderRoute();
  else navigate('#results');
  showPendingDialog();
  void judgeFinalDrafts();
}

function applyAttemptUpdate(updated) {
  if (!updated || updated.id !== attempt?.id || updated.version < attempt.version) return;
  attempt = updated;
  const event = updated.event;
  if (!event || !contest || (event.startsAt === contest.startsAt && event.endsAt === contest.endsAt &&
      event.durationMinutes === contest.durationMinutes)) return;
  const { startsAt, endsAt, durationMinutes } = event;
  catalog.events = catalog.events.map(entry => entry.id === event.id
    ? { ...entry, startsAt, endsAt, durationMinutes } : entry);
  if (isActive()) syncSelection();
}

async function checkAttemptTiming() {
  checkingAttempt = true;
  nextAttemptCheck = performance.now() + 10_000;
  try {
    const updated = await service.selectContest(attempt.contestId, true);
    if (!isActive() || finishing || switching) return;
    applyAttemptUpdate(updated);
    if (!isActive()) settleAttempt();
    else refreshSession();
  } catch {
    // The next check will retry. Attempt writes still use the server's deadline.
  } finally {
    checkingAttempt = false;
  }
}

async function finish(reason) {
  if (!isActive() || finishing) return;
  finishing = true;
  activeWorkspace?.captureDraft();
  try {
    if (switchQueue.length && !switching) await reportSwitches();
    if (!isActive()) return;
    const updated = await service.finishContest(reason);
    applyAttemptUpdate(updated);
    if (!isActive()) settleAttempt();
  } catch (error) {
    showMessage(error.message || 'Could not submit the contest. Your draft is still open.');
  } finally {
    finishing = false;
  }
}

function tick() {
  if (isActive() && !finishing && !switching) {
    if (service.now() >= attempt.endsAt) void finish('time-limit');
    else if (!document.hidden && !checkingAttempt && performance.now() >= nextAttemptCheck) void checkAttemptTiming();
  }
  const phase = eventPhase(contest);
  if (previousPhase !== phase || service.now() >= nextBattleStart) renderBattleSchedule();
  previousPhase = phase;
  refreshSession();
  if (timer && !isActive() && !catalog.events.some(event => event.startsAt != null && eventPhase(event) !== 'Ended')) {
    clearInterval(timer);
    timer = undefined;
  }
}

function startTimer() {
  clearInterval(timer);
  timer = isActive() || catalog.events.some(event => event.startsAt != null && eventPhase(event) !== 'Ended')
    ? setInterval(tick, 1000) : undefined;
  tick();
}

function resume() {
  const next = problems.find(problem => !attempt.accepted[problem.id]) ?? problems[0];
  if (!next) return;
  const route = '#solve/' + next.id;
  if (window.location.hash === route) void renderRoute();
  else navigate(route);
}

async function selectEvent(nextId = eventId) {
  const sequence = ++selectionVersion;
  selecting = true;
  refreshSession();
  try {
    const existing = await service.selectContest(nextId, Boolean(user));
    if (sequence !== selectionVersion) return false;
    attempt = existing;
  } catch (error) {
    if (sequence !== selectionVersion) return false;
    attempt = service.getAttempt();
    showMessage(error.message || 'Could not load your contest attempt.');
  } finally {
    if (sequence === selectionVersion) {
      selecting = false;
      syncSelection();
      startTimer();
    }
  }
  return true;
}

function redirectToLogin() {
  const path = '/login' + (eventId ? '?event=' + encodeURIComponent(eventId) : '');
  window.location.replace(path);
}

function showAccount() {
  find('#student-account').hidden = !user;
  find('[data-action="profile"]').hidden = !user;
  find('#account-admin').hidden = user?.role !== 'admin';
  if (!user) return;
  const name = user.displayName || user.name;
  find('#student-name').textContent = name;
  renderAvatar(find('#student-avatar'), name, user.photo);
}

const openProfile = bindProfile({
  onSave(profile) {
    user = { ...user, ...profile };
    showAccount();
    announce('Profile saved.');
    void refreshStandings();
  },
  onExpired: redirectToLogin
});

async function startContest() {
  if (!contest || selecting) return;
  selecting = true;
  const button = dialog.querySelector('[data-action="start"]');
  if (button) button.disabled = true;
  try {
    attempt = await service.startContest(contest.id);
    const url = new URL(window.location.href);
    url.searchParams.set('event', contest.id);
    history.replaceState(null, '', url);
    closeDialog();
    syncSelection();
    startTimer();
    void refreshStandings();
    if (isActive()) resume();
    else navigate('#results');
  } catch (error) {
    showMessage(error.message || 'Could not start the contest.');
    closeDialog();
  } finally {
    selecting = false;
    refreshSession();
  }
}

async function reportSwitches() {
  if (switching || !isActive()) return;
  switching = true;
  try {
    while (switchQueue.length && isActive()) {
      const updated = await service.recordTabSwitch(switchQueue[0]);
      applyAttemptUpdate(updated);
      switchQueue.shift();
    }
    if (!isActive()) {
      switchQueue.length = 0;
      settleAttempt();
    } else {
      refreshSession();
      showPendingDialog();
    }
  } catch (error) {
    showMessage(error.message || 'Could not record the tab switch. The report will retry when you return.');
  } finally {
    switching = false;
  }
}

function closeDialog() {
  if (dialog.open) dialog.close();
  dialog.dataset.type = '';
}

document.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  switch (button.dataset.action) {
    case 'profile':
      if (user) openProfile(user);
      break;
    case 'retry-codeforces':
      if (inCodeforcesArchive() && codeforces.status === 'error') {
        void loadCodeforces();
        renderProblems();
      }
      break;
    case 'rules':
      if (contest) openDialog('rules', 'Contest Rules', ruleText(), dismiss);
      break;
    case 'calendar': {
      const upcoming = upcomingBattles();
      const list = upcoming.map(event => `<li><strong>${html(event.title)}</strong><span>${html(battleDate.format(event.startsAt))} • ${event.durationMinutes} min</span></li>`);
      const empty = catalogStatus === 'loading' ? 'Loading the battle schedule…'
        : catalogStatus === 'error' ? 'Could not load the battle schedule.' : 'No upcoming battles are scheduled.';
      openDialog('calendar', 'Battle Calendar', list.length ? `<ul class="battle-calendar">${list.join('')}</ul>` : `<p>${empty}</p>`, dismiss);
      break;
    }
    case 'select-battle':
      void selectPublishedEvent(button.dataset.event).then(() => {
        if (window.location.hash !== '#featured-battle') navigate('#featured-battle');
        else find('#featured-battle').scrollIntoView({ block: 'start' });
      });
      break;
    case 'arena-entry': {
      if (isActive()) resume();
      else if (window.location.hash !== '#featured-battle') navigate('#featured-battle');
      else find('#featured-battle').scrollIntoView({ block: 'start' });
      break;
    }
    case 'contest':
      if (isActive()) resume();
      else if (selectedAttempt() || (!contest && attempt)) navigate('#results');
      else if (!user) redirectToLogin();
      else if (contest && !['Upcoming', 'Ended'].includes(eventPhase(contest))) {
        openDialog('start', 'Enter ' + html(contest.name), ruleText(),
          dismiss + '<button class="button primary" data-action="start" autofocus>Start Contest</button>');
      }
      break;
    case 'start':
      void startContest();
      break;
    case 'finish':
      openDialog('finish', 'Finish your contest?', '<p>Your latest drafts will be saved and the attempt will close.</p>',
        dismiss + '<button class="button primary" data-action="finalize">Submit Contest</button>');
      break;
    case 'finalize':
      closeDialog();
      void finish('manual');
      break;
    case 'dismiss':
      closeDialog();
      break;
    case 'acknowledge':
      button.disabled = true;
      service.acknowledgeWarning(attempt.tabSwitches).then(updated => {
        if (updated) attempt = updated;
        closeDialog();
        if (!isActive()) settleAttempt();
        else refreshSession();
      }).catch(error => {
        button.disabled = false;
        showMessage(error.message || 'Could not acknowledge the warning.');
      });
      break;
    case 'logout':
      void (async () => {
        try {
          await activeWorkspace?.flush();
          await requestJson('/api/auth/logout', { method: 'POST' });
          window.location.replace('/login');
        } catch (error) { showMessage(error.message || 'Could not sign out.'); }
      })();
      break;
  }
});

dialog.addEventListener('cancel', event => {
  if (dialog.dataset.type === 'warning') event.preventDefault();
  else dialog.dataset.type = '';
});

find('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  main.focus();
});

find('.filters').addEventListener('click', event => {
  const button = event.target.closest('[data-filter]');
  if (!button || filter === button.dataset.filter) return;
  filter = button.dataset.filter;
  problemPage = 0;
  for (const choice of document.querySelectorAll('[data-filter]')) {
    choice.setAttribute('aria-pressed', String(choice === button));
  }
  renderProblems();
});

practiceSearch.addEventListener('input', event => {
  search = event.target.value.trim().toLowerCase();
  problemPage = 0;
  renderProblems();
});

arenaActions.searchArchive = query => {
  archiveSet = '';
  setPicker.value = '';
  filter = 'all';
  for (const choice of document.querySelectorAll('[data-filter]')) {
    choice.setAttribute('aria-pressed', String(choice.dataset.filter === 'all'));
  }
  search = query.toLowerCase();
  practiceSearch.value = query;
  problemPage = 0;
  if (route()[0] === 'problems') {
    renderProblems();
    practiceSearch.focus();
  } else {
    focusPracticeSearch = true;
    navigate('#problems');
  }
};

find('#previous-problems').addEventListener('click', () => {
  problemPage = Math.max(0, problemPage - 1);
  renderProblems();
});
find('#next-problems').addEventListener('click', () => {
  problemPage += 1;
  renderProblems();
});

document.addEventListener('visibilitychange', () => {
  const hidden = document.hidden;
  const newlyHidden = hidden && !wasHidden;
  wasHidden = hidden;
  syncLiveRankings();
  if (hidden) {
    if (newlyHidden && isActive()) {
      activeWorkspace?.captureDraft();
      switchQueue.push(crypto.randomUUID());
      if (dialog.dataset.type === 'warning') closeDialog();
      void reportSwitches();
    } else {
      void activeWorkspace?.flush();
    }
  } else {
    if (switchQueue.length) void reportSwitches();
    else {
      tick();
      showPendingDialog();
    }
    void judgeFinalDrafts();
    if (!arena.hidden) renderPracticeProgress();
    if (!arena.hidden || !leaderboard.hidden || !problemView.hidden) void refreshStandings();
  }
});

window.addEventListener('storage', event => {
  if (event.key === storageKey) {
    attempt = service.getAttempt();
    if (!problemView.hidden) renderProblems();
    if (!arena.hidden) renderPracticeProgress();
    if (!arena.hidden || !leaderboard.hidden || !problemView.hidden) void refreshStandings();
  }
});

window.addEventListener('pagehide', () => {
  liveRankings.follow();
  void activeWorkspace?.flush();
});
window.addEventListener('pageshow', syncLiveRankings);
window.addEventListener('hashchange', () => void renderRoute(true));

async function selectPublishedEvent(nextId) {
  if (isActive() || !catalog.events.some(event => event.id === nextId)) return;
  eventId = nextId;
  const url = new URL(window.location.href);
  url.searchParams.set('event', eventId);
  history.replaceState(null, '', url);
  liveRankings.follow();
  updateDashboard({ wireUpdate: undefined });
  syncSelection();
  renderStandings();
  if (await selectEvent()) {
    void renderRoute();
    void judgeFinalDrafts();
  }
}

arenaActions.selectEvent = nextId => { void selectPublishedEvent(nextId); };
standingsPicker.addEventListener('change', () => void selectPublishedEvent(standingsPicker.value));

setPicker.addEventListener('change', () => {
  archiveSet = setPicker.value;
  problemPage = 0;
  renderProblems();
});

async function initialize() {
  renderStandings();
  const [catalogRequest, sessionRequest] = await Promise.allSettled([
    requestJson('/api/catalog'), requestJson('/api/auth/session')
  ]);
  if (catalogRequest.status === 'fulfilled') {
    catalog = catalogRequest.value;
    catalogStatus = 'ready';
    service.adjustClock(catalog.serverTime);
  } else {
    catalogStatus = 'error';
  }
  if (sessionRequest.status === 'fulfilled') {
    user = sessionRequest.value.user;
    if (!user) return redirectToLogin();
  } else {
    showMessage('Could not check your session. Refresh to try again.');
  }
  showAccount();
  const requestedEvent = eventId;
  syncSelection();
  await selectEvent(requestedEvent ?? eventId);
  await renderRoute();
  showPendingDialog();
  void judgeFinalDrafts();
}

void initialize();
