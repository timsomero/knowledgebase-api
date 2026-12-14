// Light/dark mode and the selectable themes. Loaded in <head>, before the page draws, so the saved look
// shows at once with no white flash. The colors are in themes.css; this file only sets two attributes on
// <html>: data-theme (missing for Classic) and data-mode ("light" or "dark").
// The choice is kept on this device (localStorage), so a phone can be dark while the laptop stays light.
// Settings → Appearance (rendered here) changes both, and the change applies at once.

const THEMES = [
  { id: 'classic', name: 'Classic', note: 'White, thin black outlines, bright highlights', colors: ['#ffffff', '#111111', '#ff5f00', '#ff2d87'] },
  { id: 'motor-city', name: 'Motor City', note: 'Pistons blue and red', colors: ['#f4f7fc', '#1d428a', '#c8102e', '#ffd23f'] },
  { id: 'hockeytown', name: 'Hockeytown', note: 'Red Wings red on fresh ice', colors: ['#ffffff', '#ce1126', '#8a0012', '#ffe14d'] },
  { id: 'honolulu-blue', name: 'Honolulu Blue', note: 'Lions blue and silver', colors: ['#f3f8fc', '#0076b6', '#b0b7bc', '#ff6a13'] },
  { id: 'singletrack', name: 'Singletrack', note: 'Red clay trail and dusty tan', colors: ['#faf6f0', '#4a3a2c', '#b5532a', '#ffd43b'] },
  { id: 'treestand', name: 'Treestand', note: 'Bark, oak leaves and blaze orange', colors: ['#f5f1e8', '#3d3524', '#5c4a32', '#ff6a13'] },
  { id: 'timber-wolf', name: 'Timber Wolf', note: 'Winter gray with amber eyes', colors: ['#f4f6f8', '#3b4a57', '#2f5f8a', '#e8a317'] },
  { id: 'up-north', name: 'Up North', note: 'Pines, birch and a Great Lake', colors: ['#f6f5ef', '#23412f', '#1f5f8b', '#e8590c'] },
  { id: 'golden-hour', name: 'Golden Hour', note: 'Sunset on the ridge when the elk come out', colors: ['#fff8f0', '#7a3e12', '#e8590c', '#7b3f8c'] },
];
const MODES = [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']];
const THEME_KEY = 'tfa_theme';
const THEME_MODE_KEY = 'tfa_mode';
const darkQuery = matchMedia('(prefers-color-scheme: dark)');

function themeChoice() {
  let theme = 'classic';
  let mode = 'light';
  try {
    theme = localStorage.getItem(THEME_KEY) || theme;
    mode = localStorage.getItem(THEME_MODE_KEY) || mode;
  } catch { /* storage unavailable: Classic, light */ }
  if (!THEMES.some((t) => t.id === theme)) theme = 'classic';
  if (!MODES.some(([m]) => m === mode)) mode = 'light';
  return { theme, mode };
}

function applyTheme() {
  const { theme, mode } = themeChoice();
  const root = document.documentElement;
  if (theme === 'classic') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
  root.setAttribute('data-mode', mode === 'auto' ? (darkQuery.matches ? 'dark' : 'light') : mode);
  // The phone's status bar matches the page.
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(root).getPropertyValue('--bg').trim() || '#ffffff';
}

function saveThemeChoice(key, value) {
  try { localStorage.setItem(key, value); } catch { /* storage unavailable: applies until the app is closed */ }
  applyTheme();
  renderAppearance();
}

applyTheme();
darkQuery.addEventListener('change', applyTheme);

// Settings → Appearance: Auto/Light/Dark, then a card per theme with its colors. Tapping one applies it.
function renderAppearance() {
  const modes = document.getElementById('appearance-mode');
  const list = document.getElementById('theme-list');
  if (!modes || !list) return;
  const { theme, mode } = themeChoice();
  modes.replaceChildren(...MODES.map(([id, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.className = id === mode ? 'active' : '';
    b.setAttribute('aria-pressed', String(id === mode));
    b.addEventListener('click', () => saveThemeChoice(THEME_MODE_KEY, id));
    return b;
  }));
  list.replaceChildren(...THEMES.map((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'theme-card' + (t.id === theme ? ' active' : '');
    b.setAttribute('aria-pressed', String(t.id === theme));
    const dots = document.createElement('span');
    dots.className = 'theme-dots';
    dots.setAttribute('aria-hidden', 'true');
    dots.append(...t.colors.map((c) => {
      const d = document.createElement('i');
      d.style.background = c;
      return d;
    }));
    const name = document.createElement('b');
    name.textContent = t.name;
    const note = document.createElement('small');
    note.textContent = t.note;
    b.append(dots, name, note);
    b.addEventListener('click', () => saveThemeChoice(THEME_KEY, t.id));
    return b;
  }));
}

document.addEventListener('DOMContentLoaded', renderAppearance);
