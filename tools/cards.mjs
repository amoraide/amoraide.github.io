// Draws the pictures on the project cards: swarm-503.png and recipes.png.
// Run `npm run cards` when a project looks different, then look at the result.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const repo = path.resolve(import.meta.dirname, '..');
const size = { width: 640, height: 320 };

const ingredient = (amount, name, checked) =>
  `<li><input type="checkbox"${checked ? ' checked' : ''}><span>${name}</span><span class="muted">${amount}</span></li>`;
const recipes = `<!doctype html><html lang="en" data-theme="light" data-accent="teal"><style>${await readFile(path.join(repo, 'design-system.css'), 'utf8')}
  body { display: grid; grid-template-columns: 1fr 1fr; align-items: center; gap: 48px; height: 320px; padding: 0 48px; }
  h1 { margin: 0; font-size: 44px; }
  .stars { margin-top: 12px; color: var(--accent); font-size: 28px; letter-spacing: 0.1em; }
  ul { padding: 12px 24px; border: 1px solid var(--line); border-radius: 12px; font-size: 19px; }
  li { display: flex; align-items: center; gap: 14px; padding: 9px 0; }
  li + li { border-top: 1px solid var(--line); }
  li span:last-child { margin-left: auto; white-space: nowrap; }
  input { width: 22px; height: 22px; margin: 0; accent-color: var(--accent); }
</style>
<div><h1>What’s for dinner?</h1><p class="stars">★★★★☆</p></div>
<ul>${ingredient('3', 'Onions', true)}${ingredient('2 tins', 'Tomatoes', true)}${ingredient('500 g', 'Beef mince')}${ingredient('1 bunch', 'Coriander')}</ul></html>`;

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: size, deviceScaleFactor: 2, colorScheme: 'light' });
await page.setContent(recipes);
await page.screenshot({ path: path.join(repo, 'recipes.png') });

// The live game, with many bugs and every weapon.
await page.goto('https://amoraide.github.io/swarm-503/?stress=500');
await page.waitForFunction(() => document.getElementById('status').style.display === 'none', null, { timeout: 60000 });
await page.waitForTimeout(3000);
// The corners hold the clock and the pause button, so take the middle of a larger window.
await page.setViewportSize({ width: 960, height: 640 });
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(repo, 'swarm-503.png'), clip: { x: 160, y: 160, ...size } });
await browser.close();
