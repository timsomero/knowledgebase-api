// The Projects board (Projects in the top switch): a tile per long-running work project, and each
// project's page (#project/<id>, or #project/new to add one) holding everything about it: its details,
// edited in place, health, notes and the activity log. Archived projects leave the board for
// their own list (#projects/archived), where each can be opened and restored.
// Uses $, api, showError, showToast, settings and shortName from app.js, and setStatus from workouts.js.

let projects = []; // every project, archived ones too

const isArchived = (project) => !!project.archivedAt;
// The projects on the board (and offered for the leadership report).
const boardProjects = () => projects.filter((p) => !isArchived(p));
const showingArchived = () => location.hash === '#projects/archived';
let pageProjectId = null; // the project its page shows; null while adding one

const HEALTH_NAME = { on_track: 'On track', needs_attention: 'Needs attention', blocked: 'Blocked' };
// A project not updated for this many days fades on the board.
const STALE_DAYS = 14;

const daysSince = (iso) => Math.floor((Date.now() - new Date(iso)) / 86400000);

// When a project was last updated: an edit or a line in its log.
const lastActivity = (project) => Math.max(new Date(project.updatedAt), new Date(project.createdAt), ...project.log.map((e) => new Date(e.at)));
// Calendar days since then on this device: 0 today, 1 yesterday.
const daysSinceActivity = (project) => Math.max(0, Math.round((new Date().setHours(0, 0, 0, 0) - new Date(lastActivity(project)).setHours(0, 0, 0, 0)) / 86400000));
const isStale = (project) => daysSinceActivity(project) >= STALE_DAYS;
// From this many days the last-updated square turns yellow, as a task's does.
const QUIET_PROJECT_DAYS = 7;

// The square in a tile's top right corner: a check for "Updated today", else the days since last activity.
function updatedBadge(project) {
  const days = daysSinceActivity(project);
  const badge = document.createElement('span');
  badge.className = `tile-updated${days === 0 ? ' is-today' : days >= QUIET_PROJECT_DAYS ? ' is-quiet' : ''}`;
  if (days === 0) {
    badge.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>Updated today';
    badge.title = 'Updated today';
  } else {
    badge.innerHTML = `Updated<b>${days}d</b>`;
    badge.title = days === 1 ? 'Last updated yesterday' : `Last updated ${days} days ago`;
  }
  return badge;
}

function formatTarget(date, withDay = true) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, withDay ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', year: 'numeric' });
}

// "Today 9:40 AM", "Yesterday 4:05 PM", or "Oct 11" (with the year when it isn't this year).
function formatWhen(iso) {
  const at = new Date(iso);
  const time = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Yesterday ${time}`;
  return at.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: at.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}

function healthBadge(health, label = HEALTH_NAME[health]) {
  const span = document.createElement('span');
  span.className = `health ${health}`;
  const dot = document.createElement('span');
  dot.className = `dot ${health}`;
  span.append(dot, label);
  return span;
}

// Web addresses in text you typed: "https://…", "http://…" or "www.…", without trailing punctuation
// (a closing bracket stays when the address has its opening one, as in Wikipedia links).
const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;

function findLinks(text) {
  return [...(text ?? '').matchAll(URL_PATTERN)].map((m) => {
    let url = m[0].replace(/[.,;:!?'"]+$/, '');
    while (/[)\]}]$/.test(url) && (url.match(/[([{]/g) ?? []).length < (url.match(/[)\]}]/g) ?? []).length) url = url.slice(0, -1);
    return { url, index: m.index, href: url.startsWith('www.') ? `https://${url}` : url };
  });
}

function linkTo(href, text) {
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.textContent = text;
  return a;
}

// The text as nodes, with each web address a link that opens in a new tab.
function linkified(text) {
  const nodes = [];
  let at = 0;
  for (const link of findLinks(text)) {
    if (link.index > at) nodes.push(text.slice(at, link.index));
    nodes.push(linkTo(link.href, link.url));
    at = link.index + link.url.length;
  }
  if (at < text.length) nodes.push(text.slice(at));
  return nodes;
}

// "sharepoint.com/…/CV-plan": the site and the last part of the address, short enough for a phone.
function shortLink(href) {
  try {
    const u = new URL(href);
    const host = u.hostname.replace(/^www\./, '');
    const parts = u.pathname.split('/').filter(Boolean);
    const last = decodeURIComponent(parts.at(-1) ?? '');
    if (!last) return host;
    return `${host}/${parts.length > 1 ? '…/' : ''}${last.length > 32 ? `${last.slice(0, 31)}…` : last}`;
  } catch {
    return href;
  }
}

// The links in the notes, also listed under them as buttons, under a "Links" label.
function renderNotesLinks() {
  const seen = new Set();
  const links = findLinks($('page-notes').value).filter((l) => !seen.has(l.href) && seen.add(l.href));
  $('page-notes-links-box').hidden = links.length === 0;
  $('page-notes-links').replaceChildren(...links.map((l) => {
    const li = document.createElement('li');
    const a = linkTo(l.href, shortLink(l.href));
    a.title = l.href;
    li.append(a);
    return li;
  }));
}

// Notes read as text with live links; tapping the text, or moving to it (Tab), turns them back into the box to type in,
// and leaving the box shows the text again. Empty notes go straight to the box.
function showNotesView() {
  const notes = $('page-notes').value;
  const reading = notes.trim().length > 0;
  $('page-notes-view').replaceChildren(...linkified(notes));
  $('page-notes-view').hidden = !reading;
  $('page-notes').hidden = reading;
}

function editNotes() {
  const box = $('page-notes');
  $('page-notes-view').hidden = true;
  box.hidden = false;
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
}

$('page-notes-view').addEventListener('click', (e) => {
  if (e.target.closest('a')) return; // a link opens; anywhere else edits
  editNotes();
});
// Focus lands on the text itself only (a link takes its own focus), so tabbing in or tapping text edits.
$('page-notes-view').addEventListener('focus', editNotes);
// A link opens without first taking the text into editing (Safari gives the focus to the text, not the link).
const keepLinkFocus = (e) => { if (e.target.closest('a')) e.preventDefault(); };
$('page-notes-view').addEventListener('mousedown', keepLinkFocus);

// Links and references: like the notes, read as text with live links until you tap or tab into it to type.
function showLinksView() {
  const text = $('page-links').value;
  const reading = text.trim().length > 0;
  $('page-links-view').replaceChildren(...linkified(text));
  $('page-links-view').hidden = !reading;
  $('page-links').hidden = reading;
}

function editLinks() {
  const box = $('page-links');
  $('page-links-view').hidden = true;
  box.hidden = false;
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
}

$('page-links-view').addEventListener('click', (e) => {
  if (e.target.closest('a')) return;
  editLinks();
});
$('page-links-view').addEventListener('focus', editLinks);
$('page-links-view').addEventListener('mousedown', keepLinkFocus);

async function loadProjects() {
  projects = applyPending(await api('/projects'), 'projects');
}

// ---------- the board ----------

async function showProjectsBoard() {
  renderBoard();
  try {
    await loadProjects();
    renderBoard();
  } catch (err) {
    showError(err);
  }
}

// Blocked first, then the ones needing attention or not updated lately, then the rest; bigger first.
function boardOrder(list) {
  const rank = (p) => (p.health === 'blocked' ? 0 : p.health === 'needs_attention' || isStale(p) ? 1 : 2);
  const order = { large: 0, medium: 1, small: 2 };
  return [...list].sort((a, b) => rank(a) - rank(b) || order[a.size] - order[b.size] || a.name.localeCompare(b.name));
}

function renderBoard() {
  const archivedView = showingArchived();
  const onBoard = boardProjects();
  const archived = projects.filter(isArchived);
  for (const id of ['new-project-link', 'open-report', 'open-saved-reports']) $(id).hidden = archivedView;
  $('board-link').hidden = !archivedView;
  $('archived-explain').hidden = !archivedView || archived.length === 0;
  if (archivedView) {
    // Most recently archived first.
    const list = [...archived].sort((a, b) => new Date(b.archivedAt) - new Date(a.archivedAt));
    $('project-tiles').replaceChildren(...list.map(renderArchivedTile));
    $('projects-count').textContent = 'Archived projects';
  } else {
    $('project-tiles').replaceChildren(...boardOrder(onBoard).map(renderTile));
    $('projects-count').textContent = `${onBoard.length} project${onBoard.length === 1 ? '' : 's'}`;
  }
  $('no-projects').hidden = archivedView || onBoard.length > 0;
  $('no-archived').hidden = !archivedView || archived.length > 0;
  $('open-archived').hidden = archivedView || archived.length === 0;
  $('archived-count').textContent = archived.length;
}

// "Archived Nov 12" (with the year when it isn't this year).
function archivedOn(project) {
  const at = new Date(project.archivedAt);
  return `Archived ${at.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: at.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })}`;
}

// An archived project's tile: grey, with when it was archived; opening it offers Restore.
function renderArchivedTile(project) {
  const tile = document.createElement('a');
  tile.href = `#project/${project.id}`;
  tile.className = 'project-tile is-archived';
  const top = document.createElement('span');
  const name = document.createElement('span');
  name.className = 'project-name';
  name.textContent = project.name;
  const category = document.createElement('span');
  category.className = 'project-category';
  category.textContent = project.category;
  const note = document.createElement('span');
  note.className = 'project-note own-line';
  note.textContent = archivedOn(project);
  top.append(name, category, note);
  const bottom = document.createElement('span');
  bottom.className = 'project-row';
  bottom.textContent = 'Restore ›';
  tile.append(top, bottom);
  return tile;
}

// The tile's one extra line: the target date, else when you last wrote in its log. (How long since the last
// update is in the tile's corner square.)
function tileNote(project) {
  if (project.targetDate) return `Target ${formatTarget(project.targetDate, false)}`;
  const last = project.log.filter((e) => !e.auto).at(-1);
  if (!last) return '';
  const days = daysSince(last.at);
  return `Last note ${days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`}`;
}

function renderTile(project) {
  const tile = document.createElement('a');
  tile.href = `#project/${project.id}`;
  tile.className = `project-tile ${project.size} ${project.health}`;
  tile.classList.toggle('is-stale', isStale(project));

  const top = document.createElement('span');
  const name = document.createElement('span');
  name.className = 'project-name';
  name.textContent = project.name;
  const category = document.createElement('span');
  category.className = 'project-category';
  category.textContent = project.category;
  top.append(name, category);

  // Every tile is half the width of the board, so the note gets its own full-width line under the name, category
  // and last-updated square.
  const note = document.createElement('span');
  note.className = 'project-note own-line';
  note.textContent = tileNote(project);

  // A blocked project shows what it is waiting on.
  const reason = project.health === 'blocked' && project.blockedReason?.trim();
  const blocked = document.createElement('span');
  blocked.className = 'tile-blocked own-line';
  if (reason) blocked.textContent = reason;

  const bottom = document.createElement('span');
  bottom.className = 'project-row';
  bottom.append(healthBadge(project.health, project.health === 'needs_attention' ? 'Attention' : HEALTH_NAME[project.health]));
  // The same blue check as on the report screen when the project has an executive update for the slide.
  if (project.executiveUpdate?.trim()) {
    const exec = document.createElement('span');
    exec.className = 'tile-exec';
    exec.title = 'Has an executive update';
    exec.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
    exec.append('Exec update');
    bottom.append(exec);
  }

  const head = document.createElement('span');
  head.className = 'tile-head';
  head.append(top, updatedBadge(project));
  const upper = document.createElement('span');
  upper.append(head);
  if (note.textContent) upper.append(note);
  if (reason) upper.append(blocked);
  tile.append(upper, bottom);
  return tile;
}

// ---------- a project's page (#project/<id>, #project/new) ----------

async function showProjectPage(id) {
  const adding = id === 'new';
  pageProjectId = adding ? null : id;
  $('page-notes-status').textContent = '';
  $('page-links-status').textContent = '';
  setStatus($('page-status'), '');
  $('project-page').classList.toggle('is-new', adding);
  $('page-create').hidden = !adding;
  $('page-existing').hidden = adding;
  if (adding) {
    fillDetails(null);
    $('project-details').elements.name.focus();
    return;
  }
  renderProjectPage(true);
  try {
    await loadProjects();
  } catch (err) {
    return showError(err);
  }
  if (!projects.some((p) => p.id === id)) {
    showError(new Error('That project was removed.'));
    return;
  }
  renderProjectPage(true);
}

// The name, category, size, target date, goal and executive update at the top of the page.
function fillDetails(project) {
  const f = $('project-details').elements;
  f.name.value = project?.name ?? '';
  const categories = [...settings.workCategories];
  if (project && !categories.includes(project.category)) categories.push(project.category);
  f.category.replaceChildren(new Option('Choose…', ''), ...categories.map((c) => new Option(shortName(c), c)));
  f.category.value = project?.category ?? '';
  f.size.value = project?.size ?? 'medium';
  f.targetDate.value = project?.targetDate ?? '';
  f.goal.value = project?.goal ?? '';
  f.executiveUpdate.value = project?.executiveUpdate ?? '';
}

// `fresh` also refills the fields you type in; otherwise they are left alone so typing isn't interrupted.
function renderProjectPage(fresh = false) {
  const project = projects.find((p) => p.id === pageProjectId);
  $('project-page').classList.toggle('is-loading', !project);
  if (!project) return;
  const archived = isArchived(project);
  $('page-archived').hidden = !archived;
  if (archived) $('page-archived-when').textContent = archivedOn(project);
  $('page-archive').hidden = archived;
  // An archived project's page goes back to the archived list.
  $('back').href = archived ? '#projects/archived' : '#projects';
  $('back-label').textContent = archived ? 'Archived' : 'Projects';
  if (fresh) {
    fillDetails(project);
    $('page-notes').value = project.notes ?? '';
    renderNotesLinks();
    showNotesView();
    $('page-links').value = project.links ?? '';
    showLinksView();
  }

  const days = daysSinceActivity(project);
  $('page-checked').textContent = days === 0 ? 'Updated today' : days === 1 ? 'Last updated yesterday' : `Last updated ${days} days ago`;
  $('page-checked').classList.toggle('is-stale', isStale(project));
  for (const b of $('page-health').querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.value === project.health));
  // The blocked reason shows only while the project is Blocked; it is kept if the health changes.
  $('page-blocked-field').hidden = project.health !== 'blocked';
  if (fresh || document.activeElement !== $('page-blocked-reason')) $('page-blocked-reason').value = project.blockedReason ?? '';

  $('activity-log').replaceChildren(...[...project.log].reverse().map((entry) => {
    const li = document.createElement('li');
    li.classList.toggle('auto', entry.auto);
    const when = document.createElement('span');
    when.className = 'log-when';
    when.textContent = formatWhen(entry.at);
    const text = document.createElement('span');
    text.className = 'log-text';
    text.append(...linkified(entry.text));
    li.append(when, text);
    if (!entry.auto) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'log-remove';
      remove.textContent = '×';
      remove.setAttribute('aria-label', 'Delete this entry');
      remove.addEventListener('click', async () => {
        if (!confirm('Delete this entry from the log?')) return;
        try {
          replaceProject((await saveItem('projects', 'DELETE', `/projects/${project.id}/log/${entry.id}`, undefined, project)).item);
        } catch (err) {
          showToast(err.message, 'warn');
        }
      });
      li.append(remove);
    }
    return li;
  }));
}

function replaceProject(updated) {
  projects = projects.map((p) => (p.id === updated.id ? updated : p));
  if (pageProjectId === updated.id) renderProjectPage();
}

// An existing project's details save as soon as one changes (the name when you leave the box).
// False when it couldn't be saved.
async function saveDetail(field, value) {
  const project = projects.find((p) => p.id === pageProjectId);
  if (!project || (project[field] ?? '') === (value ?? '')) return true;
  const status = $('page-status');
  if (field === 'name' && !value) {
    $('project-details').elements.name.value = project.name;
    setStatus(status, 'A project needs a name.', true);
    return false;
  }
  try {
    // Saved as you go, so no screen flash (that is for buttons).
    replaceProject((await saveItem('projects', 'PATCH', `/projects/${project.id}`, { [field]: value }, project, { quiet: true })).item);
    setStatus(status, 'Saved.');
    return true;
  } catch (err) {
    setStatus(status, err.message, true);
    return false;
  }
}

{
  const f = $('project-details').elements;
  f.name.addEventListener('input', () => setStatus($('page-status'), ''));
  f.name.addEventListener('change', () => saveDetail('name', f.name.value.trim()));
  f.category.addEventListener('change', () => saveDetail('category', f.category.value));
  f.size.addEventListener('change', () => saveDetail('size', f.size.value));
  f.targetDate.addEventListener('change', () => saveDetail('targetDate', f.targetDate.value || null));
  f.goal.addEventListener('change', () => saveDetail('goal', f.goal.value.trim() || null));
  // Kept as written (line breaks too); only trailing blank lines are dropped.
  f.executiveUpdate.addEventListener('change', () => saveDetail('executiveUpdate', f.executiveUpdate.value.trimEnd() || null));
}

// Enter in the name box: adds a new project, or just finishes editing an existing one's name.
$('project-details').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  if (pageProjectId) return f.name.blur();
  const status = $('page-status');
  const body = { name: f.name.value.trim(), category: f.category.value, size: f.size.value, targetDate: f.targetDate.value || null, goal: f.goal.value.trim() || null, executiveUpdate: f.executiveUpdate.value.trimEnd() || null };
  if (!body.name) return setStatus(status, 'Give the project a name.', true);
  if (!body.category) return setStatus(status, 'Choose a work category.', true);
  const create = $('page-create');
  create.disabled = true;
  try {
    const created = await api('/projects', { method: 'POST', body: JSON.stringify(body) });
    projects = [...projects, created];
    // Replace #project/new, so Back goes to the board rather than to a blank form.
    location.replace(`#project/${created.id}`);
  } catch (err) {
    setStatus(status, err.message, true);
  } finally {
    create.disabled = false;
  }
});

$('page-health').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || !pageProjectId || b.getAttribute('aria-checked') === 'true') return;
  try {
    const project = projects.find((p) => p.id === pageProjectId);
    replaceProject((await saveItem('projects', 'PATCH', `/projects/${pageProjectId}`, { health: b.dataset.value }, project)).item);
    if (b.dataset.value === 'blocked') $('page-blocked-reason').focus();
  } catch (err) {
    showToast(err.message, 'warn');
  }
});

// Archive and Restore: no "are you sure?", since either can be undone from the project's page.
async function setArchived(archive) {
  const project = projects.find((p) => p.id === pageProjectId);
  if (!project) return;
  try {
    const { item, queued } = await saveItem('projects', 'POST', `/projects/${project.id}/${archive ? 'archive' : 'restore'}`, undefined, project);
    replaceProject(item);
    const done = archive ? `Archived ${project.name}.` : `Restored ${project.name} to the board.`;
    showToast(queued ? `${done} It will sync when you're back online.` : done);
    if (archive) location.hash = '#projects';
    else window.scrollTo(0, 0);
  } catch (err) {
    showToast(err.message, 'warn');
  }
}
$('page-archive').addEventListener('click', () => setArchived(true));
$('page-restore').addEventListener('click', () => setArchived(false));

$('page-delete').addEventListener('click', async () => {
  const project = projects.find((p) => p.id === pageProjectId);
  if (!project || !confirm(`Delete ${project.name}? Its notes and activity go with it.`)) return;
  try {
    await sendOrQueue('DELETE', `/projects/${project.id}`);
    projects = projects.filter((p) => p.id !== project.id);
    location.hash = '#projects';
    showToast(`Deleted ${project.name}.`);
  } catch (err) {
    showToast(err.message, 'warn');
  }
});

// A line you wrote, added to the project's activity (kept for later when offline, outbox.js).
async function addProjectLog(text) {
  const project = projects.find((p) => p.id === pageProjectId);
  return (await saveItem('projects', 'POST', `/projects/${pageProjectId}/log`, { text, id: crypto.randomUUID() }, project)).item;
}

// Notes save by themselves a moment after you stop typing, and when you leave the box.
// False when they couldn't be saved.
let notesTimer = null;
async function saveNotes() {
  clearTimeout(notesTimer);
  const project = projects.find((p) => p.id === pageProjectId);
  const notes = $('page-notes').value;
  if (!project || (project.notes ?? '') === notes.trimEnd()) return true;
  $('page-notes-status').textContent = 'Saving…';
  try {
    const { item, queued } = await saveItem('projects', 'PATCH', `/projects/${project.id}`, { notes: notes || null }, project, { quiet: true });
    replaceProject(item);
    $('page-notes-status').textContent = queued ? 'Saved on this device' : 'Saved';
    return true;
  } catch (err) {
    $('page-notes-status').textContent = `Not saved: ${err.message}`;
    return false;
  }
}
$('page-notes').addEventListener('input', () => {
  renderNotesLinks();
  clearTimeout(notesTimer);
  $('page-notes-status').textContent = '';
  notesTimer = setTimeout(saveNotes, 1000);
});
$('page-notes').addEventListener('blur', () => {
  showNotesView();
  saveNotes();
});

// Links and references save the same way as the notes.
let linksTimer = null;
async function saveLinks() {
  clearTimeout(linksTimer);
  const project = projects.find((p) => p.id === pageProjectId);
  const links = $('page-links').value;
  if (!project || (project.links ?? '') === links.trimEnd()) return true;
  $('page-links-status').textContent = 'Saving…';
  try {
    const { item, queued } = await saveItem('projects', 'PATCH', `/projects/${project.id}`, { links: links || null }, project, { quiet: true });
    replaceProject(item);
    $('page-links-status').textContent = queued ? 'Saved on this device' : 'Saved';
    return true;
  } catch (err) {
    $('page-links-status').textContent = `Not saved: ${err.message}`;
    return false;
  }
}
$('page-links').addEventListener('input', () => {
  clearTimeout(linksTimer);
  $('page-links-status').textContent = '';
  linksTimer = setTimeout(saveLinks, 1000);
});
$('page-links').addEventListener('blur', () => {
  showLinksView();
  saveLinks();
});

$('activity-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = e.target.elements.text;
  const text = input.value.trim();
  if (!text || !pageProjectId) return;
  const button = e.target.querySelector('button');
  button.disabled = true;
  try {
    replaceProject(await addProjectLog(text));
    input.value = '';
  } catch (err) {
    showToast(err.message, 'warn');
  } finally {
    button.disabled = false;
  }
});

// Save (one under the links, one at the bottom): saves whatever isn't saved yet (a name, goal, executive
// update, notes or links still being typed, text left in the Activity box) and goes back to the board. Anything that fails to save keeps you on the page with its message.
$('page-blocked-reason').addEventListener('change', (e) => saveDetail('blockedReason', e.target.value.trim() || null));
async function saveAndClose(done) {
  if (!pageProjectId) return;
  done.disabled = true;
  try {
    const f = $('project-details').elements;
    const saved = await saveDetail('name', f.name.value.trim()) && await saveDetail('goal', f.goal.value.trim() || null)
      && await saveDetail('executiveUpdate', f.executiveUpdate.value.trimEnd() || null)
      && await saveDetail('blockedReason', $('page-blocked-reason').value.trim() || null) && await saveNotes() && await saveLinks();
    if (!saved) return;
    const entry = $('activity-form').elements.text;
    const text = entry.value.trim();
    if (text) {
      replaceProject(await addProjectLog(text));
      entry.value = '';
    }
    // The saves above are quiet (they also happen as you type), and there may be nothing left to save, so
    // the button flashes once here: every Save tap shows it worked.
    flashSaved();
    location.hash = isArchived(projects.find((p) => p.id === pageProjectId) ?? {}) ? '#projects/archived' : '#projects';
  } catch (err) {
    showToast(err.message, 'warn');
  } finally {
    done.disabled = false;
  }
}
$('page-done').addEventListener('click', () => saveAndClose($('page-done')));
$('page-save-top').addEventListener('click', () => saveAndClose($('page-save-top')));

// Changes made offline have synced: show the board as the server now has it.
window.addEventListener('outbox-synced', () => { if (!$('projects').hidden) showProjectsBoard(); });
