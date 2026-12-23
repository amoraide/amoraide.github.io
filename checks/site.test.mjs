// Opens the site in Chrome and checks what a visitor would get.
// SITE_DIR picks the folder to test. By default a fresh copy of the site is tested.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import axe from 'axe-core';
import { chromium } from 'playwright';
import { siteFiles, stage, version } from './stage.mjs';

const origin = 'https://amoraide.github.io';
const pages = ['/', '/about.html', '/404.html'];
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };
const policy = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'";
// The same bar as on my other projects, so a change here belongs there too.
const menu = ['/', '/about.html', '/recipes/', '/swarm-503/'].map((address) => origin + address);
const menuNames = ['Angelo Romualdo', 'About', 'Recipes', 'Game'];
const source = 'https://github.com/amoraide/amoraide.github.io';
const shared = ['/', '/about.html'];
const links = {
  '/': [
    ...menu,
    'https://www.linkedin.com/in/angeloromualdo',
    'https://github.com/amoraide',
    'https://amoraide.github.io/swarm-503/',
    'https://amoraide.github.io/recipes/',
    source,
  ],
  '/about.html': [...menu, source],
  '/404.html': [...menu, `${origin}/`],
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
    const scripts = body.includes('/bugs.js') ? ['/theme.js', '/bugs.js'] : ['/theme.js'];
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
  for (const [url, expected] of Object.entries(links)) {
    const { page } = await open(t, url);
    const found = await page.locator('a').evaluateAll((all) => all.map((a) => a.href));
    assert.deepEqual(found, expected, `unexpected links on ${url}`);
  }
});

test('outside links open one safe new tab and leave the page alone', async (t) => {
  for (const url of shared) {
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
  await choose(page, 'Dark');
  const dark = await background(page);
  assert.deepEqual(await page.getByRole('navigation').getByRole('link').allInnerTexts(), menuNames, 'the menu has other names');
  for (const [name, url] of [['About', '/about.html'], ['Angelo Romualdo', '/']]) {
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
    assert.equal(content, policy, `policy changed on ${url}`);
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
  assert.ok(behind.count > 0, 'no bug went behind the words');
  assert.ok(behind.most <= 0.15, `bugs make the words hard to read: ${behind.most}`);
  assert.notDeepEqual(await places(), before, 'the bugs stand still');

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
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, { timeout: 2000 });
  // Chrome under test does not keep pages for Back, so this sends the event a kept page gets.
  await page.evaluate(() => {
    localStorage.setItem('theme', 'light');
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light', 'Back shows the old theme');
  assert.ok(await page.locator('[value="light"]').isChecked(), 'the settings show the old choice');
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
  assert.equal(await page.locator('button').count(), 0, 'a button that does nothing is shown');
});
