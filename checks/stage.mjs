// Copies the published files, and nothing else, into a folder (default: _site).
// Pages ask for the styles and script by a version taken from their content, so a browser
// never pairs a new page with an old saved copy.
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { barProblems, linkProblems } from './shared.mjs';

export const repo = path.resolve(import.meta.dirname, '..');
// My other projects load these from amoraide.dev/shared, so publishing this site updates the bar on all of them.
export const sharedFiles = ['shared/bar.js', 'shared/links.json'];
export const siteFiles = ['index.html', 'about.html', '404.html', 'recipes-details.html', 'life-in-the-uk-details.html', 'swarm-503-details.html', 'swarm-503-leaderboards.html', 'design-system.css', 'style.css', 'theme.js', 'account.js', 'bugs.js', 'leaderboard.js', 'favicon.svg', 'preview.png', 'swarm-503.png', 'recipes.png', 'life-in-the-uk.png', ...sharedFiles];

export const version = (body) => createHash('sha256').update(body).digest('hex').slice(0, 8);

/** Stops when a shared file is broken, because my other projects would get it at once. */
async function checkShared() {
  const [bar, links, nav, footer] = await Promise.all([...sharedFiles, 'nav.html', 'footer.html'].map((file) => readFile(path.join(repo, file), 'utf8')));
  const found = [...barProblems(bar, nav, footer), ...linkProblems(links, nav)];
  if (found.length) throw new Error(`Not publishing the shared files: ${found.join('. ')}`);
}

export async function stage(target) {
  await checkShared();
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  for (const file of siteFiles) await cp(path.join(repo, file), path.join(target, file));

  for (const page of siteFiles.filter((file) => file.endsWith('.html'))) {
    let html = await readFile(path.join(target, page), 'utf8');
    for (const file of ['design-system.css', 'style.css', 'theme.js', 'account.js', 'bugs.js', 'leaderboard.js']) {
      html = html.replaceAll(`"/${file}"`, `"/${file}?v=${version(await readFile(path.join(target, file)))}"`);
    }
    await writeFile(path.join(target, page), html);
  }
}

if (process.argv[1] === import.meta.filename) await stage(path.join(repo, '_site'));
