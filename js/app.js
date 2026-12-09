import { contest as demoContest, starter } from './catalog.js';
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

const eventPicker = find('#event-picker');
const setPicker = find('#set-picker');

function numberChallenges(list) {
  return list.map((problem, index) => ({ ...problem, letter: problem.letter ?? (index < 26 ? String.fromCharCode(65 + index) : String(index + 1)) }));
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
  find('#contest-title').hidden = !isActive() && catalog.events.length > 1;
  eventPicker.hidden = isActive() || catalog.events.length < 2;
  eventPicker.innerHTML = catalog.events.map(event => '<option value="' + html(event.id) + '">' + html(event.title) + '</option>').join('');
  if (eventId) eventPicker.value = eventId;

  find('#contest-duration').textContent = contest ? contest.durationMinutes + ' minutes' : '';
  find('#contest-duration').parentElement.hidden = !contest;
  find('#contest-size').textContent = contest ? (contest.problemCount ?? problems.length) + ' problems' : '';
  find('#contest-size').parentElement.hidden = !contest;
  find('[data-action="rules"]').disabled = !contest;
  setPicker.innerHTML = '<option value="">All problem sets</option>' + catalog.sets.filter(set => set.practiceAvailable !== false).map(set =>
    '<option value="' + html(set.id) + '">' + html(set.title) + '</option>').join('');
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
  find('#contest-phase').textContent = eventPhase(contest) || 'Contests';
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

function renderProblems() {
  const progress = service.getProgress(isActive() ? attempt.id : undefined);
  const options = browsableProblems();
  const visible = options.filter(problem => {
    const matchesDifficulty = filter === 'all' || problem.difficulty.toLowerCase() === filter;
    const words = [problem.title, problem.letter, ...problem.tags].join(' ').toLowerCase();
    return matchesDifficulty && words.includes(search);
  });

  find('#problem-rows').innerHTML = visible.map(problem => {
    const solved = progress?.accepted[problem.id];
    return `
      <tr>
        <td class="problem-status">
          <span class="problem-state ${solved ? 'solved' : 'unsolved'}" aria-hidden="true">${solved ? icon('check') : ''}</span>
          <span class="sr-only">${solved ? 'Solved' : 'Unsolved'}</span>
        </td>
        <td><a class="challenge-link" href="#solve/${problem.id}">${html(problem.title)}</a><span class="problem-tags">${html(problem.tags.join(' · '))}</span></td>
        <td>${difficulty(problem)}</td>
        <td class="points">${problem.points}</td>
      </tr>
    `;
  }).join('') || '<tr><td class="empty" colspan="4">' +
    (catalogFailed ? 'Could not load the catalog. Refresh to try again.' : options.length ? 'No problems match your filters.' : route()[0] === 'arena' && contest?.startsAt ? 'Challenges are available inside the contest workspace when you join.' : 'No challenges are available.') + '</td></tr>';

  find('#problem-count').textContent = `Showing ${visible.length} of ${options.length} problems`;
}

function renderStandings() {
  const standings = contest ? service.getStandings(contest.id) : [];
  const demo = contest?.id === demoContest.id;
  find('#sidebar-standings-label').textContent = demo ? 'Demo standings' : 'Scores from this browser';
  find('#standings-event').textContent = contest?.name ?? '';
  find('#standings-description').textContent = demo ? 'Demo standings with your score from this browser.' : 'Scores from this browser.';
  find('#rank-preview').innerHTML = standings.slice(0, 3).map((person, index) => `
    <li><span class="rank-number ${index === 0 ? 'first' : ''}">${String(index + 1).padStart(2, '0')}</span>
      <span class="avatar ${person.color}" aria-hidden="true">${person.initials}</span>
      <span class="rank-name">${person.name}</span>
      <span class="rank-score" aria-label="${person.score} points">${person.score}</span></li>
  `).join('') || '<li class="empty-standings">No scores yet.</li>';
  find('#leaderboard-rows').innerHTML = standings.map((person, index) => `
    <tr class="${person.personal ? 'personal' : ''}"><td>${index + 1}</td>
      <td><span class="avatar ${person.color}" aria-hidden="true">${person.initials}</span><strong>${person.name}</strong></td>
      <td>${person.solved} / ${problems.length}</td><td>${person.score}</td></tr>
  `).join('') || '<tr><td colspan="4" class="empty">No scores yet.</td></tr>';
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
  const score = service.getStandings(attempt.contestId).find(person => person.personal)?.score ?? 0;
  resultsView.innerHTML = `
    <div class="page-heading"><p class="eyebrow"><span></span> ${html(event?.name ?? 'Contest')}</p>
      <h1 id="results-heading">Contest submitted</h1><p>${reasons[attempt.reason]}</p></div>
    <div class="results-stats">
      <div><span>Score</span><strong>${score} / ${total}</strong></div>
      <div><span>Challenges solved</span><strong>${Object.keys(attempt.accepted).length} / ${problems.length}</strong></div>
      <div><span>Tab switches</span><strong>${attempt.tabSwitches}</strong></div>
    </div>
    <div class="leaderboard-card table-scroll">
      <table class="leaderboard-table">
        <thead><tr><th scope="col">Challenge</th><th scope="col">Result</th><th scope="col">Points</th></tr></thead>
        <tbody>${problems.map(problem => {
          const accepted = attempt.accepted[problem.id];
          const code = attempt.drafts[problem.id];
          const hasDraft = Boolean(code?.trim()) && code !== starter(problem);
          const verdict = attempt.finalGrades?.[problem.id];
          const result = accepted ? 'Accepted' : verdict ? verdicts[verdict] : hasDraft ? 'Judging submitted draft…' : 'No submission';
          return `<tr><td>${html(problem.title)}</td><td>${result}</td><td>${accepted ? problem.points : 0}</td></tr>`;
        }).join('')}</tbody>
      </table>
    </div>
    <p class="results-note">Your submitted code is saved to your account. This score reflects checks run in this browser.</p>
    <div class="hero-actions"><a class="button primary" href="#leaderboard">View Leaderboard</a><a class="button secondary" href="#problems">Practice Problems</a></div>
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
  find('.catalog-picker').hidden = isActive() || view !== 'problems' || catalog.sets.length < 2;
  problemView.classList.toggle('archive-only', view === 'problems');
  leaderboard.hidden = view !== 'leaderboard';
  workspace.hidden = view !== 'solve';
  resultsView.hidden = view !== 'results';
  find('#problems-heading').textContent = view === 'arena' ? 'Problem Set' : 'Problem Archive';

  const nav = view === 'solve' ? 'problems' : view === 'results' ? 'arena' : view;
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === nav) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  if (view === 'arena' || view === 'problems') renderProblems();
  if (view !== 'solve') renderStandings();
  if (view === 'results') renderResults();

  if (view === 'solve') {
    if (!problem) {
      workspace.innerHTML = '<div class="page-heading"><h1>Problem not found</h1></div><a class="button secondary" href="#problems">Browse Problems</a>';
    } else {
      workspace.innerHTML = '<p class="notice" role="status">Loading challenge…</p>';
      try {
        const { mountWorkspace } = await import('./workspace.js');
        if (sequence !== routeSequence) return;
        activeWorkspace = mountWorkspace(workspace, problem, challengeList, isActive() ? attempt : null, service, accepted => {
          announce(accepted.title + ' accepted.');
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
  const button = find('#hero-contest');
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
    return source?.trim() && source !== starter(problem) && source !== submitted.accepted[problem.id]?.source
      && !submitted.finalGrades?.[problem.id];
  });
  if (!pending.length) return;

  judgingFinalDrafts = true;
  try {
    const { runChecks } = await import('./judge.js');
    for (const problem of pending) {
      if (document.hidden || attempt?.id !== submitted.id) break;
      const results = await runChecks(submitted.drafts[problem.id], problem.samples, problem.checks);
      const verdict = results.error ? 'error' : results.passed === results.total ? 'accepted' : 'failed';
      const graded = service.recordFinalGrade({ attemptId: submitted.id, problemId: problem.id, verdict });
      if (!graded) break;
      attempt = graded;
      if (!resultsView.hidden) renderResults();
      if (!leaderboard.hidden || !problemView.hidden) renderStandings();
    }
  } catch {
    announce('Submitted drafts are saved. Reload this page to retry judging.');
  } finally {
    judgingFinalDrafts = false;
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
  for (const choice of document.querySelectorAll('[data-filter]')) {
    choice.setAttribute('aria-pressed', String(choice === button));
  }
  renderProblems();
});

find('#problem-search').addEventListener('input', event => {
  search = event.target.value.trim().toLowerCase();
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
  }
});

window.addEventListener('storage', event => {
  if (event.key === storageKey) {
    attempt = service.getAttempt();
    if (!problemView.hidden) renderProblems();
    if (!leaderboard.hidden) renderStandings();
  }
});

window.addEventListener('pagehide', () => { void activeWorkspace?.flush(); });
window.addEventListener('hashchange', () => void renderRoute(true));

eventPicker.addEventListener('change', async () => {
  if (isActive()) return;
  eventId = eventPicker.value;
  const url = new URL(window.location.href);
  url.searchParams.set('event', eventId);
  history.replaceState(null, '', url);
  syncSelection();
  if (await selectEvent()) {
    void renderRoute();
    void judgeFinalDrafts();
  }
});

setPicker.addEventListener('change', () => {
  archiveSet = setPicker.value;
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
