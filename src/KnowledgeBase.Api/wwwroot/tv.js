// The TV guide (#tv), opened from the glowing TV button on Notes. It shows what's on Detroit's antenna
// channels for the next five hours as a grid (channels down the left, time across, scroll sideways), and
// searches the next two days for a show. Listings come from GET /tv/now and GET /tv/search (Tv/ on the
// server); times are shown in Detroit time wherever the phone happens to be.
// Uses $, api and showError from app.js.

const TV_ZONE = 'America/Detroit';
const TV_HOURS = 5;
const TV_SLOT_MINUTES = 5; // one grid column; a 30-minute show spans six
const TV_SUBS_KEY = 'kb_tv_subchannels';

const tvTime = (iso) => new Date(iso).toLocaleTimeString('en-US', { timeZone: TV_ZONE, hour: 'numeric', minute: '2-digit' });
const tvDayKey = (date) => date.toLocaleDateString('en-CA', { timeZone: TV_ZONE });
const tvDay = (date) => date.toLocaleDateString('en-US', { timeZone: TV_ZONE, weekday: 'short', month: 'short', day: 'numeric' });
const isSubchannel = (channel) => !/^\d+(\.1)?$/.test(channel.number);

function tvShowSubchannels() {
  try { return localStorage.getItem(TV_SUBS_KEY) !== 'off'; } catch { return true; }
}

function tvStatus(text) {
  $('tv-status').textContent = text ?? '';
  $('tv-status').hidden = !text;
}

let tvGuide = null; // the last GET /tv/now answer

async function showTvGuide() {
  $('tv-subchannels').checked = tvShowSubchannels();
  $('tv-results').hidden = true;
  $('tv-now').hidden = false;
  $('tv-query').value = '';
  if (tvGuide) renderTvGrid();
  else tvStatus('Loading the listings…');
  try {
    tvGuide = await api(`/tv/now?hours=${TV_HOURS}`);
    tvStatus(null);
    renderTvGrid();
  } catch (err) {
    tvStatus(null);
    showError(err);
  }
}

function renderTvGrid() {
  if (!tvGuide) return;
  const showSubs = $('tv-subchannels').checked;
  // The grid starts at the half hour that's on now.
  const now = new Date();
  const start = new Date(now);
  start.setMinutes(now.getMinutes() < 30 ? 0 : 30, 0, 0);
  const end = new Date(start.getTime() + TV_HOURS * 3600_000);
  const slots = (TV_HOURS * 60) / TV_SLOT_MINUTES;
  const slotOf = (date) => Math.round((date - start) / 60_000 / TV_SLOT_MINUTES);

  $('tv-now-heading').textContent = `On now through ${tvTime(end)}`;
  $('tv-now-sub').textContent = `${tvDay(now)} · Detroit antenna · times ET`;

  const grid = $('tv-grid');
  grid.style.setProperty('--tv-slots', slots);
  const cells = [];
  const cell = (className, row, col, span) => {
    const div = document.createElement('div');
    div.className = className;
    div.style.gridRow = row;
    div.style.gridColumn = `${col} / span ${span}`;
    cells.push(div);
    return div;
  };

  // The time ruler: one label each half hour.
  cell('tv-corner', 1, 1, 1);
  for (let i = 0; i < TV_HOURS * 2; i++) {
    const at = new Date(start.getTime() + i * 30 * 60_000);
    const label = cell(`tv-ruler${i === 0 ? ' is-now' : ''}`, 1, 2 + i * 6, 6);
    label.textContent = tvTime(at).replace(/ [AP]M$/, '');
  }

  const channels = tvGuide.channels.filter((c) => showSubs || !isSubchannel(c));
  const byChannel = Map.groupBy ? Map.groupBy(tvGuide.airings, (a) => a.channelId)
    : tvGuide.airings.reduce((m, a) => m.set(a.channelId, [...(m.get(a.channelId) ?? []), a]), new Map());
  channels.forEach((channel, index) => {
    const row = index + 2;
    const name = cell(`tv-channel${isSubchannel(channel) ? ' is-sub' : ''}`, row, 1, 1);
    const number = document.createElement('b');
    number.textContent = channel.number;
    const call = document.createElement('span');
    call.textContent = [channel.callSign, channel.network].filter(Boolean).join(' ');
    name.append(number, call);

    for (const airing of byChannel.get(channel.id) ?? []) {
      const from = Math.max(0, slotOf(new Date(airing.start)));
      const to = Math.min(slots, slotOf(new Date(airing.end)));
      if (to <= from) continue;
      const onNow = new Date(airing.start) <= now && now < new Date(airing.end);
      const show = cell(`tv-show${onNow ? ' is-on' : ''}`, row, 2 + from, to - from);
      show.title = `${airing.title}${airing.episode ? ` · ${airing.episode}` : ''}\n${tvTime(airing.start)} – ${tvTime(airing.end)}`;
      const title = document.createElement('b');
      title.textContent = airing.title;
      if (airing.isLive) title.append(tvBadge('LIVE', 'tv-live'));
      else if (airing.isNew) title.append(tvBadge('NEW', 'tv-new'));
      const sub = document.createElement('span');
      sub.textContent = airing.episode ?? (airing.year ? String(airing.year) : '');
      show.append(title, sub);
    }
  });
  grid.replaceChildren(...cells);
  if (!channels.length) tvStatus('No listings came back for these hours.');
}

function tvBadge(text, className) {
  const badge = document.createElement('i');
  badge.className = className;
  badge.textContent = text;
  return badge;
}

async function searchTv(query) {
  showError(null);
  $('tv-now').hidden = true;
  $('tv-results').hidden = false;
  $('tv-results-count').textContent = 'Searching the next 2 days…';
  $('tv-results-list').replaceChildren();
  try {
    const found = await api(`/tv/search?q=${encodeURIComponent(query)}`);
    renderTvResults(found);
  } catch (err) {
    $('tv-results-count').textContent = 'Search didn\'t work';
    showError(err);
  }
}

function renderTvResults(found) {
  const channels = new Map(found.channels.map((c) => [c.id, c]));
  const n = found.airings.length;
  $('tv-results-count').textContent = n === 0 ? 'Nothing in the next 2 days'
    : `${n} ${n === 1 ? 'showing' : 'showings'} in the next 2 days`;
  const today = tvDayKey(new Date());
  const tomorrow = tvDayKey(new Date(Date.now() + 24 * 3600_000));
  const rows = [];
  let day = null;
  for (const airing of found.airings) {
    const at = new Date(airing.start);
    const key = tvDayKey(at);
    if (key !== day) {
      day = key;
      const heading = document.createElement('h3');
      heading.className = 'tv-day';
      heading.textContent = `${key === today ? 'Today · ' : key === tomorrow ? 'Tomorrow · ' : ''}${tvDay(at)}`;
      rows.push(heading);
    }
    const channel = channels.get(airing.channelId);
    const row = document.createElement('div');
    row.className = 'tv-result';
    const time = document.createElement('time');
    time.dateTime = airing.start;
    time.textContent = tvTime(airing.start);
    const title = document.createElement('div');
    title.className = 'tv-result-title';
    title.textContent = airing.title;
    if (airing.isLive) title.append(tvBadge('LIVE', 'tv-live'));
    else if (airing.isNew) title.append(tvBadge('NEW', 'tv-new'));
    const meta = document.createElement('div');
    meta.className = 'tv-result-meta';
    meta.textContent = [
      channel ? [channel.number, channel.callSign, channel.network].filter(Boolean).join(' ') : '',
      airing.episode ? `“${airing.episode}”` : (airing.year ? String(airing.year) : ''),
      `until ${tvTime(airing.end)}`,
    ].filter(Boolean).join(' · ');
    row.append(time, title, meta);
    rows.push(row);
  }
  $('tv-results-list').replaceChildren(...rows);
}

$('tv-search').addEventListener('submit', (e) => {
  e.preventDefault();
  const query = $('tv-query').value.trim();
  if (query.length < 2) {
    showError(new Error('Type at least two letters of the show\'s name.'));
    return;
  }
  $('tv-query').blur(); // put the phone's keyboard away so the results show
  searchTv(query);
});

$('tv-clear').addEventListener('click', (e) => {
  e.preventDefault();
  showTvGuide();
});

$('tv-subchannels').addEventListener('change', () => {
  try { localStorage.setItem(TV_SUBS_KEY, $('tv-subchannels').checked ? 'on' : 'off'); } catch { /* storage unavailable */ }
  renderTvGrid();
});
