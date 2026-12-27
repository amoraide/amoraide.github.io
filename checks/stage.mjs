// Copies the published files, and nothing else, into a folder (default: _site).
// Pages ask for the styles and script by a version taken from their content, so a browser
// never pairs a new page with an old saved copy.
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const repo = path.resolve(import.meta.dirname, '..');
export const siteFiles = ['index.html', 'about.html', '404.html', 'recipes-details.html', 'swarm-503-details.html', 'swarm-503-leaderboards.html', 'design-system.css', 'style.css', 'theme.js', 'account.js', 'bugs.js', 'leaderboard.js', 'favicon.svg', 'preview.png', 'swarm-503.png', 'recipes.png', 'life-in-the-uk.png'];

export const version = (body) => createHash('sha256').update(body).digest('hex').slice(0, 8);

export async function stage(target) {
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
