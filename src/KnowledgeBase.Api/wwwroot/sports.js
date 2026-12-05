// The score ticker: a thin strip under the header that slowly scrolls the Pistons', Red Wings' and Lions'
// last results, any game being played and their next games. It comes from GET /sports/ticker (Sports/ on
// the server, which keeps ESPN's schedules so they aren't asked for on every open) and is refreshed every
// few minutes while the app is open. When there's nothing to show, or the scores can't be had, the strip
// is hidden. Tap it to pause. Times are Detroit time.
// Uses $ from app.js.

const SPORTS_ZONE = 'America/Detroit';
const SPORTS_REFRESH_MS = 5 * 60 * 1000;
const SPORTS_SPEED = 40; // pixels a second

let sportsTimer = null;
let sportsLast = '';
let sportsWired = false;

const sportsDay = (d) => d.toLocaleDateString('en-CA', { timeZone: SPORTS_ZONE });
const sportsEsc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function sportsWhen(iso, upcoming) {
  const at = new Date(iso);
  const now = new Date();
  const days = Math.round((new Date(sportsDay(at)) - new Date(sportsDay(now))) / 86400000);
  const time = at.toLocaleTimeString('en-US', { timeZone: SPORTS_ZONE, hour: 'numeric', minute: '2-digit' }).replace(':00', '');
  if (upcoming) {
    if (days <= 0) {
      const hour = Number(at.toLocaleString('en-US', { timeZone: SPORTS_ZONE, hour: 'numeric', hourCycle: 'h23' }));
      return `${hour >= 17 ? 'Tonight' : 'Today'} ${time}`;
    }
    if (days === 1) return `Tomorrow ${time}`;
    if (days < 7) return `${at.toLocaleDateString('en-US', { timeZone: SPORTS_ZONE, weekday: 'short' })} ${time}`;
    return at.toLocaleDateString('en-US', { timeZone: SPORTS_ZONE, month: 'short', day: 'numeric' });
  }
  if (days === 0) return 'Today';
  if (days === -1) return 'Yesterday';
  if (days > -7) return at.toLocaleDateString('en-US', { timeZone: SPORTS_ZONE, weekday: 'short' });
  return at.toLocaleDateString('en-US', { timeZone: SPORTS_ZONE, month: 'short', day: 'numeric' });
}

function sportsGameHtml(g) {
  const opp = `<span class="tk-opp">${g.home ? 'vs' : '@'} ${sportsEsc(g.opponent)}</span>`;
  const scores = g.score != null && g.opponentScore != null ? `${g.score}–${g.opponentScore}` : '';
  if (g.state === 'in')
    return `<span class="tk-game tk-live"><span class="tk-dot" aria-hidden="true"></span><b>LIVE</b> ${scores} ${opp} <span class="tk-when">${sportsEsc(g.detail ?? '')}</span></span>`;
  if (g.state === 'post') {
    const mark = g.won === true ? '<b class="tk-w">W</b>' : g.won === false ? '<b class="tk-l">L</b>' : '';
    const extra = g.detail && g.detail !== 'Final' ? ` <span class="tk-when">${sportsEsc(g.detail.replace(/^Final\//, ''))}</span>` : '';
    return `<span class="tk-game">${mark} ${scores} ${opp}${extra} <span class="tk-when">${sportsWhen(g.start, false)}</span></span>`;
  }
  return `<span class="tk-game tk-next"><span class="tk-when">${sportsWhen(g.start, true)}</span> ${opp}</span>`;
}

function sportsRender(data) {
  const strip = $('ticker');
  const games = data?.games ?? [];
  if (!games.length) { strip.hidden = true; sportsLast = ''; return; }
  const groups = (data.teams ?? [])
    .map((t) => ({ t, games: games.filter((g) => g.team === t.key) }))
    .filter((x) => x.games.length)
    .map((x) => `<span class="tk-team"><span class="tk-bolt" aria-hidden="true"></span><b class="tk-name">${sportsEsc(x.t.name)}</b>${x.games.map(sportsGameHtml).join('<span class="tk-sep" aria-hidden="true">·</span>')}</span>`)
    .join('');
  if (groups === sportsLast && !strip.hidden) return; // nothing changed: don't restart the scroll
  sportsLast = groups;
  const track = $('ticker-track');
  // Two copies side by side, so sliding one width to the left loops without a jump.
  track.innerHTML = `<span class="tk-run">${groups}</span><span class="tk-run" aria-hidden="true">${groups}</span>`;
  strip.hidden = false;
  const width = track.firstElementChild.getBoundingClientRect().width;
  track.style.setProperty('--tk-duration', `${Math.max(20, width / SPORTS_SPEED)}s`);
  track.style.animation = 'none';
  void track.offsetWidth; // restart the scroll from the start
  track.style.animation = '';
}

async function sportsRefresh() {
  if (document.hidden) return;
  try {
    const res = await fetch('/sports/ticker');
    if (!res.ok) throw new Error(String(res.status));
    sportsRender(await res.json());
  } catch {
    $('ticker').hidden = true; // fail quietly
    sportsLast = '';
  }
}

function startTicker() {
  if (sportsTimer) return;
  if (!sportsWired) {
    sportsWired = true;
    $('ticker').addEventListener('click', () => $('ticker').classList.toggle('paused'));
    document.addEventListener('visibilitychange', () => { if (!document.hidden && sportsTimer) sportsRefresh(); });
  }
  sportsTimer = setInterval(sportsRefresh, SPORTS_REFRESH_MS);
  sportsRefresh();
}

function stopTicker() {
  clearInterval(sportsTimer);
  sportsTimer = null;
  $('ticker').hidden = true;
}
