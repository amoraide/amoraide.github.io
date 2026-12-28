// Shows the top five of the four lists on swarm-503-leaderboards.html. Nothing is asked for until data-service on that
// page holds the game service's address. README.md says how to go live.
// Names come from strangers, so they are only ever set as text. The braces keep these names away from other scripts.
{
  const LISTS = ['best_time', 'most_kills', 'lifetime_kills', 'best_player'];
  const TIMES = new Set(['best_time', 'best_player']); // Whole seconds. The other lists are counts.
  const PATIENCE = 5000; // How long to wait for the service, in milliseconds.

  const two = (number) => String(number).padStart(2, '0');
  const time = (seconds) => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    return `${hours ? `${hours}:${two(minutes)}` : minutes}:${two(seconds % 60)}`;
  };
  const count = (number) => number.toLocaleString('en-US');

  const isEntry = (entry) =>
    typeof entry?.username === 'string' && entry.username !== '' && Number.isSafeInteger(entry.value) && entry.value >= 0;
  // Every list must be right, so half an answer is never shown.
  const isAnswer = (answer) =>
    LISTS.every((name) => Array.isArray(answer?.[name]) && answer[name].length <= 5 && answer[name].every(isEntry));

  const make = (tag, className, ...children) => {
    const made = document.createElement(tag);
    if (className) made.className = className;
    made.append(...children);
    return made;
  };

  // Sign-in's report page, which files nothing until a button there is pressed. Its address comes from the account link
  // that account.js works with, which is in the panel once someone is signed in.
  function reportLink(username) {
    const account = document.querySelector('header .account[href], .account-panel a[href]');
    // Scores without a Report link beat no scores at all.
    if (!account) return '';
    const link = make('a', 'report muted', 'Report');
    link.href = `${new URL('/report', account.href)}?name=${encodeURIComponent(username)}`;
    link.setAttribute('aria-label', `Report the name ${username}`);
    link.dataset.name = username;
    return link;
  }

  // Nobody reports their own name. account.js shows who is signed in, so nothing more is asked.
  function markOwn() {
    const own = document.querySelector('header .account-who strong')?.textContent;
    for (const link of document.querySelectorAll('.report')) link.toggleAttribute('data-own', link.dataset.name === own);
  }

  function row({ username, value }, format) {
    const player = make('bdi', 'player'); // bdi keeps a right-to-left name from reordering the score.
    player.textContent = username;
    const end = make('span', 'end', make('span', 'score', format(value)), reportLink(username));
    return make('li', '', make('span', 'row', player, end));
  }

  function fill(section, answer) {
    for (const name of LISTS) {
      const list = section.querySelector(`[data-list="${name}"]`);
      list.append(...answer[name].map((entry) => row(entry, TIMES.has(name) ? time : count)));
      if (answer[name].length) continue;
      list.hidden = true;
      list.after(make('p', 'muted', 'No scores yet.'));
    }
  }

  async function show(section, service) {
    const status = section.querySelector('[role="status"]');
    section.dataset.state = 'loading';
    status.textContent = 'Loading scores…';
    try {
      const response = await fetch(`${service}/leaderboard`, { credentials: 'omit', signal: AbortSignal.timeout(PATIENCE) });
      if (!response.ok) throw new Error(`the service answered ${response.status}`);
      const answer = await response.json();
      if (!isAnswer(answer)) throw new Error('the answer has the wrong shape');
      fill(section, answer);
      markOwn();
      section.dataset.state = 'ready';
      status.textContent = 'The top five in each list.';
    } catch {
      // Down, busy, slow or wrong: the visitor needs the same thing in each case.
      section.dataset.state = 'unavailable';
      status.textContent = 'The scores are not available right now. Please try again later.';
    }
  }

  const section = document.getElementById('leaderboard');
  const service = section?.dataset.service.replace(/\/+$/, '');
  // The answer about who is signed in may come after the scores, and changes with signing in or out.
  const header = document.querySelector('header');
  if (service && header) new MutationObserver(markOwn).observe(header, { childList: true, subtree: true });
  if (service) show(section, service);
  else if (section) section.querySelector('[role="status"]').textContent = 'The leaderboards are not open yet.';
}
