# Contributing to the kit

This file is for changes to the kit itself. Writing a guide with the kit starts at
[AGENTS.md](AGENTS.md).

## How the repo is laid out

The repo is both the kit and the template every guide starts from. `kit/manifest.json` says who
owns each file, and `npm run kit -- update` follows it:
- **`kitFiles`** (`kit/`, `AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, `CHANGELOG.md`) belong to
  the kit. An update replaces them.
- **`templateFiles`** (`astro.config.mjs`, `wrangler.jsonc`, `.gitignore`…) are starting points
  that belong to the guide. An update adds the missing ones and updates those a guide never
  changed; it shows the kit's change for the rest.
- **`guideFiles`** (`guide.config.json`, `NOTES.md`, `README.md`…) and everything else are the
  guide's. An update never touches them. `package.json` is merged: new scripts and dependencies
  are added.

A new file outside `kit/` must be added to one of the lists; a test checks.

See [kit/README.md](kit/README.md) for what's in `kit/`.

## Rules for the kit's code

- **Node only.** Runtime dependencies are what a guide already needs: Astro, Starlight, sharp,
  Playwright. Use Node's built-ins (`node:test`, `parseArgs`, `fetch`, `child_process`) before
  adding a package. Code that must run inside the website's backend (discovery, the sample,
  screenshot targets, setting up the local copy) is Python in `kit/lib/*.py`, run with
  `runDjangoScript` (`kit/lib/local-site.mjs`): Django is set up as `manage.py` sets it up, and
  the script prints its JSON result between the kit's markers (or calls `kit_json`).
- **The website repo is read through git only** (`git show`, `git archive`). Its working tree,
  databases and uploads are never written. The developer's local database is read only from a
  copy (SQLite: made with SQLite's backup API through a read-only connection, never a file copy,
  so it's consistent while their backend writes to it), or in a read-only transaction
  (PostgreSQL).
- **Only localhost.** Anything that talks to a running site goes through `assertLocal`.
  Screenshot and crawl contexts block every request that isn't a plain read (except signing in,
  and Wagtail's preview check in preview shots), and every request that leaves this machine, the
  site's public domains included.
- **No credentials reach the local copy** (`safeEnv`, `backendEnv`): its environment is built
  from scratch, with random keys of its own and nothing that names Cloudflare, R2, AWS, a
  database, a deploy hook, email or a credential. Only `access` and `deploy` use Cloudflare
  credentials, for the guide's own Worker and Access app, and never print the token.
- **Nothing private** in what the kit writes into a guide: no real users, form submissions,
  passwords or tokens.
- **Commands explain themselves:** a `summary` and a `usage` (`npm run kit -- help <command>`),
  and errors as `KitError` with what to do next.
- **Plain words** in messages and docs: they're read by agents and developers, and passed on to
  clients.

## Working on it

```bash
npm install
npm test          # node:test, kit/test/*.test.mjs
npm run build     # the template builds as a guide
```

Some tests run Python inside a real backend, and are skipped unless you name one with its
`.venv`, for example a test guide's local copy:

```bash
KIT_TEST_BACKEND=<test guide>/.local-site/site/backend npm test
```

Changes to commands that touch a website must be tried on real sites. Make a test guide outside
the repo for each test site:
1. Copy the repo there, without `.git` and `node_modules`.
2. Run `npm ci` there. A test guide needs packages of its own: a linked `node_modules` breaks
   the guide's build.
3. Point `guide.config.json` → `site.repo` at the site, and give each test guide its own
   `site.port` and `site.backendPort`.
4. Run the commands.

The kit was built against wagtail-astro-starter 0.2.2 itself (Wagtail 7.4.5), with its demo
content (`manage.py seed_demo`), and checked against 0.3.0 the same way. Try a change on the
latest starter release first, then on a site with its own page types and content. Never commit
anything from a client site: not screenshots, not samples, not discovered data.

Changes to `access` or `deploy` must be tried on a Cloudflare account kept for testing, never
on one that hosts real guides or sites. Use a test copy of the template, with its own Worker
name, and two email addresses you control: one on the list and one not. Check in private
windows that the first gets in and the second gets no code. Delete the Worker, the Access app,
its policy and the test users' seats afterwards.

Changes to `AGENTS.md` or the playbook are best tried the way they're used: give a fresh agent,
with no other context, a new guide made from the template and nothing but a developer's brief.
Answer its questions as the developer would, then read its guide and its report on the kit.
Use a public site (the starter's demo site) for agents from other providers.

## Keeping up with Wagtail and the starter

Starter sites stay on Wagtail's long-term support line, and move to the next one with a starter
release. Guides keep describing whatever their site runs; the kit's job is to know what changed.
For each new Wagtail version a starter release brings, and each starter or
wagtail-headless-seo release that changes the admin:

1. **Read the release notes:** Wagtail's (docs.wagtail.org, "Release notes"; for editors,
   "New in Wagtail" in the user guide at guide.wagtail.org), and the starter's and
   wagtail-headless-seo's releases on GitHub. Note every change an editor or a site
   administrator would see: screens, buttons, labels, dialogs, behaviour, permissions,
   settings.
2. **Run the new version:**
   - bring up a local copy of a site on it (`npm run site` in a test guide whose site was
     upgraded in a scratch copy)
   - run `npm run admin-map`
   - compare `.local-site/admin-map.json` with the previous version's
3. **Update `kit/checklist/wagtail-admin.json`:**
   - add a `changes` entry (newest first) to every item the release affects, in the admin's
     own words, with the Wagtail `version` it came in (`coverage` reads a `starter` version
     instead for a change the starter brought)
   - add `since` to new items and `until` to removed ones (Wagtail versions)
   - add items for new parts of the admin, with `appliesIf` conditions that
     `applies()` in `kit/lib/coverage.mjs` knows
   - add the versions to `verifiedAgainst` (`wagtail`, `starter`, `wagtailHeadlessSeo`), and
     say how they were checked in `verifiedBy`
4. **Check the commands still work:** `npm run site`, `sample:export`, `discover`, `shots`,
   `admin-map` and `check` on the new version. The admin's markup can change, and so can
   Wagtail's models, the starter's settings and commands, and the layout of its repo. Keep older
   versions working: guides don't upgrade.
5. **Update the playbook** where it names admin labels or behaviour.
6. Open a PR.

## Branches and releases

- Work on a feature branch and open a pull request into `staging`. GitHub Actions runs the
  tests and the build on every pull request.
- Releases are a pull request from `staging` into `main`, merged with a merge commit, then a
  tag (`v0.1.0`) and a GitHub release with the version's `CHANGELOG.md` section.
- Before a release, bump `version` in `kit/manifest.json` and add the version to
  `CHANGELOG.md`.
- When a version asks more of a guide than new files (a new setting, a renamed component,
  screenshots to retake), say so in its `CHANGELOG.md` section, under **Updating a guide**.
  `kit update` shows those sections.
- `main` is what "Use this template" copies.
