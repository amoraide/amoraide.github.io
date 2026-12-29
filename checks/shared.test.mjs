// Checks the files my other projects load from amoraide.dev/shared, on stand-ins for a recipes page and the game's page.
// Runs in Chrome, or in Safari's engine with BROWSER=webkit. SITE_DIR picks the folder to test, as in site.test.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, webkit } from 'playwright';
import { barProblems, linkProblems, linksIn } from './shared.mjs';
import { repo, stage } from './stage.mjs';

const inSafari = process.env.BROWSER === 'webkit';
const SITE = 'https://amoraide.dev';
const RECIPES = 'https://recipes.amoraide.dev/';
const GAME = 'https://game.amoraide.dev/';
const BAR = `${SITE}/shared/bar.js`;
const STUDY = 'https://lituk.amoraide.dev/';
const OLD = 'An old name';
const sizes = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };
const types = { '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json' };

// What my other projects do: ask for the shared bar once their own page is complete.
const loader = `addEventListener('load', () => {
  const script = document.createElement('script');
  script.src = '${BAR}';
  document.head.append(script);
});`;

let dir, temporary, browser, nav, footer, bar, links;

before(async () => {
  dir = process.env.SITE_DIR;
  if (!dir) {
    dir = temporary = await mkdtemp(path.join(tmpdir(), 'shared-'));
    await stage(dir);
  }
  const read = (folder, name) => readFile(path.join(folder, name), 'utf8');
  [nav, footer, bar, links] = await Promise.all([read(repo, 'nav.html'), read(repo, 'footer.html'), read(dir, 'shared/bar.js'), read(dir, 'shared/links.json')]);
  browser = await (inSafari ? webkit.launch() : chromium.launch({ channel: 'chrome' }));
});

after(async () => {
  await browser?.close();
  if (temporary) await rm(temporary, { recursive: true, force: true });
});

/** The bar a project released before the last change: one link has another name and the newest one is missing. */
function oldBar(home) {
  const older = nav
    .replace('>About</a>', `>${OLD}</a>`)
    .replace(/\s*<p id="menu-life-in-the-uk">[\s\S]*?<\/ul>/, '')
    .replace(`<a href="${home}"`, '$& aria-current="page"')
    .replace('popovertarget="menu"', '$& aria-current="true"');
  assert.ok(older.includes(OLD) && !older.includes(STUDY) && older.includes('aria-current="page"'), 'the old bar is not old');
  return older;
}

/** A page of another project, with its own copy of an older bar and footer, and a policy as strict as the real one. */
const standIn = (home, { attributes = '', shown = oldBar(home) } = {}) => `<!doctype html><html lang="en" ${attributes}><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' ${BAR}; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Stand-in</title>
<link rel="stylesheet" href="/design-system.css"><script src="/loader.js"></script></head>
<body><header>${shown}<a class="account" href="https://auth.amoraide.dev/">Sign in</a></header>
<main><h1>Stand-in</h1><button type="button" id="own">Mine</button></main>
<footer>${footer.replace('Found a problem?', OLD)}<p>My own line</p></footer></body></html>`;

/** Opens a stand-in at `home`. `answer` replies to the request for bar.js; without it, the published file does. */
async function open(t, home, { answer, size = 'desktop', ...page } = {}) {
  const context = await browser.newContext({ viewport: sizes[size], hasTouch: inSafari });
  t.after(() => context.close());
  const seen = { problems: [], asked: 0 };
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.href === BAR) {
      seen.asked += 1;
      return answer ? answer(route) : route.fulfill({ contentType: types['.js'], body: bar });
    }
    if (url.origin !== new URL(home).origin) return route.fulfill({ contentType: 'text/html', body: '<title>outside</title>' });
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: standIn(home, page) });
    if (url.pathname === '/loader.js') return route.fulfill({ contentType: types['.js'], body: loader });
    if (url.pathname === '/design-system.css') return route.fulfill({ contentType: types['.css'], body: await readFile(path.join(dir, 'design-system.css')) });
    return route.fulfill({ status: 404, body: '' });
  });
  const tab = await context.newPage();
  tab.setDefaultTimeout(5000);
  tab.on('pageerror', (error) => seen.problems.push(error.message));
  tab.on('console', (message) => message.type() === 'error' && seen.problems.push(message.text()));
  await tab.goto(home);
  return { page: tab, seen };
}

const main = (page) => page.locator('header > nav[aria-label="Main"]');
const updated = (page) => page.locator(`header a[href="${STUDY}"]`).waitFor({ state: 'attached' });
const isOld = async (page) => (await main(page).textContent()).includes(OLD);
const addresses = (within) => within.locator('a').evaluateAll((all) => all.map((one) => one.href));
// Playwright's mouse lands outside the page in Safari's engine on macOS 26, so there a finger presses instead.
const press = (target) => (inSafari ? target.tap() : target.click());
/** Long enough for bar.js to have done anything it was going to do. */
const settle = (page) => page.waitForTimeout(1500);

test('the published shared files are the right ones', () => {
  assert.deepEqual(barProblems(bar, nav, footer), []);
  assert.deepEqual(linkProblems(links, nav), []);
  const study = JSON.parse(links).menu.flatMap((group) => group.links).filter(({ href }) => href === STUDY);
  assert.deepEqual(study.map(({ label }) => label), ['Open Life in the UK'], 'the study page has another name');
  assert.deepEqual(linksIn(footer).filter(({ href }) => href === STUDY).map(({ label }) => label), ['Open Life in the UK']);
});

test('broken or hostile shared files are never published', () => {
  const [first] = JSON.parse(links).menu[0].links;
  const hostile = [
    'javascript:alert(1)', 'JavaScript:alert(1)', ' javascript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,<script>alert(1)</script>',
    'https://example.com/', 'https://amoraide.dev.example.com/', 'https://notamoraide.dev/', 'https://amoraide.dev@example.com/',
    'http://amoraide.dev/', '//example.com/', '/about.html', 'https://amoraide.dev:8443/', 'https://amoraide.dev\\@example.com/', '', null, 1,
  ];
  for (const href of hostile) {
    const changed = JSON.parse(links);
    changed.menu[0].links[0] = { ...first, href };
    assert.match(linkProblems(JSON.stringify(changed), nav).join(), /leads outside my sites/, `published: ${href}`);
  }
  const markup = JSON.parse(links);
  markup.menu[0].links[0] = { ...first, label: '<img src=x onerror=alert(1)>' };
  assert.match(linkProblems(JSON.stringify(markup), nav).join(), /without plain words/);
  for (const text of ['', '{', '[]', 'null', '{"version":1}', '{"version":2,"menu":[]}', '{"version":1,"menu":[null]}', '<!doctype html>']) {
    assert.equal(linkProblems(text, nav).length, 1, `published: ${text}`);
  }
  assert.match(linkProblems('{"version":1,"menu":[]}', nav).join(), /other links/);
  assert.match(barProblems(bar.slice(0, -20), nav, footer).join(), /not a script/);
  assert.match(barProblems('<!doctype html><title>404</title>', nav, footer).join(), /not a script/);
  assert.deepEqual(barProblems('void 0;', nav, footer), ['bar.js does not hold nav.html', 'bar.js does not hold footer.html']);
});

for (const [size, home] of Object.keys(sizes).flatMap((size) => [[size, RECIPES], [size, GAME]])) {
  test(`an old page gets the new bar and footer: ${new URL(home).host} on a ${size}`, async (t) => {
    const { page, seen } = await open(t, home, { size });
    await updated(page);
    assert.deepEqual(await addresses(main(page)), linksIn(nav).map(({ href }) => href));
    assert.deepEqual(await addresses(page.locator('footer > nav')), linksIn(footer).map(({ href }) => href).filter((href) => href.startsWith('https:')));
    assert.ok(!(await page.locator('body').textContent()).includes(OLD), 'something old is left');
    // One of each, with the marks on the new links and the page's own parts still there.
    assert.equal(await main(page).count(), 1);
    assert.deepEqual(await page.locator('[aria-current="page"]').evaluateAll((all) => all.map((one) => one.href)), [home]);
    assert.equal(await page.locator('button[aria-current="true"]').count(), 1);
    assert.equal(await page.locator('header > .account').count(), 1);
    assert.deepEqual([await page.locator('footer > p').count(), await page.locator('footer > p').last().textContent()], [2, 'My own line']);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page is too wide');
    assert.deepEqual(seen, { problems: [], asked: 1 });

    const button = page.getByRole('button', { name: 'Projects' });
    await press(button);
    const link = page.locator('#menu').getByRole('link', { name: 'Open Life in the UK' });
    const box = await link.boundingBox();
    assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= sizes[size].width, 'the new link is hard to tap');
    await press(link);
    await page.waitForURL(STUDY);
  });
}

test('the new bar works with only the keyboard', async (t) => {
  const { page } = await open(t, RECIPES);
  await updated(page);
  // Safari goes through links with Option and Tab.
  const next = inSafari ? 'Alt+Tab' : 'Tab';
  const onNow = () => page.evaluate(() => document.activeElement.textContent.trim());
  const visited = [];
  for (let step = 0; step < 4; step += 1) {
    await page.keyboard.press(next);
    visited.push(await onNow());
  }
  assert.deepEqual(visited, ['Angelo Romualdo', 'Home', 'About', 'Projects']);
  await page.keyboard.press('Enter');
  assert.ok(await page.locator('#menu').isVisible(), 'Enter does not open the projects');
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#menu').isHidden(), 'Escape does not close the projects');
  assert.equal(await onNow(), 'Projects', 'the keyboard focus is lost');
  await page.keyboard.press('Enter');
  for (let step = 0; step < 10 && (await onNow()) !== 'Open Life in the UK'; step += 1) await page.keyboard.press(next);
  assert.equal(await onNow(), 'Open Life in the UK', 'the keyboard does not reach the new link');
  await page.keyboard.press('Enter');
  await page.waitForURL(STUDY);
});

test('a page keeps its own bar when the shared one is missing, broken or refused', async (t) => {
  const answers = {
    missing: (route) => route.fulfill({ status: 404, contentType: 'text/html', body: '<!doctype html><title>Not found</title>' }),
    'cut off': (route) => route.fulfill({ contentType: types['.js'], body: bar.slice(0, -20) }),
    'not a script': (route) => route.fulfill({ contentType: types['.js'], body: '<!doctype html><title>Hello</title>' }),
    unreachable: (route) => route.abort(),
  };
  for (const [what, answer] of Object.entries(answers)) {
    const { page, seen } = await open(t, RECIPES, { answer });
    await settle(page);
    assert.equal(seen.asked, 1, `bar.js was not asked for when ${what}`);
    assert.ok(await isOld(page), `the page lost its own bar when ${what}`);
    await press(page.getByRole('button', { name: 'Projects' }));
    assert.ok(await page.locator('#menu').isVisible(), `the page's own bar is dead when ${what}`);
  }
});

test('a page does not wait for a shared bar that never arrives', async (t) => {
  // `open` returns only after the page's load event, so a page that waits would time out there.
  const { page, seen } = await open(t, GAME, { answer: () => new Promise(() => {}) });
  assert.equal(await page.evaluate(() => document.readyState), 'complete');
  await press(page.locator('#own'));
  await press(page.getByRole('button', { name: 'Projects' }));
  assert.ok(await page.locator('#menu').isVisible() && (await isOld(page)), 'the page lost its own bar');
  assert.deepEqual(seen, { problems: [], asked: 1 });
});

test('a bar in use is never swapped, and is once it is free', async (t) => {
  const uses = {
    'the game is on': [{ attributes: 'data-bar-hold' }, null, (page) => page.evaluate(() => document.documentElement.removeAttribute('data-bar-hold'))],
    'the projects are open': [{}, (page) => press(page.getByRole('button', { name: 'Projects' })), async (page) => { await page.keyboard.press('Escape'); await page.locator('#own').focus(); }],
    'the keyboard is in it': [{}, (page) => main(page).locator('a').first().focus(), (page) => page.locator('#own').focus()],
  };
  for (const [what, [attributes, start, stop]] of Object.entries(uses)) {
    let send;
    const wait = new Promise((resolve) => { send = resolve; });
    const { page } = await open(t, GAME, { ...attributes, answer: async (route) => { await wait; await route.fulfill({ contentType: types['.js'], body: bar }); } });
    await start?.(page);
    send();
    await settle(page);
    assert.ok(await isOld(page), `the bar was swapped while ${what}`);
    await stop(page);
    await page.locator(`header a[href="${STUDY}"]`).waitFor({ state: 'attached', timeout: 15000 });
    assert.ok(!(await isOld(page)), `the bar was never swapped after ${what}`);
  }
});

test('the same bar is left alone', async (t) => {
  const { page, seen } = await open(t, RECIPES, { shown: nav.replace(/\n\s*/g, '\n      '), answer: async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.fulfill({ contentType: types['.js'], body: bar });
  } });
  await main(page).evaluate((one) => { one.kept = true; });
  await settle(page);
  assert.equal(seen.asked, 1);
  assert.equal(await main(page).evaluate((one) => one.kept), true, 'the same bar was swapped');
});
