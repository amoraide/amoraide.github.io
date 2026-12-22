// Opens the site in Chrome and checks what a visitor would get.
// SITE_DIR picks the folder to test. By default a fresh copy of the site is tested.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import axe from 'axe-core';
import { chromium } from 'playwright';
import { siteFiles, stage } from './stage.mjs';

const origin = 'https://amoraide.github.io';
const pages = ['/', '/about.html', '/play.html', '/404.html'];
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const policy = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'";
// Only the game page may show a frame, and only from this address.
const policies = { '/play.html': `${policy}; frame-src 'self'` };
// The game has its own repo and tests, so a small page stands in for it here.
const game = '<!doctype html><html lang="en"><title>Swarm 503</title><p>The game</p></html>';
const menu = [`${origin}/`, `${origin}/about.html`];
const source = 'https://github.com/amoraide/amoraide.github.io';
const links = {
  '/': [
    ...menu,
    'https://www.linkedin.com/in/angeloromualdo',
    'https://github.com/amoraide',
    `${origin}/play.html`,
    source,
  ],
  '/about.html': [...menu, source],
  '/play.html': menu,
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
async function open(t, url, { html, ...options } = {}) {
  const context = await browser.newContext(options);
  t.after(() => context.close());
  const problems = [];
  await context.route('**/*', async (route) => {
    const { origin: from, pathname } = new URL(route.request().url());
    if (from !== origin) {
      if (!route.request().isNavigationRequest()) problems.push(`outside request: ${route.request().url()}`);
      return route.fulfill({ contentType: 'text/html', body: '<title>outside</title>' });
    }
    if (pathname === '/swarm-503/') return route.fulfill({ contentType: 'text/html', body: game });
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

test('links go to the right places over https', async (t) => {
  for (const [url, expected] of Object.entries(links)) {
    const { page } = await open(t, url);
    const found = await page.locator('a').evaluateAll((all) => all.map((a) => a.href));
    assert.deepEqual(found, expected, `unexpected links on ${url}`);
  }
  const { page: missing } = await open(t, '/404.html');
  await missing.getByRole('link').click();
  assert.equal(missing.url(), origin + '/', 'the 404 page does not lead home');
});

test('outside links open one safe new tab and leave the page alone', async (t) => {
  for (const url of ['/', '/about.html']) {
    const { context, page } = await open(t, url);
    let reloads = 0;
    page.on('framenavigated', () => { reloads += 1; });
    const outside = await page.locator('a[href^="http"]').all();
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
  await page.getByRole('button', { name: 'Dark mode' }).click();
  const dark = await background(page);
  for (const [name, url] of [['About', '/about.html'], ['Home', '/']]) {
    await page.getByRole('navigation').getByRole('link', { name }).click();
    await page.waitForURL(origin + url);
    assert.deepEqual(await page.locator('[aria-current="page"]').allInnerTexts(), [name], `wrong page marked on ${url}`);
    assert.equal(await background(page), dark, `the theme is lost on ${url}`);
  }
});

test('the content policy blocks injected scripts', async (t) => {
  for (const url of pages) {
    const source = files.get(url === '/' ? '/index.html' : url).toString();
    const attack = '<script>window.hacked = true</script><img src="/none.png" onerror="window.hacked = true">';
    const { page } = await open(t, url, { html: source.replace('</main>', `${attack}</main>`) });
    await page.waitForLoadState('networkidle');
    assert.equal(await page.evaluate(() => window.hacked), undefined, `injected script ran on ${url}`);
    const content = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    assert.equal(content, policies[url] ?? policy, `policy changed on ${url}`);
  }
});

test('pages are accessible in light and dark, on phone and desktop', async (t) => {
  for (const url of pages) {
    for (const colorScheme of ['light', 'dark']) {
      for (const width of [320, 1280]) {
        const { page } = await open(t, url, { colorScheme, viewport: { width, height: 800 } });
        await page.evaluate(axe.source);
        const { violations } = await page.evaluate(() => window.axe.run());
        const found = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`);
        assert.deepEqual(found, [], `accessibility problems on ${url} (${colorScheme}, ${width}px)`);
      }
    }
  }
});

test('nothing runs off the side of a small phone', async (t) => {
  for (const url of pages) {
    const { page } = await open(t, url, { viewport: { width: 320, height: 640 } });
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(extra <= 0, `${url} is ${extra}px too wide`);
  }
});

const background = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test('the theme follows the device, and the button overrides it', async (t) => {
  const { page } = await open(t, '/', { colorScheme: 'light' });
  const light = await background(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  assert.notEqual(await background(page), light, 'the page ignores the device setting');

  await page.getByRole('button', { name: 'Light mode' }).click();
  assert.equal(await background(page), light, 'the button does not change the theme');
  await page.reload();
  assert.equal(await background(page), light, 'the choice is lost on reload');

  await page.getByRole('button', { name: 'Dark mode' }).click();
  await page.emulateMedia({ colorScheme: 'light' });
  assert.equal(await background(page), light, 'the page stopped following the device');
});

test('the game fills its page, and full screen can be entered and left', async (t) => {
  for (const supported of [true, false]) {
    const kind = supported ? 'with full screen' : 'without full screen';
    const { page } = await open(t, '/', { viewport: { width: 390, height: 844 } });
    if (!supported) await page.addInitScript(() => { Element.prototype.requestFullscreen = undefined; });
    await page.getByRole('link', { name: 'Swarm 503' }).click();
    await page.waitForURL(`${origin}/play.html`);
    assert.equal(await page.frameLocator('iframe').locator('p').innerText(), 'The game', 'the game is not shown');

    const enter = page.getByRole('button', { name: 'Full screen', exact: true });
    const leave = page.getByRole('button', { name: 'Exit full screen' });
    const uncovered = () => page.evaluate(() => innerHeight - document.querySelector('iframe').clientHeight);
    const menuHeight = await uncovered();
    assert.ok(menuHeight > 0 && menuHeight < 70, `the menu takes ${menuHeight}px`);

    await enter.click();
    await leave.waitFor();
    await page.waitForFunction((want) => Boolean(document.fullscreenElement) === want, supported);
    assert.equal(await uncovered(), 0, `the game does not fill the screen ${kind}`);
    const { x } = await leave.boundingBox();
    assert.ok(x > 300, `the exit button covers the score: it starts at ${x}px`);
    await leave.click();
    await enter.waitFor();
    await page.waitForFunction(() => !document.fullscreenElement);
    assert.equal(await uncovered(), menuHeight, `the menu does not come back ${kind}`);

    if (!supported) continue;
    await enter.click();
    await page.waitForFunction(() => document.fullscreenElement);
    await page.evaluate(() => document.exitFullscreen()); // what Esc or a swipe does
    await enter.waitFor();
  }
});

test('the page works without JavaScript', async (t) => {
  const { page } = await open(t, '/', { javaScriptEnabled: false });
  assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), 'Angelo Romualdo');
  assert.equal(await page.locator('button').count(), 0, 'a button that does nothing is shown');
});
