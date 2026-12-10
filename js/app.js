import { contest as demoContest, starter } from './catalog.js';
import { defaultLanguage, draftLanguage } from './languages.js';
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
const codeforcesOption = 'external:codeforces';
const problemsPerPage = 30;
let problemPage = 0;
let codeforces = { problems: [], status: 'idle' };

const eventPicker = find('#event-picker');
const standingsPicker = find('#standings-picker');
const standingsPickerField = find('#standings-picker-field');
const setPicker = find('#set-picker');

function numberChallenges(list) {
  const setPositions = new Map();
  return list.map(problem => {
    const index = setPositions.get(problem.setId) ?? 0;
    setPositions.set(problem.setId, index + 1);
    return { ...problem, letter: problem.letter ?? (index < 26 ? String.fromCharCode(65 + index) : String(index + 1)) };
  });
}

function attemptEvent(entry) {
  return entry?.event ?? (entry?.contestId === demoContest.id ? demoContest : null);
}

function syncSelection() {
  const published = catalog.events.find(event => event.id === (eventId ?? attempt?.contestId)) ?? catalog.events[0];
  contest = isActive() ? attemptEvent(attempt) : published && { ...published, name: published.title };
  eventId = contest?.id;
  problems = isActive() ? numberChallenges(attempt.problems ?? [])
    : numberChallenges(catalog.problems.filter(problem => problem.setId === contest?.setId));

  find('#contest-title').textContent = contest?.name || (catalogFailed ? 'Catalog unavailable' : 'No published contests');
  const canPickEvent = !isActive() && catalog.events.length > 1;
  find('#contest-title').hidden = canPickEvent;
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
  const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return format.formatRange(new Date(event.startsAt), new Date(event.endsAt));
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
      : route()[0] === 'arena' && contest?.startsAt ? 'Challenges are available inside the contest workspace when you join.'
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
  problemView.hidden = view !== 'arena' && view !== 'problems';
  find('.catalog-picker').hidden = isActive() || view !== 'problems';
  problemView.classList.toggle('archive-only', view === 'problems');
  leaderboard.hidden = view !== 'leaderboard';
  workspace.hidden = view !== 'solve';
  resultsView.hidden = view !== 'results';
  find('#problems-heading').textContent = view === 'arena' ? 'Problems' : 'Problem Archive';

  const nav = view === 'solve' ? 'problems' : view === 'results' ? 'arena' : view;
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === nav) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  if (view === 'arena' || view === 'problems') renderProblems();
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
        const neighbors = challengeList.filter(item => item.setId === problem.setId);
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
  if (focus && !dialog.open) {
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
  if (isActive()) {
    const seconds = Math.max(0, Math.ceil((attempt.endsAt - service.now()) / 1000));
    const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
    label.textContent = minutes + ':' + String(seconds % 60).padStart(2, '0') + ' remaining';
    badge.classList.toggle('overtime', seconds < 300);
    contestButton.textContent = 'Resume Contest';
    activeWorkspace?.updateSwitchUsage(attempt);
  } else {
    badge.classList.remove('overtime');
    label.textContent = 'Practice mode';
    if (selectedAttempt() || (!contest && attempt)) contestButton.textContent = 'View Contest Result';
    else if (phase === 'Upcoming') contestButton.textContent = 'Contest Scheduled';
    else if (phase === 'Ended') contestButton.textContent = 'Contest Closed';
    else contestButton.textContent = user ? 'Enter Contest' : 'Sign In to Compete';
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
  updateEventPhase();
  refreshSession();
}

function startTimer() {
  clearInterval(timer);
  timer = isActive() || contest?.startsAt != null ? setInterval(tick, 1000) : undefined;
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
  find('#student-name').textContent = user?.name ?? '';
  find('#account-admin').hidden = user?.role !== 'admin';
}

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
    case 'retry-codeforces':
      if (inCodeforcesArchive() && codeforces.status === 'error') {
        void loadCodeforces();
        renderProblems();
      }
      break;
    case 'rules':
      if (contest) openDialog('rules', 'Contest Rules', ruleText(), dismiss);
      break;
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

find('#problem-search').addEventListener('input', event => {
  search = event.target.value.trim().toLowerCase();
  problemPage = 0;
  renderProblems();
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
    if (!leaderboard.hidden || !problemView.hidden) void refreshStandings();
  }
});

window.addEventListener('storage', event => {
  if (event.key === storageKey) {
    attempt = service.getAttempt();
    if (!problemView.hidden) renderProblems();
    if (!leaderboard.hidden || !problemView.hidden) void refreshStandings();
  }
});

window.addEventListener('pagehide', () => { void activeWorkspace?.flush(); });
window.addEventListener('hashchange', () => void renderRoute(true));

async function changeEvent(event) {
  if (isActive()) return;
  eventId = event.currentTarget.value;
  const url = new URL(window.location.href);
  url.searchParams.set('event', eventId);
  history.replaceState(null, '', url);
  syncSelection();
  if (await selectEvent()) {
    void renderRoute();
    void judgeFinalDrafts();
  }
}

eventPicker.addEventListener('change', changeEvent);
standingsPicker.addEventListener('change', changeEvent);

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
