import { codeforcesPractice, searchCodeforces } from './codeforces-search.js';
import { escapeHtml as html } from './ui.js';
import { requestJson } from './service.js';
import { eventProblems, setProblems } from './event-problems.js';

const find = selector => document.querySelector(selector);
const adminPanel = find('#admin-panel');
const editDialog = find('#edit-dialog');
const deleteDialog = find('#delete-dialog');
const importDialog = find('#import-dialog');
const editForm = find('#edit-form');
const setChallengeDialog = find('#set-challenge-dialog');
const setChallengeForm = find('#set-challenge-form');
const importForm = find('#import-form');
const addAdminForm = find('#add-admin-form');
const accountsPanel = find('#admin-accounts');
const accountList = find('#admin-account-list');
const sectionNames = { events: 'Event', sets: 'Problem Set', problems: 'Challenge' };
let section = 'events';
let activeId;
let deletingId;
let state;
let setChallenges;
let editingChallenge;
let codeforcesPicker;
let editingEventStart;
const scheduleFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const api = (path, method = 'GET', body) => requestJson('/api/admin/' + path, { method, body });

function message(text, target = '#admin-message', error = false) {
  const node = find(target);
  node.hidden = !text;
  node.textContent = text;
  node.classList.toggle('error', error);
}

function redirectToLogin() {
  window.location.replace('/login?next=admin');
}

async function loadCatalog() {
  try {
    state = await api('catalog');
    adminPanel.hidden = false;
    find('#sign-out').hidden = false;
    render();
    message('');
    if (state.canManageAdmins) void loadAdminAccounts();
  } catch (error) {
    if (error.status === 401 || error.status === 403) redirectToLogin();
    else message(error.message, '#admin-message', true);
  }
}

function renderAdminAccounts({ ownerEmail, emails }) {
  find('#admin-owner').textContent = 'Owner · ' + ownerEmail;
  accountList.innerHTML = emails.map(email => `<li><span>${html(email)}</span>
    <button type="button" class="button subtle" data-remove-admin="${html(email)}" aria-label="Remove ${html(email)}">Remove</button>
  </li>`).join('');
}

async function loadAdminAccounts() {
  try {
    renderAdminAccounts(await api('accounts'));
    accountsPanel.hidden = false;
  } catch (error) {
    message(error.message, '#admin-message', true);
  }
}

async function updateAdminAccount(email, adding) {
  const controls = accountsPanel.querySelectorAll('input, button');
  for (const control of controls) control.disabled = true;
  try {
    const accounts = await api('accounts', adding ? 'POST' : 'DELETE', { email });
    renderAdminAccounts(accounts);
    if (adding) addAdminForm.reset();
    addAdminForm.elements.email.disabled = false;
    addAdminForm.elements.email.focus();
    message(adding ? 'Admin access granted.' : 'Admin access removed.', '#admin-account-message');
  } catch (error) {
    message(error.message, '#admin-account-message', true);
  } finally {
    for (const control of controls) control.disabled = false;
  }
}

addAdminForm.addEventListener('submit', event => {
  event.preventDefault();
  void updateAdminAccount(addAdminForm.elements.email.value, true);
});
accountList.addEventListener('click', event => {
  const email = event.target.closest('[data-remove-admin]')?.dataset.removeAdmin;
  if (email) void updateAdminAccount(email, false);
});

function publication(item) {
  if (!item.published) return '<span class="admin-status">Draft</span>';
  const now = Date.now();
  const status = !item.startsAt ? 'Published' : now < item.startsAt ? 'Scheduled' : now >= item.endsAt ? 'Ended' : 'Live';
  return '<span class="admin-status published">' + status + '</span>';
}

function localInput(time) {
  if (time == null) return '';
  const date = new Date(time);
  return new Date(time - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function eventSchedule(item) {
  if (!item.startsAt) return '';
  return '<small class="event-time">' + html(scheduleFormat.formatRange(item.startsAt, item.endsAt)) + '</small>';
}

function readEventSchedule() {
  const { startsAt, durationMinutes } = editForm.elements;
  const opens = startsAt.value === localInput(editingEventStart) ? editingEventStart ?? null
    : startsAt.value ? new Date(startsAt.value).getTime() : null;
  return { startsAt: opens, durationMinutes: durationMinutes.valueAsNumber };
}

function setupEventSchedule(previous) {
  const preview = find('#event-close-preview');
  function showClosingTime() {
    const { startsAt, durationMinutes } = readEventSchedule();
    if (startsAt === null) {
      preview.textContent = 'Always open. Each attempt uses the time limit above.';
      return;
    }
    if (!editForm.elements.durationMinutes.validity.valid) {
      preview.textContent = 'Enter a valid time limit to see the closing time.';
      return;
    }
    const sameSchedule = previous?.startsAt === startsAt && previous.durationMinutes === durationMinutes;
    const endsAt = (sameSchedule ? previous.endsAt : null) ?? startsAt + durationMinutes * 60_000;
    preview.textContent = Number.isFinite(new Date(endsAt).getTime()) ? 'Closes ' + scheduleFormat.format(endsAt) : 'Enter a valid opening time.';
  }
  editForm.elements.startsAt.addEventListener('input', showClosingTime);
  editForm.elements.durationMinutes.addEventListener('input', showClosingTime);
  showClosingTime();
}

function render() {
  const { catalog } = state;
  for (const tab of document.querySelectorAll('[data-section]')) {
    tab.setAttribute('aria-pressed', String(tab.dataset.section === section));
  }
  find('#add-item').textContent = 'Add ' + sectionNames[section];
  find('#import-sets').hidden = section === 'events';
  const detailLabel = section === 'events' ? 'Default Problem Set'
    : section === 'sets' ? 'Challenges' : 'Problem Set';
  find('#admin-detail-heading').textContent = detailLabel;
  find('#admin-items').innerHTML = catalog[section].map(item => {
    const set = catalog.sets.find(entry => entry.id === item.setId);
    const detail = section === 'sets'
      ? setProblems(item, catalog.problems).length + (item.codeforcesProblems?.length ?? 0)
      : set?.title ?? '—';
    const meta = section === 'events' ? publication(item) + item.durationMinutes + ' min · ' +
      eventProblems(item, catalog.problems, catalog.sets).length + ' problems' + eventSchedule(item)
      : section === 'sets' ? publication(item) : html(item.difficulty) + ' · ' + item.points + ' pts';
    return `<tr>
      <td>${html(item.title)}</td><td data-label="${detailLabel}">${html(detail)}</td><td>${meta}</td>
      <td><div class="admin-actions">
        <button class="button subtle" data-edit="${html(item.id)}">Edit</button>
        ${section === 'events' ? `<button class="button subtle" data-host="${html(item.id)}">Host Now</button>` : ''}
        <button class="button subtle" data-delete="${html(item.id)}">Remove</button>
      </div></td>
    </tr>`;
  }).join('') || '<tr><td class="empty" colspan="4">No ' + (section === 'sets' ? 'problem sets' : section === 'problems' ? 'challenges' : 'events') + ' yet.</td></tr>';
}

function input(name, title, value, options = '') {
  return `<label>${title}<input name="${name}" value="${html(value ?? '')}" ${options}></label>`;
}

function textarea(name, title, value, options = '') {
  return `<label class="wide">${title}<textarea name="${name}" ${options}>${html(value ?? '')}</textarea></label>`;
}

function select(name, title, choices, current) {
  return `<label>${title}<select name="${name}" required>${choices.map(([value, title]) =>
    `<option value="${html(value)}" ${value === current ? 'selected' : ''}>${html(title)}</option>`
  ).join('')}</select></label>`;
}

function testCase({ args, expected } = {}) {
  return `<fieldset class="test-case">
    <legend class="sr-only">Test case</legend>
    <label>Input arguments <textarea class="test-fixtures" data-test-args rows="2" placeholder="[2, 3]" required>${html(args === undefined ? '' : JSON.stringify(args))}</textarea></label>
    <label>Expected output <input class="test-fixtures" data-test-output value="${html(expected ?? '')}" placeholder="5" required></label>
    <button class="button subtle" type="button" data-remove-test>Remove Test</button>
  </fieldset>`;
}

function testFields(kind, title, cases) {
  return `<fieldset class="wide challenge-tests" data-test-kind="${kind}">
    <legend>${title}</legend>
    <div data-test-list>${cases.map(testCase).join('')}</div>
    <button class="button secondary" type="button" data-add-test>Add ${kind === 'samples' ? 'Sample' : 'Additional'} Test</button>
  </fieldset>`;
}

function challengeFields(item) {
  return select('difficulty', 'Difficulty', ['Easy', 'Medium', 'Hard'].map(level => [level, level]), item.difficulty) +
    input('points', 'Points', item.points ?? 100, 'type="number" min="1" max="10000" required') +
    input('signature', 'Function signature', item.signature ?? 'solve(input)', 'maxlength="110" required') +
    input('tags', 'Tags (comma-separated)', item.tags?.join(', '), 'maxlength="270"') +
    textarea('description', 'Problem statement', item.description, 'maxlength="4000" required') +
    textarea('input', 'Input format', item.input, 'maxlength="1500" required') +
    textarea('output', 'Output format', item.output, 'maxlength="1500" required') +
    textarea('constraints', 'Constraints', item.constraints, 'maxlength="1500" required') +
    '<p class="wide admin-hint">Enter one JSON array of function arguments per test, such as [2, 3]. The expected output can be a number, true, or false.</p>' +
    testFields('samples', 'Sample tests', item.samples ?? [{}]) +
    testFields('checks', 'Additional tests', item.checks ?? []);
}

function updateTestButtons(group) {
  const cases = group.querySelectorAll('.test-case');
  const min = group.dataset.testKind === 'samples' ? 1 : 0;
  for (const row of cases) row.querySelector('[data-remove-test]').disabled = cases.length <= min;
  group.querySelector('[data-add-test]').disabled = cases.length >= 15;
}

function readTests(group) {
  const name = group.dataset.testKind === 'samples' ? 'Sample test' : 'Additional test';
  return Array.from(group.querySelectorAll('.test-case'), (row, index) => {
    const label = name + ' ' + (index + 1);
    let args, expected;
    try { args = JSON.parse(row.querySelector('[data-test-args]').value); }
    catch { throw new Error(label + ' needs a valid JSON array of input arguments.'); }
    if (!Array.isArray(args) || args.length > 10 || JSON.stringify(args).length > 12000) {
      throw new Error(label + ' needs an array of up to 10 input arguments, within 12,000 characters.');
    }
    try { expected = JSON.parse(row.querySelector('[data-test-output]').value); }
    catch { throw new Error(label + ' needs a number, true, or false as its expected output.'); }
    if (!Number.isFinite(expected) && typeof expected !== 'boolean') {
      throw new Error(label + ' needs a finite number, true, or false as its expected output.');
    }
    return { args, expected };
  });
}

function readChallenge(form, item = {}) {
  const data = new FormData(form);
  const result = { ...item, id: item.id ?? crypto.randomUUID() };
  for (const field of ['title', 'difficulty', 'signature', 'description', 'input', 'output', 'constraints']) {
    result[field] = data.get(field);
  }
  result.points = Number(data.get('points'));
  result.tags = data.get('tags').split(',').map(tag => tag.trim()).filter(Boolean);
  for (const group of form.querySelectorAll('[data-test-kind]')) result[group.dataset.testKind] = readTests(group);
  return result;
}

function saveEntry(entries, item) {
  const index = entries.findIndex(entry => entry.id === item.id);
  if (index >= 0) entries[index] = item;
  else entries.push(item);
}

function removeSharedChallenge(set, problemId) {
  if (!set?.sharedChallengeIds?.includes(problemId)) return;
  set.sharedChallengeIds = set.sharedChallengeIds.filter(id => id !== problemId);
  if (!set.sharedChallengeIds.length) delete set.sharedChallengeIds;
}

function renderSetChallenges() {
  const saved = new Set(state.catalog.problems.map(problem => problem.id));
  find('#set-challenge-list').innerHTML = setChallenges.map(({ id, title, setId, codeforces, letter }) => {
    const shared = codeforces || (setId && setId !== activeId);
    const label = html(title);
    const discard = shared || !saved.has(id)
      ? `<button class="button subtle" type="button" data-discard-set-challenge="${html(id)}" aria-label="${shared ? 'Remove ' + label + ' from this set' : 'Discard ' + label}">${shared ? 'Remove' : 'Discard'}</button>` : '';
    const edit = shared ? '' : `<button class="button subtle" type="button" data-edit-set-challenge="${html(id)}" aria-label="Edit ${label}">Edit</button>`;
    return `<li><span>${label}${codeforces ? `<small class="admin-hint">Codeforces ${html(letter)} · Practice</small>`
      : shared ? '<small class="admin-hint">Existing challenge</small>' : ''}</span>
      <div class="admin-actions">${edit}${discard}</div></li>`;
  }).join('');
  find('#set-challenge-empty').hidden = setChallenges.length > 0;
}

function availableChallengeOptions(query, selected) {
  const { sets, problems } = state.catalog;
  const setTitles = new Map(sets.map(set => [set.id, set.title]));
  const choices = new Map();
  for (const problem of problems) {
    const setTitle = setTitles.get(problem.setId) ?? '';
    if (selected.has(problem.id) || ![problem.title, setTitle].some(text => text.toLowerCase().includes(query))) continue;
    const options = choices.get(problem.setId) ?? [];
    options.push(`<option value="${html(problem.id)}">${html(problem.title)}</option>`);
    choices.set(problem.setId, options);
  }
  return `<option value="">${choices.size ? 'Choose a challenge' : 'No available challenges match'}</option>` +
    [...choices].map(([id, options]) => `<optgroup label="${html(setTitles.get(id))}">${options.join('')}</optgroup>`).join('');
}

function setupCodeforcesPicker(selected) {
  const panel = find('#codeforces-set-challenge-fields');
  const search = find('#search-codeforces-challenges');
  const picker = setChallengeForm.elements.codeforcesChallenge;
  const status = find('#codeforces-challenge-status');
  const previous = find('#previous-codeforces-challenges');
  const next = find('#next-codeforces-challenges');
  const retry = find('#retry-codeforces-challenges');
  const save = find('#save-set-challenge');
  let page = 1;
  let timer;
  let controller;
  let choices = new Map();

  function cancel() {
    clearTimeout(timer);
    controller?.abort();
  }

  async function load(requestedPage) {
    cancel();
    const request = controller = new AbortController();
    choices = new Map();
    picker.innerHTML = '<option value="">Loading problems…</option>';
    previous.disabled = next.disabled = save.disabled = true;
    retry.hidden = true;
    status.textContent = '';
    try {
      const results = await searchCodeforces(search.value, requestedPage, { signal: request.signal });
      if (request.signal.aborted || panel.hidden || !setChallengeDialog.open) return;
      page = results.page;
      choices = new Map(results.problems.map(codeforcesPractice).map(problem => [problem.id, problem]));
      picker.innerHTML = '<option value="">Choose a Codeforces problem</option>' + [...choices.values()].map(problem =>
        `<option value="${html(problem.id)}"${selected.has(problem.id) ? ' disabled' : ''}>${html(problem.letter + ' · ' + problem.title)}${problem.rating == null ? '' : ' · ' + problem.rating}${selected.has(problem.id) ? ' · In this set' : ''}</option>`).join('');
      status.textContent = results.total ? 'Page ' + page + ' of ' + Math.ceil(results.total / results.limit)
        : 'No Codeforces problems match this search.';
      previous.disabled = page <= 1;
      next.disabled = page * results.limit >= results.total;
    } catch {
      if (request.signal.aborted || panel.hidden || !setChallengeDialog.open) return;
      picker.innerHTML = '<option value="">Search unavailable</option>';
      status.textContent = 'Could not load Codeforces problems.';
      retry.hidden = false;
    }
  }

  search.addEventListener('input', () => {
    cancel();
    picker.value = '';
    save.disabled = previous.disabled = next.disabled = true;
    timer = setTimeout(() => void load(1), 180);
  });
  search.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void load(1);
    }
  });
  picker.addEventListener('change', () => { save.disabled = !picker.value; });
  previous.addEventListener('click', () => void load(page - 1));
  next.addEventListener('click', () => void load(page + 1));
  retry.addEventListener('click', () => void load(page));
  return { load: () => void load(1), cancel, get: () => choices.get(picker.value) };
}

setChallengeDialog.addEventListener('close', () => {
  if (!setChallengeDialog.open) codeforcesPicker?.cancel();
});

function editSetChallenge(id) {
  codeforcesPicker?.cancel();
  editingChallenge = setChallenges.find(challenge => challenge.id === id);
  const item = editingChallenge ?? {};
  find('#set-challenge-modes').hidden = Boolean(id);
  find('#set-challenge-heading').textContent = id ? 'Edit Challenge' : 'Add Challenge';
  find('#save-set-challenge').textContent = id ? 'Update Challenge' : 'Add to Set';
  find('#set-challenge-fields').innerHTML = `
    <fieldset id="existing-set-challenge-fields" class="admin-fields set-challenge-panel" hidden disabled>
      <legend class="sr-only">Add an existing challenge</legend>
      <label class="wide">Search existing challenges
        <input id="search-set-challenges" type="search" placeholder="Challenge or problem set name">
      </label>
      <label class="wide">Available challenges
        <select name="existingChallenge" required></select>
      </label>
      <p class="wide admin-hint">Students keep the same solve and points across problem sets.</p>
    </fieldset>
    <fieldset id="codeforces-set-challenge-fields" class="admin-fields set-challenge-panel" hidden disabled>
      <legend class="sr-only">Add from Codeforces</legend>
      <label class="wide">Search Codeforces
        <input id="search-codeforces-challenges" type="search" maxlength="150" placeholder="Problem ID, title, or tag">
      </label>
      <label class="wide">Codeforces problems
        <select name="codeforcesChallenge" required></select>
      </label>
      <div class="wide admin-actions">
        <button id="previous-codeforces-challenges" class="button subtle" type="button" disabled>Previous</button>
        <button id="next-codeforces-challenges" class="button subtle" type="button" disabled>Next</button>
        <button id="retry-codeforces-challenges" class="button subtle" type="button" hidden>Retry</button>
      </div>
      <p id="codeforces-challenge-status" class="wide admin-hint" role="status"></p>
      <p class="wide admin-hint">Students open these problems in the arena and run public examples. Scored events use arena challenges.</p>
    </fieldset>
    <fieldset id="custom-set-challenge-fields" class="admin-fields set-challenge-panel">
      <legend class="sr-only">Custom challenge</legend>
      ${input('title', 'Title', item.title, 'maxlength="80" required') + challengeFields(item)}
    </fieldset>`;
  const selected = new Set(setChallenges.map(challenge => challenge.id));
  codeforcesPicker = setupCodeforcesPicker(selected);
  const search = find('#search-set-challenges');
  const picker = setChallengeForm.elements.existingChallenge;
  function updatePicker() {
    const previous = picker.value;
    picker.innerHTML = availableChallengeOptions(search.value.trim().toLowerCase(), selected);
    picker.value = [...picker.options].some(option => option.value === previous) ? previous : '';
    picker.disabled = picker.options.length === 1;
    if (!find('#existing-set-challenge-fields').hidden) find('#save-set-challenge').disabled = !picker.value;
  }
  search.addEventListener('input', updatePicker);
  search.addEventListener('keydown', event => {
    if (event.key === 'Enter') event.preventDefault();
  });
  picker.addEventListener('change', () => { find('#save-set-challenge').disabled = !picker.value; });
  updatePicker();
  setChallengeForm.querySelectorAll('[data-test-kind]').forEach(updateTestButtons);
  setChallengeDialog.showModal();
  setChallengeMode(!id && !picker.disabled ? 'existing' : 'custom');
}

function setChallengeMode(mode) {
  const panels = {
    existing: find('#existing-set-challenge-fields'),
    codeforces: find('#codeforces-set-challenge-fields'),
    custom: find('#custom-set-challenge-fields')
  };
  const openCodeforces = mode === 'codeforces' && panels.codeforces.hidden;
  for (const [name, panel] of Object.entries(panels)) panel.hidden = panel.disabled = name !== mode;
  if (mode === 'existing') {
    const picker = setChallengeForm.elements.existingChallenge;
    picker.disabled = picker.options.length === 1;
  }
  for (const button of find('#set-challenge-modes').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.setChallengeMode === mode));
  }
  find('#save-set-challenge').disabled = mode === 'existing' ? !setChallengeForm.elements.existingChallenge.value
    : mode === 'codeforces' && !setChallengeForm.elements.codeforcesChallenge.value;
  message('', '#set-challenge-error');
  if (openCodeforces) codeforcesPicker.load();
  if (mode !== 'codeforces') codeforcesPicker.cancel();
  panels[mode].querySelector('input').focus();
}

setChallengeForm.addEventListener('submit', event => {
  event.preventDefault();
  try {
    let challenge;
    if (!find('#codeforces-set-challenge-fields').hidden) {
      challenge = codeforcesPicker.get();
      if (!challenge || setChallenges.some(problem => problem.id === challenge.id)) throw new Error('Choose an available Codeforces problem.');
    } else if (!find('#custom-set-challenge-fields').hidden) challenge = readChallenge(setChallengeForm, editingChallenge);
    else {
      const id = setChallengeForm.elements.existingChallenge.value;
      challenge = state.catalog.problems.find(problem => problem.id === id);
      if (!challenge || setChallenges.some(problem => problem.id === id)) throw new Error('Choose an available challenge.');
    }
    saveEntry(setChallenges, challenge);
    setChallengeDialog.close();
    renderSetChallenges();
    const next = editingChallenge ? find(`[data-edit-set-challenge="${challenge.id}"]`) : find('#add-set-challenge');
    next.focus();
  } catch (error) {
    message(error.message, '#set-challenge-error', true);
  }
});

function eventChallengeFields() {
  return `<div class="wide event-challenges">
    <label class="check-label"><input type="checkbox" name="customChallenges">Customize event challenges and points</label>
    <fieldset id="event-challenges" hidden disabled>
      <legend class="sr-only">Event challenges</legend>
      <p class="admin-hint">Add challenges from any problem set. Changes apply to new attempts.</p>
      <label class="event-challenge-search">Search available challenges
        <input id="event-challenge-search" type="search" placeholder="Challenge or problem set name">
      </label>
      <div class="event-challenge-picker">
        <label>Available challenges <select id="event-challenge-picker"></select></label>
        <button id="add-event-challenge" class="button secondary" type="button" disabled>Add Challenge</button>
      </div>
      <p id="event-challenges-count" class="admin-hint" role="status"></p>
      <div id="event-challenges-list"></div>
    </fieldset>
  </div>`;
}

function readEventChallengeRows() {
  return Array.from(find('#event-challenges-list').querySelectorAll('[data-event-problem]'), row => ({
    problemId: row.dataset.eventProblem,
    points: row.querySelector('[type=number]').valueAsNumber
  }));
}

function setupEventChallenges(item) {
  const { customChallenges, setId } = editForm.elements;
  const panel = find('#event-challenges');
  const list = find('#event-challenges-list');
  const search = find('#event-challenge-search');
  const picker = find('#event-challenge-picker');
  const add = find('#add-event-challenge');
  const count = find('#event-challenges-count');
  const { sets, problems } = state.catalog;
  const byId = new Map(problems.map(problem => [problem.id, problem]));
  const setTitles = new Map(sets.map(set => [set.id, set.title]));
  let initialized = false;
  customChallenges.checked = Boolean(item.challenges);

  function challengeRow(problem) {
    const title = html(problem.title);
    return `<div class="event-challenge-row" data-event-problem="${html(problem.id)}">
      <div class="event-challenge-title">${title}<small>${html(setTitles.get(problem.setId))}</small></div>
      <label>Points<input type="number" min="1" max="10000" step="1" required aria-label="Points for ${title}"
        value="${html(problem.points)}"></label>
      <button class="button subtle" type="button" data-remove-event-challenge aria-label="Remove ${title}">Remove</button>
    </div>`;
  }

  function updatePicker() {
    const selected = new Set(Array.from(list.children, row => row.dataset.eventProblem));
    const selectedOption = picker.value;
    const query = search.value.trim().toLowerCase();
    picker.innerHTML = availableChallengeOptions(query, selected);
    picker.value = [...picker.options].some(option => option.value === selectedOption) ? selectedOption : '';
    picker.disabled = picker.options.length === 1;
    add.disabled = !picker.value;
    count.textContent = selected.size + (selected.size === 1 ? ' challenge selected' : ' challenges selected');
  }

  function toggleRows() {
    panel.hidden = panel.disabled = !customChallenges.checked;
    if (customChallenges.checked && !initialized) {
      list.innerHTML = eventProblems({ ...item, setId: setId.value }, problems, sets).map(challengeRow).join('');
      updatePicker();
      initialized = true;
    }
  }

  customChallenges.addEventListener('change', toggleRows);
  search.addEventListener('input', updatePicker);
  search.addEventListener('keydown', event => {
    if (event.key === 'Enter') event.preventDefault();
  });
  picker.addEventListener('change', () => { add.disabled = !picker.value; });
  add.addEventListener('click', () => {
    list.insertAdjacentHTML('beforeend', challengeRow(byId.get(picker.value)));
    updatePicker();
    (picker.disabled ? search : picker).focus();
  });
  list.addEventListener('click', event => {
    const remove = event.target.closest('[data-remove-event-challenge]');
    if (!remove) return;
    const row = remove.closest('[data-event-problem]');
    const adjacent = row.nextElementSibling ?? row.previousElementSibling;
    row.remove();
    updatePicker();
    (adjacent?.querySelector('[data-remove-event-challenge]') ?? search).focus();
  });
  toggleRows();
}

function edit(id, hostNow = false) {
  if (section !== 'sets' && !state.catalog.sets.length) {
    message('Create a problem set first.', '#admin-message', true);
    return;
  }
  activeId = id;
  const previous = state.catalog[section].find(entry => entry.id === id);
  const item = { ...previous };
  if (hostNow) {
    item.startsAt = Date.now();
    item.published = true;
  }
  const sectionTitle = sectionNames[section];
  find('#edit-heading').textContent = hostNow ? 'Host Event' : (id ? 'Edit ' : 'Add ') + sectionTitle;
  let fields = input('title', 'Title', item.title, 'maxlength="80" required');
  const setPicker = title => select('setId', title, state.catalog.sets.map(set => [set.id, set.title]), item.setId);
  if (section === 'events') {
    editingEventStart = item.startsAt;
    fields += input('durationMinutes', 'Time limit (minutes)', item.durationMinutes ?? 45, 'type="number" min="1" max="480" required') + setPicker('Default problem set');
    fields += input('startsAt', 'Opens (local time)', localInput(item.startsAt), 'type="datetime-local"');
    fields += '<p id="event-close-preview" class="wide admin-hint" role="status"></p>';
    fields += '<p class="wide admin-hint">Closing time is calculated from the opening time and time limit. Schedule changes also update attempts in progress.</p>';
    fields += `<fieldset class="wide set-challenges">
      <legend>Rules</legend>
      <label class="check-label"><input type="checkbox" name="tabSwitchRule" ${previous && item.tabSwitchRule !== false ? 'checked' : ''}>Automatically submit on the third tab switch</label>
      <p class="admin-hint">The first two switches trigger warnings. Changes apply to new attempts.</p>
    </fieldset>`;
    fields += eventChallengeFields();
  } else if (section === 'sets') {
    fields += textarea('description', 'Description', item.description, 'maxlength="280"');
    fields += `<fieldset class="wide set-challenges">
      <legend>Challenges</legend>
      <p id="set-challenge-empty" class="admin-hint">Add at least one challenge before publishing this set.</p>
      <ul id="set-challenge-list" class="set-challenge-list"></ul>
      <button class="button secondary" id="add-set-challenge" type="button">Add Challenge</button>
    </fieldset>`;
  } else {
    fields += setPicker('Problem set') + challengeFields(item);
  }
  if (section !== 'problems') {
    fields += `<label class="check-label wide"><input type="checkbox" name="published" ${item.published ? 'checked' : ''}>Publish on the arena</label>`;
  }
  find('#edit-fields').innerHTML = fields;
  find('#save-item').textContent = 'Save';
  if (section === 'events') {
    setupEventSchedule(previous);
    setupEventChallenges(item);
  }
  if (section === 'sets') {
    setChallenges = [
      ...setProblems({ ...item, id }, state.catalog.problems),
      ...(item.codeforcesProblems ?? []).map(codeforcesPractice)
    ];
    renderSetChallenges();
    const { published } = editForm.elements;
    const updateSaveLabel = () => {
      find('#save-item').textContent = published.checked ? (item.published ? 'Save Changes' : 'Publish Set') : 'Save Draft';
    };
    published.addEventListener('change', updateSaveLabel);
    updateSaveLabel();
  }
  editForm.querySelectorAll('[data-test-kind]').forEach(updateTestButtons);
  message('', '#edit-error');
  editDialog.showModal();
  editForm.elements.title.focus();
}

function getFields() {
  const data = new FormData(editForm);
  const result = { id: activeId || crypto.randomUUID(), title: data.get('title') };
  if (section === 'events') {
    const challenges = data.has('customChallenges') ? readEventChallengeRows() : undefined;
    return { ...result, setId: data.get('setId'), ...readEventSchedule(),
      published: data.has('published'), tabSwitchRule: data.has('tabSwitchRule'), ...(challenges && { challenges }) };
  }
  if (section === 'sets') {
    const published = data.has('published');
    if (published && !setChallenges.length && !state.catalog.sets.some(set => set.id === activeId && set.published)) {
      throw new Error('Add a challenge before publishing this set.');
    }
    const sharedChallengeIds = setChallenges.filter(challenge => challenge.setId && challenge.setId !== result.id)
      .map(challenge => challenge.id);
    const codeforcesProblems = setChallenges.filter(challenge => challenge.codeforces)
      .map(({ contestId, index }) => ({ contestId, index }));
    return {
      ...result, description: data.get('description'), published,
      ...(sharedChallengeIds.length && { sharedChallengeIds }), ...(codeforcesProblems.length && { codeforcesProblems })
    };
  }
  const existing = state.catalog.problems.find(problem => problem.id === activeId);
  return { ...readChallenge(editForm, { ...existing, id: result.id }), setId: data.get('setId') };
}

async function update(catalog, success, button, errorTarget, dialog) {
  button.disabled = true;
  message('', errorTarget);
  try {
    state = await api('catalog', 'PUT', { revision: state.revision, catalog });
    dialog.close();
    render();
    message(success);
  } catch (error) {
    if (error.status === 401 || error.status === 403) redirectToLogin();
    else message(error.message, errorTarget, true);
  } finally {
    button.disabled = false;
  }
}

find('#import-sets').addEventListener('click', () => {
  importForm.reset();
  message('', '#import-error');
  importDialog.showModal();
});

importForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = find('#confirm-import');
  if (button.disabled) return;
  button.disabled = true;
  message('', '#import-error');
  try {
    const file = importForm.elements.manifest.files[0];
    if (file.size > 2_000_000) throw new Error('Choose a JSON file under 2 MB.');
    const text = await file.text();
    if (!importDialog.open || importForm.elements.manifest.files[0] !== file) return;
    let manifest;
    try { manifest = JSON.parse(text); }
    catch { throw new Error('Choose a file containing valid JSON.'); }
    if (!Array.isArray(manifest?.sets) || !Array.isArray(manifest?.problems) ||
        manifest.sets.length + manifest.problems.length === 0) {
      throw new Error('Include sets and problems arrays with at least one item to import.');
    }
    const catalog = {
      ...state.catalog,
      sets: [...state.catalog.sets, ...manifest.sets],
      problems: [...state.catalog.problems, ...manifest.problems]
    };
    const setCount = manifest.sets.length;
    const problemCount = manifest.problems.length;
    const summary = `Imported ${setCount} problem ${setCount === 1 ? 'set' : 'sets'} and ${problemCount} ${problemCount === 1 ? 'challenge' : 'challenges'}.`;
    await update(catalog, summary, button, '#import-error', importDialog);
  } catch (error) {
    message(error.message, '#import-error', true);
  } finally {
    button.disabled = false;
  }
});

editForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (editForm.inert) return;
  try {
    const item = getFields();
    const catalog = structuredClone(state.catalog);
    saveEntry(catalog[section], item);
    let success = sectionNames[section] + ' saved.';
    if (section === 'sets') {
      for (const challenge of setChallenges) {
        if (!challenge.codeforces && (!challenge.setId || challenge.setId === item.id)) saveEntry(catalog.problems, { ...challenge, setId: item.id });
      }
      success = item.published ? 'Problem set published.' : 'Problem set saved as a draft.';
    } else if (section === 'problems') {
      removeSharedChallenge(catalog.sets.find(set => set.id === item.setId), item.id);
    }
    editForm.inert = true;
    await update(catalog, success, find('#save-item'), '#edit-error', editDialog);
  } catch (error) {
    message(error.message, '#edit-error', true);
  } finally {
    editForm.inert = false;
  }
});
editDialog.addEventListener('cancel', event => {
  if (editForm.inert) event.preventDefault();
});

find('#delete-form').addEventListener('submit', event => {
  event.preventDefault();
  const catalog = structuredClone(state.catalog);
  if (section === 'sets' && catalog.events.some(item => item.setId === deletingId)) {
    message('Move or remove the events that use this set first.', '#delete-error', true);
    return;
  }
  catalog[section] = catalog[section].filter(item => item.id !== deletingId);
  if (section === 'sets') {
    catalog.problems = catalog.problems.filter(problem => {
      if (problem.setId !== deletingId) return true;
      const destination = catalog.sets.find(set => set.sharedChallengeIds?.includes(problem.id));
      if (!destination) return false;
      problem.setId = destination.id;
      removeSharedChallenge(destination, problem.id);
      return true;
    });
  } else if (section === 'problems') {
    for (const set of catalog.sets) removeSharedChallenge(set, deletingId);
  }
  void update(catalog, sectionNames[section] + ' removed.', find('#delete-item'), '#delete-error', deleteDialog);
});

find('#sign-out').addEventListener('click', async () => {
  try {
    await requestJson('/api/auth/logout', { method: 'POST' });
    window.location.replace('/login');
  } catch (error) {
    if (error.status === 401) redirectToLogin();
    else message(error.message, '#admin-message', true);
  }
});

find('#add-item').addEventListener('click', () => edit());

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.hasAttribute('data-add-test')) {
    const group = button.closest('[data-test-kind]');
    const list = group.querySelector('[data-test-list]');
    list.insertAdjacentHTML('beforeend', testCase());
    updateTestButtons(group);
    list.lastElementChild.querySelector('[data-test-args]').focus();
  } else if (button.hasAttribute('data-remove-test')) {
    const group = button.closest('[data-test-kind]');
    button.closest('.test-case').remove();
    updateTestButtons(group);
    group.querySelector('[data-add-test]').focus();
  } else if (button.dataset.setChallengeMode) {
    setChallengeMode(button.dataset.setChallengeMode);
  } else if (button.id === 'add-set-challenge' || button.dataset.editSetChallenge) {
    editSetChallenge(button.dataset.editSetChallenge);
  } else if (button.dataset.discardSetChallenge) {
    setChallenges = setChallenges.filter(challenge => challenge.id !== button.dataset.discardSetChallenge);
    renderSetChallenges();
    find('#add-set-challenge').focus();
  } else if (button.dataset.close) {
    find('#' + button.dataset.close).close();
  } else if (button.dataset.section) {
    section = button.dataset.section;
    render();
  } else if (button.dataset.host) {
    edit(button.dataset.host, true);
  } else if (button.dataset.edit) {
    edit(button.dataset.edit);
  } else if (button.dataset.delete) {
    deletingId = button.dataset.delete;
    const { title } = state.catalog[section].find(item => item.id === deletingId);
    find('#delete-description').textContent = 'Remove “' + title + '”' +
      (section === 'sets' ? ' from the arena? Challenges exclusive to this set will be deleted.' : ' from the arena?');
    message('', '#delete-error');
    deleteDialog.showModal();
  }
});

void loadCatalog();
