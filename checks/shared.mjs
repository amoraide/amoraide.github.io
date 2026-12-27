// Checks the two files my other projects load from amoraide.dev/shared, before they are published.
// They come from the design system. A mistake in one reaches every project at once, so a bad one stops the publishing.
import { Script } from 'node:vm';

const VERSION = 1;
const MOST_TEXT = 60;

/** The links in some HTML from the design system, in order, by their full address and the words shown. */
export const linksIn = (html) =>
  [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map(([, href, label]) => ({ href, label: label.replace(/<[^>]*>/g, '') }));

/** The lists of the Projects menu in nav.html: a title and its links. */
export const menuIn = (nav) =>
  [...nav.matchAll(/<p id="menu-[^>]*>(.*?)<\/p>\s*(<ul[\s\S]*?<\/ul>)/g)].map(([, label, list]) => ({ label, links: linksIn(list) }));

/** Whether an address is an https page of mine. The start is compared as text, so no odd spelling gets through. */
export function isMine(href) {
  if (typeof href !== 'string' || !/^https:\/\/([a-z0-9-]+\.)*amoraide\.dev\/[\w./-]*$/.test(href)) return false;
  return new URL(href).href === href;
}

const isLabel = (text) => typeof text === 'string' && text.trim() === text && text.length > 0 && text.length <= MOST_TEXT && !/[<>&\p{C}]/u.test(text);

/** What is wrong with links.json, as a list of sentences. `nav` is nav.html, which it must agree with. */
export function linkProblems(text, nav) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return ['links.json is not JSON'];
  }
  if (data?.version !== VERSION || !Array.isArray(data.menu)) return ['links.json has another shape'];
  const found = [];
  for (const group of data.menu) {
    if (!isLabel(group?.label) || !Array.isArray(group.links)) return ['links.json has another shape'];
    for (const link of group.links) {
      if (!isLabel(link?.label)) found.push('links.json has a link without plain words');
      if (!isMine(link?.href)) found.push(`links.json leads outside my sites: ${link?.href}`);
    }
  }
  const plain = (menu) => JSON.stringify(menu.map((group) => [group.label, group.links.map(({ label, href }) => [label, href])]));
  if (!found.length && plain(data.menu) !== plain(menuIn(nav))) found.push('links.json and nav.html have other links');
  return found;
}

/** What is wrong with bar.js. It must be a script that holds this very bar and footer. */
export function barProblems(text, nav, footer) {
  try {
    new Script(text);
  } catch (error) {
    return [`bar.js is not a script: ${error.message}`];
  }
  const words = (html) => JSON.stringify(html.replace(/^<!--.*-->\n/, '').trim()).slice(1, -1);
  return [['nav.html', nav], ['footer.html', footer]].filter(([, html]) => !text.includes(words(html))).map(([name]) => `bar.js does not hold ${name}`);
}
