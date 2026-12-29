// Opens the site in Chrome and checks what a visitor would get.
// SITE_DIR picks the folder to test. By default a fresh copy of the site is tested.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import axe from 'axe-core';
import { chromium } from 'playwright';
import { linksIn, menuIn } from './shared.mjs';
import { repo, siteFiles, stage, version } from './stage.mjs';
import { GAP, unfinished } from './publish.mjs';
import { ownLine, withFooter } from '../tools/footer.mjs';

const origin = 'https://amoraide.dev';
const RECIPES = 'https://recipes.amoraide.dev/';
const GAME = 'https://game.amoraide.dev/';
const BOARD = '/swarm-503-leaderboards.html';
const STUDY = 'https://lituk.amoraide.dev/';
const projects = ['/recipes-details.html', '/life-in-the-uk-details.html', '/swarm-503-details.html', BOARD];
const pages = ['/', '/about.html', '/404.html', ...projects];
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };
const AUTH = 'https://auth.amoraide.dev';
const policy = `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src ${AUTH}; base-uri 'none'; form-action 'none'`;
// A made-up address for the game service. Its answers are written below, so nothing is really asked.
const SERVICE = 'https://scores.example';
const cors = { 'access-control-allow-origin': origin };
const noScores = { best_time: [], most_kills: [], lifetime_kills: [], best_player: [] };
const addressIn = (html) => html.match(/data-service="([^"]*)"/)?.[1];
const policyIn = (html) => html.match(/Content-Security-Policy" content="([^"]*)"/)?.[1] ?? '';
// The policy of a page: sign-in may be asked, and with a service address that one origin too, and no other.
const policyFor = (html) => (addressIn(html) ? policy.replace(`connect-src ${AUTH}`, `connect-src ${AUTH} ${new URL(addressIn(html)).origin}`) : policy);
// What sign-in answers. It is written here, so the real one is never asked.
const fromSignIn = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' };
const NOBODY = { signedIn: false };
const ADA = { signedIn: true, id: '1', username: 'ada', role: 'user' };
// Where the account link leads before anyone is signed in: back to this page afterwards.
const signInFrom = (url) => `${AUTH}/?${new URLSearchParams({ return: origin + url })}`;
// The same bar and footer as on my other projects. nav.html and footer.html come from the design system, which checks their links.
const sharedPart = (name) => readFile(path.join(repo, name), 'utf8');
const [sharedBar, sharedFooter] = [await sharedPart('nav.html'), await sharedPart('footer.html')];
const menu = linksIn(sharedBar).map(({ href }) => href);
const menuNames = linksIn(sharedBar.split('<button')[0]).map(({ label }) => label);
const menuLists = Object.fromEntries(menuIn(sharedBar).map(({ label, links }) => [label, links.map((link) => link.label)]));
const source = 'https://github.com/amoraide/amoraide.github.io';
const shared = ['/', '/about.html', ...projects];
// The same footer on all my projects, then the support address and this site's line.
const footerLinks = linksIn(sharedFooter).map(({ href }) => href).filter((href) => href.startsWith('https:'));
// The one link in footer.html that is not a web page: it writes to the support address.
function supportLink(footer) {
  const found = [...footer.matchAll(/href="([^"]*)">([^<]*)</g)].filter(([, address]) => !address.startsWith('https:'));
  assert.equal(found.length, 1, 'the footer needs one support address');
  const [, address, shown] = found[0];
  return { address, shown };
}
// What each page links to itself, between the bar and the footer.
const links = {
  '/': ['https://www.linkedin.com/in/angeloromualdo', 'https://github.com/amoraide', GAME, RECIPES, STUDY],
  '/about.html': [],
  '/404.html': [`${origin}/`],
  '/recipes-details.html': [RECIPES, 'https://github.com/amoraide/recipes'],
  '/life-in-the-uk-details.html': ['https://lituk.amoraide.dev/', 'https://github.com/amoraide/lituk'],
  '/swarm-503-details.html': [GAME, origin + BOARD, 'https://github.com/amoraide/swarm-503'],
  // Names on the leaderboard are chosen by players, so the page says how to report one.
  [BOARD]: ['mailto:support@amoraide.dev', GAME],
};

let dir, temporary, browser, files;

before(async () => {
  dir = process.env.SITE_DIR;
  if (!dir) {
    dir = temporary = await mkdtemp(path.join(tmpdir(), 'site-'));
    await stage(dir);
  }
  files = new Map();
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const full = path.join(entry.parentPath, entry.name);
    files.set('/' + path.relative(dir, full), await readFile(full));
  }
  browser = await chromium.launch({ channel: 'chrome' });
});

after(async () => {
  await browser?.close();
  if (temporary) await rm(temporary, { recursive: true, force: true });
});

// Serves the files at the real address, so https rules apply and no local server is needed.
async function open(t, url, { html, service, account = NOBODY, ...options } = {}) {
  const context = await browser.newContext(options);
  t.after(() => context.close());
  const problems = [];
  // Once the site has its real service address, checks still never ask that service.
  const live = addressIn(files.get(BOARD).toString());
  await context.route('**/*', async (route) => {
    const { origin: from, pathname } = new URL(route.request().url());
    // Sign-in is asked by scripts and answered here. Its pages, opened by a link, are just another outside page.
    if (from === AUTH && !route.request().isNavigationRequest()) {
      if (typeof account === 'function') return account(route);
      if (pathname === '/me') return route.fulfill({ headers: fromSignIn, json: account });
    }
    if (service && from === SERVICE) return service(route);
    if (live && from === new URL(live).origin) return route.fulfill({ headers: cors, json: noScores });
    if (from !== origin) {
      if (!route.request().isNavigationRequest()) problems.push(`outside request: ${route.request().url()}`);
      return route.fulfill({ contentType: 'text/html', body: '<title>outside</title>' });
    }
    const name = pathname.endsWith('/') ? pathname + 'index.html' : pathname;
    const body = html && pathname === url ? html : files.get(name);
    if (body === undefined) {
      problems.push(`missing file: ${name}`);
      return route.fulfill({ status: 404, body: '' });
    }
    return route.fulfill({ contentType: types[path.extname(name)] ?? 'text/plain', body });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
  });
  await page.goto(origin + url);
  return { context, page, problems };
}

test('only the expected files are published', () => {
  assert.deepEqual([...files.keys()].sort(), siteFiles.map((file) => '/' + file).sort(), 'unexpected published files');
});

test('no draft text is left', () => {
  for (const [name, body] of files) {
    assert.doesNotMatch(body.toString(), /data-draft|\bTODO\b|lorem ipsum/i, `draft text in ${name}`);
  }
});

test('pages load with no errors, missing files or outside requests', async (t) => {
  for (const url of pages) {
    const { page, problems } = await open(t, url);
    await page.waitForLoadState('networkidle');
    assert.deepEqual(problems, [], `problems on ${url}`);
  }
});

test('pages ask for the current style and script', () => {
  for (const [name, body] of files) {
    if (!name.endsWith('.html')) continue;
    const scripts = ['/theme.js', '/account.js', ...['/bugs.js', '/leaderboard.js'].filter((file) => body.includes(file))];
    for (const file of ['/design-system.css', '/style.css', ...scripts]) {
      const wanted = `"${file}?v=${version(files.get(file))}"`;
      assert.ok(body.includes(wanted), `${name} may use an old ${file}`);
    }
  }
});

test('shared links have a preview', async (t) => {
  for (const url of shared) {
    const { page } = await open(t, url);
    const tags = await page.locator('meta[property^="og:"]').evaluateAll((all) => Object.fromEntries(all.map((tag) => [tag.getAttribute('property'), tag.content])));
    assert.ok(tags['og:title'] && tags['og:description'], `no preview words on ${url}`);
    assert.equal(tags['og:url'], origin + url, `the preview of ${url} is for another page`);
    assert.ok(tags['og:image']?.startsWith(`${origin}/`), `no preview picture on ${url}`);
    const picture = files.get(tags['og:image'].slice(origin.length));
    assert.ok(picture, `the preview picture of ${url} is not published`);
    // A PNG holds its width and height at bytes 16 and 20.
    assert.deepEqual([picture.readUInt32BE(16), picture.readUInt32BE(20)], [1200, 630], 'the preview picture has the wrong size');
  }
});

test('links go to the right places over https', async (t) => {
  const support = supportLink(await readFile(path.join(repo, 'footer.html'), 'utf8'));
  assert.ok(support.shown.includes('@') && support.address.endsWith(`:${support.shown}`), 'the support address is not shown as it is');
  for (const [url, own] of Object.entries(links)) {
    const { page } = await open(t, url);
    assert.equal(await page.locator('footer > p').first().locator('a').textContent(), support.shown, `the support address is not shown on ${url}`);
    const expected = [...menu, signInFrom(url), ...own, ...footerLinks, support.address, source];
    const found = await page.locator('a').evaluateAll((all) => all.map((a) => a.href));
    assert.deepEqual(found, expected, `unexpected links on ${url}`);
  }
});

test('outside links open one safe new tab and leave the page alone', async (t) => {
  for (const url of shared) {
    const { context, page } = await open(t, url);
    let reloads = 0;
    page.on('framenavigated', () => { reloads += 1; });
    // My other projects have their own addresses, but open in the same tab like the rest of the menu.
    const isMine = (address) => /^https:\/\/([a-z0-9-]+\.)?amoraide\.dev\//.test(address);
    const outside = [];
    for (const link of await page.locator('a[href^="http"]').all()) {
      if (!isMine(await link.getAttribute('href'))) outside.push(link);
      else assert.equal(await link.getAttribute('target'), null, `a project opens in a new tab on ${url}`);
    }
    assert.ok(outside.length > 0, `no outside links on ${url}`);
    for (const link of outside) {
      const before = context.pages().length;
      const [tab] = await Promise.all([context.waitForEvent('page', { timeout: 5000 }), link.click()]);
      await tab.waitForLoadState();
      assert.equal(context.pages().length, before + 1, 'more than one tab opened');
      assert.equal(await tab.evaluate(() => window.opener), null, 'the new tab can control this page');
    }
    assert.equal(reloads, 0, 'the page reloaded');
  }
});

test('the menu moves between pages, marks the current one and keeps the theme', async (t) => {
  const { page } = await open(t, '/', { colorScheme: 'light' });
  await choose(page, 'Dark');
  const dark = await background(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  assert.deepEqual(await nav.getByRole('link').allInnerTexts(), menuNames, 'the menu has other names');
  for (const [name, url, inProject] of [['About', '/about.html'], ['Project details', '/recipes-details.html', 'Recipes'], ['Leaderboards', BOARD, 'Swarm 503'], ['Project details', '/swarm-503-details.html', 'Swarm 503'], ['Home', '/']]) {
    if (inProject) await nav.getByRole('button', { name: 'Projects' }).click();
    await (inProject ? nav.getByRole('list', { name: inProject }) : nav).getByRole('link', { name, exact: true }).click();
    await page.waitForURL(origin + url);
    assert.deepEqual(await page.locator('[aria-current="page"]').evaluateAll((all) => all.map((one) => one.textContent)), [name], `wrong page marked on ${url}`);
    assert.equal(await page.locator('button[aria-current="true"]').count(), inProject ? 1 : 0, `Projects is marked wrongly on ${url}`);
    assert.equal(await background(page), dark, `the theme is lost on ${url}`);
  }
});

test('the list of projects opens, closes and fits', async (t) => {
  for (const [width, height, size] of [[320, 640, 'Normal'], [320, 640, 'Extra large'], [390, 844, 'Normal'], [390, 844, 'Extra large'], [844, 390, 'Normal'], [1280, 800, 'Normal']]) {
    const where = `at ${width} by ${height} with ${size} text`;
    const { page } = await open(t, BOARD, { viewport: { width, height } });
    await choose(page, size);
    const button = page.getByRole('button', { name: 'Projects' });
    const list = page.locator('#menu');
    assert.ok(await list.isHidden(), `the projects are open from the start ${where}`);
    await button.press('Enter');
    assert.ok(await list.isVisible(), `the projects do not open ${where}`);
    assert.deepEqual(await list.getByRole('list').evaluateAll((all) => Object.fromEntries(all.map((one) => [document.getElementById(one.getAttribute('aria-labelledby')).textContent, [...one.querySelectorAll('a')].map((a) => a.textContent)]))), menuLists);
    await list.evaluate((one) => Promise.all(one.getAnimations().map((moving) => moving.finished)));
    const [above, panel] = [await button.boundingBox(), await list.boundingBox()];
    assert.ok(panel.y >= above.y + above.height, `the projects cover their button ${where}`);
    assert.ok(panel.x >= 0 && panel.x + panel.width <= width && panel.y + panel.height <= height, `the projects leave the screen ${where}`);
    for (const link of await list.getByRole('link').all()) assert.ok((await link.boundingBox()).height >= 44, `a project link is hard to tap ${where}`);
    await page.keyboard.press('Tab');
    assert.ok(await list.getByRole('link').first().evaluate((one) => one === document.activeElement), `Tab does not go into the projects ${where}`);
    await page.keyboard.press('Escape');
    assert.ok(await list.isHidden(), `Escape does not close the projects ${where}`);
    assert.ok(await button.evaluate((one) => one === document.activeElement), `the keyboard focus is lost ${where}`);
    await button.click();
    await page.getByRole('button', { name: 'Settings' }).click();
    assert.ok(await list.isHidden(), `the projects stay open behind the settings ${where}`);
  }
});

test('the bar is one row on phones', async (t) => {
  for (const account of [NOBODY, ADA, { ...ADA, username: 'a-very-long-username-indeed' }]) {
    for (const [width, size] of [[320, 'Normal'], [390, 'Normal'], [390, 'Large']]) {
      const who = account.username ?? 'nobody';
      const { page } = await open(t, '/', { account, viewport: { width, height: 800 } });
      if (account.signedIn) await page.locator('button.account').waitFor();
      await choose(page, size);
      const boxes = await page.locator('header nav > :is(a, button), header > .account, header > .theme').evaluateAll((all) => all.filter((one) => one.checkVisibility()).map((one) => one.getBoundingClientRect().toJSON()));
      const bottoms = boxes.map((box) => box.bottom);
      assert.ok(Math.max(...bottoms) - Math.min(...bottoms) < 20, `the bar needs two rows at ${width} with ${size} text for ${who}`);
      assert.ok(boxes.every((box) => box.right <= width), `the bar runs off at ${width} with ${size} text for ${who}`);
      const { height } = await page.locator('header > .account').boundingBox();
      assert.ok(height >= 44, `the account is hard to tap at ${width} with ${size} text`);
    }
  }
});

test('signed out, or with sign-in not answering properly, the link stays', async (t) => {
  const reply = (options) => (route) => route.fulfill({ headers: fromSignIn, ...options });
  const answers = {
    'nobody': NOBODY,
    'an error': reply({ status: 500, body: '' }),
    'a refusal': reply({ status: 403, body: '' }),
    'not JSON': reply({ body: '<p>hello' }),
    'an odd answer': reply({ json: {} }),
    'no network': (route) => route.abort(),
  };
  for (const [what, account] of Object.entries(answers)) {
    const { page } = await open(t, '/about.html', { account });
    await page.waitForLoadState('networkidle');
    const link = page.locator('header > .account');
    assert.deepEqual(await link.evaluateAll((all) => all.map((one) => [one.tagName, one.textContent, one.href])), [['A', 'Sign in', signInFrom('/about.html')]], `the link changed after ${what}`);
  }
});

test('signed in, the bar shows the name, and signing out asks sign-in', async (t) => {
  for (const url of pages) {
    const sent = [];
    let person = ADA;
    const account = async (route) => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      sent.push(`${request.method()} ${pathname}`);
      if (pathname === '/me') return route.fulfill({ headers: fromSignIn, json: person });
      person = NOBODY;
      return route.fulfill({ status: 204, headers: fromSignIn });
    };
    const { page, problems } = await open(t, url, { account });
    const button = page.getByRole('button', { name: 'Account: ada' });
    await button.click();
    const panel = page.getByRole('dialog', { name: 'Account' });
    assert.equal(await panel.locator('.account-who').innerText(), 'Signed in as ada', `the panel does not say who on ${url}`);
    assert.equal(await panel.getByRole('link', { name: 'Your account' }).getAttribute('href'), signInFrom(url));
    assert.equal(await panel.getByRole('link', { name: 'Privacy policy' }).getAttribute('href'), new URL('/privacy', signInFrom(url)).href);
    // The page loads again and shows the link before it has asked who is signed in.
    const askedAgain = page.waitForResponse((response) => new URL(response.url()).pathname === '/me');
    await panel.getByRole('button', { name: 'Sign out' }).click();
    await askedAgain;
    await page.getByRole('link', { name: 'Sign in' }).waitFor();
    assert.deepEqual(sent, ['GET /me', 'POST /sign-out', 'GET /me'], `signing out asked wrongly on ${url}`);
    assert.deepEqual(problems, [], `problems on ${url}`);
  }
});

test('a name from sign-in is only text, and someone without one is asked to choose', async (t) => {
  const username = '<img src=x onerror="window.hacked = true">';
  const { page } = await open(t, '/', { account: { ...ADA, username } });
  await page.locator('button.account').click();
  assert.equal(await page.locator('.account-who').textContent(), `Signed in as ${username}`, 'the name is not shown as text');
  const { page: nameless } = await open(t, '/', { account: { ...ADA, username: null } });
  await nameless.getByRole('button', { name: 'Account', exact: true }).click();
  assert.ok(await nameless.getByRole('link', { name: 'Choose a username' }).isVisible(), 'nobody is asked to choose a name');
});

test('a failed sign out says so', async (t) => {
  const account = (route) => (route.request().url().endsWith('/me')
    ? route.fulfill({ headers: fromSignIn, json: ADA })
    : route.fulfill({ status: 500, headers: fromSignIn }));
  const { page } = await open(t, '/', { account });
  await page.locator('button.account').click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByText('Could not sign out. Try again.').waitFor();
});

test('every page ends with the shared footer and one line of this site', async () => {
  const footer = await readFile(path.join(repo, 'footer.html'), 'utf8');
  for (const [name, body] of files) {
    if (!name.endsWith('.html')) continue;
    const html = body.toString();
    assert.ok(html.includes(`<footer>\n${footer}${ownLine}  </footer>`), `${name} has another footer: run npm run footer`);
    assert.equal(html.match(/Made with AI/g).length, 1, `${name} says it twice`);
  }
});

test('npm run footer puts a changed footer into a page', () => {
  const page = '<main></main>\n  <footer>\n<p>old</p>\n  </footer>\n';
  const changed = withFooter(page, '<p>new $& words</p>\n');
  assert.equal(changed, `<main></main>\n  <footer>\n<p>new $& words</p>\n${ownLine}  </footer>\n`);
  assert.equal(withFooter(changed, '<p>new $& words</p>\n'), changed);
  assert.throws(() => withFooter('<main></main>', ''), /no <footer>/);
});

test('the footer has two columns on a phone, one per group on a desktop, and links easy to tap', async (t) => {
  for (const url of pages) {
    for (const [width, columns] of [[320, 2], [390, 2], [1280, 5]]) {
      const { page } = await open(t, url, { viewport: { width, height: 800 } });
      const nav = page.getByRole('navigation', { name: 'Footer' });
      const lefts = await nav.locator(':scope > div').evaluateAll((all) => all.map((one) => Math.round(one.getBoundingClientRect().left)));
      assert.equal(new Set(lefts).size, columns, `the footer has other columns on ${url} at ${width}px`);
      for (const link of await page.locator('footer li a, footer > p:first-of-type a').all()) assert.ok((await link.boundingBox()).height >= 44, `a footer link is hard to tap on ${url}`);
    }
  }
});

test('the footer may not be published with the support address missing', async () => {
  assert.deepEqual(unfinished([['a.html', `<p>[SUPPORT ADDRESS ${GAP}</p>`], ['b.html', '<p>done</p>']]), ['a.html']);
  assert.deepEqual(unfinished([['b.html', '<p>done</p>']]), []);
  // Only publishing runs it, so that everything else can be merged meanwhile.
  const workflow = await readFile(path.join(repo, '.github/workflows/pages.yml'), 'utf8');
  assert.match(workflow, /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/master'\n +run: node checks\/publish\.mjs _site\n/);
});

test('the content policy blocks injected scripts', async (t) => {
  for (const url of pages) {
    const source = files.get(url === '/' ? '/index.html' : url).toString();
    const attack = '<script>window.hacked = true</script><img src="/none.png" onerror="window.hacked = true">';
    const { page } = await open(t, url, { html: source.replace('</main>', `${attack}</main>`) });
    await page.waitForLoadState('networkidle');
    assert.equal(await page.evaluate(() => window.hacked), undefined, `injected script ran on ${url}`);
    const content = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    assert.equal(content, policyFor(source), `policy changed on ${url}`);
  }
});

test('pages are accessible in light and dark, on phone and desktop', async (t) => {
  for (const url of pages) {
    for (const colorScheme of ['light', 'dark']) {
      for (const width of [320, 1280]) {
        const { page } = await open(t, url, { colorScheme, viewport: { width, height: 800 } });
        // Checked with the settings open and the biggest text, where most can go wrong.
        await page.getByRole('button', { name: 'Settings' }).click();
        await page.getByRole('radio', { name: 'Extra large' }).check();
        await page.evaluate(axe.source);
        for (const panel of ['Settings', 'Projects']) {
          if (panel === 'Projects') await page.getByRole('button', { name: panel }).press('Enter');
          await page.evaluate(() => Promise.all(document.querySelector('#menu').getAnimations().map((moving) => moving.finished)));
          const { violations } = await page.evaluate(() => window.axe.run());
          const found = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`);
          assert.deepEqual(found, [], `accessibility problems on ${url} with ${panel} open (${colorScheme}, ${width}px)`);
        }
      }
    }
  }
});

test('the account panel is accessible and fits', async (t) => {
  for (const colorScheme of ['light', 'dark']) {
    for (const width of [320, 1280]) {
      const { page } = await open(t, '/', { account: ADA, colorScheme, viewport: { width, height: 800 } });
      const button = page.locator('button.account');
      await button.waitFor();
      await choose(page, 'Extra large');
      await button.press('Enter');
      const panel = page.getByRole('dialog', { name: 'Account' });
      await panel.evaluate((one) => Promise.all(one.getAnimations().map((moving) => moving.finished)));
      const [above, box] = [await button.boundingBox(), await panel.boundingBox()];
      assert.ok(box.y >= above.y + above.height && box.x >= 0 && box.x + box.width <= width, `the account panel is in the wrong place at ${width}px`);
      await page.evaluate(axe.source);
      const { violations } = await page.evaluate(() => window.axe.run());
      assert.deepEqual(violations.map((v) => v.id), [], `accessibility problems (${colorScheme}, ${width}px)`);
    }
  }
});

test('nothing runs off the side of a small phone', async (t) => {
  for (const url of pages) {
    const { page } = await open(t, url, { viewport: { width: 320, height: 640 } });
    for (const size of ['Normal', 'Extra large']) {
      await choose(page, size);
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(extra <= 0, `${url} is ${extra}px too wide with ${size} text`);
    }
    const button = page.getByRole('button', { name: 'Settings' });
    await button.click();
    const [above, panel] = [await button.boundingBox(), await page.getByRole('dialog').boundingBox()];
    assert.ok(panel.y >= above.y + above.height, `the settings cover their button on ${url}`);
  }
});

test('the bar stays at the top, except where it would take too much room', async (t) => {
  for (const [width, height, size, stays] of [[390, 844, 'Normal', true], [844, 390, 'Normal', false], [320, 640, 'Extra large', false]]) {
    const { page } = await open(t, '/about.html', { viewport: { width, height } });
    await choose(page, size);
    await page.evaluate(() => scrollTo(0, 600));
    const { y } = await page.locator('header').boundingBox();
    assert.equal(y === 0, stays, `the bar is in the wrong place at ${width} by ${height} with ${size} text`);
  }
});

test('the timeline runs from newest to oldest', async (t) => {
  const { page } = await open(t, '/about.html');
  const chapters = await page.locator('.chapter').evaluateAll((all) =>
    all.map((one) => ({
      period: one.querySelector('h3 + p').textContent.match(/\d{4}|now/g),
      years: [...one.querySelectorAll('h4')].map((year) => Number(year.textContent)),
    })),
  );
  assert.ok(chapters.length > 1, 'the timeline has no chapters');
  const all = chapters.flatMap(({ years }) => years);
  assert.deepEqual(all, all.toSorted((a, b) => b - a), 'a year is out of order');
  for (const [index, { period, years }] of chapters.entries()) {
    assert.equal(new Set(years).size, years.length, 'a chapter has the same year twice');
    // Only the newest chapter is still going.
    const end = index === 0 ? 'now' : String(years[0]);
    assert.deepEqual(period, [String(years.at(-1)), end], 'the years of a chapter do not match its entries');
  }
});

test('nothing moves with less motion', async (t) => {
  const moves = (page) => page.locator('.projects li').first().evaluate((one) => getComputedStyle(one).transitionDuration !== '0s');
  const { page } = await open(t, '/');
  assert.ok(await moves(page), 'the cards never move');
  await choose(page, 'Less');
  assert.equal(await moves(page), false, 'the setting is ignored');
  assert.equal(await page.locator('.bugs').isVisible(), false, 'the bugs ignore the setting');
  const { page: quiet } = await open(t, '/', { reducedMotion: 'reduce' });
  assert.equal(await quiet.locator('.bugs').isVisible(), false, 'the bugs ignore the device setting');
  assert.equal(await moves(quiet), false, 'the device setting is ignored');

  // The ribbon, the big ring, and the branch and ring of an entry.
  const parts = [['.chapter', '::before'], ['.chapter-head svg', null], ['.chapter > ol > li', '::before'], ['.chapter > ol > li', '::after']];
  const moving = (page) =>
    page.evaluate((parts) => parts.filter(([name, part]) => getComputedStyle(document.querySelector(name), part).animationName !== 'none').length, parts);
  const { page: about } = await open(t, '/about.html');
  assert.equal(await moving(about), parts.length, 'the timeline never moves');
  await choose(about, 'Less');
  assert.equal(await moving(about), 0, 'the timeline ignores the setting');
  const { page: quietAbout } = await open(t, '/about.html', { reducedMotion: 'reduce' });
  assert.equal(await moving(quietAbout), 0, 'the timeline ignores the device setting');
});

// Picks the bug closest to the middle of a phone, and a place just beside it: [bug, x, y].
// The place is on the side of the nearer edge. From the other side, the bug can bounce off that edge and come back.
const besideBug = (page, gap) =>
  page.locator('.bugs path').evaluateAll(
    (all, gap) =>
      all
        .map((bug, index) => {
          const { e: x, f: y } = bug.transform.baseVal[0].matrix;
          return [index, x < 195 ? x - gap : x + gap, y];
        })
        .sort((a, b) => Math.hypot(a[1] - 195, a[2] - 180) - Math.hypot(b[1] - 195, b[2] - 180))[0],
    gap,
  );
const distance = (page, bug, x, y) =>
  page.locator('.bugs path').nth(bug).evaluate((one, [x, y]) => Math.hypot(one.transform.baseVal[0].matrix.e - x, one.transform.baseVal[0].matrix.f - y), [x, y]);

test('the bugs wander, run from a mouse and stay faint behind words', async (t) => {
  const { page } = await open(t, '/', { viewport: { width: 390, height: 844 } });
  const places = () => page.locator('.bugs path').evaluateAll((all) => all.map((bug) => bug.getAttribute('transform')));
  const before = await places();
  assert.ok(before.length >= 14, 'there are hardly any bugs');
  // Every frame for two seconds: how visible is each bug whose middle is on a line of text?
  const behind = await page.evaluate(async () => {
    const seen = [];
    const words = document.createRange();
    words.selectNodeContents(document.querySelector('.intro'));
    const lines = [...words.getClientRects()];
    const start = performance.now();
    while (performance.now() - start < 2000) {
      await new Promise(requestAnimationFrame);
      for (const bug of document.querySelectorAll('.bugs path')) {
        const { e: x, f: y } = bug.transform.baseVal[0].matrix;
        if (lines.some((line) => x > line.left && x < line.right && y > line.top && y < line.bottom)) seen.push(Number(bug.getAttribute('opacity')));
      }
    }
    return { count: seen.length, most: Math.max(...seen) };
  });
  // First, because bugs that stand still may all happen to stand beside the words.
  assert.notDeepEqual(await places(), before, 'the bugs stand still');
  assert.ok(behind.count > 0, 'no bug went behind the words');
  assert.ok(behind.most <= 0.15, `bugs make the words hard to read: ${behind.most}`);

  const [bug, x, y] = await besideBug(page, 10);
  await page.mouse.move(x, y);
  await page.waitForTimeout(1200);
  const away = await distance(page, bug, x, y);
  assert.ok(away > 60, `a bug stays ${Math.round(away)} pixels from the mouse`);
});

test('a tap scares the bugs', async (t) => {
  const { page } = await open(t, '/', { viewport: { width: 390, height: 844 }, hasTouch: true });
  const [bug, x, y] = await besideBug(page, 30);
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(700);
  const away = await distance(page, bug, x, y);
  assert.ok(away > 80, `the bug is only ${Math.round(away)} pixels from the tap`);
});

test('more contrast sends the bugs away', async (t) => {
  const { page } = await open(t, '/');
  assert.ok(await page.locator('.bugs').isVisible(), 'the bugs are missing');
  await choose(page, 'More');
  assert.equal(await page.locator('.bugs').isVisible(), false, 'the bugs stay');
});

const background = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const textSize = (page, part = '.intro') => page.locator(part).evaluate((one) => Number.parseFloat(getComputedStyle(one).fontSize));

// Two settings can offer the same words, such as "Same as device", so those also need the setting's title.
async function choose(page, name, title) {
  await page.getByRole('button', { name: 'Settings' }).click();
  const place = title ? page.getByRole('group', { name: title }) : page;
  await place.getByRole('radio', { name, exact: true }).check();
  await page.getByRole('button', { name: 'Done' }).click();
}

test('the theme follows the device, and the settings override it', async (t) => {
  const { page } = await open(t, '/', { colorScheme: 'light' });
  const light = await background(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  assert.notEqual(await background(page), light, 'the page ignores the device setting');

  await choose(page, 'Light');
  assert.equal(await background(page), light, 'the setting does not change the theme');
  await page.reload();
  assert.equal(await background(page), light, 'the choice is lost on reload');

  await choose(page, 'Same as device', 'Theme');
  assert.notEqual(await background(page), light, 'the page stopped following the device');
});

test('a chosen color and more contrast are used and remembered', async (t) => {
  const color = (page, part) => page.locator(part).first().evaluate((one) => getComputedStyle(one).color);
  const { page } = await open(t, '/', { colorScheme: 'light' });
  const [usual, quiet] = [await color(page, 'footer a'), await color(page, 'main .muted')];
  const seen = new Set();
  for (const name of ['Magenta', 'Teal', 'Orange']) {
    await choose(page, name);
    seen.add(await color(page, 'footer a'));
  }
  assert.equal(seen.size, 3, 'two colors look the same');
  await choose(page, 'More', 'Contrast');
  assert.notEqual(await color(page, 'main .muted'), quiet, 'more contrast changes nothing');
  await page.goto(`${origin}/about.html`);
  assert.equal(await color(page, 'footer a'), [...seen].at(-1), 'the color is forgotten');
  await choose(page, 'Default');
  assert.equal(await color(page, 'footer a'), usual, 'the first color does not come back');
});

test('each text size is bigger than the one before, and is remembered', async (t) => {
  const { page } = await open(t, '/', { viewport: { width: 390, height: 844 } });
  const normal = await textSize(page);
  const heading = await textSize(page, 'h1');
  let last = 0;
  for (const name of ['Extra small', 'Small', 'Normal', 'Large', 'Extra large']) {
    await choose(page, name);
    const size = await textSize(page);
    assert.ok(size > last, `${name} is not bigger than the size before it`);
    last = size;
    if (name !== 'Extra small') continue;
    assert.ok(size <= normal * 0.8, 'Extra small is hardly smaller than normal');
    assert.ok(await textSize(page, 'h1') <= heading * 0.8, 'the heading ignores the text size');
    const button = await page.getByRole('button', { name: 'Settings' }).boundingBox();
    assert.ok(button.height >= 44, 'the button is hard to tap with small text');
  }
  await page.goto(`${origin}/about.html`);
  await page.getByRole('button', { name: 'Settings' }).click();
  assert.ok(await page.getByRole('radio', { name: 'Extra large' }).isChecked(), 'the text size is forgotten');
  await page.getByRole('button', { name: 'Done' }).click();
  await choose(page, 'Normal');
  await page.goto(`${origin}/`);
  assert.equal(await textSize(page), normal, 'normal is not the size a new visitor gets');
});

test('the settings work from the keyboard', async (t) => {
  const { page } = await open(t, '/');
  const button = page.getByRole('button', { name: 'Settings' });
  const panel = page.getByRole('dialog', { name: 'Settings' });
  await button.press('Enter');
  assert.ok(await panel.isVisible(), 'the settings do not open');
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowDown');
  assert.ok(await page.getByRole('radio', { name: 'Light', exact: true }).isChecked(), 'the arrow keys do not choose');
  await page.keyboard.press('Escape');
  assert.ok(await panel.isHidden(), 'Escape does not close the settings');
  assert.ok(await button.evaluate((one) => one === document.activeElement), 'the keyboard focus is lost');
});

test('an open page picks up a setting changed elsewhere', async (t) => {
  const { context, page } = await open(t, '/', { colorScheme: 'light' });
  const other = await context.newPage();
  await other.goto(`${origin}/about.html`);
  await choose(other, 'Dark');
  // A cookie tells nobody that it changed, so a page looks again when it is shown again.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, { timeout: 2000 });
  // Chrome under test does not keep pages for Back, so this sends the event a kept page gets.
  await page.evaluate(() => {
    document.cookie = 'settings=theme.light; Domain=amoraide.dev; Path=/; Secure';
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light', 'Back shows the old theme');
  assert.ok(await page.locator('[value="light"]').isChecked(), 'the settings show the old choice');
});

test('choices are kept in one cookie for all my projects', async (t) => {
  const { context, page } = await open(t, '/');
  const kept = async () => (await context.cookies()).map(({ name, value, domain, path: where, secure, sameSite }) => ({ name, value, domain, where, secure, sameSite }));
  const cookie = (value) => [{ name: 'settings', value, domain: '.amoraide.dev', where: '/', secure: true, sameSite: 'Lax' }];
  const aYear = async () => Math.abs((await context.cookies())[0].expires - Date.now() / 1000 - 365 * 24 * 60 * 60) < 60;
  assert.deepEqual(await kept(), [], 'something is stored before anyone chooses');
  await choose(page, 'Dark');
  await choose(page, 'Large');
  assert.deepEqual(await kept(), cookie('theme.dark_text-size.large'), 'the cookie is wrong');
  assert.ok(await aYear(), 'the cookie does not last a year');
  await context.addCookies([{ name: 'settings', value: 'theme.dark', domain: '.amoraide.dev', path: '/', secure: true, sameSite: 'Lax', expires: Math.round(Date.now() / 1000) + 3600 }]);
  await page.reload();
  assert.ok(await aYear(), 'a visit does not renew the cookie');
  await choose(page, 'Same as device', 'Theme');
  assert.deepEqual(await kept(), [], 'the cookie stays when everything is normal');
});

test('dark pages print as dark text on white, without buttons', async (t) => {
  const { page } = await open(t, '/', { colorScheme: 'dark' });
  await choose(page, 'Dark');
  await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).color), 'rgb(23, 27, 30)', 'the printed text is pale');
  assert.ok(await page.locator('header').isHidden(), 'the menu is printed');
});

test('the page works without JavaScript', async (t) => {
  const { page } = await open(t, '/', { javaScriptEnabled: false });
  assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), 'Angelo Romualdo');
  assert.deepEqual(await page.locator('button').allInnerTexts(), ['Projects'], 'a button that does nothing is shown');
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Leaderboards' }).click();
  await page.waitForURL(origin + BOARD);
  assert.ok(await page.getByText('need JavaScript').isVisible(), 'the leaderboards do not say why they are empty');
});

// The leaderboards page with the given service address, and a policy to match. An empty address is the page before going live.
function boardPage(address) {
  const html = files.get(BOARD).toString();
  const blank = html.replace(/data-service="[^"]*"/, 'data-service=""').replace(/ connect-src [^;"]*;/, ` connect-src ${AUTH};`);
  return address ? blank.replace('data-service=""', `data-service="${address}"`).replace(`connect-src ${AUTH}`, `connect-src ${AUTH} ${address}`) : blank;
}

// Opens the leaderboards page as it will be when live, with a service that answers as given.
async function openScores(t, answer, options) {
  const asked = [];
  const service = (route) => {
    asked.push(route.request().url());
    return typeof answer === 'function' ? answer(route) : route.fulfill({ headers: cors, json: answer });
  };
  const opened = await open(t, BOARD, { html: boardPage(SERVICE), service, ...options });
  return { ...opened, asked, board: opened.page.locator('#leaderboard') };
}

const settled = (page) => page.locator('#leaderboard:is([data-state="ready"], [data-state="unavailable"])').waitFor({ timeout: 10000 });
const scores = {
  best_time: [{ username: 'ada', value: 3600 }, { username: 'grace', value: 754 }, { username: 'alan', value: 59 }, { username: 'edsger', value: 5 }, { username: 'barbara', value: 0 }],
  most_kills: [{ username: 'ada', value: 9000 }],
  lifetime_kills: [{ username: 'ada', value: 1234567 }],
  best_player: [{ username: 'ada', value: 427 }],
};

test('the leaderboard address and the security policy agree', () => {
  const problem = (html) => {
    const address = addressIn(html);
    const allowed = policyIn(html).split(';').map((part) => part.trim()).filter((part) => part.startsWith('connect-src'));
    if (address === undefined) return 'there is no setting for the address';
    if (address && (!URL.canParse(address) || new URL(address).protocol !== 'https:')) return 'the address is not an https address';
    const wanted = address ? `connect-src ${AUTH} ${new URL(address).origin}` : `connect-src ${AUTH}`;
    return allowed.length === 1 && allowed[0] === wanted ? null : `the policy needs exactly: ${wanted}`;
  };
  assert.equal(problem(files.get(BOARD).toString()), null, 'the address and connect-src disagree');
  // The check itself, on pages that are right and wrong.
  const page = (address, connect) => `<meta http-equiv="Content-Security-Policy" content="default-src 'none';${connect}"><section data-service="${address}">`;
  assert.equal(problem(page('', ` connect-src ${AUTH};`)), null);
  assert.equal(problem(page('https://a.example/api', ` connect-src ${AUTH} https://a.example;`)), null);
  for (const [address, connect] of [['https://a.example', ''], ['https://a.example', ` connect-src ${AUTH};`], ['', ` connect-src ${AUTH} https://a.example;`], ['https://a.example', ` connect-src ${AUTH} https://b.example;`], ['https://a.example', ` connect-src ${AUTH} https://a.example https://b.example;`], ['https://a.example', ' connect-src *;'], ['http://a.example', ` connect-src ${AUTH} http://a.example;`]]) {
    assert.ok(problem(page(address, connect)), `${address || 'no address'} with "${connect}" passes`);
  }
});

test('the leaderboards say they are not open, and ask nothing, without an address', async (t) => {
  const { page, problems } = await open(t, BOARD, { html: boardPage('') });
  await page.waitForLoadState('networkidle');
  assert.ok(await page.getByText('not open yet').isVisible(), 'nothing says that the leaderboards are not open');
  assert.equal(await page.locator('.board').first().isVisible(), false, 'empty lists are shown without an address');
  assert.deepEqual(problems, [], 'something was asked for without an address');
});

test('the leaderboard shows four lists, asked for once', async (t) => {
  for (const width of [390, 1280]) {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const spy = async (route) => {
      await held;
      return route.fulfill({ headers: cors, json: scores });
    };
    const { page, board, asked, problems } = await openScores(t, spy, { viewport: { width, height: 800 } });
    await board.getByText('Loading scores').waitFor();
    const end = () => page.locator('footer').evaluate((one) => one.getBoundingClientRect().top + scrollY);
    const loading = await end();
    release();
    await settled(page);
    assert.equal(await end(), loading, `the page jumps when the scores arrive at ${width}px`);
    assert.deepEqual(await board.getByRole('heading', { level: 2 }).allInnerTexts(), ['Best time', 'Most bugs squashed in one round', 'Most bugs squashed ever', 'Best player']);
    const lists = await board.locator('ol').evaluateAll((all) => all.map((list) => [...list.children].map((row) => [...row.querySelectorAll('.player, .score')].map((part) => part.textContent).join(' '))));
    assert.deepEqual(lists, [['ada 1:00:00', 'grace 12:34', 'alan 0:59', 'edsger 0:05', 'barbara 0:00'], ['ada 9,000'], ['ada 1,234,567'], ['ada 7:07']]);
    assert.ok(await board.getByText('average time per round').isVisible(), 'the best player is not explained');
    assert.deepEqual(asked, [`${SERVICE}/leaderboard`], 'the service was not asked exactly once');
    assert.deepEqual(problems, []);
  }
});

test('the leaderboard is asked without cookies or passwords', async (t) => {
  const { context, page } = await openScores(t, scores);
  await context.addInitScript(() => {
    const real = window.fetch;
    window.fetch = (address, options) => {
      if (String(address).includes('scores')) window.sent = options.credentials;
      return real(address, options);
    };
  });
  await page.reload();
  await settled(page);
  assert.equal(await page.evaluate(() => window.sent), 'omit');
});

test('an empty leaderboard list says so', async (t) => {
  const { page, board } = await openScores(t, { ...noScores, most_kills: scores.most_kills });
  await settled(page);
  assert.equal(await board.getByText('No scores yet.').count(), 3);
  assert.equal(await board.getByRole('listitem').count(), 1);
});

test('the leaderboard says so when there are no scores to be had', async (t) => {
  const status = (code) => (route) => route.fulfill({ status: code, headers: cors, json: scores });
  const cases = {
    'a 503': status(503),
    'a 429': status(429),
    'no connection': (route) => route.abort(),
    'no answer': () => {},
    'a web page': (route) => route.fulfill({ headers: cors, contentType: 'text/html', body: '<h1>Oops</h1>' }),
    nothing: null,
    'a missing list': { ...scores, best_player: undefined },
    'a list that is not a list': { ...scores, best_player: 'ada' },
    'six scores': { ...scores, best_player: Array(6).fill(scores.best_player[0]) },
    'an entry with no name': { ...scores, best_player: [{ value: 1 }] },
    'a score in words': { ...scores, best_player: [{ username: 'ada', value: '427' }] },
    'part of a second': { ...scores, best_player: [{ username: 'ada', value: 4.5 }] },
    'an empty entry': { ...scores, best_player: [null] },
  };
  for (const [what, answer] of Object.entries(cases)) {
    const { page, board, problems } = await openScores(t, answer);
    await settled(page);
    assert.ok(await board.getByText('not available right now').isVisible(), `nothing is said after ${what}`);
    assert.equal(await board.getByRole('listitem').count(), 0, `names are shown after ${what}`);
    assert.equal(await board.getByRole('heading', { level: 2 }).count(), 0, `empty lists are shown after ${what}`);
    assert.ok(await page.getByRole('link', { name: 'Play Swarm 503' }).isVisible(), `the page breaks after ${what}`);
    assert.deepEqual(problems.filter((problem) => problem.startsWith('page error')), [], `the script throws after ${what}`);
  }
});

test('each name on the leaderboard can be reported, except your own', async (t) => {
  // Not names that sign-in would accept: they show that nothing gets out of the address or the label.
  const awkward = 'a b&c=d#e?f/g+"<é>';
  const longest = 'W'.repeat(20);
  const answer = { ...noScores, best_time: [{ username: awkward, value: 90 }, { username: 'ada', value: 60 }, { username: longest, value: 360000 }] };
  for (const width of [320, 390, 1280]) {
    const { page, board } = await openScores(t, answer, { viewport: { width, height: 800 } });
    await settled(page);
    const links = board.getByRole('link', { name: /^Report the name / });
    assert.equal(await links.count(), 3, 'a name has no report link');
    const first = board.getByRole('link', { name: `Report the name ${awkward}`, exact: true });
    assert.equal(await first.textContent(), 'Report');
    assert.equal(await first.getAttribute('href'), `${AUTH}/report?name=${encodeURIComponent(awkward)}`, 'the report address is wrong');
    for (const size of ['Normal', 'Extra large']) {
      await choose(page, size);
      for (const link of await links.all()) {
        const box = await link.boundingBox();
        assert.ok(box.width >= 44 && box.height >= 44, `a report link is hard to tap at ${width}px with ${size} text`);
        assert.ok(await link.evaluate((one) => one.getBoundingClientRect().right <= one.closest('.board').getBoundingClientRect().right), `a report link leaves its list at ${width}px with ${size} text`);
      }
      const cut = await board.locator('.player').evaluateAll((all) => all.filter((one) => one.scrollHeight > one.clientHeight + 1).length);
      // Larger text on the smallest phone may cut off twenty of the widest letter, as it may any very long name.
      if (size === 'Normal') assert.equal(cut, 0, `a name of 20 letters is cut off at ${width}px`);
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(extra <= 0, `the report links make the page ${extra}px too wide at ${width}px with ${size} text`);
    }
  }

  // Signed in, whether that is known before or after the scores arrive, and signed out again.
  for (const late of [false, true]) {
    let person = ADA;
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const account = async (route) => {
      if (route.request().url().endsWith('/me')) {
        if (late) await held;
        return route.fulfill({ headers: fromSignIn, json: person });
      }
      person = NOBODY;
      return route.fulfill({ status: 204, headers: fromSignIn });
    };
    const { page } = await open(t, BOARD, { html: boardPage(SERVICE), service: (route) => route.fulfill({ headers: cors, json: answer }), account });
    const board = page.locator('#leaderboard');
    await settled(page);
    release();
    await page.getByRole('button', { name: 'Account: ada' }).waitFor();
    assert.equal(await board.getByRole('link', { name: 'Report the name ada', exact: true }).count(), 0, 'your own name can be reported');
    assert.equal(await board.getByRole('link', { name: /^Report the name / }).count(), 2, 'another name has no report link');
    const href = await board.getByRole('link', { name: `Report the name ${longest}` }).getAttribute('href');
    assert.equal(href, `${AUTH}/report?name=${longest}`, 'the report address is wrong when signed in');
    if (!late) continue;
    await page.getByRole('button', { name: 'Account: ada' }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('link', { name: 'Sign in' }).waitFor();
    await board.getByRole('link', { name: 'Report the name ada', exact: true }).waitFor();
  }
});

test('a name that wraps keeps room above its score, on phones', async (t) => {
  const long = 'Bartholomew Maximilian Worthington III';
  const answer = { ...noScores, best_time: [{ username: long, value: 754 }, { username: 'ada', value: 60 }] };
  for (const width of [320, 375, 390, 430]) {
    const { page, board } = await openScores(t, answer, { viewport: { width, height: 800 } });
    await settled(page);
    // The gap between a name and the score under it, for each name that wraps.
    const gaps = await board.locator('.row').evaluateAll((rows) => rows.map((row) => {
      const name = row.querySelector('.player').getBoundingClientRect();
      const end = row.querySelector('.end').getBoundingClientRect();
      return end.top >= name.bottom - 0.5 ? end.top - name.bottom : null;
    }).filter((gap) => gap !== null));
    assert.ok(gaps.length >= 1, `no name wrapped at ${width}px, so the check proves nothing`);
    for (const gap of gaps) assert.ok(gap >= 4, `a score sits ${gap}px under its wrapped name at ${width}px`);
  }
});

test('every row on phones has its score in the same place, whatever the name', async (t) => {
  // Short and long names, tiny and huge scores, in every list: on a phone each row must stack the same way.
  const long = 'W'.repeat(20);
  const answer = {
    best_time: [{ username: 'a', value: 0 }, { username: 'ada', value: 60 }, { username: 'grace_hopper', value: 754 }, { username: long, value: 360000 }],
    most_kills: [{ username: 'a', value: 1 }, { username: long, value: 987654321 }],
    lifetime_kills: [{ username: 'grace_hopper', value: 1234567 }, { username: 'ada', value: 0 }],
    best_player: [{ username: 'Bartholomew Maximilian Worthington III', value: 5 }, { username: 'a', value: 3600 }],
  };
  for (const width of [320, 375, 390, 430]) {
    const { page, board } = await openScores(t, answer, { viewport: { width, height: 800 } });
    await settled(page);
    // Whether each name sits above its score (stacked), and the gap between them where it does.
    const rows = await board.locator('.row').evaluateAll((all) => all.map((row) => {
      const name = row.querySelector('.player').getBoundingClientRect();
      const end = row.querySelector('.end').getBoundingClientRect();
      return { stacked: end.top >= name.bottom - 0.5, gap: end.top - name.bottom };
    }));
    assert.equal(rows.length, 10, `expected every score row at ${width}px`);
    assert.ok(rows.every((row) => row.stacked), `a row at ${width}px has its score beside its name`);
    for (const row of rows) assert.ok(row.gap >= 4, `a score sits ${row.gap}px under its name at ${width}px`);
  }
});

test('names on the leaderboard are only text, and fit', async (t) => {
  const attack = '<img src=x onerror="window.hacked = true">';
  const long = 'W'.repeat(400);
  const answer = { ...scores, best_time: [{ username: attack, value: 90 }, { username: long, value: 360000 }], lifetime_kills: [{ username: long, value: 987654321 }] };
  const { page, board } = await openScores(t, answer, { viewport: { width: 320, height: 640 } });
  await settled(page);
  assert.equal(await board.locator('.player').first().textContent(), attack, 'a name is not shown as text');
  assert.equal(await board.locator('img').count(), 0, 'a name became part of the page');
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  for (const size of ['Normal', 'Extra large']) {
    await choose(page, size);
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(extra <= 0, `a long name makes the page ${extra}px too wide with ${size} text`);
    const spilled = await board.locator('.score').evaluateAll((all) => all.filter((score) => score.getBoundingClientRect().right > score.closest('.board').getBoundingClientRect().right).length);
    assert.equal(spilled, 0, `a score leaves its list with ${size} text`);
    const lines = await board.locator('.player').nth(1).evaluate((one) => one.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(one).lineHeight));
    assert.ok(lines < 2.5, `a long name takes ${Math.round(lines)} lines`);
  }
});

test('the leaderboard is accessible in light and dark, on phone and desktop', async (t) => {
  const down = (route) => route.fulfill({ status: 503, headers: cors, body: '' });
  for (const [state, answer] of Object.entries({ filled: scores, empty: noScores, unavailable: down })) {
    for (const colorScheme of ['light', 'dark']) {
      for (const width of [320, 1280]) {
        const { page } = await openScores(t, answer, { colorScheme, viewport: { width, height: 800 } });
        await settled(page);
        await page.getByRole('button', { name: 'Settings' }).click();
        await page.getByRole('radio', { name: 'Extra large' }).check();
        await page.getByRole('group', { name: 'Contrast' }).getByRole('radio', { name: 'More' }).check();
        await page.evaluate(axe.source);
        const { violations } = await page.evaluate(() => window.axe.run());
        const found = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`);
        assert.deepEqual(found, [], `accessibility problems, ${state} (${colorScheme}, ${width}px)`);
      }
    }
  }
});
