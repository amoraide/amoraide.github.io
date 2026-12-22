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
const links = 'links go to the right places over https';
const tabs = 'outside links open one safe new tab and leave the page alone';
const menu = 'the menu moves between pages, marks the current one and keeps the theme';
const policy = 'the content policy blocks injected scripts';
const access = 'pages are accessible in light and dark, on phone and desktop';
const narrow = 'nothing runs off the side of a small phone';
const play = 'the game fills its page, and full screen can be entered and left';
const theme = 'the theme follows the device, and the button overrides it';
const noScript = 'the page works without JavaScript';

// [what is broken, check that must catch it, words its message must contain, the break]
const breaks = [
  ['old school data comes back', files, 'unexpected published files', append('school.xml', '<school/>')],
  ['a page is missing', files, 'unexpected published files', remove('404.html')],
  ['draft text is left in', draft, 'draft text in /index.html', swap('index.html', '<h2>', '<h2 data-draft>')],
  ['a file name has the wrong case', load, 'missing file: /Style.css', swap('index.html', '/style.css', '/Style.css')],
  ['the script throws', load, 'page error', append('theme.js', 'throw new Error("broken");')],
  ['an outside tracker is added', load, 'problems on /', swap('index.html', '</main>', '<img alt="" src="https://example.com/t.gif"></main>')],
  ['a link uses http', links, 'unexpected links', swap('index.html', 'https://github.com/amoraide"', 'http://github.com/amoraide"')],
  ['the 404 page leads nowhere', links, 'does not lead home', swap('404.html', 'href="/"', 'href="/404.html"')],
  ['a new tab can control the page', tabs, 'can control this page', swap('index.html', 'rel="noopener"', 'rel="opener"')],
  ['a link opens in the same tab', tabs, 'Timeout', swap('index.html', ' target="_blank"', '')],
  ['the About page links elsewhere', links, 'unexpected links on /about.html', swap('about.html', '</main>', '<a href="/old.html">Old</a></main>')],
  ['an About link opens in the same tab', tabs, 'Timeout', swap('about.html', ' target="_blank"', '')],
  ['the menu marks the wrong page', menu, 'wrong page marked', swap('about.html', '<a href="/about.html" aria-current="page">', '<a href="/about.html">')],
  ['a page forgets the theme', menu, 'the theme is lost', swap('about.html', /.*theme\.js.*\n/, '')],
  ['the policy is removed', policy, 'injected script ran', swap('index.html', /.*Content-Security-Policy.*\n/, '')],
  ['the policy is loosened', policy, 'injected script ran', swap('404.html', "script-src 'self'", "script-src 'self' 'unsafe-inline'")],
  ['the policy allows another site', policy, 'policy changed', swap('index.html', "img-src 'self'", "img-src 'self' https://example.com")],
  ['the game page allows another site', policy, 'policy changed on /play.html', swap('play.html', "frame-src 'self'", "frame-src 'self' https://example.com")],
  ['the game is blocked', play, 'the game is not shown', swap('play.html', "; frame-src 'self'", '')],
  ['full screen needs browser support', play, 'Exit full screen', swap('play.js', 'show(full);', 'if (root.requestFullscreen) show(full);')],
  ['leaving with Esc leaves the wrong button', play, 'Timeout', swap('play.js', "'fullscreenchange'", "'never'")],
  ['the exit button is wide', play, 'covers the score', swap('play.js', "'Exit' :", "'Exit full screen' :")],
  ['the exit button does nothing', play, 'Timeout', swap('play.js', 'document.exitFullscreen()', 'void 0')],
  ['light text is too faint', access, 'color-contrast', swap('style.css', '#566067', '#b5bcc0')],
  ['dark text is too faint', access, 'color-contrast', swap('style.css', '#9aa5ab', '#454c50')],
  ['the page language is missing', access, 'html-has-lang', swap('index.html', ' lang="en"', '')],
  ['content is too wide for a phone', narrow, 'too wide', swap('style.css', 'max-width: 46rem', 'min-width: 46rem')],
  ['dark mode is gone', theme, 'ignores the device setting', swap('style.css', 'color-scheme: light dark', 'color-scheme: light')],
  ['the button does nothing', theme, 'does not change the theme', swap('style.css', ':root[data-theme="light"]', ':root[data-theme="x"]')],
  ['the choice is not saved', theme, 'lost on reload', swap('theme.js', "localStorage.setItem('theme', theme)", 'void theme')],
  ['the device is not followed again', theme, 'stopped following', swap('theme.js', 'delete root.dataset.theme;', 'root.dataset.theme = next;')],
  ['a dead button shows without JavaScript', noScript, 'does nothing is shown', swap('index.html', '<header>', '<header><button>Dark mode</button>')],
];

async function run(dir, check) {
  const child = spawn(
    process.execPath,
    ['--test', '--test-reporter=tap', `--test-name-pattern=^${check}$`, path.join(repo, 'checks/site.test.mjs')],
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
