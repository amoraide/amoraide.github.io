# amoraide.github.io

My personal site: a home page, an about page and a page that plays [Swarm 503](https://github.com/amoraide/swarm-503). Plain HTML and CSS, plus two small scripts for the light and dark button and the full screen button. The game itself is published from its own repo; `play.html` only shows it in a frame. There is no build step.

- `npm ci` installs the test tools. Nothing from npm is published.
- `npm test` opens the site in Chrome and checks links, the menu, security policy, accessibility, phone layout, theme and full screen.
- `npm run prove` breaks copies of the site on purpose and confirms that the checks notice.

A push to `master` publishes the site if both pass. After changing a file in `checks/`, `package.json` or `package-lock.json`, update its hash in `.github/workflows/pages.yml` (`shasum -a 256 <file>`).
