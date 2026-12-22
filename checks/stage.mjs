// Copies the published files, and nothing else, into a folder (default: _site).
import { cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

export const repo = path.resolve(import.meta.dirname, '..');
export const siteFiles = ['index.html', 'about.html', 'play.html', '404.html', 'style.css', 'theme.js', 'play.js', 'favicon.svg'];

export async function stage(target) {
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  for (const file of siteFiles) await cp(path.join(repo, file), path.join(target, file));
}

if (process.argv[1] === import.meta.filename) await stage(path.join(repo, '_site'));
