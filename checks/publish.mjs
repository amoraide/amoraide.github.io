// The last check before publishing, and only then: `node checks/publish.mjs _site`.
// A footer from the design system can have a gap where the support address goes. It may be merged, but never published.
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

export const GAP = 'NOT FILLED IN]';

/** The files, out of [name, text] pairs, that still have the gap. */
export const unfinished = (files) => files.filter(([, text]) => text.includes(GAP)).map(([name]) => name);

if (process.argv[1] === import.meta.filename) {
  const dir = process.argv[2] ?? '_site';
  const names = (await readdir(dir)).filter((name) => name.endsWith('.html'));
  if (!names.length) throw new Error(`no pages in ${dir}`);
  const found = unfinished(await Promise.all(names.map(async (name) => [name, await readFile(path.join(dir, name), 'utf8')])));
  if (found.length) {
    console.error(`Not publishing: the support address is not filled in on ${found.join(', ')}. See the README.`);
    process.exitCode = 1;
  }
}
