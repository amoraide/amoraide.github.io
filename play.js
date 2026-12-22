// Adds a button that gives the game the whole screen, and one to come back.
// Where the browser has no full screen for pages, the game fills the window instead.
document.addEventListener('DOMContentLoaded', () => {
  const root = document.documentElement;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'full';

  const show = (full) => {
    root.toggleAttribute('data-full', full);
    button.textContent = full ? 'Exit' : 'Full screen'; // short, to stay clear of the score
    button.setAttribute('aria-label', full ? 'Exit full screen' : 'Full screen');
  };

  button.addEventListener('click', () => {
    const full = !root.hasAttribute('data-full');
    show(full);
    if (full) root.requestFullscreen?.().catch(() => { /* refused: filling the window is enough */ });
    else if (document.fullscreenElement) document.exitFullscreen();
    document.querySelector('iframe').focus(); // so the keyboard controls the game again
  });

  // Also runs when someone leaves with Esc or a swipe.
  document.addEventListener('fullscreenchange', () => show(Boolean(document.fullscreenElement)));
  show(false);
  document.querySelector('header').append(button);
});
