# 01 Setup

Goal: a guide repo that knows where the website is, with the tools installed and checked.

## The repo

The developer creates the guide from the kit's template, usually as a **private** repo next to
the website's:

```bash
gh repo create <client>-guide --private --template matterandmotion/wagtail-astro-client-guide-kit --clone
```

Private is the kit's recommendation: the guide describes how the client's site works, and its
`sample/` folder holds the client's content. A public guide is the developer's call; then ask
them whether `sample/` should stay out of git. Either way, the guide is published behind access control
unless the developer decides otherwise ([08 Publishing](08-publishing.md)).

## Make it this guide's

1. **`guide.config.json`**:
   - `title`: "<Client>: Website Guide", or what the developer prefers
   - `description`: one sentence
   - `site.repo`: the path to the website's git checkout, relative to this file (e.g.
     `"../acme-website"`) or absolute. It's a wagtail-astro-starter site, with `backend/` and
     `frontend/`.
   - `site.url`: the live website's address, e.g. `"https://www.acme.example"`. The guide names
     it, and screenshots never load anything from it.
   - `site.admin`: the live Wagtail admin's address, e.g. `"https://cms.acme.example/admin/"`.
     On starter sites it isn't on the website's address. The guide tells readers to sign in
     there; the kit never opens it. Ask the developer if the website repo doesn't say.
   - `site.ref`: the branch or commit to document; `HEAD` is whatever is checked out. Ask
     which one is live, and set its commit hash while you write: a branch or `HEAD` moves when
     the developers commit, and the local copy then starts over at the new commit (the kit warns
     when it does).
   - `site.port` and `site.backendPort`: two free ports for the local copy, the website and the
     backend with its admin (defaults 4340 and 4341)
   - `contact`: who the client asks for changes in the code: an email address or a short phrase
   - `privacy.allow`: email addresses the guide may show, e.g. `["info@acme.example"]` (the
     client's public contact address). Leave it empty until an article needs one.
   - leave `documented` empty until the guide is done
   - `language` is `en` unless the developer asks for another
2. **`README.md`**: replace the kit's README with `kit/templates/README.guide.md`, filled in.
3. **`NOTES.md`**: fill in what you know. Ask the developer:
   - What does the client call things? (their words for pages, sections, products)
   - Who will use the admin, and in which group, or as an administrator?
   - Anything about the site the code doesn't show? (what's live, what's coming, what's off;
     whether the site is still in staging: the guide shows the admin as after launch either way)
   - Which parts of the admin should the client not touch?
4. **`package.json`**: set `name` to the guide's name. `package-lock.json` repeats it twice;
   `npm install` (below) changes both, and nothing else, when npm is new enough.
5. **Logo**: if the developer gives one, put it in `src/assets/` and set `logo` in
   `astro.config.mjs` (Starlight's `logo` option; light and dark versions if there are two).

## Install and check

**Use the Node in `.node-version`** (24.24.0 in this version of the kit) for everything, the
kit's commands included. The local copy runs the website's frontend on the kit's own Node, and
starter frontends need Node 24.22.0 or newer (`engines` in `frontend/package.json`). That Node
also comes with npm 11.21.3: older npm rewrites `package-lock.json` when it installs, dropping
fields newer npm keeps. Not every version manager reads `.node-version`: mise doesn't unless
told to, and keeps its global Node. Check with `node --version`; when it prints another
version, run each command with the right one, for example
`mise exec node@24.24.0 -- npm install`.

```bash
node --version                      # the version in .node-version
npm install
git diff --stat package-lock.json   # only the name you set: 2 lines
npx playwright install chromium     # the browser for screenshots, once per machine
npm run kit -- doctor
```

If `package-lock.json` changed by more than the name, npm was older than 11.21.0: undo it
(`git checkout package-lock.json`), switch to the Node in `.node-version`, and run
`npm install` again.

`doctor` checks Node (against `.node-version` and the website's frontend), npm, git, tar, uv
and pnpm, the guide's packages and the screenshots' browser, reads `guide.config.json`, and
looks at the website repo:
- that it has the starter's `backend/` and `frontend/`
- the commit to document
- the Wagtail, Django, Python and starter versions it uses
- that both ports are free

Fix whatever it reports before going on; when Node is the wrong one, it says how to switch with
mise, fnm or nvm. The local copy runs the website's backend with
[uv](https://docs.astral.sh/uv/) (which installs the Python it asks for) and its frontend with
[pnpm](https://pnpm.io). If Playwright's browser can't be installed, set `KIT_CHROME` to a
Chrome or Chromium executable.

## Commit

Commit the setup (`guide.config.json`, `README.md`, `NOTES.md`, `package.json`,
`package-lock.json`). `.local-site/` is never committed; `.gitignore` already says so.
