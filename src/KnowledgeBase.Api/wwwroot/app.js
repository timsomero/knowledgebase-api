// TFAssist web app: the Tasks screen (this file) and the workout screens (workouts.js),
// talking to the same service's API.
// When sign-in is enabled it signs in with Google Identity Services once, trades the Google ID token
// for a session cookie (POST /session), and from then on the browser sends that cookie by itself.

const $ = (id) => document.getElementById(id);

let config = { authEnabled: false, googleClientId: null };
let tasks = [];
let settings = { workCategories: [] }; // from the Settings screen (settings.js)
let statusFilter = 'open';
let tagFilter = '';
let personFilter = ''; // '' anyone, MINE not delegated, else a person's name in lower case
const MINE = ' mine';
let categoryFilter = ''; // Work mode: '' all, NONE uncategorized, else a category in lower case
const NONE = ' none';let expandedId = null;
let signedIn = false;
// Tasks just added that the assistant is still tidying up.
const tidying = new Set();

// ---------- sign-in ----------

function loadGoogleScript() {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load Google sign-in.'));
    document.head.appendChild(s);
  });
}

let googleReady = null;

// Google's script is only needed when there is no valid session yet.
function initGoogle() {
  googleReady ??= loadGoogleScript().then(() =>
    google.accounts.id.initialize({
      client_id: config.googleClientId,
      callback: onSignedIn,
      auto_select: true,
    }));
  return googleReady;
}

async function showSignIn() {
  signedIn = false;
  if (typeof stopTicker === 'function') stopTicker();
  clearSavedTasks();
  for (const id of SCREENS) $(id).hidden = true;
  $('tabbar').hidden = true;
  $('open-settings').hidden = true;
  $('ask-open').hidden = true;
  $('signin').hidden = false;
  try {
    await initGoogle();
  } catch (err) {
    return showError(err);
  }
  google.accounts.id.renderButton($('google-button'), { theme: 'outline', size: 'large' });
  // auto_select re-signs in silently once you have signed in before.
  google.accounts.id.prompt();
}

async function onSignedIn(response) {
  const res = await fetch('/session', {
    method: 'POST',
    headers: { Authorization: `Bearer ${response.credential}` },
  });
  if (!res.ok) {
    return showError(new Error(res.status === 403 ? 'This Google account is not allowed.' : 'Sign-in failed.'));
  }
  config.user = await res.json();
  showError(null);
  start();
}

async function signOut() {
  if (!confirmDropOutbox()) return;
  await fetch('/session', { method: 'DELETE' }).catch(() => {});
  await initGoogle().then(() => google.accounts.id.disableAutoSelect()).catch(() => {});
  showSignIn();
}

// ---------- API ----------

// Every save (POST, PUT or PATCH) flashes the screen when it works, unless called with quiet: true; so does a
// save kept on the device while offline (outbox.js), and a Save tap with nothing new to save. The flash is for buttons, so quiet is for saves that happen by themselves: project details and notes saving
// as you type, ticking a task done, the background tidy-up, and writing a report that isn't saved yet.
async function api(path, { quiet = false, ...options } = {}) {
  // JSON bodies are strings; a FormData body (photo upload) sets its own content type.
  const headers = typeof options.body === 'string' ? { 'Content-Type': 'application/json' } : {};
  let res;
  try {
    res = await fetch(path, { ...options, headers });
  } catch {
    // The server can't be reached (no connection, or it is down). Reading falls back to what the device kept
    // (sw.js); a task change is kept in the outbox (outbox.js); anything else needs the connection back.
    const err = new Error(navigator.onLine ? "Couldn't reach the server, so this wasn't saved. Try again in a moment."
      : "You're offline, so this wasn't saved. Try again once you're connected.");
    err.offline = true;
    throw err;
  }
  if (res.status === 401 || res.status === 403) {
    if (config.authEnabled) showSignIn();
    throw new Error(res.status === 403 ? 'This Google account is not allowed.' : 'Please sign in again.');
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${res.status}).`);
  }
  if (!quiet && ['POST', 'PUT', 'PATCH'].includes(options.method)) flashSaved();
  return res.status === 204 ? null : res.json();
}

// A soft gray flash over the whole screen after a save to the database (see api above).
function flashSaved() {
  document.querySelector('.saved-flash')?.remove();
  const flash = document.createElement('div');
  flash.className = 'saved-flash';
  flash.setAttribute('aria-hidden', 'true');
  flash.addEventListener('animationend', () => flash.remove());
  document.body.append(flash);
}

// Ctrl+S (Cmd+S on a Mac) taps the Save button on the screen you're on, instead of the browser saving the page.
// The form you're typing in comes first (a task being edited, a workout); otherwise the first Save button you
// can see, one in an open panel ahead of the page. A Save that is greyed out ("Saved ✓") has nothing to do.
const isSaveButton = (b) => b.id !== 'save-fab' && /^save\b/i.test(b.textContent.trim()) && b.getClientRects().length > 0;
function findSaveButton() {
  const form = document.activeElement?.closest?.('form');
  const inForm = form && [...form.querySelectorAll('button')].find(isSaveButton);
  if (inForm) return inForm;
  const all = [...document.querySelectorAll('button')].filter(isSaveButton);
  return all.find((b) => b.closest('[role=dialog], [role=alertdialog], .sheet')) ?? all[0] ?? null;
}
document.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() !== 's' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
  e.preventDefault();
  const save = findSaveButton();
  if (save && !save.disabled) save.click();
});

// The floating Save does the same as Ctrl+S, for the phone. It shows while the screen has a Save to tap
// (not on a greyed-out "Saved ✓"), checked again whenever the page changes.
$('save-fab').addEventListener('mousedown', (e) => e.preventDefault()); // keeps focus in the form you're typing in
$('save-fab').addEventListener('click', () => {
  const save = findSaveButton();
  if (save && !save.disabled) save.click();
});
let saveFabQueued = false;
function updateSaveFab() {
  if (saveFabQueued) return;
  saveFabQueued = true;
  requestAnimationFrame(() => {
    saveFabQueued = false;
    const save = findSaveButton();
    const show = !!save && !save.disabled && !save.closest('[role=dialog], [role=alertdialog], .sheet');
    $('save-fab').hidden = !show;
    document.body.classList.toggle('has-save-fab', show);
  });
}
new MutationObserver(updateSaveFab).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'disabled', 'class'] });
window.addEventListener('hashchange', updateSaveFab);
document.addEventListener('focusin', updateSaveFab);
updateSaveFab();

function showError(err) {
  $('error').textContent = err ? err.message : '';
  $('error').hidden = !err;
}

async function refresh() {
  if (site !== 'personal') return; // the projects site has no tasks
  try {
    tasks = applyPending(await api('/tasks'));
    showError(null);
    render();
  } catch (err) {
    showError(err);
  }
}

async function updateTask(id, changes, { quiet = false } = {}) {
  try {
    const { result, queued } = await sendOrQueue('PATCH', `/tasks/${id}`, changes, { quiet });
    tasks = queued ? applyPending(tasks) : tasks.map((t) => (t.id === id ? result : t));
    showError(null);
    render();
  } catch (err) {
    showError(err);
  }
}

// ---------- Personal / Work / Work Projects ----------

// The switch at the top of the Tasks screen. Each device remembers its own choice: the work computer can
// stay on Work while the phone stays Personal. Personal and Work are two separate task lists (work tasks
// have a category from Settings).
const MODE_KEY = 'kb_mode';
const MODES = ['personal', 'work'];
let mode = (() => {
  try {
    const saved = localStorage.getItem(MODE_KEY);
    // Earlier builds had Projects on this switch; it is its own tab now, so open that tab once.
    const wasProjects = saved === 'projects' || (saved === 'work' && localStorage.getItem('kb_work_view') === 'projects');
    if (wasProjects) {
      localStorage.setItem(MODE_KEY, 'work');
      localStorage.removeItem('kb_work_view');
      if (!location.hash) history.replaceState(null, '', '#projects');
      return 'work';
    }
    return MODES.includes(saved) ? saved : 'personal';
  } catch { return 'personal'; }
})();

function setMode(value) {
  mode = value;
  try {
    localStorage.setItem(MODE_KEY, mode);
    localStorage.removeItem('kb_work_view');
  } catch { /* storage unavailable */ }
  expandedId = null;
  renderMode();
  render();
}

// The parts of the Tasks screen that differ between the modes.
function renderMode() {
  const work = mode === 'work';
  for (const b of $('mode-switch').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  $('app').classList.toggle('is-work', work);
  $('add-title').placeholder = work ? 'Add a work task…' : 'Add a task…';
  renderAddCategory();
}

// Work mode asks for a category before a task can be added; it starts empty after every add.
function renderAddCategory() {
  const select = $('add-task-category');
  const picked = select.value;
  select.replaceChildren(new Option('Choose a category…', ''), ...settings.workCategories.map((c) => new Option(shortName(c), c)));
  select.value = settings.workCategories.includes(picked) ? picked : '';
  select.hidden = mode !== 'work';
  updateAddButton();
}

function updateAddButton() {
  const missing = mode === 'work' && !$('add-task-category').value;
  $('add').querySelector('button[type=submit]').disabled = missing;
  $('add-task-category').classList.toggle('is-empty', missing);
  $('category-hint').hidden = !missing;
}

// A phone's dropdown wraps long names onto several lines, so dropdowns show them cut short.
const shortName = (name) => (name.length > 15 ? `${name.slice(0, 14).trimEnd()}…` : name);

// Tasks added in the last hour are highlighted and marked NEW, so one the assistant reworded is easy to find.
const NEW_FOR = 60 * 60 * 1000;
const isNew = (task) => Date.now() - new Date(task.createdAt) < NEW_FOR;

// An open work task with no activity added for a week or more (counting from when it was created when it has
// none) shows how many days on the far right of its row.
const QUIET_DAYS = 7;
function quietDays(task) {
  if (task.area !== 'work' || task.status === 'done') return 0;
  const last = Math.max(new Date(task.createdAt), ...(task.log ?? []).map((e) => new Date(e.at)));
  const days = Math.floor((Date.now() - last) / 86400000);
  return days >= QUIET_DAYS ? days : 0;
}

// ---------- rendering ----------

const parseTags = (s) => s.split(',').map((t) => t.trim()).filter(Boolean);

function formatDue(due) {
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  if (due === todayStr) return 'Today';
  const [y, m, d] = due.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric',
    year: y === today.getFullYear() ? undefined : 'numeric',
  });
}

function isOverdue(task) {
  if (!task.dueDate || task.status === 'done') return false;
  const [y, m, d] = task.dueDate.split('-').map(Number);
  const today = new Date();
  return new Date(y, m - 1, d) < new Date(today.getFullYear(), today.getMonth(), today.getDate());
}

function renderTagFilter() {
  const tags = [...new Set(tasks.flatMap((t) => t.tags.map((x) => x.toLowerCase())))].sort();
  if (tagFilter && !tags.includes(tagFilter)) tagFilter = '';
  const select = $('tag-filter');
  select.replaceChildren(new Option('All tags', ''), ...tags.map((t) => new Option(`#${t}`, t)));
  select.value = tagFilter;
}

// Shown once any task is delegated: Anyone, Only mine, then each person.
function renderPersonFilter() {
  const people = knownPeople();
  const keys = people.map((p) => p.toLowerCase());
  if (personFilter && personFilter !== MINE && !keys.includes(personFilter)) personFilter = '';
  const select = $('person-filter');
  select.hidden = people.length === 0 && !personFilter;
  select.replaceChildren(
    new Option('Anyone', ''),
    new Option('Only mine (not delegated)', MINE),
    ...people.map((p) => new Option(`→ ${p}`, p.toLowerCase())));
  select.value = personFilter;
}

function matchesPerson(task) {
  if (!personFilter) return true;
  if (personFilter === MINE) return !task.delegatedTo;
  return task.delegatedTo?.toLowerCase() === personFilter;
}

// Work mode only: All categories, each category in Settings or on a work task, and Uncategorized
// when a work task has none.
function renderCategoryFilter() {
  const select = $('category-filter');
  select.hidden = mode !== 'work';
  if (mode !== 'work') return;
  const work = tasks.filter((t) => t.area === 'work');
  const names = [...settings.workCategories];
  for (const c of work.map((t) => t.category).filter(Boolean))
    if (!names.some((n) => n.toLowerCase() === c.toLowerCase())) names.push(c);
  const keys = names.map((n) => n.toLowerCase());
  const uncategorized = work.some((t) => !t.category);
  if (categoryFilter && !keys.includes(categoryFilter) && !(categoryFilter === NONE && uncategorized)) categoryFilter = '';
  select.replaceChildren(
    new Option('All categories', ''),
    ...names.map((n) => new Option(shortName(n), n.toLowerCase())),
    ...(uncategorized ? [new Option('Uncategorized', NONE)] : []));
  select.value = categoryFilter;
}

function matchesCategory(task) {
  if (mode !== 'work' || !categoryFilter) return true;
  if (categoryFilter === NONE) return !task.category;
  return task.category?.toLowerCase() === categoryFilter;
}

// The edit form's Category buttons, one tap each. A work task shows the work categories (its own picked)
// and "Move to Personal"; a personal task shows "Move to Work…", which opens the categories. The choice
// is kept in a hidden input: '' personal, NONE work with no category yet, else the category.
function renderListField(li, task) {
  const input = li.querySelector('.edit').elements.list;
  const chips = li.querySelector('.list-chips');
  li.querySelector('.list-field .tags-title').textContent = task.area === 'work' ? 'Category' : 'List';
  input.value = task.area === 'work' ? task.category ?? NONE : '';
  let open = task.area === 'work';

  const chip = (text, onClick, checked = null) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = text;
    b.title = text;
    if (checked !== null) {
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(checked));
    }
    b.addEventListener('click', onClick);
    return b;
  };
  const pick = (value) => () => {
    input.value = value;
    draw();
  };

  function draw() {
    if (!open) {
      const move = chip('Move to Work…', () => {
        open = true;
        draw();
      });
      move.classList.add('to-list');
      return chips.replaceChildren(move);
    }
    const names = [...settings.workCategories];
    if (task.category && !names.includes(task.category)) names.push(task.category);
    const personal = chip(task.area === 'work' ? '→ Personal' : 'Keep Personal', pick(''), input.value === '');
    personal.classList.add('to-list');
    chips.replaceChildren(...names.map((n) => chip(n, pick(n), input.value === n)), personal);
  }
  draw();
}

function listChanges(value) {
  if (!value) return { area: 'personal', category: null };
  return { area: 'work', category: value === NONE ? null : value };
}

function renderTask(task) {
  const li = $('task-template').content.firstElementChild.cloneNode(true);
  li.dataset.id = task.id;
  li.classList.toggle('is-done', task.status === 'done');
  li.classList.toggle('is-overdue', isOverdue(task));
  li.classList.toggle('is-new', isNew(task));

  const checkbox = li.querySelector('.done');
  checkbox.checked = task.status === 'done';
  checkbox.addEventListener('change', () =>
    updateTask(task.id, { status: checkbox.checked ? 'done' : 'todo' }, { quiet: true }));

  li.querySelector('.title').textContent = task.title;
  renderMeta(li, task);
  renderPhotos(li, task);

  const form = li.querySelector('.edit');
  const f = form.elements;
  form.hidden = expandedId !== task.id;
  f.title.value = task.title;
  f.notes.value = task.notes || '';
  f.status.value = task.status;
  f.priority.value = task.priority;
  f.dueDate.value = task.dueDate || '';
  f.tags.value = task.tags.join(', ');
  attachTagPicker(f.tags);
  f.delegatedTo.value = task.delegatedTo || '';
  attachPersonPicker(f.delegatedTo);
  renderListField(li, task);

  renderActivity(li, task);
  li.querySelector('.activity-add').addEventListener('click', () => addActivity(li, task.id));

  // A delegated task can be followed up by email (followup.js).
  const followUp = li.querySelector('.follow-up');
  followUp.hidden = !task.delegatedTo;
  followUp.href = `#followup/${task.id}`;
  li.querySelector('.follow-up-label').textContent = `Follow-up email to ${task.delegatedTo ?? ''}`;

  li.querySelector('.open').addEventListener('click', () => {
    expandedId = expandedId === task.id ? null : task.id;
    render();
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    // Close it straight away rather than after the save comes back.
    expandedId = null;
    form.hidden = true;
    const form_ = {
      title: f.title.value,
      notes: f.notes.value || null,
      status: f.status.value,
      priority: f.priority.value,
      dueDate: f.dueDate.value || null,
      tags: parseTags(f.tags.value),
      delegatedTo: f.delegatedTo.value || null,
      ...listChanges(f.list.value),
    };
    // Only the fields you changed, so a change made elsewhere to another field is kept.
    const current = tasks.find((t) => t.id === task.id) ?? task;
    const changes = Object.fromEntries(Object.entries(form_).filter(([k, v]) => JSON.stringify(v ?? null) !== JSON.stringify(current[k] ?? null)));
    if (Object.keys(changes).length) updateTask(task.id, changes);
    else {
      flashSaved(); // nothing changed, but the tap still shows it's saved
      render();
    }
  });

  li.querySelector('.delete').addEventListener('click', async () => {
    if (!confirm(`Delete "${task.title}"?`)) return;
    try {
      await sendOrQueue('DELETE', `/tasks/${task.id}`);
      tasks = tasks.filter((t) => t.id !== task.id);
      showError(null);
      render();
    } catch (err) {
      showError(err);
    }
  });

  return li;
}

// The task's activity, newest first: what you've done about it, like "Sent a follow-up email to Dana".
// Redrawn on its own, so an open edit form keeps what you have typed.
function renderActivity(li, task) {
  li.querySelector('.activity-log').replaceChildren(...[...(task.log ?? [])].reverse().map((entry) => {
    const item = document.createElement('li');
    const when = document.createElement('span');
    when.className = 'log-when';
    when.textContent = formatWhen(entry.at);
    const text = document.createElement('span');
    text.className = 'log-text';
    text.append(...linkified(entry.text));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'log-remove';
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Delete this entry');
    remove.addEventListener('click', async () => {
      if (!confirm('Delete this entry from the activity?')) return;
      try {
        replaceTaskActivity(li, await changeLog('DELETE', `/tasks/${task.id}/log/${entry.id}`, task.id));
      } catch (err) {
        showToast(err.message, 'warn');
      }
    });
    item.append(when, text, remove);
    return item;
  }));
}

async function addActivity(li, id) {
  const box = li.querySelector('.activity-text');
  const text = box.value.trim();
  if (!text) return box.focus();
  const add = li.querySelector('.activity-add');
  add.disabled = true;
  try {
    replaceTaskActivity(li, await changeLog('POST', `/tasks/${id}/log`, id, { text, id: crypto.randomUUID() }));
    box.value = '';
  } catch (err) {
    showToast(err.message, 'warn');
  } finally {
    add.disabled = false;
  }
}

// Adds or deletes an activity line (through the outbox when offline); answers the task as it now stands.
async function changeLog(method, path, taskId, body) {
  const { result, queued } = await sendOrQueue(method, path, body);
  if (!queued) return result;
  tasks = applyPending(tasks);
  return tasks.find((t) => t.id === taskId);
}

function replaceTaskActivity(li, updated) {
  tasks = tasks.map((t) => (t.id === updated.id ? { ...t, log: updated.log } : t));
  renderActivity(li, updated);
}

// The line under a task's title. Also redrawn on its own when a photo is added or removed,
// so an open edit form keeps what you have typed.
function renderMeta(li, task) {
  const meta = li.querySelector('.meta');
  meta.replaceChildren();
  li.classList.toggle('is-tidying', tidying.has(task.id));
  if (tidying.has(task.id)) {
    meta.innerHTML = '<span class="spinner" aria-hidden="true"></span>';
    meta.append('Saved · tidying up in the background');
    return;
  }
  li.classList.toggle('is-new', isNew(task));
  const quiet = li.querySelector('.quiet');
  const days = quietDays(task);
  quiet.hidden = !days;
  quiet.innerHTML = days ? `No activity<b>${days}d</b>` : '';
  quiet.title = days ? `No activity added in ${days} days` : '';
  const parts = [];
  if (isNew(task)) parts.push(['New', 'new']);
  if (task.status === 'in_progress') parts.push(['In progress', '']);
  if (task.dueDate) parts.push([`Due ${formatDue(task.dueDate)}`, isOverdue(task) ? 'overdue' : '']);
  if (task.priority !== 'normal') parts.push([task.priority === 'high' ? 'High' : 'Low', task.priority]);
  if (task.notes) parts.push(['Notes', '']);
  if (task.delegatedTo) parts.push([`→ ${task.delegatedTo}`, 'who']);
  if (task.photos.length) parts.push([`${task.photos.length} photo${task.photos.length > 1 ? 's' : ''}`, 'photo-count']);
  if (task.area === 'work') parts.push(task.category ? [task.category, 'category'] : ['Uncategorized', 'category none']);
  for (const tag of task.tags) parts.push([`#${tag}`, '']);
  parts.forEach(([text, cls], i) => {
    if (i > 0) meta.append(' · ');
    const span = document.createElement('span');
    span.textContent = text;
    if (cls) span.className = cls;
    meta.append(span);
  });
}

function render() {
  renderTagFilter();
  renderCategoryFilter();
  renderPersonFilter();
  $('tag-filter').hidden = mode === 'work';
  const visible = tasks.filter((t) =>
    (t.area === 'work') === (mode === 'work') &&
    (statusFilter === 'all' || (statusFilter === 'done') === (t.status === 'done')) &&
    (mode === 'work' || !tagFilter || t.tags.some((x) => x.toLowerCase() === tagFilter)) &&
    matchesCategory(t) &&
    matchesPerson(t));
  // Open tasks due today go in their own block at the top, so what has to be done today stands out.
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const dueToday = visible.filter((t) => t.status !== 'done' && t.dueDate === today);
  const rest = visible.filter((t) => !dueToday.includes(t));
  const heading = (text, cls) => Object.assign(document.createElement('li'), { className: `list-heading ${cls}`, textContent: text });
  $('list').replaceChildren(...(dueToday.length
    ? [heading(`Due today · ${dueToday.length}`, 'is-today'), ...dueToday.map(renderTask), ...(rest.length ? [heading('Everything else', '')] : []), ...rest.map(renderTask)]
    : visible.map(renderTask)));
  // Nothing due today and nothing overdue on this side (Personal or Work): a short all-clear instead.
  const clear = statusFilter !== 'done' && !tasks.some((t) => (t.area === 'work') === (mode === 'work') && t.status !== 'done'
    && (t.dueDate === today || isOverdue(t)));
  $('all-clear').hidden = !clear;
  $('empty').hidden = visible.length > 0;
  if (signedIn) saveTasks();
}

// ---------- saved copy on this device ----------

// The last task list is kept in the browser's local storage and shown the moment the app opens, so it
// feels instant even while the server is starting up; the server's list replaces it a moment later.
// Signing out (or a lost session) deletes it.
const SAVED_KEY = 'kb_saved_tasks';

function saveTasks() {
  try { localStorage.setItem(SAVED_KEY, JSON.stringify({ config, tasks, settings })); } catch { /* storage unavailable or full */ }
}

function loadSavedTasks() {
  try { return JSON.parse(localStorage.getItem(SAVED_KEY)); } catch { return null; }
}

// Also deletes what the service worker kept for reading offline (sw.js), so nothing stays after signing out.
function clearSavedTasks() {
  try { localStorage.removeItem(SAVED_KEY); } catch { /* storage unavailable */ }
  globalThis.caches?.delete('kb-data').catch(() => {});
}

// ---------- on the device and offline ----------

// sw.js keeps the app on the device (it opens at once, even while the server wakes up) and keeps the
// last answers for reading offline. Not on plain http other than localhost, where browsers don't allow it.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

// A bar under the header while there is no connection.
// A bar under the header while there is no connection or while changes made offline are waiting to sync.
function renderOnline() {
  const waiting = typeof outbox === 'undefined' ? 0 : outbox.length;
  const changes = `${waiting} change${waiting === 1 ? '' : 's'}`;
  $('offline').hidden = navigator.onLine && !waiting;
  $('offline-text').textContent = !navigator.onLine
    ? `Offline: showing what was saved on this device. ${waiting ? `${changes} waiting to sync.` : 'Changes are kept here and sync later.'}`
    : `Syncing ${changes} made offline…`;
}
window.addEventListener('online', renderOnline);
window.addEventListener('offline', renderOnline);
renderOnline();

// ---------- tidy-up ----------

// The task is already saved as typed; this asks the server to tidy it up and shows what changed.
// Nothing waits on it, so the next task can be added straight away.
async function tidy(task, youSet) {
  tidying.add(task.id);
  let result = null;
  try {
    result = await api(`/tasks/${task.id}/tidy?today=${todayString()}`, { method: 'POST', quiet: true });
  } catch { /* offline or failed: the task stays as typed */ }
  tidying.delete(task.id);

  const message = result?.status === 'tidied' ? describeTidy(task, result.task, youSet) : '';
  if (!result || result.status === 'unavailable')
    showToast("Saved as typed. The assistant wasn't available, so nothing was filled in.", 'warn');
  else if (message)
    showToast(message);
  // Otherwise there was nothing to change, or you changed the task meanwhile ("skipped").

  if (!$('app').hidden) refresh();
}

function describeTidy(before, after, youSet) {
  const added = [];
  if (after.dueDate && !before.dueDate) added.push('a due date');
  if (after.priority !== before.priority) added.push('priority');
  if (after.notes && !before.notes) added.push('notes');
  for (const tag of after.tags) if (!before.tags.includes(tag)) added.push(`#${tag}`);

  const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
  const delegated = after.delegatedTo && !before.delegatedTo ? `delegated to ${after.delegatedTo}` : '';
  let message = added.length ? `Tidied up: added ${list(added)}.${delegated ? ` Marked as ${delegated}.` : ''}`
    : delegated ? `Tidied up: marked as ${delegated}.`
    : after.title !== before.title ? 'Tidied up the wording.'
    : '';
  const kept = [youSet.priority && 'priority', youSet.dueDate && 'due date', youSet.tags && 'tags', youSet.delegatedTo && 'person'].filter(Boolean);
  if (message && kept.length) message += ` Kept your ${list(kept)}.`;
  return message;
}

let toastTimer = null;

function showToast(message, kind = '') {
  const toast = $('toast');
  toast.textContent = message;
  toast.className = `toast ${kind}`;
  toast.hidden = false;
  clearTimeout(toastTimer);
  // A quick "Saved." goes in 2 seconds; a warning stays 5 so there's time to read it.
  toastTimer = setTimeout(() => { toast.hidden = true; }, kind === 'warn' ? 5000 : 2000);
}

// ---------- wiring ----------

$('add').addEventListener('submit', async (e) => {
  e.preventDefault();
  // Enter in the box submits even while + is greyed out.
  if (mode === 'work' && !$('add-task-category').value) return $('add-task-category').focus();
  const body = {
    title: $('add-title').value,
    priority: $('add-priority').value,
    dueDate: $('add-due').value || null,
    tags: parseTags($('add-tags').value),
    delegatedTo: $('add-delegated').value || null,
    ...(mode === 'work' ? { area: 'work', category: $('add-task-category').value } : {}),
  };
  // The id is picked here so a task added offline keeps it once it syncs (outbox.js).
  body.id = crypto.randomUUID();
  const youSet = { priority: body.priority !== 'normal', dueDate: !!body.dueDate, tags: body.tags.length > 0, delegatedTo: !!body.delegatedTo };
  try {
    const { result: task, queued } = await sendOrQueue('POST', '/tasks', body, { after: { tidy: { id: body.id, youSet } } });
    $('add').reset();
    $('add-tags').tagPicker.set([]);
    $('add-delegated').personPicker.set('');
    $('add-task-category').value = '';
    $('add').querySelector('details').open = false; // fold More options away again
    updateAddButton();
    growAddTitle();
    showError(null);
    if (queued) {
      tasks = applyPending(tasks);
      render();
      showToast("Saved on this device. It will sync when you're back online.");
      if (statusFilter === 'done') setStatusFilter('open');
      return;
    }
    if (config.assistant) tidy(task, youSet);
    // Re-fetch so the new task lands in the server's sort order.
    await refresh();
    if (statusFilter === 'done') setStatusFilter('open');
  } catch (err) {
    showError(err);
  }
});

// The add box grows with what you type or dictate; Enter adds the task, Shift+Enter starts a new line.
function growAddTitle() {
  const box = $('add-title');
  box.style.height = 'auto';
  box.style.height = `${box.scrollHeight + 2}px`;
}

$('add-title').addEventListener('input', growAddTitle);
$('add-title').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $('add').requestSubmit();
  }
});

function setStatusFilter(status) {
  statusFilter = status;
  for (const b of $('status-filter').querySelectorAll('button'))
    b.classList.toggle('active', b.dataset.status === status);
  render();
}

$('status-filter').addEventListener('click', (e) => {
  if (e.target.dataset.status) setStatusFilter(e.target.dataset.status);
});

$('tag-filter').addEventListener('change', (e) => {
  tagFilter = e.target.value;
  render();
});

$('mode-switch').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b && b.dataset.mode !== mode) setMode(b.dataset.mode);
});

$('add-task-category').addEventListener('change', updateAddButton);

$('category-filter').addEventListener('change', (e) => {
  categoryFilter = e.target.value;
  render();
});

// The NEW marks come off an hour after a task was added; only the meta lines are redrawn, so an open
// edit form keeps what you have typed.
setInterval(() => {
  if ($('app').hidden) return;
  for (const li of $('list').children) {
    const task = tasks.find((t) => t.id === li.dataset.id);
    if (task && li.classList.contains('is-new') !== isNew(task)) renderMeta(li, task);
  }
}, 60 * 1000);

$('person-filter').addEventListener('change', (e) => {
  personFilter = e.target.value;
  render();
});

$('signout').addEventListener('click', signOut);

// Pick up changes made on another device when you come back to the app.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  checkForNewVersion();
  if (!$('app').hidden) loadSettings().then(renderMode).then(refresh);
  if (!$('projects').hidden) showProjectsBoard();
  if (!$('workout').hidden) loadRecentWorkouts();
});

// ---------- version ----------

// The build this page was loaded from, stamped into index.html when the image is built.
function pageVersion() {
  const read = (name) => {
    const v = document.querySelector(`meta[name="${name}"]`)?.content ?? '';
    return v.startsWith('__') ? null : v; // not stamped: running from source
  };
  return { build: read('app-build') ?? 'dev', commit: read('app-commit') ?? 'local', builtAt: read('app-built-at') || null };
}

// "Nov 3, 2026, 7:06 AM" in your own time zone.
const formatBuilt = (iso) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

// Shows "Build N · commit · built <date and time>" at the bottom of Settings, plus a reload link when the server runs a newer build.
function renderVersion() {
  const mine = pageVersion();
  const server = config.version;
  const footer = $('version');
  footer.textContent = [`Build ${mine.build}`, mine.commit, mine.builtAt && `built ${formatBuilt(mine.builtAt)}`].filter(Boolean).join(' · ');
  if (server && (server.build !== mine.build || server.commit !== mine.commit)) {
    const reload = document.createElement('a');
    reload.href = '';
    reload.textContent = `Build ${server.build} is available. Tap to update.`;
    reload.addEventListener('click', (e) => {
      e.preventDefault();
      location.reload();
    });
    footer.append(' · ', reload);
  }
}

async function checkForNewVersion() {
  try {
    config = await (await fetch('/config')).json();
    renderVersion();
  } catch { /* offline; try again next time */ }
}

// ---------- the two sites ----------

// The same app runs as two sites (APP_MODE on the server, see SiteMode.cs), each at its own address:
//  - personal: tasks, notes, ideas, workouts, Settings (no projects at all);
//  - projects: the projects board, the leadership report, saved reports and its own Settings, with no tab bar.
// The server only has each site's own endpoints, so this only decides what to show. Each address keeps its
// own storage, so the site seen last time is the best guess until /config answers.
const SITE_KEY = 'kb_site';
let site = (() => { try { return localStorage.getItem(SITE_KEY) === 'projects' ? 'projects' : 'personal'; } catch { return 'personal'; } })();
const PROJECT_SCREENS = ['projects', 'project-page', 'report', 'reports', 'saved-report'];

function setSite(value) {
  site = value === 'projects' ? 'projects' : 'personal';
  try { localStorage.setItem(SITE_KEY, site); } catch { /* storage unavailable */ }
  document.documentElement.dataset.site = site;
  document.title = site === 'projects' ? 'TFAssist Projects' : 'TFAssist';
  $('tabbar').querySelector('[data-tab="projects"]').hidden = site !== 'projects';
  $('note-folders-box').hidden = site !== 'personal';
  $('saved-reports-box').hidden = site !== 'projects';
  $('work-categories-explain').textContent = site === 'projects'
    ? 'You pick one of these for every project. Removing one keeps the projects already in it.'
    : 'You pick one of these for every task you add in Work mode. Removing one keeps the tasks already in it.';
}

// A screen the site doesn't have goes to the site's first screen instead.
function siteHome(screen) {
  if (site === 'projects') return screen === 'settings' || PROJECT_SCREENS.includes(screen) ? null : '#projects';
  return PROJECT_SCREENS.includes(screen) ? '#' : null;
}

// ---------- screens ----------

// The screen is chosen by the URL hash, so the phone's back button moves between screens. The tab bar at
// the bottom opens the main ones (the projects site has none); the others have a back link to their tab:
//   (none) Tasks · #projects Projects · #notes Notes · #ideas Ideas · #workout Workouts · #tv TV guide · #settings Settings
//   #project/<id> a project's page (#project/new adds one) · #projects/archived archived projects
//   #report the leadership report
//   #reports Saved reports · #reports/<id> a saved report
//   #ideas All ideas · #idea/<id> an idea (#idea/new catches one) · #followup/<id> a follow-up email for a task
//   #notes All notes · #note/<id> a note (#note/new starts one)
//   #workout/config Config · #workout/<id> Edit workout
const SCREENS = ['app', 'projects', 'settings', 'project-page', 'report', 'reports', 'saved-report', 'ideas', 'idea', 'notes', 'note', 'tv', 'followup', 'workout', 'workout-config', 'workout-edit'];
const TABS = {
  app: { tab: 'tasks', title: 'Tasks' },
  projects: { tab: 'projects', title: 'Projects' },
  workout: { tab: 'workouts', title: 'Workouts' },
  settings: { tab: 'settings', title: 'Settings' },
  'project-page': { tab: 'projects', back: ['#projects', 'Projects'] },
  report: { tab: 'projects', back: ['#projects', 'Projects'] },
  reports: { tab: 'settings', back: ['#settings', 'Settings'] },
  ideas: { tab: 'ideas', title: 'Ideas' },
  idea: { tab: 'ideas', back: ['#ideas', 'Ideas'] },
  notes: { tab: 'notes', title: 'Notes' },
  note: { tab: 'notes', back: ['#notes', 'Notes'] },
  tv: { tab: 'tv', title: 'TV guide' },
  followup: { tab: 'tasks', back: ['#', 'Tasks'] },
  'saved-report': { tab: 'settings', back: ['#reports', 'Saved reports'] },
  'workout-config': { tab: 'workouts', back: ['#workout', 'Workouts'] },
  'workout-edit': { tab: 'workouts', back: ['#workout', 'Workouts'] },
};

// Your Google photo next to your name in Settings. It shows your initial until the photo loads, or if
// there is none (a session started before photos were kept).
function renderAvatar() {
  const user = config.user;
  const avatar = $('avatar');
  avatar.hidden = !user;
  if (!user) return;
  const who = user.name || user.email;
  $('account-name').textContent = who ?? 'Signed in with Google';
  // The email goes under the name, so you can tell which Google account it is.
  $('account-email').textContent = user.email ?? '';
  $('account-email').hidden = !user.name || !user.email;
  const key = user.picture ?? who ?? '';
  if (avatar.dataset.for === key) return;
  avatar.dataset.for = key;
  avatar.textContent = (who ?? '?').trim().charAt(0).toUpperCase();
  if (user.picture) {
    const img = new Image();
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('load', () => avatar.replaceChildren(img));
    img.src = user.picture;
  }
}

// Each device opens on the tab it was last on.
const TAB_KEY = 'kb_tab';
try {
  const lastTab = localStorage.getItem(TAB_KEY);
  if (!location.hash && ['#projects', '#workout', '#tv', '#settings'].includes(lastTab) && !(site === 'personal' && lastTab === '#projects'))
    history.replaceState(null, '', lastTab);
} catch { /* storage unavailable */ }

function route() {
  if (!signedIn) return;
  const hash = location.hash;
  const screen = hash === '#settings' ? 'settings'
    : hash === '#projects' || hash === '#projects/archived' ? 'projects'
    : hash === '#report' ? 'report'
    : hash === '#reports' ? 'reports'
    : hash.startsWith('#reports/') ? 'saved-report'
    : hash.startsWith('#project/') ? 'project-page'
    : hash === '#ideas' ? 'ideas'
    : hash.startsWith('#idea/') ? 'idea'
    : hash === '#notes' ? 'notes'
    : hash.startsWith('#note/') ? 'note'
    : hash === '#tv' ? 'tv'
    : hash.startsWith('#followup/') ? 'followup'
    : hash === '#workout' ? 'workout'
    : hash === '#workout/config' ? 'workout-config'
    : hash.startsWith('#workout/') ? 'workout-edit'
    : 'app';

  const home = siteHome(screen);
  if (home !== null) {
    history.replaceState(null, '', home === '#' ? location.pathname : home);
    return route();
  }

  for (const id of SCREENS) $(id).hidden = id !== screen;
  if (screen !== 'tv' && typeof stopLiveTv === 'function') stopLiveTv(); // tv.js
  const { tab, title } = TABS[screen];
  // The projects site has no tab bar, so its Settings has a way back to the board.
  const back = site === 'projects' && screen === 'settings' ? ['#projects', 'Projects'] : TABS[screen].back;
  $('title').hidden = !title;
  $('title').textContent = title ?? '';
  $('back').hidden = !back;
  if (back) [$('back').href, $('back-label').textContent] = back;
  $('open-config').hidden = screen !== 'workout';
  $('account').hidden = !config.authEnabled;
  $('tabbar').hidden = site === 'projects';
  $('open-settings').hidden = screen === 'settings';
  updateAskButton(screen); // assistant.js
  renderAvatar();
  if (title) try { localStorage.setItem(TAB_KEY, screen === 'projects' ? '#projects' : hash || '#'); } catch { /* storage unavailable */ }
  for (const a of $('tabbar').querySelectorAll('a')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  showError(null);
  window.scrollTo(0, 0);

  if (screen === 'app') {
    renderMode();
    // On open, init has just fetched the tasks; no need to ask again.
    if (freshTasks) render();
    else refresh();
    freshTasks = false;
  }
  else if (screen === 'projects') {
    showProjectsBoard();
    updateSavedReportsCount();
  }
  else if (screen === 'settings') {
    showSettings();
    if (site === 'projects') updateSavedReportsCount();
  }
  else if (screen === 'project-page') showProjectPage(hash.slice('#project/'.length));
  else if (screen === 'report') showReport();
  else if (screen === 'reports') showSavedReports();
  else if (screen === 'saved-report') showSavedReport(hash.slice('#reports/'.length));
  else if (screen === 'ideas') showIdeas();
  else if (screen === 'idea') showIdea(hash.slice('#idea/'.length));
  else if (screen === 'notes') showNotes();
  else if (screen === 'note') showNote(hash.slice('#note/'.length));
  else if (screen === 'tv') showTvGuide(); // tv.js
  else if (screen === 'followup') showFollowUp(hash.slice('#followup/'.length));
  else if (screen === 'workout') showWorkoutLog();
  else if (screen === 'workout-config') showWorkoutConfig();
  else showWorkoutEdit(hash.slice('#workout/'.length));
}

window.addEventListener('hashchange', route);

let freshTasks = false;

function start(tasksLoaded = false) {
  $('signin').hidden = true;
  signedIn = true;
  freshTasks = tasksLoaded;
  route();
  if (site === 'personal' && typeof startTicker === 'function') startTicker();
}

(async function init() {
  // Ask for the settings (which also say whether the session is still good) and the tasks at the
  // same time, rather than one after the other.
  setSite(site);
  const onTasksScreen = !location.hash && site === 'personal';
  const configRequest = fetch('/config');
  const tasksRequest = onTasksScreen ? fetch('/tasks').catch(() => null) : null;
  const settingsRequest = fetch('/settings').catch(() => null);

  // The other scripts (workouts, photos, tags) load after this one.
  if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));

  const saved = onTasksScreen && loadSavedTasks();
  if (saved) {
    // Its build number may be old, so leave that to the server's answer.
    config = { ...saved.config, version: undefined };
    tasks = applyPending(saved.tasks);
    settings = saved.settings ?? settings;
    $('assist-hint').hidden = !config.assistant;
    $('app').hidden = false;
    renderMode();
    render();
  }

  try {
    config = await (await configRequest).json();
    setSite(config.site);
    renderVersion();
    $('assist-hint').hidden = !config.assistant;
    // Earlier versions kept Google's token in localStorage; it is no longer used.
    try { localStorage.removeItem('kb_token'); } catch { /* storage unavailable */ }
    if (config.authEnabled && !config.googleClientId) throw new Error('Sign-in is enabled but GOOGLE_CLIENT_ID is not set on the server.');
    if (!config.signedIn) return showSignIn();

    const settingsRes = await settingsRequest;
    if (settingsRes?.ok) settings = await settingsRes.json();
    const res = await tasksRequest;
    if (res?.ok) tasks = applyPending(await res.json());
    start(!!res?.ok);
    flushOutbox();
  } catch (err) {
    renderVersion();
    showError(err);
  }
})();
