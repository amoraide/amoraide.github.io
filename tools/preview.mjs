// Draws preview.png, the picture shown when someone shares a link to the site.
// Run `npm run preview` after changing the words here, then look at the result.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const repo = path.resolve(import.meta.dirname, '..');
const read = (file) => readFile(path.join(repo, file), 'utf8');

const html = `<!doctype html><html lang="en" data-theme="light"><style>${await read('design-system.css')}
  body { display: flex; flex-direction: column; justify-content: center; width: 1200px; max-width: none; height: 630px; padding: 0 96px; border-bottom: 16px solid var(--accent); }
  svg { width: 88px; }
  h1 { margin-top: 48px; font-size: 104px; }
  p { max-width: 900px; margin-top: 32px; color: var(--muted); font: 42px/1.4 var(--serif); }
</style>${await read('favicon.svg')}
<h1>Angelo Romualdo</h1>
<p>Backend services, cloud infrastructure and tools for other engineers.</p></html>`;

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.screenshot({ path: path.join(repo, 'preview.png') });
await browser.close();
