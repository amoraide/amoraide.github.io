# amoraide.github.io

My personal site: a home page and an about page. Plain HTML and CSS, plus a small script for the Settings button (theme and text size). There is no build step; publishing only adds a version to the style and script links, so browsers never use an old copy.

- `npm ci` installs the test tools. Nothing from npm is published.
- `npm test` opens the site in Chrome and checks links, the menu, security policy, accessibility, phone layout, printing and settings.
- `npm run preview` redraws `preview.png`, the picture shown when a link to the site is shared.
- `npm run prove` breaks copies of the site on purpose and confirms that the checks notice.

A push to `master` publishes the site if both pass. After changing a file in `checks/`, `package.json` or `package-lock.json`, update its hash in `.github/workflows/pages.yml` (`shasum -a 256 <file>`).
