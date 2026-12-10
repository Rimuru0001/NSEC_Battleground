import { escapeHtml as html } from './ui.js';
import { requestJson } from './service.js';

const find = selector => document.querySelector(selector);
const adminPanel = find('#admin-panel');
const editDialog = find('#edit-dialog');
const deleteDialog = find('#delete-dialog');
const importDialog = find('#import-dialog');
const editForm = find('#edit-form');
const importForm = find('#import-form');
const addAdminForm = find('#add-admin-form');
const accountsPanel = find('#admin-accounts');
const accountList = find('#admin-account-list');
const sectionNames = { events: 'Event', sets: 'Problem Set', problems: 'Challenge' };
let section = 'events';
let activeId;
let deletingId;
let state;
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
  const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return '<small class="event-time">' + html(format.formatRange(new Date(item.startsAt), new Date(item.endsAt))) + '</small>';
}

function render() {
  const { catalog } = state;
  for (const tab of document.querySelectorAll('[data-section]')) {
    tab.setAttribute('aria-pressed', String(tab.dataset.section === section));
  }
  find('#add-item').textContent = 'Add ' + sectionNames[section];
  find('#import-sets').hidden = section === 'events';
  find('#admin-detail-heading').textContent = section === 'sets' ? 'Challenges' : 'Problem Set';
  find('#admin-items').innerHTML = catalog[section].map(item => {
    const set = catalog.sets.find(entry => entry.id === item.setId);
    const detail = section === 'sets'
      ? catalog.problems.filter(problem => problem.setId === item.id).length
      : set?.title ?? '—';
    const meta = section === 'events' ? publication(item) + item.durationMinutes + ' min' + eventSchedule(item)
      : section === 'sets' ? publication(item) : html(item.difficulty) + ' · ' + item.points + ' pts';
    return `<tr>
      <td>${html(item.title)}</td><td>${html(detail)}</td><td>${meta}</td>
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

function textarea(name, title, value, options = '', hint = '') {
  return `<label class="wide">${title}${hint ? '<small>' + hint + '</small>' : ''}<textarea name="${name}" ${options}>${html(value ?? '')}</textarea></label>`;
}

function select(name, title, choices, current) {
  return `<label>${title}<select name="${name}" required>${choices.map(([value, title]) =>
    `<option value="${html(value)}" ${value === current ? 'selected' : ''}>${html(title)}</option>`
  ).join('')}</select></label>`;
}

function edit(id, hostNow = false) {
  if (section !== 'sets' && !state.catalog.sets.length) {
    message('Create a problem set first.', '#admin-message', true);
    return;
  }
  activeId = id;
  const item = { ...(state.catalog[section].find(entry => entry.id === id) ?? {}) };
  if (hostNow) {
    item.startsAt = Date.now();
    item.endsAt = item.startsAt + item.durationMinutes * 60_000;
    item.published = true;
  }
  const sectionTitle = sectionNames[section];
  find('#edit-heading').textContent = hostNow ? 'Host Event' : (id ? 'Edit ' : 'Add ') + sectionTitle;
  let fields = input('title', 'Title', item.title, 'maxlength="80" required');
  const setPicker = () => select('setId', 'Problem set', state.catalog.sets.map(set => [set.id, set.title]), item.setId);
  if (section === 'events') {
    fields += input('durationMinutes', 'Duration (minutes)', item.durationMinutes ?? 45, 'type="number" min="1" max="480" required') + setPicker();
    fields += input('startsAt', 'Opens (local time)', localInput(item.startsAt), 'type="datetime-local"');
    fields += input('endsAt', 'Closes (local time)', localInput(item.endsAt), 'type="datetime-local"');
    fields += '<p class="wide admin-hint">Leave both times blank for an always-open event. An attempt ends at its time limit or the event closing time, whichever comes first.</p>';
  } else if (section === 'sets') {
    fields += textarea('description', 'Description', item.description, 'maxlength="280"');
  } else {
    fields += setPicker();
    fields += select('difficulty', 'Difficulty', ['Easy', 'Medium', 'Hard'].map(level => [level, level]), item.difficulty);
    fields += input('points', 'Points', item.points ?? 100, 'type="number" min="1" max="10000" required');
    fields += input('signature', 'Function signature', item.signature ?? 'solve(input)', 'maxlength="110" required');
    fields += input('tags', 'Tags (comma-separated)', item.tags?.join(', '), 'maxlength="270"');
    fields += textarea('description', 'Problem statement', item.description, 'maxlength="4000" required');
    fields += textarea('input', 'Input', item.input, 'maxlength="1500" required');
    fields += textarea('output', 'Output', item.output, 'maxlength="1500" required');
    fields += textarea('constraints', 'Constraints', item.constraints, 'maxlength="1500" required');
    fields += textarea('samples', 'Sample tests', JSON.stringify(item.samples ?? [{ args: [2], expected: 4 }], null, 2),
      'class="test-fixtures" required', 'Use a JSON array of objects with args and expected. Results can be numbers or booleans.');
    fields += textarea('checks', 'Additional tests', JSON.stringify(item.checks ?? [], null, 2), 'class="test-fixtures" required');
  }
  if (section !== 'problems') {
    fields += `<label class="check-label wide"><input type="checkbox" name="published" ${item.published ? 'checked' : ''}>Publish on the arena</label>`;
  }
  find('#edit-fields').innerHTML = fields;
  message('', '#edit-error');
  editDialog.showModal();
  editForm.elements.title.focus();
}

function getFields() {
  const data = new FormData(editForm);
  const result = { id: activeId || crypto.randomUUID(), title: data.get('title') };
  if (section === 'events') {
    const time = field => data.get(field) ? new Date(data.get(field)).getTime() : null;
    const startsAt = time('startsAt');
    const endsAt = time('endsAt');
    if ((startsAt === null) !== (endsAt === null) || (startsAt !== null && !(endsAt > startsAt))) {
      throw new Error('Set both event times, with the closing time after the opening time.');
    }
    return { ...result, setId: data.get('setId'), durationMinutes: Number(data.get('durationMinutes')),
      published: data.has('published'), startsAt, endsAt };
  }
  if (section === 'sets') return { ...result, description: data.get('description'), published: data.has('published') };
  for (const field of ['setId', 'difficulty', 'signature', 'description', 'input', 'output', 'constraints']) {
    result[field] = data.get(field);
  }
  result.points = Number(data.get('points'));
  result.tags = data.get('tags').split(',').map(tag => tag.trim()).filter(Boolean);
  for (const field of ['samples', 'checks']) {
    try { result[field] = JSON.parse(data.get(field)); }
    catch { throw new Error(field === 'samples' ? 'Sample tests must be valid JSON.' : 'Additional tests must be valid JSON.'); }
  }
  const source = state.catalog.problems.find(problem => problem.id === activeId)?.source;
  if (source) result.source = source;
  return result;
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

editForm.addEventListener('submit', event => {
  event.preventDefault();
  try {
    const item = getFields();
    const catalog = structuredClone(state.catalog);
    const entries = catalog[section];
    const index = entries.findIndex(entry => entry.id === item.id);
    if (index >= 0) entries[index] = item;
    else entries.push(item);
    void update(catalog, sectionNames[section] + ' saved.', find('#save-item'), '#edit-error', editDialog);
  } catch (error) {
    message(error.message, '#edit-error', true);
  }
});

find('#delete-form').addEventListener('submit', event => {
  event.preventDefault();
  const catalog = structuredClone(state.catalog);
  if (section === 'sets' && catalog.events.some(item => item.setId === deletingId)) {
    message('Move or remove the events that use this set first.', '#delete-error', true);
    return;
  }
  catalog[section] = catalog[section].filter(item => item.id !== deletingId);
  if (section === 'sets') catalog.problems = catalog.problems.filter(item => item.setId !== deletingId);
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
  if (button.dataset.close) {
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
      (section === 'sets' ? ' and all of its challenges?' : ' from the arena?');
    message('', '#delete-error');
    deleteDialog.showModal();
  }
});

void loadCatalog();
