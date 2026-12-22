// The page follows the device's light or dark setting. This adds a button to override it.
const root = document.documentElement;
const device = matchMedia('(prefers-color-scheme: dark)');

function saved() {
  try { return localStorage.getItem('theme'); } catch { return null; }
}

function save(theme) {
  try {
    if (theme) localStorage.setItem('theme', theme);
    else localStorage.removeItem('theme');
  } catch { /* storage is blocked: the choice lasts until the page closes */ }
}

const deviceTheme = () => (device.matches ? 'dark' : 'light');
const current = () => root.dataset.theme ?? deviceTheme();

// Runs in <head>, before anything is drawn, so a saved choice never flashes.
if (['light', 'dark'].includes(saved())) root.dataset.theme = saved();

document.addEventListener('DOMContentLoaded', () => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'theme';
  const label = () => {
    button.textContent = current() === 'dark' ? 'Light mode' : 'Dark mode';
  };

  button.addEventListener('click', () => {
    const next = current() === 'dark' ? 'light' : 'dark';
    // Choosing what the device already uses goes back to following the device.
    if (next === deviceTheme()) {
      delete root.dataset.theme;
      save(null);
    } else {
      root.dataset.theme = next;
      save(next);
    }
    label();
  });

  device.addEventListener('change', label);
  label();
  document.querySelector('header').append(button);
});
