// Puts footer.html, which the design system sends here, into every page: `npm run footer`.
// Everything between <footer> and </footer> is replaced, so never edit that part of a page by hand.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { repo, siteFiles } from '../checks/stage.mjs';

// This site's own last line.
export const ownLine = '    <p>Made with AI. <a href="https://github.com/amoraide/amoraide.github.io" target="_blank" rel="noopener">See the source</a>.</p>\n';

/** The page with its footer holding the shared part, word for word, and this site's line. */
export function withFooter(html, shared, page = 'the page') {
  const found = /<footer>[\s\S]*<\/footer>/;
  if (!found.test(html)) throw new Error(`${page} has no <footer>`);
  return html.replace(found, () => `<footer>\n${shared}${ownLine}  </footer>`);
}

if (process.argv[1] === import.meta.filename) {
  const shared = await readFile(path.join(repo, 'footer.html'), 'utf8');
  for (const page of siteFiles.filter((file) => file.endsWith('.html'))) {
    const file = path.join(repo, page);
    await writeFile(file, withFooter(await readFile(file, 'utf8'), shared, page));
  }
}
