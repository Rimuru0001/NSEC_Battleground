import { codeforcesPractice, searchCodeforces } from './codeforces-search.js';
import { contest as demoContest, starter } from './catalog.js';
import { eventProblems, setProblems } from './event-problems.js';
import { defaultLanguage, draftLanguage } from './languages.js';
import { linkedPractice, linkedPracticeProblem, linkedProvider, problemFromPracticeLink } from './external-practice.js';
import { bindProfile, renderAvatar } from './profile.js';
import { createArenaService, requestJson } from './service.js';
import { difficulty, escapeHtml as html, icon } from './ui.js';
import { arenaActions, updateClock, updateDashboard } from '../src/dashboard/state';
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
let service = createArenaService();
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
let problemScope = 'practice';
const problemFilters = new Map();
let wasHidden = document.hidden;
let leavingPage = false;
let pendingFinishNotice = false;
let judgingFinalDrafts = false;
let catalog = { events: [], archivedEvents: [], sets: [], problems: [] };
let contest;
let problems = [];
let eventId = new URL(window.location.href).searchParams.get('event');
let previousPracticeOptions;
let archiveSet = new URLSearchParams(window.location.search).get('practice') ?? '';
let catalogStatus = 'loading';
const standings = new Map();
const standingsViews = new Map();
const noStandingsRows = [];
const standingsRequests = new Set();
const standingsReadAt = new Map();
const standingsFreshFor = 10_000;
let standingsEventId = new URL(window.location.href).searchParams.get('standings');
let nextBattleChange = Infinity;
let previousPhase = '';
let toastId = 0;
let focusPracticeSearch = false;
const codeforcesOption = 'external:codeforces';
const problemsPerPage = 30;
let problemPage = 0;
let codeforces = { problems: [], status: 'idle' };
let codeforcesRequest;
let codeforcesSearchTimer;
let statementRequest;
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
    ?? catalog.events.find(event => eventPhase(event) === 'Live')
    ?? catalog.events.find(event => eventPhase(event) === 'Open') ?? catalog.events[0];
  contest = isActive() ? attemptEvent(attempt) : published && { ...published, name: published.title };
  eventId = contest?.id;
  problems = isActive() ? numberChallenges(attempt.problems ?? [], false)
    : contest ? numberChallenges(eventProblems(contest, catalog.problems, catalog.sets), false) : [];

  find('[data-action="rules"]').disabled = !contest;
  find('#contest-switch-rules').textContent = contest?.tabSwitchRule === false
    ? 'Tab switches are allowed during this event.'
    : 'The first two tab switches trigger warnings. The third switch submits your contest.';
  const practiceOptions = '<option value="">All problem sets</option>' + catalog.sets.filter(set => set.practiceAvailable !== false).map(set =>
    '<option value="' + html(set.id) + '">' + html(set.title) + '</option>').join('') +
    `<option value="${codeforcesOption}">Codeforces</option>` +
    Object.entries(linkedPractice).map(([provider, platform]) => `<option value="external:${provider}">${platform.name}</option>`).join('');
  if (practiceOptions !== previousPracticeOptions) {
    setPicker.innerHTML = practiceOptions;
    previousPracticeOptions = practiceOptions;
  }
  syncPracticePicker();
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

function contestWindow({ startsAt, endsAt }) {
  if (startsAt == null && endsAt == null) return '';
  if (endsAt == null) return '<p>Contest opens ' + html(battleDate.format(startsAt)) + '.</p>';
  const dates = startsAt == null ? 'Contest closes ' + battleDate.format(endsAt)
    : 'Contest window ' + battleDate.formatRange(startsAt, endsAt);
  return '<p>' + html(dates) + '. Attempts close when the event ends.</p>';
}

function upcomingBattles() {
  return catalog.events.filter(event => eventPhase(event) === 'Upcoming')
    .sort((left, right) => left.startsAt - right.startsAt);
}

function renderBattleSchedule() {
  const upcoming = upcomingBattles();
  const now = service.now();
  nextBattleChange = Math.min(Infinity, ...catalog.events.flatMap(({ startsAt, endsAt }) =>
    [startsAt, endsAt].filter(time => time != null && time > now)));
  updateDashboard({
    status: catalogStatus,
    events: catalog.events,
    event: contest && { ...contest, title: contest.name, problemCount: contest.problemCount ?? problems.length },
    phase: eventPhase(contest),
    upcoming,
    running: catalog.events.filter(event => ['Open', 'Live'].includes(eventPhase(event))),
    past: eventBoards().filter(event => eventPhase(event) === 'Ended'),
    problems: catalog.problems,
    searchProblems: catalog.problems
  });
}

function renderPracticeProgress() {
  const { accepted, activeDays } = service.getProgress();
  updateDashboard({ solved: accepted, activeDays: Array.isArray(activeDays) ? activeDays : [] });
}

function problemSearchText(problem) {
  return [problem.title, problem.letter, problem.difficulty, ...problem.tags].join(' ').toLowerCase();
}

// Keep only the current practice set indexed between searches and page changes.
let practiceIndex;
function browsableProblems() {
  if (route()[0] === 'contest') return isActive() ? problems : [];
  if (practiceIndex?.setId === archiveSet) return practiceIndex.items;
  const set = catalog.sets.find(set => set.id === archiveSet);
  const items = set ? setProblems(set, catalog.problems) : catalog.problems;
  const linked = new Map();
  for (const entry of set ? [set] : catalog.sets) {
    for (const problem of entry.codeforcesProblems ?? []) {
      const challenge = codeforcesPractice(problem);
      linked.set(challenge.id, challenge);
    }
  }
  const indexed = [...numberChallenges(items, !set), ...linked.values()];
  for (const problem of indexed) problem.searchText = problemSearchText(problem);
  practiceIndex = { setId: archiveSet, items: indexed };
  return indexed;
}

function selectedAttempt() {
  return attempt && attempt.contestId === contest?.id ? attempt : null;
}


const isActive = () => attempt && attempt.finishedAt === null;

function route() {
  const hash = window.location.hash.slice(1);
  if (hash.startsWith('contest-solve/')) return ['contest-solve', hash.slice(14)];
  if (hash.startsWith('solve/')) return ['solve', hash.slice(6)];
  const codeforcesProblem = /^codeforces\/([1-9]\d{0,14})\/([A-Z0-9]{1,12})$/.exec(hash);
  if (codeforcesProblem) return ['codeforces-solve', Number(codeforcesProblem[1]), codeforcesProblem[2]];
  const linked = /^(hackerrank|leetcode)\/([a-z0-9-]{1,100})$/.exec(hash);
  if (linked) return ['linked-solve', linked[2], linked[1]];
  if (['problems', 'contest', 'leaderboard', 'event-leaderboard', 'results'].includes(hash)) return [hash];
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
  return route()[0] === 'problems' && archiveSet === codeforcesOption;
}

function loadCodeforces() {
  const key = JSON.stringify([search, filter, problemPage]);
  const query = search;
  const difficulty = filter;
  const requestedPage = problemPage + 1;
  if (codeforces.key === key) return;
  clearTimeout(codeforcesSearchTimer);
  codeforcesRequest?.abort();
  const controller = codeforcesRequest = new AbortController();
  codeforces = { key, status: 'loading', problems: [], total: 0 };
  codeforcesSearchTimer = setTimeout(async () => {
    try {
      const results = await searchCodeforces(query, requestedPage, { difficulty, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (inCodeforcesArchive()) problemPage = results.page - 1;
      codeforces = {
        key, status: 'ready', problems: results.problems.map(codeforcesPractice),
        total: results.total
      };
      if (inCodeforcesArchive()) codeforces.key = JSON.stringify([search, filter, problemPage]);
    } catch {
      if (controller.signal.aborted) return;
      codeforces.status = 'error';
    } finally {
      if (!controller.signal.aborted && inCodeforcesArchive()) renderProblems();
    }
  }, search ? 160 : 0);
}

function cancelCodeforcesSearch() {
  if (codeforces.status !== 'loading') return;
  clearTimeout(codeforcesSearchTimer);
  codeforcesRequest?.abort();
  codeforces = { problems: [], status: 'idle' };
}

function matchesCodeforces(problem, contestId, index) {
  return problem.contestId === contestId && problem.index === index;
}

async function codeforcesChallenge(contestId, index, signal) {
  const match = problem => matchesCodeforces(problem, contestId, index);
  let entry = codeforces.problems.find(match) ?? catalog.sets.flatMap(set => set.codeforcesProblems ?? []).find(match);
  let statementError;
  try {
    const { problem } = await requestJson('/api/codeforces?' + new URLSearchParams({ contest: contestId, index }), { signal });
    entry = problem;
  } catch (error) {
    statementError = error.status ?? 'network';
  }
  return codeforcesPractice({
    title: 'Codeforces ' + contestId + index, rating: null, tags: [], ...entry, contestId, index, statementError,
    source: { name: 'Codeforces', url: `https://codeforces.com/problemset/problem/${contestId}/${index}` }
  });
}

function syncPracticePicker() {
  setPicker.value = archiveSet;
  if (setPicker.selectedIndex < 0) selectPracticeSet('');
}

function selectPracticeSet(next) {
  if (next !== codeforcesOption) cancelCodeforcesSearch();
  archiveSet = next;
  setPicker.value = next;
  const url = new URL(window.location.href);
  if (next) url.searchParams.set('practice', next);
  else url.searchParams.delete('practice');
  history.replaceState(null, '', url);
}

function renderLinkedPractice(provider) {
  const platform = linkedPractice[provider];
  find('#linked-practice-heading').textContent = platform.name + ' practice';
  find('#linked-practice-url').placeholder = 'https://' + platform.host + platform.path('problem-name');
  const links = service.recentPracticeLinks(provider).map(link => linkedPracticeProblem(provider, link.slug)).filter(Boolean);
  find('#linked-practice-recent').hidden = !links.length;
  find('#linked-practice-recent-links').innerHTML = links.map(problem =>
    `<li><a class="challenge-link" href="#${problem.provider}/${problem.slug}">${html(problem.title)}</a></li>`).join('');
}

function selectProblemFilters(scope) {
  if (scope === problemScope) return;
  problemFilters.set(problemScope, { query: practiceSearch.value, filter, problemPage });
  problemScope = scope;
  const saved = problemFilters.get(scope);
  practiceSearch.value = saved?.query ?? '';
  search = practiceSearch.value.trim().toLowerCase();
  filter = saved?.filter ?? 'all';
  problemPage = saved?.problemPage ?? 0;
  for (const choice of document.querySelectorAll('[data-filter]')) {
    choice.setAttribute('aria-pressed', String(choice.dataset.filter === filter));
  }
}

function renderProblems() {
  const external = inCodeforcesArchive();
  const inContest = route()[0] === 'contest';
  selectProblemFilters(inContest ? 'contest:' + contest?.id : 'practice');
  const provider = !inContest && linkedProvider(archiveSet);
  const showLinks = Boolean(provider);
  find('#linked-practice').hidden = !showLinks;
  find('#practice-table-region').hidden = showLinks;
  const solvedFilter = find('[data-filter="solved"]');
  solvedFilter.hidden = Boolean(inContest || external || provider);
  if (solvedFilter.hidden && filter === 'solved') {
    filter = 'all';
    solvedFilter.setAttribute('aria-pressed', 'false');
    find('[data-filter="all"]').setAttribute('aria-pressed', 'true');
  }
  if (showLinks) {
    renderLinkedPractice(provider);
    return;
  }
  if (external) loadCodeforces();
  const accepted = inContest ? attempt?.accepted ?? {} : service.getPracticeAccepted();
  const options = external ? codeforces.problems : browsableProblems();
  const terms = search.replace(/#?(\d+)\s*[/.-]\s*([a-z]\d*)\b/g, '$1$2').split(/\s+/).filter(Boolean);
  const visible = external || (filter === 'all' && !terms.length) ? options : options.filter(problem => {
    const matchesFilter = filter === 'solved' ? Object.hasOwn(accepted, problem.id)
      : filter === 'all' || problem.difficulty.toLowerCase() === filter;
    if (!matchesFilter || !terms.length) return matchesFilter;
    const words = problem.searchText ?? problemSearchText(problem);
    return terms.every(term => words.includes(term));
  });
  const total = external ? codeforces.total : visible.length;
  const lastPage = Math.max(0, Math.ceil(total / problemsPerPage) - 1);
  if (!external) problemPage = Math.min(problemPage, lastPage);
  const start = problemPage * problemsPerPage;
  const page = external ? options : visible.slice(start, start + problemsPerPage);

  find('#problem-status-heading').hidden = external;
  find('#problem-points-heading').textContent = external ? 'Rating' : 'Points';

  find('#problem-rows').innerHTML = page.map(problem => {
    const solved = accepted[problem.id];
    const href = problem.codeforces ? `#codeforces/${problem.contestId}/${problem.index}`
      : (inContest ? '#contest-solve/' : '#solve/') + encodeURIComponent(problem.id);
    const tags = problem.codeforces ? [problem.letter, ...(!external ? ['Codeforces'] : []), ...problem.tags] : problem.tags;
    return `
      <tr>
        ${external ? '' : problem.codeforces ? '<td class="problem-status"><span class="sr-only">Practice with public examples</span><span aria-hidden="true">—</span></td>' : `<td class="problem-status">
          <span class="problem-state ${solved ? 'solved' : 'unsolved'}" aria-hidden="true">${solved ? icon('check') : ''}</span>
          <span class="sr-only">${solved ? 'Solved' : 'Unsolved'}</span>
        </td>`}
        <td><a class="challenge-link" href="${html(href)}">${html(problem.title)}</a><span class="problem-tags">${html(tags.join(' · '))}</span></td>
        <td>${difficulty(problem)}</td>
        <td class="points">${external ? problem.rating ?? '—' : problem.codeforces ? '—' : problem.points}</td>
      </tr>
    `;
  }).join('') || `<tr><td class="empty" colspan="${external ? 3 : 4}">` +
    (external && codeforces.status === 'loading' ? 'Loading Codeforces problems…'
      : external && codeforces.status === 'error' ? 'The Codeforces catalog is unavailable. <button class="button subtle" type="button" data-action="retry-codeforces">Retry</button>'
      : external || options.length ? 'No problems match your filters.'
      : catalogStatus === 'error' ? 'Could not load the catalog. Refresh to try again.'
      : inContest && !isActive() ? 'Join an open event to see its challenges.'
      : 'No challenges are available.') + '</td></tr>';

  find('#problem-count').textContent = external && codeforces.status !== 'ready' ? ''
    : lastPage ? `Showing ${start + 1}–${start + page.length} of ${total} matching problems`
    : `Showing ${total} of ${external ? total : options.length} problems`;
  find('#problem-pages').hidden = lastPage === 0;
  find('#previous-problems').disabled = problemPage === 0;
  find('#next-problems').disabled = problemPage >= lastPage;
}

function currentBoard(eventId) {
  const current = standings.get(eventId);
  const status = current?.failed ? 'error'
    : current || (eventId === undefined && catalogStatus === 'ready') ? 'ready'
    : catalogStatus === 'error' ? 'error' : 'loading';
  const rows = current?.rows ?? noStandingsRows;
  const previous = standingsViews.get(eventId);
  if (previous?.status === status && previous.rows === rows) return previous;
  const board = { status, rows, eventId: eventId ?? undefined };
  standingsViews.set(eventId, board);
  return board;
}

function eventBoards() {
  return [...catalog.events, ...(catalog.archivedEvents ?? [])].sort((left, right) => (right.startsAt ?? 0) - (left.startsAt ?? 0));
}

function selectedStandingsEvent() {
  const events = eventBoards();
  return events.find(event => event.id === standingsEventId) ?? events.find(event => event.id === contest?.id) ?? events[0];
}

function setStandingsEvent(nextId) {
  standingsEventId = nextId;
  const url = new URL(window.location.href);
  url.searchParams.set('standings', nextId);
  history.replaceState(null, '', url);
}

function renderStandings() {
  const view = route()[0];
  const usingEventBoard = view === 'event-leaderboard';
  find('#rankings-panel-label').textContent = usingEventBoard ? 'Event standings' : 'Campus rankings';
  const selected = selectedStandingsEvent();
  const label = find('#sidebar-standings-label');
  label.textContent = view === 'contest' ? contest?.name ?? '' : 'Practice';
  label.hidden = view === 'contest' && !contest;
  const link = find('#problem-standings-link');
  link.href = view === 'contest' ? '#event-leaderboard' : '#leaderboard';
  link.toggleAttribute('data-event-standings', view === 'contest');

  const title = find('#standings-event');
  title.textContent = selected?.title ?? '';
  title.hidden = !usingEventBoard || !selected;
  find('#leaderboard-heading').textContent = usingEventBoard ? 'Event Leaderboard' : 'Practice Leaderboard';
  find('#standings-description').textContent = usingEventBoard
    ? 'Scores from participants who joined the selected event.'
    : 'Points earned by solving practice problems.';
  standingsPickerField.hidden = !usingEventBoard || !selected;
  const options = eventBoards().map(event =>
    `<option value="${html(event.id)}">${html(event.title)}${eventPhase(event) === 'Ended' ? ' (Ended)' : ''}</option>`
  ).join('');
  if (standingsPicker.innerHTML !== options) standingsPicker.innerHTML = options;
  if (selected) standingsPicker.value = selected.id;
  for (const [tab, current] of [[find('#practice-standings-tab'), !usingEventBoard], [find('#event-standings-tab'), usingEventBoard]]) {
    if (current) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }

  const ranks = currentBoard(null);
  const featuredRanks = currentBoard(contest?.id);
  const tableRanks = usingEventBoard ? currentBoard(selected?.id) : ranks;
  find('#leaderboard-rows').setAttribute('aria-busy', String(tableRanks.status === 'loading'));
  find('#rank-preview').setAttribute('aria-busy', String((view === 'contest' ? featuredRanks : ranks).status === 'loading'));
  updateDashboard({ ranks, featuredRanks, tableRanks });
}

function setStandings(eventId, rows) {
  const current = standings.get(eventId);
  if (current && !current.failed) {
    if (JSON.stringify(current.rows) === JSON.stringify(rows)) return;
    const leader = rows[0];
    const previousLeader = current.rows[0];
    if (eventId === contest?.id && leader && leader.score > 0 &&
        (leader.key !== previousLeader?.key || leader.score !== previousLeader?.score)) {
      updateDashboard({ wireUpdate: leader.name + ' leads with ' + leader.score + ' pts' });
    }
  }
  standings.set(eventId, { rows });
  renderStandings();
}

async function refreshStandings(...eventIds) {
  if (!eventIds.length) {
    const [view] = route();
    if (view === 'arena') eventIds = [null, contest?.id];
    else if (view === 'event-leaderboard') eventIds = [selectedStandingsEvent()?.id];
    else if (['contest', 'contest-solve', 'results'].includes(view)) eventIds = [contest?.id];
    else if (['leaderboard', 'problems'].includes(view)) eventIds = [null];
  }
  renderStandings();
  if (!user) return;
  const now = performance.now();
  const fresh = id => now - (standingsReadAt.get(id) ?? -Infinity) < standingsFreshFor;
  await Promise.all([...new Set(eventIds)].filter(id => id !== undefined && !standingsRequests.has(id) && !fresh(id)).map(async id => {
    standingsRequests.add(id);
    const previous = standings.get(id);
    try {
      const rows = await service.loadStandings(id);
      standingsReadAt.set(id, performance.now());
      if (standings.get(id) === previous) setStandings(id, rows);
    } catch {
      if (standings.get(id) === previous && !previous?.rows?.length) {
        standings.set(id, { rows: [], failed: true });
        renderStandings();
      }
    } finally {
      standingsRequests.delete(id);
    }
  }));
}

function liveEventId() {
  const [view] = route();
  if (view === 'event-leaderboard') return selectedStandingsEvent()?.id;
  if (view === 'arena' || view === 'contest') return contest?.id;
}

const liveRankings = createLiveRankings({
  receive(id, rows) {
    if (id === liveEventId() && user) setStandings(id, rows);
  },
  fallback() {
    if (!document.hidden) void refreshStandings(liveEventId());
  }
});

function syncLiveRankings() {
  liveRankings.follow(!document.hidden && user ? liveEventId() : undefined);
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
      ${attempt.event?.tabSwitchRule === false ? '' : `<div><span>Tab switches</span><strong>${attempt.tabSwitches}</strong></div>`}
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
    <div class="results-actions"><a class="button primary" href="#event-leaderboard" data-event-standings>View Event Leaderboard</a><a class="button secondary" href="#problems">Practice Problems</a></div>
  `;
}

async function renderRoute(focus = false) {
  const sequence = ++routeSequence;
  statementRequest?.abort();
  activeWorkspace?.destroy();
  activeWorkspace = undefined;

  const [view, problemId, codeforcesIndex] = route();
  if (!inCodeforcesArchive()) cancelCodeforcesSearch();
  const external = view === 'codeforces-solve';
  const linked = view === 'linked-solve';
  const inContest = view === 'contest' || view === 'contest-solve';
  const isSolve = external || linked || view === 'solve' || view === 'contest-solve';
  let problem;
  let challengeList = inContest ? (isActive() ? problems : []) : catalog.problems;
  if (!external && !linked && isSolve) problem = challengeList.find(item => item.id === problemId);
  if (view === 'solve' && !problem && isActive() && problems.some(item => item.id === problemId)) {
    navigate('#contest-solve/' + problemId);
    return;
  }
  if (problem && !inContest) {
    const practiceSets = catalog.sets.filter(set => set.practiceAvailable !== false);
    const selectedSet = practiceSets.find(set => set.id === archiveSet);
    const set = selectedSet && setProblems(selectedSet, [problem]).length ? selectedSet
      : practiceSets.find(set => set.id === problem.setId)
        ?? practiceSets.find(set => set.sharedChallengeIds?.includes(problem.id));
    challengeList = numberChallenges(setProblems(set ?? { id: problem.setId }, catalog.problems), false);
    problem = challengeList.find(item => item.id === problemId);
  }

  arena.hidden = view !== 'arena';
  problemView.hidden = view !== 'problems' && view !== 'contest';
  find('.catalog-picker').hidden = view !== 'problems';
  find('.rule-card').hidden = view !== 'contest' || !isActive();
  find('#open-contest-workspace').hidden = view !== 'contest' || !isActive();
  problemView.classList.toggle('archive-only', view === 'problems');
  leaderboard.hidden = view !== 'leaderboard' && view !== 'event-leaderboard';
  workspace.hidden = !isSolve;
  resultsView.hidden = view !== 'results';
  find('#problems-heading').textContent = inContest ? 'Contest Problems' : 'Problem Archive';

  const section = ['#featured-battle', '#upcoming-competitions', '#arena-progress'].includes(window.location.hash) ? find(window.location.hash) : null;
  const nav = external || linked || view === 'solve' ? 'problems' : inContest || view === 'results' ? 'arena'
    : section?.id === 'upcoming-competitions' ? section.id : view;
  document.body.dataset.workspacePage = nav;
  const contestPage = nav === 'upcoming-competitions';
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === nav || (link.closest('.header-nav') && nav === 'event-leaderboard' && link.dataset.nav === 'leaderboard')) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  updateDashboard({ view: nav, sidebarBoard: problemView.hidden ? undefined : inContest ? 'contest' : 'practice' });
  if (view === 'arena') renderPracticeProgress();
  if (!problemView.hidden) renderProblems();
  if (!isSolve) void refreshStandings();
  syncLiveRankings();
  if (view === 'results') renderResults();

  if (isSolve) {
    if (external) {
      const practiceSet = catalog.sets.find(set => set.id === archiveSet);
      const contextSets = practiceSet ? [practiceSet] : archiveSet ? [] : catalog.sets;
      if (!contextSets.some(set => set.codeforcesProblems?.some(problem => matchesCodeforces(problem, problemId, codeforcesIndex)))) {
        selectPracticeSet(codeforcesOption);
      }
      workspace.innerHTML = '<p class="notice" role="status">Loading Codeforces statement…</p>';
      statementRequest = new AbortController();
      problem = await codeforcesChallenge(problemId, codeforcesIndex, statementRequest.signal);
      if (sequence !== routeSequence) return;
      statementRequest = undefined;
      challengeList = [];
    } else if (linked) {
      problem = linkedPracticeProblem(codeforcesIndex, problemId);
      if (problem) {
        selectPracticeSet('external:' + problem.provider);
        service.rememberPracticeLink(problem);
      }
      challengeList = [];
    }
    if (!problem) {
      workspace.innerHTML = inContest && !isActive()
        ? `<div class="page-heading"><h1>Contest workspace closed</h1></div><a class="button secondary" href="${selectedAttempt() ? '#results' : '#arena'}">${selectedAttempt() ? 'View Results' : 'Return to Arena'}</a>`
        : `<div class="page-heading"><h1>Problem not found</h1></div><a class="button secondary" href="${inContest ? '#contest' : '#problems'}">Browse Problems</a>`;
    } else {
      workspace.innerHTML = '<p class="notice" role="status">Loading challenge…</p>';
      try {
        const { mountWorkspace } = await import('./workspace.js');
        if (sequence !== routeSequence) return;
        if (inContest) service.rememberProblem(attempt.id, problem.id);
        const board = inContest ? attempt.contestId : null;
        activeWorkspace = mountWorkspace(workspace, problem, challengeList, inContest ? attempt : null, service, accepted => {
          announce(accepted.title + ' accepted.');
          if (inContest) {
            applyAttemptUpdate(service.getAttempt());
            if (!resultsView.hidden) renderResults();
          } else renderPracticeProgress();
          if (!problemView.hidden) renderProblems();
          standingsReadAt.delete(board);
          void refreshStandings(board);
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
  } else if (contestPage && !dialog.open) {
    window.scrollTo(0, 0);
    if (focus) section?.focus({ preventScroll: true });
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
  updateClock(now, active ? Math.max(0, Math.ceil((attempt.endsAt - now) / 1000)) : undefined);
  updateDashboard({
    active,
    selecting,
    signedIn: Boolean(user),
    hasResult: !active && Boolean(selectedAttempt() || (!contest && attempt)),
    phase: eventPhase(contest),
    today: new Date(now).setHours(0, 0, 0, 0)
  });
  if (active) activeWorkspace?.updateSwitchUsage(attempt);
}

function openDialog(type, heading, body, buttons) {
  if (menu.open) menu.close();
  dialog.dataset.type = type;
  dialog.innerHTML = `
    <span class="section-icon">${icon(type === 'calendar' ? 'calendar' : type === 'rules' || type === 'warning' ? 'shield' : 'flag')}</span>
    <h2 id="dialog-title">${heading}</h2>${body}<div class="dialog-actions">${buttons}</div>
  `;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('[autofocus]')?.focus();
}

const dismiss = '<button class="button secondary" data-action="dismiss">Close</button>';
function ruleText() {
  const count = contest.problemCount ?? problems.length;
  return `<p>${count} ${count === 1 ? 'challenge' : 'challenges'} · Up to ${contest.durationMinutes} minutes per attempt.</p>
    ${contestWindow(contest)}
    ${contest.tabSwitchRule === false ? '<p>Tab switches are allowed during this event.</p>'
      : '<p>The first two times you switch away from the contest tab, you’ll receive a warning. The third switch automatically submits the contest and saves your drafts.</p>'}`;
}

function showPendingDialog() {
  if (document.hidden) return;
  if (pendingFinishNotice && attempt) {
    pendingFinishNotice = false;
    openDialog('submitted', 'Contest submitted', `<p>${html(Object.hasOwn(reasons, attempt.reason) ? reasons[attempt.reason] : reasons.manual)}</p>`,
      '<button class="button primary" data-action="dismiss" autofocus>View Results</button>');
    return;
  }
  if (isActive() && attempt.event?.tabSwitchRule !== false && attempt.tabSwitches > (attempt.warningsSeen ?? 0) && dialog.dataset.type !== 'warning') {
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
    if (scoreChanged) {
      standingsReadAt.delete(submitted.contestId);
      void refreshStandings(submitted.contestId);
    }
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
    const updated = await service.selectContest(attempt.contestId, true, { knownVersion: attempt.version });
    if (updated === undefined || !isActive() || finishing || switching) return;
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
  if (previousPhase !== phase || service.now() >= nextBattleChange) renderBattleSchedule();
  previousPhase = phase;
  refreshSession();
  if (timer && !isActive() && nextBattleChange === Infinity) {
    clearInterval(timer);
    timer = undefined;
  }
}

function startTimer() {
  clearInterval(timer);
  timer = isActive() || nextBattleChange !== Infinity
    ? setInterval(tick, 1000) : undefined;
  tick();
}

function resume() {
  const lastProblem = service.lastProblem(attempt.id);
  const latestDraft = Object.entries(attempt.draftVersions ?? {}).filter(([id]) => !id.includes(':'))
    .sort(([, left], [, right]) => right - left)[0]?.[0];
  const next = problems.find(problem => problem.id === lastProblem)
    ?? problems.find(problem => problem.id === latestDraft)
    ?? problems.find(problem => !attempt.accepted[problem.id]) ?? problems[0];
  if (!next) return;
  const route = '#contest-solve/' + next.id;
  if (window.location.hash === route) void renderRoute();
  else navigate(route);
}

async function selectEvent(nextId) {
  const sequence = ++selectionVersion;
  selecting = true;
  refreshSession();
  try {
    const existing = await service.selectContest(nextId, Boolean(user));
    if (sequence !== selectionVersion) return false;
    attempt = existing;
    if (existing) eventId = existing.contestId;
    return true;
  } catch (error) {
    if (sequence !== selectionVersion) return false;
    showMessage(error.message || 'Could not load your contest attempt.');
    return false;
  } finally {
    if (sequence === selectionVersion) {
      selecting = false;
      syncSelection();
      startTimer();
    }
  }
}

function redirectToLogin() {
  const path = '/login' + (eventId ? '?event=' + encodeURIComponent(eventId) : '');
  window.location.replace(path);
}

function showAccount() {
  updateDashboard({ profile: user ?? undefined });
  find('#student-account').hidden = !user;
  find('#site-menu [data-action="profile"]').hidden = !user;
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
    standingsReadAt.clear();
    void refreshStandings(null, liveEventId() ?? contest?.id);
  },
  onExpired: redirectToLogin
});

async function startContest() {
  if (!contest || selecting) return;
  selecting = true;
  const button = dialog.querySelector('[data-action="start"]');
  if (button) button.disabled = true;
  try {
    const started = await service.startContest(contest.id);
    if (!started || started.contestId !== contest?.id) return;
    attempt = started;
    const url = new URL(window.location.href);
    url.searchParams.set('event', contest.id);
    history.replaceState(null, '', url);
    closeDialog();
    syncSelection();
    startTimer();
    standingsReadAt.delete(contest.id);
    void refreshStandings(contest.id);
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
      service.pendingTabSwitches(attempt.id);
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
  const eventStandingsLink = event.target.closest('a[data-event-standings]');
  if (eventStandingsLink && contest) {
    setStandingsEvent(contest.id);
    if (route()[0] === 'event-leaderboard') {
      syncLiveRankings();
      void refreshStandings();
    }
  }
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  switch (button.dataset.action) {
    case 'profile':
      if (user) {
        find('#older-practice').hidden = !service.hasOlderPractice();
        find('#practice-restored').textContent = '';
        openProfile(user);
      }
      break;
    case 'restore-practice':
      if (service.restoreOlderPractice()) {
        find('#older-practice').hidden = true;
        find('#practice-restored').textContent = 'Practice restored. Reopen a problem to load its draft.';
      } else {
        find('#profile-error').textContent = 'Could not restore drafts. Check the available storage in this browser.';
        find('#profile-error').hidden = false;
      }
      break;
    case 'retry-codeforces-statement':
      if (route()[0] === 'codeforces-solve') void renderRoute();
      break;
    case 'retry-codeforces':
      if (inCodeforcesArchive() && codeforces.status === 'error') {
        codeforces.key = undefined;
        renderProblems();
      }
      break;
    case 'rules':
      if (contest) openDialog('rules', 'Contest Rules', ruleText(), dismiss);
      break;
    case 'calendar': {
      const upcoming = upcomingBattles();
      const list = upcoming.map(event => {
        const description = `<strong>${html(event.title)}</strong><span>${html(battleDate.format(event.startsAt))} · ${event.durationMinutes} min</span>`;
        return isActive() ? `<li>${description}</li>`
          : `<li><button type="button" data-action="select-battle" data-event="${html(event.id)}">${description}${icon('arrow-up-right')}</button></li>`;
      });
      const empty = catalogStatus === 'loading' ? 'Loading the battle schedule…'
        : catalogStatus === 'error' ? 'Could not load the battle schedule.' : 'No upcoming battles are scheduled.';
      openDialog('calendar', 'Battle Calendar', list.length ? `<ul class="battle-calendar">${list.join('')}</ul>` : `<p>${empty}</p>`, dismiss);
      break;
    }
    case 'event-standings':
      if (eventBoards().some(item => item.id === button.dataset.event)) {
        setStandingsEvent(button.dataset.event);
        navigate('#event-leaderboard');
      }
      break;
    case 'select-battle':
      if (dialog.open) closeDialog();
      arenaActions.openEvent(button.dataset.event);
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
  selectPracticeSet('');
  selectProblemFilters('practice');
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
  // Browsers also hide the document after pagehide during a reload or navigation.
  if (leavingPage) return;
  const hidden = document.hidden;
  const newlyHidden = hidden && !wasHidden;
  wasHidden = hidden;
  syncLiveRankings();
  if (hidden) {
    if (newlyHidden && isActive() && attempt.event?.tabSwitchRule !== false) {
      activeWorkspace?.captureDraft();
      switchQueue.push(service.queueTabSwitch());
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

window.addEventListener('storage', async event => {
  if (event.key === service.progressKey) {
    if (!await service.refreshPracticeAccepted().catch(() => false)) return;
    standingsReadAt.delete(null);
    if (!arena.hidden || !leaderboard.hidden || !problemView.hidden) void refreshStandings(null);
  } else if (event.key !== service.practiceKey) return;
  if (!problemView.hidden) renderProblems();
  if (!arena.hidden) renderPracticeProgress();
});

window.addEventListener('pagehide', () => {
  leavingPage = true;
  liveRankings.follow();
  void activeWorkspace?.flush();
});
window.addEventListener('pageshow', event => {
  leavingPage = false;
  wasHidden = document.hidden;
  syncLiveRankings();
  if (event.persisted) {
    nextAttemptCheck = 0;
    tick();
  }
});
// History entries with different query strings can change views without a hashchange.
let renderedHash;
function handleNavigation() {
  renderedHash = window.location.hash;
  const params = new URLSearchParams(window.location.search);
  archiveSet = params.get('practice') ?? '';
  standingsEventId = params.get('standings');
  syncPracticePicker();
  void renderRoute(true);
}
window.addEventListener('popstate', handleNavigation);
window.addEventListener('hashchange', () => {
  if (window.location.hash !== renderedHash) handleNavigation();
});

async function selectPublishedEvent(nextId) {
  if (isActive() || !catalog.events.some(event => event.id === nextId)) return false;
  eventId = nextId;
  const url = new URL(window.location.href);
  url.searchParams.set('event', eventId);
  history.replaceState(null, '', url);
  liveRankings.follow();
  updateDashboard({ wireUpdate: undefined });
  syncSelection();
  renderStandings();
  if (await selectEvent(eventId)) {
    void renderRoute();
    void judgeFinalDrafts();
    return true;
  }
  return false;
}

arenaActions.selectEvent = nextId => { void selectPublishedEvent(nextId); };
arenaActions.openEvent = async nextId => {
  if (!await selectPublishedEvent(nextId)) return;
  if (window.location.hash !== '#featured-battle') navigate('#featured-battle');
  else {
    find('#featured-battle').scrollIntoView({ block: 'start' });
    find('#featured-battle').focus({ preventScroll: true });
  }
};
standingsPicker.addEventListener('change', () => {
  setStandingsEvent(standingsPicker.value);
  syncLiveRankings();
  void refreshStandings();
});

setPicker.addEventListener('change', () => {
  selectPracticeSet(setPicker.value);
  find('#linked-practice-form').reset();
  find('#linked-practice-error').hidden = true;
  problemPage = 0;
  renderProblems();
});

find('#linked-practice-form').addEventListener('submit', event => {
  event.preventDefault();
  const provider = linkedProvider(archiveSet);
  if (!provider) return;
  const problem = problemFromPracticeLink(provider, find('#linked-practice-url').value.trim());
  const error = find('#linked-practice-error');
  error.hidden = Boolean(problem);
  if (!problem) {
    error.textContent = 'Enter a public ' + linkedPractice[provider].name + ' practice problem URL.';
    return;
  }
  event.target.reset();
  navigate('#' + problem.provider + '/' + problem.slug);
});

async function initialize() {
  renderStandings();
  const [catalogRequest, sessionRequest] = await Promise.allSettled([
    requestJson('/api/catalog'), requestJson('/api/auth/session')
  ]);
  if (catalogRequest.status === 'fulfilled') {
    catalog = catalogRequest.value;
    practiceIndex = undefined;
    catalogStatus = 'ready';
  } else {
    catalogStatus = 'error';
  }
  if (sessionRequest.status === 'fulfilled') {
    user = sessionRequest.value.user;
    if (!user) return redirectToLogin();
    service = createArenaService(storage, sessionRequest.value.practiceKey);
    service.setPracticeAccepted(sessionRequest.value.practiceAccepted);
  } else {
    showMessage('Could not check your session. Refresh to try again.');
  }
  service.adjustClock(catalog.serverTime);
  showAccount();
  const requestedEvent = catalog.events.some(event => event.id === eventId) ? eventId : null;
  syncSelection();
  await selectEvent(requestedEvent);
  if (!requestedEvent && !attempt && eventId) await selectEvent(eventId);
  if (isActive() && !requestedEvent) {
    const url = new URL(window.location.href);
    url.searchParams.set('event', attempt.contestId);
    history.replaceState(null, '', url);
  }
  if (attempt && attempt.event?.tabSwitchRule !== false) {
    switchQueue.push(...service.pendingTabSwitches(attempt.id));
  }
  await renderRoute();
  if (switchQueue.length) void reportSwitches();
  else showPendingDialog();
  void judgeFinalDrafts();
  setInterval(() => {
    if (!document.hidden && ['arena', 'leaderboard', 'problems'].includes(route()[0])) void refreshStandings(null);
  }, 15_000);
}

void initialize();
