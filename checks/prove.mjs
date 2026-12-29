// Proves the checks work: breaks a copy of the site in one way at a time,
// and requires the matching check to pass before the break and fail after it.
import { spawn } from 'node:child_process';
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { repo, stage } from './stage.mjs';

const swap = (file, from, to) => async (dir) => {
  const target = path.join(dir, file);
  const before = await readFile(target, 'utf8');
  const after = before.replace(from, to);
  if (after === before) throw new Error(`the break did not change ${file}`);
  await writeFile(target, after);
};
const append = (file, body) => (dir) => appendFile(path.join(dir, file), body);
const remove = (file) => (dir) => rm(path.join(dir, file));

const files = 'only the expected files are published';
const draft = 'no draft text is left';
const load = 'pages load with no errors, missing files or outside requests';
const fresh = 'pages ask for the current style and script';
const preview = 'shared links have a preview';
const links = 'links go to the right places over https';
const tabs = 'outside links open one safe new tab and leave the page alone';
const menu = 'the menu moves between pages, marks the current one and keeps the theme';
const policy = 'the content policy blocks injected scripts';
const access = 'pages are accessible in light and dark, on phone and desktop';
const narrow = 'nothing runs off the side of a small phone';
const theme = 'the theme follows the device, and the settings override it';
const size = 'each text size is bigger than the one before, and is remembered';
const color = 'a chosen color and more contrast are used and remembered';
const keyboard = 'the settings work from the keyboard';
const elsewhere = 'an open page picks up a setting changed elsewhere';
const print = 'dark pages print as dark text on white, without buttons';
const stays = 'the bar stays at the top, except where it would take too much room';
const order = 'the timeline runs from newest to oldest';
const motion = 'nothing moves with less motion';
const bugs = 'the bugs wander, run from a mouse and stay faint behind words';
const tap = 'a tap scares the bugs';
const clear = 'more contrast sends the bugs away';
const noScript = 'the page works without JavaScript';
const agree = 'the leaderboard address and the security policy agree';
const unset = 'the leaderboards say they are not open, and ask nothing, without an address';
const list = 'the list of projects opens, closes and fits';
const row = 'the bar is one row on phones';
const BOARD = 'swarm-503-leaderboards.html';
const signedOut = 'signed out, or with sign-in not answering properly, the link stays';
const signedIn = 'signed in, the bar shows the name, and signing out asks sign-in';
const textName = 'a name from sign-in is only text, and someone without one is asked to choose';
const signOutFails = 'a failed sign out says so';
const panelFits = 'the account panel is accessible and fits';
const footer = 'every page ends with the shared footer and one line of this site';
const columns = 'the footer has two columns on a phone, one per group on a desktop, and links easy to tap';
const cookie = 'choices are kept in one cookie for all my projects';
const names = 'names on the leaderboard are only text, and fit';
const report = 'each name on the leaderboard can be reported, except your own';
const noScores = 'the leaderboard says so when there are no scores to be had';
// These are in shared.test.mjs: the files my other projects load.
const sharedRight = 'the published shared files are the right ones';
const sharedNew = 'an old page gets the new bar and footer: recipes.amoraide.dev on a phone';
const sharedInUse = 'a bar in use is never swapped, and is once it is free';
const sharedSame = 'the same bar is left alone';
const inShared = new Set([sharedRight, sharedNew, sharedInUse, sharedSame]);
const BAR = 'shared/bar.js';

// The shared styles change from outside this repo, so their breaks match names, not exact colors or sizes.
// [what is broken, check that must catch it, words its message must contain, the break]
const breaks = [
  ['old school data comes back', files, 'unexpected published files', append('school.xml', '<school/>')],
  ['a page is missing', files, 'unexpected published files', remove('404.html')],
  ['draft text is left in', draft, 'draft text in /index.html', swap('index.html', '<h2>', '<h2 data-draft>')],
  ['a file name has the wrong case', load, 'missing file: /Style.css', swap('index.html', '/style.css', '/Style.css')],
  ['the script throws', load, 'page error', append('theme.js', 'throw new Error("broken");')],
  ['an outside tracker is added', load, 'problems on /', swap('index.html', '</main>', '<img alt="" src="https://example.com/t.gif"></main>')],
  ['the style changes but its version does not', fresh, 'may use an old /style.css', append('style.css', '/* new */')],
  ['a page asks for the script without a version', fresh, '/about.html may use an old /theme.js', swap('about.html', /theme\.js\?v=\w+/, 'theme.js')],
  ['the preview words are missing', preview, 'no preview words on /about.html', swap('about.html', /.*og:title.*\n/, '')],
  ['the preview points to a missing picture', preview, 'is not published', swap('index.html', '/preview.png', '/old.png')],
  ['the preview picture has the wrong size', preview, 'wrong size', (dir) => writeFile(path.join(dir, 'preview.png'), Buffer.alloc(24))],
  ['a link uses http', links, 'unexpected links', swap('index.html', 'https://github.com/amoraide"', 'http://github.com/amoraide"')],
  ['the 404 page leads nowhere', links, 'unexpected links on /404.html', swap('404.html', 'class="home" href="/"', 'class="home" href="/404.html"')],
  ['the leaderboards do not say how to report a name', links, 'unexpected links on /swarm-503-leaderboards.html', swap(BOARD, /.*Report it to.*\n/, '')],
  ['a new tab can control the page', tabs, 'can control this page', swap('index.html', 'rel="noopener"', 'rel="opener"')],
  ['a link opens in the same tab', tabs, 'Timeout', swap('index.html', ' target="_blank"', '')],
  ['the About page links elsewhere', links, 'unexpected links on /about.html', swap('about.html', '</main>', '<a href="/old.html">Old</a></main>')],
  ['an About link opens in the same tab', tabs, 'Timeout', swap('about.html', ' target="_blank"', '')],
  ['the menu marks the wrong page', menu, 'wrong page marked', swap('about.html', '<a href="/about.html" aria-current="page">', '<a href="/about.html">')],
  ['a page forgets the theme', menu, 'the theme is lost', swap('about.html', /.*theme\.js.*\n/, '')],
  ['a menu link has another name', menu, 'the menu has other names', swap('index.html', '>Home<', '>Start<')],
  ['a project page does not mark Projects', menu, 'Projects is marked wrongly', swap('recipes-details.html', ' aria-current="true"', '')],
  ['the projects do not open', list, 'do not open', swap(BOARD, 'popovertarget="menu"', '')],
  ['Escape does not close the projects', list, 'Escape does not close', swap(BOARD, ' popover>', ' popover="manual">')],
  ['the projects cover their button', list, 'cover their button', swap('design-system.css', /inset: calc\([^;]*\) var\(--side\)/, 'inset: 0 var(--side)')],
  ['the panels ignore the height of the bar', list, 'cover their button', swap('account.js', '`${header.offsetHeight}px`', "'0px'")],
  ['the project links are small', list, 'hard to tap', swap('design-system.css', /(\.menu a \{[^}]*min-height: )[^;]+/, '$11rem')],
  ['the bar is too full for a phone', row, 'needs two rows', append('design-system.css', 'header nav > a { padding-inline: 2rem !important; }')],
  ['the bar scrolls away', stays, 'wrong place at 390', swap('design-system.css', 'position: sticky', 'position: static')],
  ['the bar stays on a short screen', stays, 'wrong place at 844', swap('design-system.css', '@media (min-height: 30em)', '@media all')],
  ['two rows of links stay', stays, 'wrong place at 320', swap('design-system.css', '[data-text-size="extra-large"] header', '[data-text-size="x"] header')],
  ['less motion does nothing', motion, 'the setting is ignored', swap('style.css', /:not\(\[data-motion="less"\]\)/g, '')],
  ['a year is in the wrong place', order, 'out of order', swap('about.html', '<h4>2019', '<h4>2010')],
  ['a year has two stops', order, 'the same year twice', swap('about.html', '<h4>2019', '<h4>2018')],
  ['a chapter has the wrong years', order, 'do not match its entries', swap('about.html', '<p class="muted">2018 – 2020', '<p class="muted">2018 – 2021')],
  ['less motion leaves the timeline moving', motion, 'the timeline ignores the setting', swap('style.css', /:not\(\[data-motion="less"\]\)( \.chapter)/g, '$1')],
  ['less motion on the device leaves the timeline moving', motion, 'the timeline ignores the device setting', swap('style.css', '@media screen and (prefers-reduced-motion: no-preference)', '@media screen')],
  ['less motion leaves the bugs', motion, 'the bugs ignore the setting', swap('bugs.js', "root.motion !== 'less'", 'true')],
  ['less motion on the device leaves the bugs', motion, 'the bugs ignore the device setting', swap('bugs.js', '(prefers-reduced-motion: reduce)', 'not all')],
  ['more contrast leaves the bugs', clear, 'the bugs stay', swap('bugs.js', "root.contrast !== 'more'", 'true')],
  ['the bugs stand still', bugs, 'the bugs stand still', swap('bugs.js', 'run(bug, seconds);', '')],
  ['the bugs cover the words', bugs, 'hard to read', swap('bugs.js', 'const FAINT = 0.12', 'const FAINT = 0.6')],
  ['the bugs ignore the mouse', bugs, 'from the mouse', swap('bugs.js', 'const REACH = 150', 'const REACH = 1')],
  ['the bugs ignore a tap', tap, 'pixels from the tap', swap('bugs.js', 'push(bug, 0.15);', 'void bug;')],
  ['the bug script changes but its version does not', fresh, '/index.html may use an old /bugs.js', append('bugs.js', '// new')],
  ['less motion on the device does nothing', motion, 'the device setting is ignored', swap('style.css', '@media (prefers-reduced-motion: no-preference)', '@media all')],
  ['the policy is removed', policy, 'injected script ran', swap('index.html', /.*Content-Security-Policy.*\n/, '')],
  ['the policy is loosened', policy, 'injected script ran', swap('404.html', "script-src 'self'", "script-src 'self' 'unsafe-inline'")],
  ['the policy allows another site', policy, 'policy changed', swap('index.html', "img-src 'self'", "img-src 'self' https://example.com")],
  ['light text is too faint', access, 'color-contrast', swap('design-system.css', /(--muted: light-dark\()#\w+/, '$1#b5bcc0')],
  ['dark text is too faint', access, 'color-contrast', swap('design-system.css', /(--muted: light-dark\(#\w+, )#\w+/, '$1#454c50')],
  ['the page language is missing', access, 'html-has-lang', swap('index.html', ' lang="en"', '')],
  ['content is too wide for a phone', narrow, 'too wide', append('style.css', 'main { min-width: 46rem; }')],
  ['dark mode is gone', theme, 'ignores the device setting', swap('design-system.css', 'color-scheme: light dark', 'color-scheme: light')],
  ['the theme setting does nothing', theme, 'does not change the theme', swap('design-system.css', ':root[data-theme="light"]', ':root[data-theme="x"]')],
  ['the choice is not saved', theme, 'lost on reload', swap('theme.js', 'writeCookie(saved);', 'void value;')],
  ['the device is not followed again', theme, 'stopped following', swap('theme.js', 'else root.removeAttribute(`data-${name}`);', '')],
  ['a text size does nothing', size, 'Large is not bigger', swap('design-system.css', /("large"\] \{\s*--scale: )[\d.]+/, (_, start) => `${start}1`)],
  ['Extra small is hardly smaller', size, 'hardly smaller', swap('design-system.css', /("extra-small"\] \{\s*--scale: )[\d.]+/, (_, start) => `${start}0.85`)],
  ['the heading ignores the text size', size, 'heading ignores', swap('design-system.css', /(font: 600 clamp\([^;]*?vw) \* var\(--scale\)/, '$1')],
  ['buttons shrink with the text', size, 'hard to tap', swap('design-system.css', /--tap: [^;]+/, '--tap: 2.75rem')],
  ['a color does nothing', color, 'two colors look the same', swap('design-system.css', ':root[data-color="teal"]', ':root[data-color="x"]')],
  ['the color is not saved', color, 'color is forgotten', swap('theme.js', 'writeCookie(saved);', 'void value;')],
  ['more contrast does nothing', color, 'contrast changes nothing', swap('design-system.css', ':root[data-contrast="more"]', ':root[data-contrast="x"]')],
  ['a text size is not saved', size, 'text size is forgotten', swap('theme.js', 'writeCookie(saved);', 'void value;')],
  ['big text is too wide for a phone', narrow, 'too wide with Extra large', swap('design-system.css', /("extra-large"\] \{\s*--scale: )[\d.]+/, (_, start) => `${start}2.5`)],
  ['the settings cover their button', narrow, 'cover their button', swap('design-system.css', /inset: calc\([^;]*\) var\(--side\)/, 'inset: 0 var(--side)')],
  ['the settings do not open', keyboard, 'do not open', swap('theme.js', 'open.popoverTargetElement = panel;', '')],
  ['Escape does not close the settings', keyboard, 'Escape does not close', swap('theme.js', "popover: 'auto'", "popover: 'manual'")],
  ['Back shows the old theme', elsewhere, 'Back shows the old theme', swap('theme.js', 'event.persisted && refresh()', 'event')],
  ['another tab is ignored', elsewhere, 'Timeout', swap('theme.js', "document.visibilityState === 'visible' && refresh()", 'false')],
  ['dark pages print pale text', print, 'text is pale', swap('design-system.css', '@media print', '@media speech')],
  ['a dead button shows without JavaScript', noScript, 'does nothing is shown', swap('index.html', '<header>', '<header><button>Dark mode</button>')],
  ['the address is set but the policy is not', agree, 'connect-src disagree', swap(BOARD, /data-service="[^"]*"/, 'data-service="https://other.example"')],
  ['the leaderboards look broken before they open', unset, 'not open', swap('leaderboard.js', 'The leaderboards are not open yet.', '')],
  ['empty lists show before the leaderboards open', unset, 'empty lists are shown', swap('style.css', '.leaderboard:not([data-state="loading"]', '.x:not([data-state="loading"]')],
  ['a name is read as HTML', names, 'not shown as text', swap('leaderboard.js', 'player.textContent = username', 'player.innerHTML = username')],
  ['names cannot be reported', report, 'has no report link', swap('leaderboard.js', ', reportLink(username)', '')],
  ['a name is not encoded in the report address', report, 'address is wrong', swap('leaderboard.js', 'encodeURIComponent(username)', 'username')],
  ['your own name can be reported', report, 'your own name', swap('leaderboard.js', 'link.dataset.name === own', 'false')],
  ['the report links are small', report, 'hard to tap', swap('style.css', /(\.report \{[^}]*min-height: )[^;]+/, '$11rem')],
  ['the report link squeezes a long name', report, 'is cut off', swap('style.css', 'flex-direction: column; align-items: stretch;', 'flex-wrap: nowrap;')],
  ['half an answer is shown', noScores, 'after six scores', swap('leaderboard.js', 'LISTS.every', 'LISTS.some')],
  ['the leaderboard waits for ever', noScores, 'Timeout', swap('leaderboard.js', ', signal: AbortSignal.timeout(PATIENCE)', '')],
  ['a page has no account link', links, 'unexpected links on /404.html', swap('404.html', /.*class="account".*\n/, '')],
  ['the account script changes but its version does not', fresh, 'may use an old /account.js', append('account.js', '// new')],
  ['an odd answer counts as signed in', signedOut, 'the link changed after an odd answer', swap('account.js', "signedIn === true && typeof id === 'string' && (username === null || typeof username === 'string')", 'true')],
  ['the link forgets where to return', signedOut, 'the link changed', swap('account.js', "address.searchParams.set('return', location.origin + location.pathname);", '')],
  ['a page does not load the account script', signedIn, 'Timeout', swap('about.html', /.*account\.js.*\n/, '')],
  ['a page may not ask sign-in', signedIn, 'Timeout', swap('recipes-details.html', 'connect-src https://auth.amoraide.dev;', '')],
  ['signing out sends nothing', signedIn, 'Timeout', swap('account.js', "leave.addEventListener('click', signOut);", '')],
  ['a name from sign-in is read as HTML', textName, 'not shown as text', swap('account.js', "make('strong', { textContent: person.username })", "make('strong', { innerHTML: person.username })")],
  ['a failed sign out is silent', signOutFails, 'Timeout', swap('account.js', 'Could not sign out. Try again.', '')],
  ['the account panel leaves the screen', panelFits, 'wrong place', append('design-system.css', '.account-panel { inset: 0 auto auto -5rem !important; }')],
  ['a long name pushes the bar to two rows', row, 'the bar', append('design-system.css', 'button.account { width: auto !important; min-width: max-content !important; }')],
  ['a footer differs from footer.html', footer, '/about.html has another footer', swap('about.html', '>Groceries<', '>Shopping<')],
  ['a page has no footer', footer, '/404.html has another footer', swap('404.html', /<footer>[\s\S]*<\/footer>/, '')],
  ['the support address is hidden', links, 'address is not shown', swap('index.html', /(Write to <a [^>]*>)[^<]*/, '$1us')],
  ['the footer keeps two columns', columns, 'other columns', swap('design-system.css', 'repeat(5, minmax(0, 1fr))', 'repeat(2, minmax(0, 1fr))')],
  ['the footer links are small', columns, 'hard to tap', swap('design-system.css', /(footer a \{[^}]*min-height: )[^;]+/, '$11rem')],
  ['the cookie stays on this address', cookie, 'the cookie is wrong', swap('theme.js', 'Domain=${SITE}; ', '')],
  ['the cookie is stored before a choice', cookie, 'before anyone chooses', append('theme.js', "writeCookie({ theme: 'dark' });")],
  ['a visit does not renew the cookie', cookie, 'does not renew', swap('theme.js', 'if (saved) writeCookie(saved);', '')],
  ['the shared bar is missing', files, 'unexpected published files', remove(BAR)],
  ['the shared links are an old copy', sharedRight, 'other links', swap('shared/links.json', 'Open recipes', 'Recipes')],
  ['a shared link leads elsewhere', sharedRight, 'leads outside my sites', swap('shared/links.json', 'https://game.amoraide.dev/', 'javascript:alert(1)')],
  ['the shared bar is cut off', sharedRight, 'not a script', swap(BAR, /\}\)\(\);\s*$/, '')],
  ['the shared bar is an old copy', sharedRight, 'does not hold nav.html', swap(BAR, 'Open Life in the UK', 'Study')],
  ['the shared bar changes nothing', sharedNew, 'Timeout', swap(BAR, 'old[0].replaceWith(...newer);', '')],
  ['the shared bar forgets the current page', sharedNew, 'AssertionError', swap(BAR, 'moveMarks(old, newer);', '')],
  ['the shared bar interrupts the game', sharedInUse, 'while the game is on', swap(BAR, "document.documentElement.hasAttribute('data-bar-hold')", 'false')],
  ['the shared bar closes an open list', sharedInUse, 'while the projects are open', swap(BAR, 'old.some(isInUse)', 'false')],
  ['the shared bar never tries again', sharedInUse, 'Timeout', swap(BAR, 'setTimeout(update, RETRY)', 'void 0')],
  ['the shared bar swaps the same bar', sharedSame, 'the same bar was swapped', swap(BAR, 'seen(old) === seen(newer)', 'false')],
  ['the cookie is never removed', cookie, 'stays when everything is normal', swap('theme.js', 'value ? YEAR : 0', 'YEAR')],
];

async function run(dir, check) {
  const child = spawn(
    process.execPath,
    ['--test', '--test-reporter=tap', `--test-name-pattern=^${check}$`, path.join(repo, inShared.has(check) ? 'checks/shared.test.mjs' : 'checks/site.test.mjs')],
    { env: { ...process.env, SITE_DIR: dir } },
  );
  let output = '';
  child.stdout.on('data', (data) => { output += data; });
  child.stderr.on('data', (data) => { output += data; });
  const status = await new Promise((resolve, reject) => child.on('error', reject).on('close', resolve));
  const result = output.match(new RegExp(`^\\s*(not ok|ok) \\d+ - ${check}$`, 'm'))?.[1];
  return { passed: status === 0 && result === 'ok', failed: status !== 0 && result === 'not ok', output };
}

async function withCopy(work) {
  const dir = await mkdtemp(path.join(tmpdir(), 'prove-'));
  try {
    await stage(dir);
    // Unfinished text is for the draft check alone. It should not stop the breaks from being tested.
    const home = path.join(dir, 'index.html');
    await writeFile(home, (await readFile(home, 'utf8')).replaceAll(' data-draft', ''));
    return await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const jobs = [
  ...[...new Set(breaks.map(([, check]) => check))].map((check) => () => withCopy(async (dir) => {
    const { passed, output } = await run(dir, check);
    return { ok: passed, message: `passes unbroken: ${check}`, output };
  })),
  ...breaks.map(([what, check, words, sabotage]) => () => withCopy(async (dir) => {
    await sabotage(dir);
    const { failed, output } = await run(dir, check);
    return { ok: failed && output.includes(words), message: `caught: ${what}`, output };
  })),
];

let failures = 0;
async function worker() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { ok, message, output } = await job();
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
    if (ok) continue;
    failures += 1;
    console.log(output);
  }
}
// Each job opens its own Chrome, so only a few run at once.
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, worker));

console.log(failures ? `${failures} problem(s)` : `All ${breaks.length} breaks were caught.`);
process.exitCode = failures ? 1 : 0;
