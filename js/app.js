import { contest as demoContest, starter } from './catalog.js';
import { eventProblems } from './event-problems.js';
import { defaultLanguage, draftLanguage } from './languages.js';
import { bindProfile, renderAvatar } from './profile.js';
import { createArenaService, requestJson, storageKey } from './service.js';
import { difficulty, escapeHtml as html, icon } from './ui.js';

const find = selector => document.querySelector(selector);
const main = find('#main');
const arena = find('#arena-view');
const problemView = find('#problem-view');
const leaderboard = find('#leaderboard-view');
const workspace = find('#workspace-view');
const resultsView = find('#results-view');
const dialog = find('#arena-dialog');
const menu = find('#site-menu');
const badge = find('#session-badge');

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
let catalogFailed = false;
let standings = { rows: [] };
let standingsSequence = 0;
let practiceFilter = 'all';
let nextBattleStart = Infinity;
let focusPracticeSearch = false;
const codeforcesOption = 'external:codeforces';
const problemsPerPage = 30;
let problemPage = 0;
let codeforces = { problems: [], status: 'idle' };
const formatNumber = new Intl.NumberFormat();
const battleDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
const dayKey = date => date.toDateString();

const eventPicker = find('#event-picker');
const standingsPicker = find('#standings-picker');
const standingsPickerField = find('#standings-picker-field');
const setPicker = find('#set-picker');
const headerSearch = find('#header-search');
const practiceSearch = find('#problem-search');
const countdown = find('#battle-countdown');
const clockDigits = [...countdown.querySelectorAll('[data-clock]')];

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

  find('#contest-title').textContent = contest?.name || (catalogFailed ? 'Catalog unavailable' : 'No published contests');
  const canPickEvent = !isActive() && catalog.events.length > 1;
  eventPicker.hidden = !canPickEvent;
  standingsPickerField.hidden = !canPickEvent;
  const eventOptions = catalog.events.map(event => '<option value="' + html(event.id) + '">' + html(event.title) + '</option>').join('');
  for (const picker of [eventPicker, standingsPicker]) {
    picker.innerHTML = eventOptions;
    if (eventId) picker.value = eventId;
  }

  find('#contest-duration').textContent = contest ? contest.durationMinutes + ' minutes' : '';
  find('#contest-duration').parentElement.hidden = !contest;
  find('#contest-size').textContent = contest ? (contest.problemCount ?? problems.length) + ' problems' : '';
  find('#contest-size').parentElement.hidden = !contest;
  find('[data-action="rules"]').disabled = !contest;
  setPicker.innerHTML = '<option value="">All problem sets</option>' + catalog.sets.filter(set => set.practiceAvailable !== false).map(set =>
    '<option value="' + html(set.id) + '">' + html(set.title) + '</option>').join('') +
    `<option value="${codeforcesOption}">Codeforces</option>`;
  setPicker.value = archiveSet ?? '';
  updateEventPhase();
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

function updateEventPhase() {
  const phase = eventPhase(contest);
  const label = find('#contest-phase');
  label.textContent = phase;
  label.hidden = !phase;
  label.dataset.phase = phase.toLowerCase();
  const window = find('#contest-window');
  const schedule = dateRange(contest);
  window.textContent = schedule;
  window.hidden = !schedule;
}

function upcomingBattles() {
  return catalog.events.filter(event => eventPhase(event) === 'Upcoming')
    .sort((left, right) => left.startsAt - right.startsAt);
}

function renderBattleSchedule() {
  const upcoming = upcomingBattles();
  nextBattleStart = upcoming[0]?.startsAt ?? Infinity;
  const battles = upcoming.slice(0, 3).map(event => `
    <article class="upcoming-battle">
      <span class="upcoming-tag">Scheduled</span>
      <div><h3>${html(event.title)}</h3><p>${html(battleDate.format(event.startsAt))} • ${event.durationMinutes} min</p></div>
      <span class="upcoming-size">${event.problemCount} problems</span>
      <button class="button secondary" type="button" data-action="select-battle" data-event="${html(event.id)}" ${isActive() ? 'disabled' : ''}>View Battle</button>
    </article>`);
  const emptySchedule = catalogFailed ? 'The battle schedule is unavailable.' : 'No upcoming battles are scheduled.';
  find('#upcoming-battles').innerHTML = battles.join('') || `<p class="dashboard-empty">${emptySchedule}</p>`;

  const phase = eventPhase(contest);
  const wire = [];
  if (phase === 'Live') wire.push(`${contest.name} is live`);
  if (phase === 'Open') wire.push(`${contest.name} is open for entries`);
  if (upcoming.length) wire.push(`Next battle: ${upcoming[0].title}`);
  if (catalog.problems.length) wire.push(`${formatNumber.format(catalog.problems.length)} problems in Practice Grounds`);
  find('#arena-wire').textContent = catalogFailed ? 'Arena updates are unavailable.' : wire.join(' • ') || 'No arena updates yet.';

  find('#battle-note').textContent = {
    Live: 'Time remaining in this battle', Upcoming: 'Battle starts in',
    Open: 'Open for entries • No scheduled closing time', Ended: 'This battle has ended.'
  }[phase] ?? (catalogFailed ? 'Could not load published contests.' : 'New battles appear here when they are published.');
}

function renderBattleCountdown() {
  const phase = eventPhase(contest);
  const target = phase === 'Upcoming' ? contest.startsAt : phase === 'Live' ? contest.endsAt : null;
  countdown.hidden = target == null;
  if (target == null) return;
  const seconds = Math.max(0, Math.ceil((target - service.now()) / 1000));
  const values = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  for (const [index, digit] of clockDigits.entries()) digit.textContent = String(values[index]).padStart(2, '0');
}

function renderPracticePreview() {
  const { accepted } = service.getProgress();
  const visible = catalog.problems.filter(problem => practiceFilter === 'all' || problem.difficulty.toLowerCase() === practiceFilter);
  const rows = visible.slice(0, 4).map(problem => `
    <li><a href="#solve/${html(problem.id)}">
      <span class="practice-state${accepted[problem.id] ? ' solved' : ''}" aria-hidden="true">${accepted[problem.id] ? icon('check') : ''}</span>
      <span class="sr-only">${accepted[problem.id] ? 'Solved' : 'Unsolved'}</span>
      <span class="practice-name"><strong>${html(problem.title)}</strong><small>${html(problem.tags.join(' • '))}</small></span>
      ${difficulty(problem)}<span class="practice-points">${problem.points} pts</span>
      <span class="practice-arrow">${icon('chevron-right')}</span>
    </a></li>`);
  const empty = catalogFailed ? 'The practice catalog is unavailable.' : 'No practice problems match this filter.';
  find('#practice-preview-rows').innerHTML = rows.join('') || `<li class="dashboard-empty">${empty}</li>`;
}

function renderWarpath() {
  const { accepted } = service.getProgress();
  const solved = catalog.problems.filter(problem => Object.hasOwn(accepted, problem.id)).length;
  const days = new Set(Object.values(accepted).filter(entry => Number.isFinite(entry.acceptedAt))
    .map(entry => dayKey(new Date(entry.acceptedAt))));
  const today = new Date();
  const monday = new Date(today);
  monday.setDate(today.getDate() - (today.getDay() + 6) % 7);
  find('#warpath-week').innerHTML = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setDate(monday.getDate() + index);
    const name = weekday.format(date);
    const practiced = days.has(dayKey(date));
    return `<li class="${practiced ? 'practiced' : ''}"><span aria-hidden="true">${html([...name][0])}<small>${practiced ? '✓' : '·'}</small></span><span class="sr-only">${html(name)}${practiced ? ' • Practiced' : ''}</span></li>`;
  }).join('');
  const previous = new Date(today);
  if (!days.has(dayKey(today))) previous.setDate(today.getDate() - 1);
  let streak = 0;
  while (days.has(dayKey(previous))) {
    streak += 1;
    previous.setDate(previous.getDate() - 1);
  }
  find('#warpath-note').textContent = streak ? `${streak}-day streak! Keep it going with a practice problem.` : 'Solve a practice problem to start your streak.';
  const progress = find('#warpath-progress');
  progress.max = catalog.problems.length || 1;
  progress.value = solved;
  find('#warpath-count').textContent = `${formatNumber.format(solved)} / ${formatNumber.format(catalog.problems.length)} solved`;
}

function renderDashboard() {
  const practiceCount = formatNumber.format(catalog.problems.length);
  find('#arena-events').textContent = catalogFailed ? '—' : formatNumber.format(catalog.events.length);
  find('#arena-practice').textContent = catalogFailed ? '—' : practiceCount;
  find('#practice-archive-label').textContent = catalog.problems.length ? `View ${practiceCount} problems` : 'View all problems';
  find('#practice-preview').hidden = Boolean(isActive());
  renderBattleSchedule();
  renderPracticePreview();
  renderWarpath();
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
  find('#announcement').textContent = text;
}

function inCodeforcesArchive() {
  return !isActive() && route()[0] === 'problems' && archiveSet === codeforcesOption;
}

async function loadCodeforces() {
  codeforces.status = 'loading';
  try {
    const { problems } = await requestJson('/api/codeforces');
    codeforces = { status: 'ready', problems: problems.map(problem => ({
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
    const href = external ? `https://codeforces.com/problemset/problem/${problem.contestId}/${problem.index}` : '#solve/' + problem.id;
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
      : catalogFailed ? 'Could not load the catalog. Refresh to try again.'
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
  const status = !contest ? 'No contest selected.'
    : current.failed ? 'Could not load standings. Try again in a moment.'
    : current.loading ? 'Loading standings…' : 'No participants yet.';
  const sidebarLabel = find('#sidebar-standings-label');
  sidebarLabel.textContent = contest?.name ?? '';
  sidebarLabel.hidden = !contest;
  const standingsEvent = find('#standings-event');
  standingsEvent.textContent = contest?.name ?? '';
  standingsEvent.hidden = !contest || !standingsPickerField.hidden;

  const rows = current.rows.map(person => {
    const name = person.name.trim();
    const initials = name.split(/\s+/).slice(0, 2).map(word => [...word][0]).join('').toUpperCase();
    return { ...person, name: html(name), avatar: `<span class="avatar" aria-hidden="true">${html(initials)}</span>` };
  });
  find('#rank-preview').innerHTML = rows.slice(0, 3).map((person, index) => `
    <li><span class="rank-number ${index === 0 ? 'first' : ''}">${String(index + 1).padStart(2, '0')}</span>
      ${person.avatar}
      <span class="rank-name">${person.name}</span>
      <span class="rank-score" aria-label="${person.score} points">${person.score}</span></li>
  `).join('') || `<li class="empty-standings">${status}</li>`;
  find('#leaderboard-rows').innerHTML = rows.map((person, index) => `
    <tr class="${person.personal ? 'personal' : ''}"><td>${index + 1}</td>
      <td>${person.avatar}<strong>${person.name}</strong></td>
      <td>${person.solved} / ${person.totalProblems}</td><td>${person.score}</td></tr>
  `).join('') || `<tr><td colspan="4" class="empty">${status}</td></tr>`;

  const standingsName = find('#season-standings-event');
  standingsName.textContent = contest?.name ?? '';
  standingsName.hidden = !contest;
  find('#arena-competitors').textContent = contest && !current.failed && !current.loading ? formatNumber.format(rows.length) : '—';
  find('#season-standings-rows').innerHTML = rows.slice(0, 5).map((person, index) => `
    <li class="season-rank${person.personal ? ' personal' : ''}">
      <span class="season-rank-number">${String(index + 1).padStart(2, '0')}</span>${person.avatar}
      <span class="season-rank-name"><strong>${person.name}</strong><small>${person.solved} / ${person.totalProblems} solved</small></span>
      <strong class="season-score" aria-label="${person.score} points">${formatNumber.format(person.score)}</strong>
    </li>`).join('') || `<li class="dashboard-empty">${status}</li>`;
  const personalIndex = rows.findIndex(person => person.personal);
  const personal = rows[personalIndex];
  find('#season-personal').innerHTML = `<span class="personal-avatar" aria-hidden="true">You</span>
    <p><strong>${personal ? `You • Rank #${formatNumber.format(personalIndex + 1)}` : 'Your ranking'}</strong>
    <small>${personal ? `${formatNumber.format(personal.score)} pts • ${personal.solved} solved` : 'Enter a battle to earn a ranking.'}</small></p>${icon('bolt')}`;
}

async function refreshStandings() {
  const eventId = contest?.id;
  if (!eventId || !user) {
    standings = { eventId, rows: [] };
    renderStandings();
    return;
  }
  const sequence = ++standingsSequence;
  if (standings.eventId !== eventId || standings.failed) {
    standings = { eventId, rows: [], loading: true };
  }
  renderStandings();
  try {
    const rows = await service.loadStandings(eventId);
    if (sequence !== standingsSequence || eventId !== contest?.id) return;
    standings = { eventId, rows };
  } catch {
    if (sequence !== standingsSequence || eventId !== contest?.id) return;
    standings = { eventId, rows: [], failed: true };
  }
  renderStandings();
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
      <h1 id="results-heading">Contest submitted</h1><p>${reasons[attempt.reason]}</p></div>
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
          const result = accepted ? 'Accepted' : verdict ? verdicts[verdict] : hasDraft ? 'Judging submitted draft…' : 'No submission';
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

  if (view === 'arena') renderDashboard();
  if (!problemView.hidden) renderProblems();
  if (view !== 'solve') void refreshStandings();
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
  const label = badge.querySelector('span:last-child');
  const button = find('#contest-entry');
  const contestButton = button.querySelector('span');
  const phase = eventPhase(contest);
  button.disabled = selecting || (!attempt && (!contest || phase === 'Upcoming' || phase === 'Ended'));
  badge.classList.toggle('active', Boolean(isActive()));
  badge.dataset.phase = phase.toLowerCase();
  if (isActive()) {
    const seconds = Math.max(0, Math.ceil((attempt.endsAt - service.now()) / 1000));
    const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
    label.textContent = minutes + ':' + String(seconds % 60).padStart(2, '0') + ' remaining';
    badge.classList.toggle('overtime', seconds < 300);
    contestButton.textContent = 'Resume Contest';
    activeWorkspace?.updateSwitchUsage(attempt);
  } else {
    badge.classList.remove('overtime');
    label.textContent = phase === 'Live' ? 'Live battle' : phase === 'Open' ? 'Entries open' : 'Practice open';
    if (selectedAttempt() || (!contest && attempt)) contestButton.textContent = 'View Contest Result';
    else if (!contest) contestButton.textContent = 'No Battle Available';
    else if (phase === 'Upcoming') contestButton.textContent = 'Contest Scheduled';
    else if (phase === 'Ended') contestButton.textContent = 'Contest Closed';
    else contestButton.textContent = user ? 'Join Battle Now' : 'Sign In to Compete';
  }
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
    openDialog('submitted', 'Contest submitted', `<p>${reasons[attempt.reason]}</p>`,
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
    const { runChecks } = await import('./judge.js');
    for (const problem of pending) {
      if (document.hidden || attempt?.id !== submitted.id) break;
      let results;
      try {
        results = await runChecks(submitted.drafts[problem.id], problem.samples, problem.checks, {
          language: draftLanguage(submitted, problem.id), problemId: problem.id,
          eventId: submitted.contestId, attemptId: submitted.id, submit: true
        });
      } catch {
        announce('Some submitted drafts are waiting for their compiler.');
        continue;
      }
      if (results.unavailable) continue;
      const verdict = results.error ? 'error' : results.passed === results.total ? 'accepted' : 'failed';
      const graded = service.recordFinalGrade({ attemptId: submitted.id, problemId: problem.id, verdict });
      if (!graded) break;
      attempt = graded;
      if (verdict === 'accepted') scoreChanged = true;
      if (!resultsView.hidden) renderResults();
    }
  } catch {
    announce('Submitted drafts are saved. Reload this page to retry judging.');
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

async function finish(reason) {
  if (!isActive() || finishing) return;
  finishing = true;
  activeWorkspace?.captureDraft();
  try {
    if (switchQueue.length && !switching) await reportSwitches();
    if (!isActive()) return;
    const updated = await service.finishContest(reason);
    if (updated) attempt = updated;
    if (!isActive()) settleAttempt();
  } catch (error) {
    showMessage(error.message || 'Could not submit the contest. Your draft is still open.');
  } finally {
    finishing = false;
  }
}

function tick() {
  if (isActive() && service.now() >= attempt.endsAt) void finish('time-limit');
  if (find('#contest-phase').dataset.phase !== eventPhase(contest).toLowerCase() || service.now() >= nextBattleStart) renderBattleSchedule();
  updateEventPhase();
  renderBattleCountdown();
  refreshSession();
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
      if (updated) attempt = updated;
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
      const empty = catalogFailed ? 'The battle schedule is unavailable.' : 'No upcoming battles are scheduled.';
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
      const entry = find('#contest-entry');
      if (!entry.disabled) entry.click();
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

headerSearch.addEventListener('submit', event => {
  event.preventDefault();
  const query = headerSearch.querySelector('input').value.trim();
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
});

document.addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' || document.querySelector('dialog[open]')) return;
  event.preventDefault();
  headerSearch.querySelector('input').focus();
});

find('.practice-tabs').addEventListener('click', event => {
  const button = event.target.closest('[data-practice-filter]');
  if (!button || practiceFilter === button.dataset.practiceFilter) return;
  practiceFilter = button.dataset.practiceFilter;
  for (const choice of button.parentElement.querySelectorAll('button')) choice.setAttribute('aria-pressed', String(choice === button));
  renderPracticePreview();
});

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
    if (!arena.hidden) renderWarpath();
    if (!arena.hidden || !leaderboard.hidden || !problemView.hidden) void refreshStandings();
  }
});

window.addEventListener('storage', event => {
  if (event.key === storageKey) {
    attempt = service.getAttempt();
    if (!problemView.hidden) renderProblems();
    if (!arena.hidden) {
      renderPracticePreview();
      renderWarpath();
    }
    if (!arena.hidden || !leaderboard.hidden || !problemView.hidden) void refreshStandings();
  }
});

window.addEventListener('pagehide', () => { void activeWorkspace?.flush(); });
window.addEventListener('hashchange', () => void renderRoute(true));

async function selectPublishedEvent(nextId) {
  if (isActive() || !catalog.events.some(event => event.id === nextId)) return;
  eventId = nextId;
  const url = new URL(window.location.href);
  url.searchParams.set('event', eventId);
  history.replaceState(null, '', url);
  syncSelection();
  if (await selectEvent()) {
    void renderRoute();
    void judgeFinalDrafts();
  }
}

for (const picker of [eventPicker, standingsPicker]) {
  picker.addEventListener('change', () => void selectPublishedEvent(picker.value));
}

setPicker.addEventListener('change', () => {
  archiveSet = setPicker.value;
  problemPage = 0;
  renderProblems();
});

async function initialize() {
  const [catalogRequest, sessionRequest] = await Promise.allSettled([
    requestJson('/api/catalog'), requestJson('/api/auth/session')
  ]);
  if (catalogRequest.status === 'fulfilled') {
    catalog = catalogRequest.value;
    service.adjustClock(catalog.serverTime);
  } else {
    catalogFailed = true;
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
